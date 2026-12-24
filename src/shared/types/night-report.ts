/** Where a night went (specs/049-night-report). */

export interface NightBucketView {
  bucket: 'usable' | 'cloud' | 'bright-sky' | 'trailed' | 'soft' | 'left-out' | 'not-measured'
  label: string
  /** What the grade rests on and what it likely means, kept apart ("likely"). */
  meaning: string
  frames: number
  time: string
  /** Share of the captured time, 0 to 100; by frames when no frame gives an exposure. */
  percent: number
}

export interface NightReportView {
  night: string
  label: string
  /** "3 h 10 min usable of 4 h 5 min captured." */
  headline: string
  /** "Most of the rest went to cloud or haze: 40 min." Null when nothing was lost. */
  detail: string | null
  /** Shutter open on the first frame and closed on the last, ISO; null without capture times. */
  start: string | null
  end: string | null
  frames: number
  /** Lights not tried yet, so Measure has something to do. */
  toMeasure: number
  /** Lights that were tried and could not be read. */
  unreadable: number
  buckets: NightBucketView[]
  targets: { targetId: string | null; name: string; filter: string | null; frames: number; captured: string; usable: string }[]
  gaps: { from: string; to: string; time: string; reason: string; camera: string | null }[]
  /** Frames whose header gives no exposure, so they add no time. */
  note: string | null
}

export interface NightReportsView {
  nights: { night: string; label: string }[]
  report: NightReportView | null
  /** Whether the report's night is recent enough to show on Home. */
  recent: boolean
}
