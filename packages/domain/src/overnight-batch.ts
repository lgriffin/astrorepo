import { scheduleJobs, windowState, type Job, type JobKind, type JobRun, type JobSettings } from './jobs'

/**
 * An overnight batch: several targets' stacks picked in one go and queued together for the run
 * window, then reported on in the morning (specs/048-overnight-batch). Pure rules; the job runner
 * (./jobs) still decides when each run starts.
 */

/** One stack that could join the batch: a target, or one filter of a mono target. */
export interface BatchRun {
  key: string
  neededBytes: number
}

/** Names a run in a batch: the target, and the filter when its mono lights stack per filter. */
export function batchRunKey(targetId: string, filter?: string | null): string {
  return filter ? `${targetId}|${filter.trim().toLowerCase()}` : targetId
}

const isWaitingOrRunning = (j: Pick<Job, 'state'>) => j.state === 'queued' || j.state === 'running'

// ── Disk space for the whole batch ──────────────────────────────────────

export interface BatchSpace {
  /** What the picked runs write. */
  neededBytes: number
  /** What the stacks and mosaic joins already queued or running write to the same work area. */
  reservedBytes: number
  freeBytes: number | null
  fits: boolean
  /** How much is missing; 0 when it fits, null when the disk does not report its free space. */
  shortBytes: number | null
}

/** Disk the stacks and mosaic joins already in Jobs will take in the work area. A running one is counted whole, to be safe. */
export function reservedWorkBytes(jobs: Pick<Job, 'kind' | 'state' | 'neededBytes'>[]): number {
  return jobs.filter(j => (j.kind === 'stack' || j.kind === 'join') && isWaitingOrRunning(j)).reduce((sum, j) => sum + j.neededBytes, 0)
}

/**
 * Whether every picked run fits together. Siril's stock scripts leave their files in the work
 * folder, so each run's space adds to the last one's instead of being freed.
 */
export function batchSpace(runs: Pick<BatchRun, 'neededBytes'>[], reservedBytes: number, freeBytes: number | null): BatchSpace {
  const neededBytes = runs.reduce((sum, r) => sum + r.neededBytes, 0)
  const shortBytes = freeBytes === null ? null : Math.max(0, neededBytes + reservedBytes - freeBytes)
  return { neededBytes, reservedBytes, freeBytes, fits: shortBytes === 0, shortBytes }
}

/** The runs ticked to begin with: every one that can be queued and is not already stacked, in order, while the disk has room. */
export function runsTickedFirst(runs: (BatchRun & { canQueue: boolean; alreadyStacked: boolean })[], reservedBytes: number, freeBytes: number | null): string[] {
  const ticked: BatchRun[] = []
  for (const run of runs) {
    if (run.canQueue && !run.alreadyStacked && batchSpace([...ticked, run], reservedBytes, freeBytes).fits) ticked.push(run)
  }
  return ticked.map(r => r.key)
}

// ── When each run would start ───────────────────────────────────────────

export interface RunForecast {
  key: string
  startsAt: Date
  finishesAt: Date
  /** 0 for the coming (or open) window, 1 for the one after it, and so on. */
  night: number
}

export interface ForecastInput {
  now: Date
  settings: JobSettings
  /** Every job in the store: those queued or running go ahead of the batch. */
  jobs: Job[]
  runs: BatchRun[]
  history: JobRun[]
}

/** The forecast gives up on runs further off than this many windows. */
const NIGHTS_AHEAD = 60

/**
 * When each picked run would start and finish, found by playing the job runner's own rule
 * (`scheduleJobs`) forward from now with an idle PC, so the forecast can never disagree with how
 * the queue is really worked through. A run it cannot place within 60 windows is left out.
 */
export function forecastBatch(input: ForecastInput): RunForecast[] {
  const { now, settings, history } = input
  let jobs = input.jobs.filter(isWaitingOrRunning)
  const waiting = input.runs.map((run, i) => plannedJob(run, new Date(now.getTime() + i)))
  jobs = [...jobs.filter(j => j.state === 'queued'), ...waiting]
  const keys = new Map(waiting.map((job, i) => [job.id, input.runs[i].key]))
  const freeBytes = Object.fromEntries(jobs.map(j => [j.id, Number.POSITIVE_INFINITY]))

  // A job already running holds the queue until its predicted end.
  const running = input.jobs.find(j => j.state === 'running')
  let at = now
  if (running) {
    const alone = scheduleJobs({ now, settings, jobs: [{ ...running, state: 'queued' }], history, load: QUIET, freeBytes: {} }).queue[0]
    const end = (running.startedAt ?? now).getTime() + alone.estimate.seconds * 1000
    at = new Date(Math.max(now.getTime(), end))
  }

  const out: RunForecast[] = []
  let night = 0
  while (jobs.length > 0 && night < NIGHTS_AHEAD) {
    const schedule = scheduleJobs({ now: at, settings, jobs, history, load: QUIET, freeBytes })
    const entry = schedule.queue.find(q => q.jobId === schedule.start)
    if (entry) {
      const finishesAt = new Date(at.getTime() + entry.estimate.seconds * 1000)
      const key = keys.get(entry.jobId)
      if (key !== undefined) out.push({ key, startsAt: at, finishesAt, night })
      jobs = jobs.filter(j => j.id !== entry.jobId)
      at = finishesAt
      continue
    }
    // Nothing fits what is left of this window, or it is closed: on to the next opening. Waiting
    // for the coming window is still tonight; only leaving one behind is another night.
    const { window } = schedule
    if (window.open && window.closesAt) {
      at = windowState(new Date(window.closesAt.getTime() + 60_000), settings).opensAt
    } else at = window.opensAt
    night = nightsBetween(now, at, settings)
  }
  return out
}

