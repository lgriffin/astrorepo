import type { BatchCandidate, BatchForecast, BatchPlan, BatchResult } from '@astro/application'
import { reportOnHome, type BatchReport, type RunOutcome } from '@astro/domain'
import type { OvernightCandidateView, OvernightForecastView, OvernightPlanView, OvernightQueueResult, OvernightReportView } from '@shared/types'
import { formatBytes } from './discovery-presenter'
import { formatDuration, when } from './job-presenter'
import { plural } from './stacking-suggestion-presenter'

const named = (c: { targetName: string; filter: string | null }) => (c.filter ? `${c.targetName} (${c.filter})` : c.targetName)

function toCandidateView(c: BatchCandidate, now: Date): OvernightCandidateView {
  const waiting = `${formatDuration(c.waitingSec)} ${c.kind === 'restack' ? 'captured since its last stack' : 'never stacked'}`
  const parts = [waiting, c.lights > 0 ? plural(c.lights, 'light') : null, c.script, c.neededBytes > 0 ? `needs ${formatBytes(c.neededBytes)}` : null]
  return {
    key: c.key,
    targetId: c.targetId,
    filter: c.filter,
    title: named(c),
    detail: parts.filter(Boolean).join(' · '),
    script: c.script,
    neededBytes: c.neededBytes,
    blocked: c.blocked,
    stacked: c.stackedAt ? `Stacked at ${when(c.stackedAt, now)}, with no new lights since. The stack is in its work folder.` : null
  }
}

/** `windowJobs` false is the headless server, which never starts a job from the run window (PI-013). */
export function toOvernightForecastView(f: BatchForecast, now: Date, windowJobs = true): OvernightForecastView {
  const { space, runs } = f
  const taken = space.reservedBytes > 0 ? ` after the ${formatBytes(space.reservedBytes)} that stacks and joins already in Jobs need` : ''
  const spaceText =
    space.freeBytes === null
      ? "The work area's disk does not report its free space, so nothing can be queued."
      : space.fits
        ? `Needs ${formatBytes(space.neededBytes)} of the ${formatBytes(space.freeBytes)} free${taken}.`
        : `Needs ${formatBytes(space.neededBytes)}, which is ${formatBytes(space.shortBytes ?? 0)} more than the disk has${taken}. Untick a stack or free some space.`
  const later = runs.filter(r => r.night > 0).length
  const first = runs.length - later
  const last = runs.filter(r => r.night === 0).at(-1)
  const summary = !windowJobs
    ? 'astrorepo served without the desktop app never starts a job from the run window, so choose Run as soon as possible.'
    : runs.length === 0
      ? null
      : later === 0
        ? `${runs.length === 1 ? 'It runs' : `All ${runs.length} run`} in the next run window, done by about ${when(last?.finishesAt ?? now, now)}.`
        : `${first} of ${runs.length} start in the next run window. The window closes before ${later === 1 ? 'the last one, so it waits' : `the other ${later}, so they wait`} for a later night.`
  return {
    fits: space.fits,
    space: spaceText,
    summary,
    spills: windowJobs && later > 0,
    starts: windowJobs
      ? Object.fromEntries(runs.map(r => [r.key, `Starts about ${when(r.startsAt, now)}, takes about ${formatDuration((r.finishesAt.getTime() - r.startsAt.getTime()) / 1000)}.`]))
      : {}
  }
}

export function toOvernightPlanView(plan: BatchPlan, now: Date, windowJobs = true): OvernightPlanView {
  return {
    candidates: plan.candidates.map(c => toCandidateView(c, now)),
    ticked: plan.ticked,
    forecast: toOvernightForecastView(plan.forecast, now, windowJobs),
    reminder: windowJobs
      ? 'Leave astrorepo open and the PC switched on. It keeps the PC from going to sleep by itself for the 12 hours before the run window, and each stack starts once the PC is idle. Times are predictions.'
      : 'Leave astrorepo running until the stacks finish.'
  }
}

/** `names` gives a refused target's name; its id stands in when there is none. */
export function toOvernightQueueResult(result: BatchResult, names: (targetId: string) => string): OvernightQueueResult {
  return {
    queued: result.queued.length,
    refused: result.refused.map(r => ({ title: named({ targetName: names(r.request.targetId), filter: r.request.filter ?? null }), reason: r.reason }))
  }
}

const OUTCOME_LABEL: Record<RunOutcome, string> = {
  waiting: 'Waiting',
  running: 'Running',
  succeeded: 'Succeeded',
  'no-result': 'No stack found',
  failed: 'Failed',
  cancelled: 'Cancelled'
}

function headline(r: BatchReport): string {
  const { counts } = r
  const total = r.runs.length
  const rest = [
    counts.failed > 0 ? `${counts.failed} failed` : null,
    counts['no-result'] > 0 ? `${counts['no-result']} left no stack` : null,
    counts.cancelled > 0 ? `${counts.cancelled} cancelled` : null,
    counts.running > 0 ? `${counts.running} running` : null,
    counts.waiting > 0 ? `${counts.waiting} waiting` : null
  ].filter(Boolean)
  return `${[`${counts.succeeded} of ${plural(total, 'stack')} succeeded`, ...rest].join(', ')}.`
}

export function toOvernightReportView(r: BatchReport, now: Date): OvernightReportView {
  return {
    headline: headline(r),
    queuedAt: r.queuedAt.toISOString(),
    problems: r.counts.failed + r.counts['no-result'] > 0,
    onHome: reportOnHome(r, now),
    runs: r.runs.map(({ job, outcome }) => {
      const end = job.finishedAt ?? now
      const took = job.startedAt ? formatDuration((end.getTime() - job.startedAt.getTime()) / 1000) : null
      return {
        jobId: job.id,
        targetId: job.targetId,
        title: job.title,
        outcome,
        outcomeLabel: OUTCOME_LABEL[outcome],
        when:
          outcome === 'waiting'
            ? job.timing === 'now' ? 'Starts as soon as no other job runs.' : 'Waits for the run window.'
            : job.startedAt
              ? `Started at ${when(job.startedAt, now)}, ${outcome === 'running' ? `running for ${took}` : `ran ${took}`}.`
              : 'Never started.',
        note: job.note,
        outputs: job.progress?.published ?? []
      }
    })
  }
}
