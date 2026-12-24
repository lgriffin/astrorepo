import React, { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { OvernightOutcome, OvernightReportView } from '@shared/types'
import { targetLink } from '@shared/navigation'
import { invoke } from '../../hooks/useIPC'
import { Badge, Button, type BadgeTone } from '../ui'
import { Card } from '../common/Card'
import { JobLog } from './JobLog'

const REFRESH_MS = 10_000

const TONE: Record<OvernightOutcome, BadgeTone> = {
  waiting: 'neutral',
  running: 'accent',
  succeeded: 'success',
  'no-result': 'warning',
  failed: 'danger',
  cancelled: 'neutral'
}

/**
 * How the last overnight batch went (specs/048-overnight-batch): each stack's success or failure,
 * why, what it published and its log. Home shows it only while it is fresh; Jobs keeps it. A new
 * `refresh` reads it again at once.
 */
export function OvernightReport({ home = false, refresh = 0 }: { home?: boolean; refresh?: number }): React.ReactElement | null {
  const [report, setReport] = useState<OvernightReportView | null>(null)
  const [logFor, setLogFor] = useState<string | null>(null)

  // A refresh that fails keeps the report already shown.
  const load = useCallback(() => {
    invoke<OvernightReportView | null>('overnight:report').then(setReport).catch(() => undefined)
  }, [])
  useEffect(() => {
    load()
    const timer = setInterval(load, REFRESH_MS)
    return () => clearInterval(timer)
  }, [load, refresh])

  if (!report || (home && !report.onHome)) return null
  return (
    <Card title="Last overnight run" action={home ? <Link to="/jobs" className="text-xs text-astro-accent hover:underline">Open Jobs</Link> : undefined}>
      <p className={`text-sm ${report.problems ? 'text-astro-warning' : 'text-astro-text'}`}>{report.headline}</p>
      <p className="text-xs text-astro-muted mt-0.5">Queued {new Date(report.queuedAt).toLocaleString()}</p>
      <ul className="mt-2 divide-y divide-astro-border">
        {report.runs.map(run => (
          <li key={run.jobId} className="py-2">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <Link to={targetLink(run.targetId, 'process')} className="text-sm text-astro-text hover:text-astro-accent hover:underline">{run.title}</Link>
                <Badge tone={TONE[run.outcome]} className="ml-2">{run.outcomeLabel}</Badge>
                <p className="text-xs text-astro-muted mt-0.5">{run.when}</p>
                {run.note && <p className={`text-xs mt-0.5 ${run.outcome === 'failed' ? 'text-astro-danger' : 'text-astro-warning'}`}>{run.note}</p>}
                {run.outputs.map(path => <p key={path} className="text-xs text-astro-muted mt-0.5 break-all">Stack: {path}</p>)}
              </div>
              {run.outcome !== 'waiting' && (
                <Button size="sm" aria-expanded={logFor === run.jobId} aria-label={`${logFor === run.jobId ? 'Hide' : 'Show'} the log of ${run.title}`} onClick={() => setLogFor(logFor === run.jobId ? null : run.jobId)}>
                  {logFor === run.jobId ? 'Hide log' : 'Show log'}
                </Button>
              )}
            </div>
            {logFor === run.jobId && <JobLog jobId={run.jobId} live={run.outcome === 'running'} />}
          </li>
        ))}
      </ul>
    </Card>
  )
}
