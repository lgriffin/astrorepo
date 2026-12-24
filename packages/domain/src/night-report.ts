import type { FrameCause, FrameGrade, FrameMeasurement, GradableLight, GradeLimits } from './frame-grading'
import { gradeFrames } from './frame-grading'

/**
 * Where a night went (specs/049-night-report): each light's exposure put under usable or what
 * spoiled it, and the stretches with no frames at all. The idea is telescopeyoke's companion
 * (https://github.com/Ryan-Clinton/telescopeyoke, MIT); the grades are astrorepo's own (spec 019),
 * so the report never disagrees with what a stack leaves out.
 */

export interface NightLight extends GradableLight {
  targetId: string | null
  /** The target's name, or the header's object for a light not matched to a target. */
  targetName: string
}

/** Where a light's time is counted. `left-out` is the user's own choice, with no limit failed. */
export type NightBucket = 'usable' | FrameCause | 'left-out' | 'not-measured'

export const NIGHT_BUCKETS: readonly NightBucket[] = ['usable', 'cloud', 'bright-sky', 'trailed', 'soft', 'left-out', 'not-measured']

export interface BucketTotal {
  bucket: NightBucket
  frames: number
  seconds: number
}

export interface NightTargetRow {
  targetId: string | null
  name: string
  filter: string | null
  frames: number
  capturedSec: number
  usableSec: number
}

export type GapReason = 'target' | 'filter' | 'settings' | 'cloud' | 'unexplained'

/** A stretch with no light saved, beyond the usual time between frames. */
export interface NightGap {
  camera: string | null
  from: Date
  to: Date
  /** The time lost: the stretch less the usual time between frames. */
  seconds: number
  reason: GapReason
  /** For a change of target or filter, what it changed from and to. */
  before: string | null
  after: string | null
}

export interface NightReport {
  night: string
  frames: number
  capturedSec: number
  /** Lights whose header gives no exposure: counted as frames, with no time. */
  withoutExposure: number
  /** Lights that were tried and could not be measured; they count as not measured. */
  unreadable: number
  start: Date | null
  end: Date | null
  /** The buckets that hold frames, in NIGHT_BUCKETS order. */
  buckets: BucketTotal[]
  targets: NightTargetRow[]
  gaps: NightGap[]
}

/** A stretch this much longer than the usual time between frames is a gap worth naming. */
export const GAP_MIN_SEC = 5 * 60

/** The likeliest cause when several limits failed: cloud also softens stars and lifts the sky. */
const CAUSE_ORDER: readonly FrameCause[] = ['cloud', 'bright-sky', 'trailed', 'soft']

export function bucketOf(grade: Pick<FrameGrade, 'verdict' | 'causes' | 'measurement'>): NightBucket {
  // A light kept by hand but never measured is not known to be usable (NRP-005).
  if (grade.verdict !== 'reject' && !grade.measurement) return 'not-measured'
  if (grade.verdict === 'keep') return 'usable'
  return CAUSE_ORDER.find(c => grade.causes.includes(c)) ?? 'left-out'
}

const baseName = (path: string) => path.split(/[\\/]/).pop() ?? path

/** Whether both lights were measured and came out different, so they cannot be the same picture. */
function measuredApart(a: FrameMeasurement | null, b: FrameMeasurement | null): boolean {
  return a !== null && b !== null && (a.starCount !== b.starCount || a.background !== b.background || a.noise !== b.noise)
}

/**
 * One of each capture: a copy of a frame in a second folder is the same moment, camera and file
 * name. Two scopes of one model can match on all three, so lights that measure differently are both
 * kept.
 */
export function withoutCopies(lights: NightLight[]): NightLight[] {
  const seen = new Map<string, NightLight[]>()
  return lights.filter(l => {
    if (!l.capturedAt) return true
    const key = [l.capturedAt.getTime(), l.camera ?? '', baseName(l.path).toLowerCase()].join('\u0000')
    if (seen.get(key)?.some(other => !measuredApart(other.measurement, l.measurement))) return false
    push(seen, key, l)
    return true
  })
}

interface Timed {
  light: NightLight
  bucket: NightBucket
  start: number
  end: number
}

/**
 * The usual time between frames: the lower quartile, so a run full of pauses does not make pausing
 * usual. A stretch long enough to be a gap is never usual, however often it happens.
 */
