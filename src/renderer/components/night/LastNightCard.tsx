import React from 'react'
import { useNavigate } from 'react-router-dom'
import { nightReportLink } from '@shared/navigation'
import { Card, LinkButton } from '../common/Card'
import { MeasureNight, NightTime } from './NightTime'
import { useNightReport } from './useNightReport'

/** Home's morning card (NRP-007): where the latest night went, for a few days after it. */
export function LastNightCard(): React.ReactElement | null {
  const navigate = useNavigate()
  const { view, measuring, measure, stop } = useNightReport(null)
  if (!view?.recent || !view.report) return null
  const { report } = view
  return (
    <Card title={`Where the night of ${report.label} went`} action={<LinkButton onClick={() => navigate(nightReportLink(report.night))}>Open the night report</LinkButton>}>
      <div className="space-y-3">
        <p className="text-sm text-astro-text">{report.headline}{report.detail && ` ${report.detail}`}</p>
        {report.buckets.some(b => b.bucket !== 'not-measured') && <NightTime buckets={report.buckets} />}
        <MeasureNight report={report} measuring={measuring} onMeasure={retry => void measure(retry)} onStop={stop} />
      </div>
    </Card>
  )
}
