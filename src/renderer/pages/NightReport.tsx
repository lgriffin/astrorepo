import React from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { nightReportLink, reportNightFrom, settingsLink, targetLink } from '@shared/navigation'
import { PageContainer } from '../components/common/PageContainer'
import { Card, EmptyState, LinkButton } from '../components/common/Card'
import { MeasureNight, NightTime } from '../components/night/NightTime'
import { useNightReport } from '../components/night/useNightReport'
import { Field, Loading, Select, Table, Td, Th } from '../components/ui'

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/**
 * The night report (specs/049-night-report): how much of a night is usable, what the rest went to,
 * target by target, and the stretches with no frames. It judges each light as frame grading does.
 */
export function NightReport(): React.ReactElement {
  const navigate = useNavigate()
  const wanted = reportNightFrom(useLocation().search)
  const { view, failed, measuring, reload, measure, stop } = useNightReport(wanted)

  if (failed) {
    return (
      <PageContainer>
        <Card title="Night report"><EmptyState action={<LinkButton onClick={reload}>Try again</LinkButton>}>Could not read that night.</EmptyState></Card>
      </PageContainer>
    )
  }
  if (!view) return <PageContainer><Loading label="Reading the night" /></PageContainer>
  if (view.nights.length === 0) {
    return (
      <PageContainer>
        <Card title="Night report">
          <EmptyState action={<LinkButton onClick={() => navigate('/library')}>Scan your library</LinkButton>}>No lights with a capture time are indexed yet. Each night you image gets a report here.</EmptyState>
        </Card>
      </PageContainer>
    )
  }

  const { report } = view
  const shown = report?.night ?? wanted ?? ''
  return (
    <PageContainer>
      <div className="space-y-4">
        <Field label="Night" className="max-w-xs">
          {f => (
            <Select id={f.id} value={shown} onChange={e => navigate(nightReportLink(e.target.value))}>
              {!view.nights.some(n => n.night === shown) && <option value={shown}>{shown}</option>}
              {view.nights.map(n => <option key={n.night} value={n.night}>{n.label}</option>)}
            </Select>
          )}
        </Field>

        {!report ? (
          <Card title="Night report"><EmptyState>No lights were taken that night. Pick another.</EmptyState></Card>
        ) : (
          <>
            <Card title={`Where the night of ${report.label} went`}>
              <div className="space-y-4">
                <div>
                  <p className="text-lg text-astro-text">{report.headline}</p>
                  {report.detail && <p className="text-sm text-astro-text">{report.detail}</p>}
                  {report.start && report.end && <p className="text-xs text-astro-muted">First light at {time(report.start)}, last one finished at {time(report.end)}.</p>}
                </div>
                <NightTime buckets={report.buckets} explain />
                <MeasureNight report={report} measuring={measuring} onMeasure={retry => void measure(retry)} onStop={stop} />
                {report.note && <p className="text-xs text-astro-muted">{report.note}</p>}
                <p className="text-xs text-astro-muted">
                  What is likely is a guess from the frames, not a proof. The limits are in{' '}
                  <Link to={settingsLink('grading')} className="text-astro-accent hover:underline">Settings, Frame grading</Link>.
                </p>
              </div>
            </Card>

            <Card title="Target by target">
              <Table>
                <thead><tr><Th>Target</Th><Th>Filter</Th><Th align="right">Lights</Th><Th align="right">Captured</Th><Th align="right">Usable</Th></tr></thead>
                <tbody>
                  {report.targets.map(t => (
                    <tr key={`${t.targetId ?? t.name}|${t.filter ?? ''}`}>
                      <Td>{t.targetId ? <Link to={targetLink(t.targetId, 'process')} className="text-astro-accent hover:underline">{t.name}</Link> : t.name}</Td>
                      <Td>{t.filter ?? '–'}</Td>
                      <Td align="right">{t.frames}</Td>
                      <Td align="right">{t.captured}</Td>
                      <Td align="right">{t.usable}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Card>

            <Card title="Gaps with no frames">
              {report.gaps.length === 0 ? (
                <EmptyState>No stretch without a frame lasted five minutes more than usual.</EmptyState>
              ) : (
                <ul className="divide-y divide-astro-border -my-3">
                  {report.gaps.map(g => (
                    <li key={`${g.camera ?? ''}|${g.from}`} className="py-3 text-sm">
                      <p className="text-astro-text">{time(g.from)} to {time(g.to)} · {g.time}{g.camera && ` · ${g.camera}`}</p>
                      <p className="text-xs text-astro-muted">{g.reason}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </>
        )}
      </div>
    </PageContainer>
  )
}