/** An idle PC that would start anything. */
const QUIET = { userIdleSeconds: null, cpuPercent: null }

/** How many window openings lie between the coming (or open) window and `at`. */
function nightsBetween(now: Date, at: Date, settings: JobSettings): number {
  const first = windowState(now, settings)
  // Counted in calendar days, so a clock change never shifts it; an open window opened on or before today.
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
  const opened = first.open && now.getHours() * 60 + now.getMinutes() < settings.windowStart ? day(now) - 86_400_000 : day(first.opensAt)
  return Math.max(0, Math.round((day(at) - opened) / 86_400_000))
}

function plannedJob(run: BatchRun, queuedAt: Date): Job {
  return {
    id: `planned:${run.key}`,
    kind: 'stack' satisfies JobKind,
    targetId: run.key,
    title: run.key,
    timing: 'window',
    state: 'queued',
    command: { program: '', args: [], cwd: '' },
    prepare: null,
    spaceDir: '',
    neededBytes: run.neededBytes,
    queuedAt,
    startedAt: null,
    finishedAt: null,
    exitCode: null,
    note: null,
    attempts: 0,
    progress: null
  }
}

/** How long before the window opens the PC is kept awake for a waiting batch. */
export const AWAKE_BEFORE_MS = 12 * 3_600_000

/**
 * Whether the PC should stay awake for a batch waiting for the run window: jobs start from the
 * app's own timer, which a sleeping PC stops. Only the night before counts, so a batch that waits
 * for days does not keep the PC awake all day.
 */
export function awakeForBatch(jobs: Pick<Job, 'state' | 'timing' | 'batch'>[], now: Date, settings: JobSettings): boolean {
  if (!jobs.some(j => j.batch && j.state === 'queued' && j.timing === 'window')) return false
  const window = windowState(now, settings)
  return window.open || window.opensAt.getTime() - now.getTime() <= AWAKE_BEFORE_MS
}

// ── What is already stacked ─────────────────────────────────────────────

/** The newest stack astrorepo's own runs published for a target (or one of its filters); null when none did. */
export function lastPublishedStack(jobs: Job[], targetId: string, filter: string | null): Job | null {
  const key = batchRunKey(targetId, filter)
  return jobs
    .filter(j => j.kind === 'stack' && batchRunKey(j.targetId, j.prepare?.filter) === key && runOutcome(j) === 'succeeded' && j.finishedAt)
    .reduce<Job | null>((last, j) => (last?.finishedAt && j.finishedAt && last.finishedAt >= j.finishedAt ? last : j), null)
}

// ── The morning's report ────────────────────────────────────────────────

/** How a run in the batch came out. `no-result`: Siril ended well but left no stack, which is not a success. */
export type RunOutcome = 'waiting' | 'running' | 'succeeded' | 'no-result' | 'failed' | 'cancelled'

export function runOutcome(job: Pick<Job, 'state' | 'kind' | 'progress'>): RunOutcome {
  if (job.state === 'queued') return 'waiting'
  if (job.state !== 'succeeded') return job.state
  // The runner records an empty list when Siril left no stack, whether it ran step by step or whole.
  return job.kind === 'stack' && job.progress?.published?.length === 0 ? 'no-result' : 'succeeded'
}

export interface BatchReport {
  batch: string
  queuedAt: Date
  runs: { job: Job; outcome: RunOutcome }[]
  counts: Record<RunOutcome, number>
  /** When its last run ended; null until one has. */
  lastFinishedAt: Date | null
  /** Every run has ended. */
  done: boolean
}

/**
 * The batch to report on: the newest one with a run that started, else the newest queued. So a
 * batch planned for tonight does not hide last night's results until it starts.
 */
export function latestBatch(jobs: Job[]): BatchReport | null {
  const batches = new Map<string, Job[]>()
  for (const job of jobs) if (job.batch) batches.set(job.batch, [...(batches.get(job.batch) ?? []), job])
  const newestFirst = [...batches.entries()].sort((a, b) => firstQueued(b[1]) - firstQueued(a[1]))
  const chosen = newestFirst.find(([, js]) => js.some(j => j.startedAt)) ?? newestFirst[0]
  if (!chosen) return null
  const [batch, members] = chosen
  const runs = [...members].sort((a, b) => a.queuedAt.getTime() - b.queuedAt.getTime()).map(job => ({ job, outcome: runOutcome(job) }))
  const counts: Record<RunOutcome, number> = { waiting: 0, running: 0, succeeded: 0, 'no-result': 0, failed: 0, cancelled: 0 }
  for (const r of runs) counts[r.outcome]++
  const ends = members.flatMap(j => (j.finishedAt ? [j.finishedAt.getTime()] : []))
  return {
    batch,
    queuedAt: new Date(firstQueued(members)),
    runs,
    counts,
    lastFinishedAt: ends.length > 0 ? new Date(Math.max(...ends)) : null,
    done: counts.waiting + counts.running === 0
  }
}

const firstQueued = (jobs: Job[]) => Math.min(...jobs.map(j => j.queuedAt.getTime()))

/** How long Home shows a finished batch; Jobs keeps showing it. */
export const HOME_REPORT_DAYS = 3

/** Home shows a batch once a run has started, until three days after the whole batch is done. */
export function reportOnHome(report: BatchReport, now: Date): boolean {
  if (!report.runs.some(r => r.job.startedAt)) return false
  if (!report.done || report.lastFinishedAt === null) return true
  return now.getTime() - report.lastFinishedAt.getTime() <= HOME_REPORT_DAYS * 86_400_000
}
