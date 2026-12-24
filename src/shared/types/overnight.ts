/** The overnight batch as the Jobs page and Home show it (specs/048-overnight-batch). */

/** One target (or one filter of a mono target) the batch could stack. */
export interface OvernightCandidateView {
  key: string
  targetId: string
  filter: string | null
  title: string
  /** What is waiting, the script and what the run needs. */
  detail: string
  script: string | null
  neededBytes: number
  /** Why it cannot be ticked; null when it can. */
  blocked: string | null
  /** Already stacked by astrorepo with no newer light, so left unticked; null otherwise. */
  stacked: string | null
}

export interface OvernightForecastView {
  /** The ticked runs fit on the disk together. */
  fits: boolean
  space: string
  /** How many start in the next run window, and what waits for later nights. */
  summary: string | null
  /** Not every ticked run starts in the next window, so a wider one would help. */
  spills: boolean
  /** By candidate key: "Starts about 02:00 tomorrow, takes about 40 min". */
  starts: Record<string, string>
}

export interface OvernightPlanView {
  candidates: OvernightCandidateView[]
  ticked: string[]
  forecast: OvernightForecastView
  /** What has to be true for the runs to start tonight. */
  reminder: string
}

export interface OvernightQueueResult {
  queued: number
  /** Runs that were not queued, each with its reason. */
  refused: { title: string; reason: string }[]
}

export type OvernightOutcome = 'waiting' | 'running' | 'succeeded' | 'no-result' | 'failed' | 'cancelled'

export interface OvernightRunView {
  jobId: string
  targetId: string
  title: string
  outcome: OvernightOutcome
  outcomeLabel: string
  /** When it ran and for how long, or why it has not. */
  when: string
  /** Why it failed, was cancelled or was queued again. */
  note: string | null
  /** The stacks it published. */
  outputs: string[]
}

export interface OvernightReportView {
  /** "3 of 4 stacks succeeded, 1 failed". */
  headline: string
  queuedAt: string
  /** Any run failed or left no stack. */
  problems: boolean
  runs: OvernightRunView[]
  /** Home shows it from its first start until three days after its last run. */
  onHome: boolean
}
