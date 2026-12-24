import type { NightReportResult } from '@astro/application'
import { observingNightOf, type NightBucket, type NightGap, type NightReport } from '@astro/domain'
import type { NightReportView, NightReportsView } from '@shared/types'
import { nightLabel } from './grades-presenter'
import { formatDuration } from './job-presenter'
import { plural } from './stacking-suggestion-presenter'

/** How many nights ago the latest night may be and still show on Home. */
export const RECENT_NIGHTS = 3
const DAY_MS = 86_400_000

const BUCKET_WORDS: Record<NightBucket, { label: string; meaning: string }> = {
  usable: { label: 'Usable', meaning: 'Kept for stacking.' },
  cloud: { label: 'Cloud or haze', meaning: "Far fewer stars than the night's best frames: likely cloud, haze or dew." },
  'bright-sky': { label: 'Bright sky', meaning: "The stars are there but the sky is much brighter than in the night's best frames: likely the Moon, dawn or a light." },
  trailed: { label: 'Trailed', meaning: 'Stars drawn out: likely wind, a bump or tracking.' },
  soft: { label: 'Soft', meaning: "Stars much wider than in the night's best frames: likely focus, seeing or dew." },
  'left-out': { label: 'Left out by you', meaning: 'Rejected by hand, with no limit failed.' },
  'not-measured': { label: 'Not measured', meaning: 'Not judged yet, and kept in the stack until it is.' }
}

/** What the time was lost to, as it reads in a sentence. */
const LOST_TO: Partial<Record<NightBucket, string>> = {
  cloud: 'cloud or haze', 'bright-sky': 'a bright sky', trailed: 'trailed stars', soft: 'soft stars', 'left-out': 'frames you left out'
}

function gapReason(gap: NightGap): string {
  switch (gap.reason) {
    case 'target': return `Changed from ${gap.before} to ${gap.after}.`
    case 'filter': return `Changed filter from ${gap.before ?? 'none'} to ${gap.after ?? 'none'}.`
    case 'settings': return 'The exposure changed.'
    case 'cloud': return 'Likely cloud: the frames beside it were dimmed.'
    case 'unexplained': return 'The files do not say why. The scope may have paused, refocused or thrown frames away.'
  }
}

function toReportView(r: NightReport): NightReportView {
  const seconds = (bucket: NightBucket) => r.buckets.find(b => b.bucket === bucket)?.seconds ?? 0
  const unmeasured = r.buckets.find(b => b.bucket === 'not-measured')?.frames ?? 0
  const timed = r.capturedSec > 0
  const lost = r.buckets.filter(b => b.bucket !== 'usable' && b.bucket !== 'not-measured').sort((a, b) => b.seconds - a.seconds || b.frames - a.frames)
  const usableFrames = r.buckets.find(b => b.bucket === 'usable')?.frames ?? 0
  const judged = r.frames - unmeasured
  const headline = judged === 0
    ? `${plural(r.frames, 'light')}${timed ? `, ${formatDuration(r.capturedSec)} captured` : ''}. Measure them to see how much is usable.`
    : timed
      ? `${seconds('usable') > 0 ? formatDuration(seconds('usable')) : 'Nothing'} usable of ${formatDuration(r.capturedSec)} captured.`
      : `${usableFrames} of ${plural(r.frames, 'light')} usable.`
  const worst = lost[0]
  const detail = worst
    ? `${lost.length === 1 ? 'The time lost' : 'Most of the time lost'} went to ${LOST_TO[worst.bucket]}: ${timed ? formatDuration(worst.seconds) : plural(worst.frames, 'frame')}.`
    : null
  return {
    night: r.night,
    label: nightLabel(r.night),
    headline,
    detail,
    start: r.start?.toISOString() ?? null,
    end: r.end?.toISOString() ?? null,
    frames: r.frames,
    toMeasure: Math.max(0, unmeasured - r.unreadable),
    unreadable: r.unreadable,
    buckets: r.buckets.map(b => ({
      bucket: b.bucket,
      ...BUCKET_WORDS[b.bucket],
      frames: b.frames,
      time: timed ? formatDuration(b.seconds) : '–',
      percent: Math.round((timed ? b.seconds / r.capturedSec : b.frames / r.frames) * 100)
    })),
    targets: r.targets.map(t => ({
      targetId: t.targetId,
      name: t.name,
      filter: t.filter,
      frames: t.frames,
      captured: t.capturedSec > 0 ? formatDuration(t.capturedSec) : '–',
      usable: t.usableSec > 0 ? formatDuration(t.usableSec) : 'none'
    })),
    gaps: r.gaps.map(g => ({ from: g.from.toISOString(), to: g.to.toISOString(), time: formatDuration(g.seconds), reason: gapReason(g), camera: g.camera })),
    note: r.withoutExposure > 0 ? `${plural(r.withoutExposure, 'light')} with no exposure in the header ${r.withoutExposure === 1 ? 'adds' : 'add'} no time here.` : null
  }
}

export function toNightReportsView({ nights, report }: NightReportResult, now: Date): NightReportsView {
  const age = report ? (Date.parse(observingNightOf(now)) - Date.parse(report.night)) / DAY_MS : Infinity
  return {
    nights: nights.map(n => ({ night: n.night, label: `${nightLabel(n.night)} · ${plural(n.lights, 'light')}` })),
    report: report ? toReportView(report) : null,
    recent: age >= 0 && age <= RECENT_NIGHTS
  }
}
