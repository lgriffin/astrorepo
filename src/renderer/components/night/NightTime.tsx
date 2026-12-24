import React from 'react'
import type { NightBucketView, NightReportView } from '@shared/types'
import { Button } from '../ui'

const BAR: Record<NightBucketView['bucket'], string> = {
  usable: 'bg-astro-success',
  cloud: 'bg-astro-muted',
  'bright-sky': 'bg-astro-muted',
  trailed: 'bg-astro-muted',
  soft: 'bg-astro-muted',
  'left-out': 'bg-astro-muted',
  'not-measured': 'bg-astro-border'
}

/** Where the captured time went: one labelled bar for each kind, its length the share of the night. */
export function NightTime({ buckets, explain = false }: { buckets: NightBucketView[]; explain?: boolean }): React.ReactElement {
  return (
    <ul className="space-y-2">
      {buckets.map(b => (
        <li key={b.bucket}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="text-astro-text">{b.label}</span>
            <span className="text-astro-muted tabular-nums">{b.time} · {b.frames} {b.frames === 1 ? 'light' : 'lights'} · {b.percent}%</span>
          </div>
          <div className="mt-1 h-2 rounded bg-astro-bg" aria-hidden="true">
            <div className={`h-2 rounded ${BAR[b.bucket]}`} style={{ width: `${b.percent}%` }} />
          </div>
          {explain && <p className="mt-1 text-xs text-astro-muted">{b.meaning}</p>}
        </li>
      ))}
    </ul>
  )
}

/** Measures the night's lights, with how far it has got and a way to stop. */
export function MeasureNight({ report, measuring, onMeasure, onStop }: {
  report: NightReportView
  measuring: { done: number; left: number } | null
  onMeasure: (retry?: boolean) => void
  onStop: () => void
}): React.ReactElement | null {
  if (measuring) {
    return (
      <div className="flex items-center gap-3">
        <p role="status" className="text-xs text-astro-muted">Measured {measuring.done}, {measuring.left} to go</p>
        <Button size="sm" onClick={onStop}>Stop</Button>
      </div>
    )
  }
  if (report.toMeasure === 0 && report.unreadable === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-3">
      {report.toMeasure > 0 && (
        <Button size="sm" variant="primary" onClick={() => onMeasure()}>Measure {report.toMeasure} {report.toMeasure === 1 ? 'light' : 'lights'}</Button>
      )}
      {report.unreadable > 0 && (
        <Button size="sm" onClick={() => onMeasure(true)}>Try the {report.unreadable} unreadable again</Button>
      )}
    </div>
  )
}
