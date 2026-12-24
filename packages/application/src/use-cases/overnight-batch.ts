import {
  activeStackJobs,
  batchRunKey,
  batchSpace,
  forecastBatch,
  jobHistory,
  lastPublishedStack,
  reservedStackBytes,
  runsTickedFirst,
  type BatchRun,
  type BatchSpace,
  type Job,
  type JobTiming,
  type RunForecast,
  type SirilScriptId
} from '@astro/domain'
import type { Clock } from '../ports/clock'
import type { FrameCatalogue } from '../ports/frame-catalogue'
import type { JobSettingsSource, JobStore } from '../ports/jobs'
import type { SirilWorkspace } from '../ports/siril-workspace'
import type { EstimateSirilRun, ScriptEstimate } from './estimate-siril-run'
import type { ListStackingSuggestions } from './list-stacking-suggestions'
import { JobRefusedError, stackRefusalText, type QueueStack } from './queue-jobs'

/** Where a target's raw frames are and where Siril works on them; null when it has no raw folder. */
export type StackPlaces = (targetId: string) => { sourceDir: string; workDir: string } | null

export interface OvernightBatchDeps {
  suggestions: ListStackingSuggestions
  frames: Pick<FrameCatalogue, 'listTargetFrames'>
  estimate: EstimateSirilRun
  queueStack: QueueStack
  places: StackPlaces
  workspace: Pick<SirilWorkspace, 'workAreaSpace'>
  /** The folder every stack is worked on in, for its disk's free space. */
  workArea: () => string
  store: JobStore
  settings: JobSettingsSource
  clock: Clock
  /**
   * Runs one piece of work after another across the app, so two requests at once never both pass the
   * same check for a stack already queued or for disk space.
   */
  oneAtATime: OneAtATime
}

export type OneAtATime = <T>(work: () => Promise<T>) => Promise<T>

/** Queues work in the order it is asked for; one that fails does not hold up the next. */
export function makeOneAtATime(): OneAtATime {
  let last: Promise<unknown> = Promise.resolve()
  return work => {
    const mine = last.then(work, work)
    last = mine.catch(() => undefined)
    return mine
  }
}

/** One stack the batch could run. */
export interface BatchCandidate extends BatchRun {
  targetId: string
  targetName: string
  filter: string | null
  lights: number
  /** Light waiting to be stacked, from the suggestion; for a filter's stack, its whole target's. */
  waitingSec: number
  kind: 'ready-to-stack' | 'restack'
  script: SirilScriptId | null
  /** Why it cannot be queued; null when it can. */
  blocked: string | null
  /** When astrorepo's own run last stacked it, if no light has been captured since. */
  stackedAt: Date | null
}

export interface BatchForecast {
  space: BatchSpace
  runs: RunForecast[]
}

export interface BatchPlan {
  candidates: BatchCandidate[]
  /** The keys ticked to begin with. */
  ticked: string[]
  forecast: BatchForecast
}

export interface BatchRequest {
  targetId: string
  filter?: string
  script: SirilScriptId
}

export interface BatchResult {
  queued: Job[]
  refused: { request: BatchRequest; reason: string }[]
}

export interface OvernightBatch {
  /** Every target ready to stack, with its script, space and whether it can be queued. Writes nothing. */
  plan(): Promise<BatchPlan>
  /** Whether these runs fit together and when each would start. Quick: reads no frames. */
  forecast(runs: BatchRun[]): Promise<BatchForecast>
  /** Queues the runs as one batch, each worked out again first; one refused does not stop the others. */
  queue(requests: BatchRequest[], timing: JobTiming): Promise<BatchResult>
}