function usualBetween(between: number[]): number {
  const quartile = [...between].sort((a, b) => a - b)[Math.floor((between.length - 1) / 4)]
  return quartile < GAP_MIN_SEC * 1000 ? quartile : 0
}

function reasonFor(a: Timed, b: Timed): Pick<NightGap, 'reason' | 'before' | 'after'> {
  const plain = (reason: GapReason) => ({ reason, before: null, after: null })
  if (targetKey(a.light) !== targetKey(b.light)) return { reason: 'target', before: a.light.targetName, after: b.light.targetName }
  if (a.light.filter !== b.light.filter) return { reason: 'filter', before: a.light.filter, after: b.light.filter }
  if ((a.light.exposureSec ?? null) !== (b.light.exposureSec ?? null)) return plain('settings')
  // Smart scopes throw away frames they cannot align, so cloud leaves a gap as well as dim frames.
  if (a.bucket === 'cloud' || b.bucket === 'cloud') return plain('cloud')
  return plain('unexplained')
}

/** The gaps in one camera's run of frames. */
function gapsOf(camera: string | null, frames: Timed[]): NightGap[] {
  const run = [...frames].sort((a, b) => a.start - b.start)
  if (run.length < 2) return []
  const between = run.slice(1).map((f, i) => Math.max(0, f.start - run[i].end))
  const usual = usualBetween(between)
  return between.flatMap((ms, i) => {
    const seconds = (ms - usual) / 1000
    if (seconds < GAP_MIN_SEC) return []
    return [{ camera, from: new Date(run[i].end), to: new Date(run[i + 1].start), seconds, ...reasonFor(run[i], run[i + 1]) }]
  })
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key)
  if (list) list.push(value)
  else map.set(key, [value])
}

const targetKey = (l: NightLight) => l.targetId ?? `name:${l.targetName}`

/**
 * The report for one night's lights. Each target is graded on its own, as its page does; gaps are
 * looked for camera by camera, since two scopes can run at once.
 */
export function buildNightReport(night: string, all: NightLight[], limits: GradeLimits): NightReport {
  const lights = withoutCopies(all)
  const byTarget = new Map<string, NightLight[]>()
  for (const l of lights) push(byTarget, targetKey(l), l)

  let unreadable = 0
  const totals = new Map<NightBucket, BucketTotal>(NIGHT_BUCKETS.map(bucket => [bucket, { bucket, frames: 0, seconds: 0 }]))
  const rows = new Map<string, NightTargetRow>()
  const cameras = new Map<string | null, Timed[]>()
  for (const mine of byTarget.values()) {
    const { grades } = gradeFrames(mine, limits)
    mine.forEach((light, i) => {
      const bucket = bucketOf(grades[i])
      const seconds = light.exposureSec ?? 0
      if (bucket === 'not-measured' && light.measureError) unreadable++
      const total = totals.get(bucket)
      if (total) {
        total.frames++
        total.seconds += seconds
      }
      const rowKey = `${targetKey(light)}\u0000${light.filter ?? ''}`
      const row = rows.get(rowKey) ?? { targetId: light.targetId, name: light.targetName, filter: light.filter, frames: 0, capturedSec: 0, usableSec: 0 }
      row.frames++
      row.capturedSec += seconds
      if (bucket === 'usable') row.usableSec += seconds
      rows.set(rowKey, row)
      if (light.capturedAt) {
        const camera = light.camera ?? null
        const start = light.capturedAt.getTime()
        push(cameras, camera, { light, bucket, start, end: start + seconds * 1000 })
      }
    })
  }

  const timed = [...cameras.values()].flat()
  return {
    night,
    frames: lights.length,
    capturedSec: lights.reduce((s, l) => s + (l.exposureSec ?? 0), 0),
    withoutExposure: lights.filter(l => !l.exposureSec).length,
    unreadable,
    start: timed.length > 0 ? new Date(timed.reduce((t, f) => Math.min(t, f.start), Infinity)) : null,
    end: timed.length > 0 ? new Date(timed.reduce((t, f) => Math.max(t, f.end), -Infinity)) : null,
    buckets: [...totals.values()].filter(t => t.frames > 0),
    targets: [...rows.values()].sort((a, b) => b.capturedSec - a.capturedSec || a.name.localeCompare(b.name) || (a.filter ?? '').localeCompare(b.filter ?? '')),
    gaps: [...cameras].flatMap(([camera, frames]) => gapsOf(camera, frames)).sort((a, b) => a.from.getTime() - b.from.getTime())
  }
}
