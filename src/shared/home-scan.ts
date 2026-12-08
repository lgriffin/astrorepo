import type { HomeScanPhaseProgress, HomeScanProgress, ScanFileCounts } from './types'
import { timeLeftText } from './scan-time'

/**
 * The words the Library page shows while a home scan runs (ING-016): every step names a number
 * that grows, so a long scan never reads as a hang.
 */

const n = (value: number): string => value.toLocaleString()

/** How long the scan has run, as "42 s", "3 min 05 s" or "1 h 02 min". */
export function elapsedText(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) return `${h} h ${String(m).padStart(2, '0')} min`
  if (m > 0) return `${m} min ${String(s).padStart(2, '0')} s`
  return `${s} s`
}

/** While a phase looks for target folders. */
export function discoveryText(phase: Pick<HomeScanPhaseProgress, 'foldersSearched' | 'filesCounted' | 'currentFolder'>): string {
  if (phase.foldersSearched === 0) return 'Looking for target folders…'
  const counted = `Looked in ${n(phase.foldersSearched)} folder${phase.foldersSearched === 1 ? '' : 's'}, counted ${n(phase.filesCounted)} file${phase.filesCounted === 1 ? '' : 's'}`
  return phase.currentFolder ? `${counted} · now in ${phase.currentFolder}` : counted
}

/** Too little to go on before this many items or this long: an early guess swings wildly. */
const ESTIMATE_AFTER_ITEMS = 5
const ESTIMATE_AFTER_MS = 10_000

/**
 * About how many seconds a step has left, at the rate it has kept since it began, or null while it
 * is too early to say or once it is done.
 */
export function stepSecondsLeft(done: number, of: number, startedAt: number, now: number): number | null {
  const spent = now - startedAt
  if (done < ESTIMATE_AFTER_ITEMS || spent < ESTIMATE_AFTER_MS || done >= of) return null
  return spent / done * (of - done) / 1000
}

/**
 * While a phase indexes its FITS files. Reading uses the scan's own estimate (NFR-023's reader
 * pace); checking is estimated here from the step's start, once `now` is given.
 */
export function fileCountsText(files: ScanFileCounts | null, now?: number): string {
  if (!files) return 'Starting to index FITS files…'
  const left = (seconds: number | null): string => {
    const text = timeLeftText(seconds)
    return text ? ` · ${text}` : ''
  }
  const stepLeft = (done: number, of: number): number | null => (now === undefined ? null : stepSecondsLeft(done, of, files.stepStartedAt, now))
  switch (files.step) {
    case 'finding':
      return `Finding FITS files: ${n(files.filesFound)} so far`
    case 'checking':
      return `Checking for changes: ${n(files.filesChecked)} of ${n(files.filesFound)} files${left(stepLeft(files.filesChecked, files.filesFound))}`
    case 'linking':
      return `Linking ${n(files.filesFound)} files to targets…`
    case 'reading': {
      // Already indexed files are named as skipped, so their count never reads as work still to do.
      const parts = [`Reading new or changed files: ${n(files.filesRead)} of ${n(files.filesToRead)}`]
      if (files.filesUnchanged > 0) parts.push(`${n(files.filesUnchanged)} already indexed, not read again`)
      if (files.quarantined > 0) parts.push(`${n(files.quarantined)} unreadable`)
      return parts.join(' · ') + left(files.secondsLeft)
    }
  }
}

/** The line under the phases once all four are done and targets are being saved. */
export function finishingText(progress: Pick<HomeScanProgress, 'finishing'>): string | null {
  const f = progress.finishing
  if (!f) return null
  return `Saving targets: ${n(f.done)} of ${n(f.of)}`
}
