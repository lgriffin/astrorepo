/**
 * How a long scan shares the PC. The scan works in short slices and rests between them, so the
 * app stays responsive and the disk and CPU are left free for everything else. Time is not the
 * constraint on a big library; staying out of the way is.
 */
export interface ScanPacing {
  /** The longest stretch of work before the scan stops to let the app and the PC breathe. */
  sliceMs: number
  /** The share of wall time the scan may work, between 0 (exclusive) and 1. */
  dutyCycle: number
  /**
   * The longest rest (NFR-022). Busy time is measured on the clock, so it includes waiting for a
   * slow disk to open a folder; that wait never held the app up, and resting 1.5 times as long
   * again only made a cold library look hung. Absent means no cap.
   */
  maxRestMs?: number
}

/**
 * Works at most two fifths of the time, a slice at a time, and never rests longer than a quarter
 * of a second however long the disk kept it waiting.
 */
export const GENTLE_SCAN: ScanPacing = { sliceMs: 25, dutyCycle: 0.4, maxRestMs: 250 }

/**
 * How long to rest after `busyMs` of uninterrupted work: nothing until a slice is used up, then
 * long enough that the work takes `dutyCycle` of the time, but no longer than `maxRestMs`.
 */
export function restAfter(busyMs: number, pacing: ScanPacing): number {
  if (busyMs < pacing.sliceMs) return 0
  const duty = Math.min(1, Math.max(0.01, pacing.dutyCycle))
  const rest = Math.ceil(busyMs * (1 - duty) / duty)
  return pacing.maxRestMs === undefined ? rest : Math.min(rest, Math.max(0, pacing.maxRestMs))
}