export function makeOvernightBatch(deps: OvernightBatchDeps): OvernightBatch {
  const freeBytes = async () => (await deps.workspace.workAreaSpace(deps.workArea())).freeBytes

  const forecast = async (runs: BatchRun[]): Promise<BatchForecast> => {
    const [jobs, settings, free] = await Promise.all([deps.store.list(), deps.settings.read(), freeBytes()])
    return {
      space: batchSpace(runs, reservedStackBytes(jobs), free),
      runs: forecastBatch({ now: deps.clock.now(), settings, jobs, runs, history: jobHistory(jobs) })
    }
  }

  return {
    forecast,

    async plan() {
      const [suggestions, targets, jobs] = await Promise.all([deps.suggestions(), deps.frames.listTargetFrames(), deps.store.list()])
      // For one filter's stack only that filter's lights count, so new OIII never reopens a stacked Ha.
      const lightsOf = new Map(targets.map(t => [t.targetId, t.subs]))
      const newestLight = (targetId: string, filter: string | null) =>
        (lightsOf.get(targetId) ?? [])
          .filter(l => filter === null || batchRunKey(targetId, l.filter) === batchRunKey(targetId, filter))
          .reduce((newest, l) => Math.max(newest, l.capturedAt?.getTime() ?? 0), 0)
      const active = new Set(jobs.filter(j => activeStackJobs([j]).size > 0).map(j => batchRunKey(j.targetId, j.prepare?.filter)))
      const candidates: BatchCandidate[] = []
      // One target at a time: each reads its folder's files, which may be on a NAS.
      for (const s of suggestions) {
        const about = { targetId: s.targetId, targetName: s.targetName, kind: s.kind, waitingSec: s.kind === 'restack' ? s.addedSec : s.integrationSec }
        const candidate = (filter: string | null, lights: number, script: ScriptEstimate | null, reason: string | null): BatchCandidate => {
          const key = batchRunKey(s.targetId, filter)
          const last = lastPublishedStack(jobs, s.targetId, filter)
          const refusal = script?.refusal ? stackRefusalText(script.refusal, script.script, script.missing, 0) : null
          return {
            ...about,
            key,
            filter,
            lights,
            script: script?.script ?? null,
            neededBytes: script?.neededBytes ?? 0,
            blocked: active.has(key) || active.has(s.targetId) ? 'Already queued or running in Jobs.' : reason ?? refusal,
            stackedAt: last?.startedAt && last.finishedAt && newestLight(s.targetId, filter) <= last.startedAt.getTime() ? last.finishedAt : null
          }
        }
        const places = deps.places(s.targetId)
        if (!places) {
          candidates.push(candidate(null, 0, null, 'This target has no raw folder to stack from.'))
          continue
        }
        try {
          const est = await deps.estimate(places.sourceDir, places.workDir)
          if (est.filters) {
            for (const f of est.filters.stacks) candidates.push(candidate(f.filter, f.counts.lights, f.script, f.script ? null : 'No stock Siril script fits these frames.'))
            continue
          }
          const script = est.scripts.find(x => x.script === est.recommended.script) ?? null
          candidates.push(candidate(null, est.counts.lights, script, script ? null : est.recommended.reason))
        } catch (error) {
          // One folder that cannot be read (a NAS that is off) never hides the other targets.
          candidates.push(candidate(null, 0, null, `Its frames could not be read: ${error instanceof Error ? error.message : String(error)}`))
        }
      }
      const ticked = runsTickedFirst(
        candidates.map(c => ({ key: c.key, neededBytes: c.neededBytes, canQueue: c.blocked === null, alreadyStacked: c.stackedAt !== null })),
        reservedStackBytes(jobs),
        await freeBytes()
      )
      return { candidates, ticked, forecast: await forecast(candidates.filter(c => ticked.includes(c.key))) }
    },

    queue: (requests, timing) => deps.oneAtATime(async () => {
      const batch = deps.clock.now().toISOString()
      const queued: Job[] = []
      const refused: BatchResult['refused'] = []
      for (const request of requests) {
        try {
          const places = deps.places(request.targetId)
          if (!places) throw new JobRefusedError('This target has no raw folder to stack from.')
          // Read again each time: the runs queued just before count towards the disk, and a target is never queued twice.
          const jobs = await deps.store.list()
          const key = batchRunKey(request.targetId, request.filter)
          const taken = jobs.some(j => activeStackJobs([j]).size > 0 && [key, request.targetId].includes(batchRunKey(j.targetId, j.prepare?.filter)))
          if (taken) throw new JobRefusedError('Already queued or running in Jobs.')
          queued.push(await deps.queueStack({ ...request, ...places, timing, batch: { id: batch, reservedBytes: reservedStackBytes(jobs) } }))
        } catch (error) {
          refused.push({ request, reason: error instanceof Error ? error.message : String(error) })
        }
      }
      return { queued, refused }
    })
  }
}
