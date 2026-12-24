import React, { useState, useEffect, useCallback, useRef } from 'react'
import { PageContainer } from '../components/common/PageContainer'
import { Card, EmptyState, LinkButton } from '../components/common/Card'
import { useNavigate } from 'react-router-dom'
import { settingsLink } from '@shared/navigation'
import { StatCard } from '../components/common/StatCard'
import { invoke } from '../hooks/useIPC'
import { SeasonsTable } from '../components/cockpit/SeasonsTable'
import { MosaicPlanner } from '../components/sky/MosaicPlanner'
import type { AltitudePoint, ForwardPlanView, MoonInfo, TwilightTimes, MonthlyVisibility, UpTonightView } from '@shared/types'
import { findByName, upWindows } from '@shared/up-times'
import { tokenColor } from '../theme'
import { localTime } from '../local-time'
import { Explain, Input, Loading } from '../components/ui'
import { pressable } from '../components/ui/pressable'

const clockOr = (iso: string | null): string => (iso ? localTime(iso) : '—')

/** Rows shown at once; finding a target by name looks through them all. */
const UP_ROWS = 20

function AltitudeChart({ data }: { data: AltitudePoint[] }): React.ReactElement {
  if (data.length < 2) return <p className="text-astro-muted text-sm">No altitude data available</p>

  const w = 700
  const h = 200
  const padL = 40
  const padR = 10
  const padT = 10
  const padB = 30
  const chartW = w - padL - padR
  const chartH = h - padT - padB

  const maxAlt = 90
  const minAlt = Math.min(0, ...data.map(d => d.altitude))
  const range = maxAlt - minAlt

  const points = data.map((d, i) => {
    const x = padL + (i / (data.length - 1)) * chartW
    const y = padT + chartH - ((d.altitude - minAlt) / range) * chartH
    return { x, y, alt: d.altitude, time: d.time }
  })

  const pathD = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ')

  const horizonY = padT + chartH - ((0 - minAlt) / range) * chartH
  // What it must clear at each moment: the skyline at its bearing, or the lowest altitude (SKL-007).
  const limitLine = data.map((d, i) => `${points[i].x},${padT + chartH - ((d.limit - minAlt) / range) * chartH}`).join(' ')

  const gridAlts = [0, 15, 30, 45, 60, 75, 90].filter(a => a >= minAlt)

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-52">
      {gridAlts.map(a => {
        const y = padT + chartH - ((a - minAlt) / range) * chartH
        return (
          <g key={a}>
            <line x1={padL} y1={y} x2={w - padR} y2={y} stroke={tokenColor('border')} strokeWidth={0.5} />
            <text x={padL - 4} y={y + 3} textAnchor="end" className="text-[8px] fill-astro-muted">{a}°</text>
          </g>
        )
      })}

      <rect x={padL} y={horizonY} width={chartW} height={padT + chartH - horizonY} fill={tokenColor('danger')} opacity={0.05} />
      <line x1={padL} y1={horizonY} x2={w - padR} y2={horizonY} stroke={tokenColor('danger')} strokeWidth={1} strokeDasharray="4,4" opacity={0.5} />
      <polyline points={limitLine} fill="none" stroke={tokenColor('success')} strokeWidth={1} strokeDasharray="4,4" opacity={0.7} />

      <polyline points={points.map(p => `${p.x},${p.y}`).join(' ')} fill="none" stroke={tokenColor('accent')} strokeWidth={2} />

      {/* Fill area above horizon */}
      <path
        d={`${pathD} L${points[points.length - 1].x},${horizonY} L${points[0].x},${horizonY} Z`}
        fill={tokenColor('accent')}
        opacity={0.1}
      />

      {/* Time labels - every 2 hours */}
      {points.filter((_, i) => i % 8 === 0).map((p, i) => (
        <text key={i} x={p.x} y={h - 5} textAnchor="middle" className="text-[8px] fill-astro-muted">
          {localTime(p.time)}
        </text>
      ))}
    </svg>
  )
}

function VisibilityCalendar({ data }: { data: MonthlyVisibility[] }): React.ReactElement {
  if (data.length === 0) return <p className="text-astro-muted text-sm">No visibility data</p>

  const maxAlt = Math.max(...data.map(d => d.maxAltitude), 1)

  return (
    <div className="grid grid-cols-12 gap-1">
      {data.map(d => {
        const intensity = Math.max(0, d.maxAltitude / maxAlt)
        const bg = d.isVisible
          ? tokenColor('accent', 0.2 + intensity * 0.6)
          : tokenColor('danger', 0.1)

        return (
          <div
            key={d.month}
            className="text-center rounded p-1"
            style={{ backgroundColor: bg }}
            title={`${d.month}: ${d.maxAltitude.toFixed(0)}° max altitude`}
          >
            <div className="text-[9px] text-astro-muted">{d.month.slice(5)}</div>
            <div className="text-[10px] text-astro-text font-medium">{d.maxAltitude.toFixed(0)}°</div>
          </div>
        )
      })}
    </div>
  )
}

function formatMoonPhase(phase: number): string {
  const pct = ((1 - Math.cos(phase * Math.PI / 180)) / 2 * 100).toFixed(0)
  return `${pct}%`
}

function moonIcon(phaseName: string): string {
  const icons: Record<string, string> = {
    'New Moon': '\u{1F311}',
    'Waxing Crescent': '\u{1F312}',
    'First Quarter': '\u{1F313}',
    'Waxing Gibbous': '\u{1F314}',
    'Full Moon': '\u{1F315}',
    'Waning Gibbous': '\u{1F316}',
    'Last Quarter': '\u{1F317}',
    'Waning Crescent': '\u{1F318}'
  }
  return icons[phaseName] ?? ''
}

export function SkyPlanner(): React.ReactElement {
  const navigate = useNavigate()
  const [lat, setLat] = useState<number | null>(null)
  const [lon, setLon] = useState<number | null>(null)
  const [elevation, setElevation] = useState<number>(0)
  // Null until the user picks a night: then the list says which one tonight is, as Home does.
  const [picked, setPicked] = useState<string | null>(null)
  const [locationLoaded, setLocationLoaded] = useState(false)

  const [up, setUp] = useState<Extract<UpTonightView, { status: 'ok' }> | null>(null)
  const [upFailed, setUpFailed] = useState(false)
  const [siteRefused, setSiteRefused] = useState(false)
  const [find, setFind] = useState('')
  const date = picked ?? up?.night ?? new Date().toISOString().slice(0, 10)
  const [moonInfo, setMoonInfo] = useState<MoonInfo | null>(null)
  const [twilight, setTwilight] = useState<TwilightTimes | null>(null)
  const [selectedTarget, setSelectedTarget] = useState<{ id: string; name: string } | null>(null)
  const [altitudeCurve, setAltitudeCurve] = useState<AltitudePoint[]>([])
  const [visibility, setVisibility] = useState<MonthlyVisibility[]>([])
  const [loading, setLoading] = useState(false)
  const [plan, setPlan] = useState<ForwardPlanView | null>(null)

  const loadLocation = useCallback(async () => {
    const [latResult, lonResult, elevResult] = await Promise.all([
      invoke<{ value: string | null }>('settings:get', { key: 'observer_latitude' }),
      invoke<{ value: string | null }>('settings:get', { key: 'observer_longitude' }),
      invoke<{ value: string | null }>('settings:get', { key: 'observer_elevation' })
    ])
    if (latResult.value) setLat(parseFloat(latResult.value))
    if (lonResult.value) setLon(parseFloat(lonResult.value))
    if (elevResult.value) setElevation(parseFloat(elevResult.value))
    setLocationLoaded(true)
  }, [])

  useEffect(() => {
    loadLocation()
  }, [loadLocation])

  // The newest request wins, so a slow answer for another night never replaces it.
  const upRequest = useRef(0)
  const loadUp = useCallback(() => {
    const request = ++upRequest.current
    setLoading(true)
    setUpFailed(false)
    // Another night's targets never stand under this night's date.
    setUp(null)
    invoke<UpTonightView>('sky:up-tonight', picked ? { night: picked } : {})
      .then(v => {
        if (request !== upRequest.current) return
        setUp(v.status === 'ok' ? v : null)
        setSiteRefused(v.status === 'no-site')
      })
      .catch(() => { if (request === upRequest.current) setUpFailed(true) })
      .finally(() => { if (request === upRequest.current) setLoading(false) })
  }, [picked])

  const siteSet = locationLoaded && lat !== null && lon !== null
  useEffect(() => {
    if (siteSet) loadUp()
  }, [siteSet, loadUp])

  useEffect(() => {
    if (!siteSet) return
    let current = true
    void Promise.all([
      invoke<MoonInfo>('sky:moon-info', { date }),
      invoke<TwilightTimes>('sky:twilight', { date, lat, lon, elevation })
    ]).then(([moon, tw]) => {
      if (!current) return
      setMoonInfo(moon)
      setTwilight(tw)
    })
    return () => { current = false }
  }, [siteSet, lat, lon, elevation, date])

  // The season plan reads the saved site, so it reloads on load and after each save, not on every edit.
  const loadPlan = useCallback(() => {
    invoke<ForwardPlanView>('planning:forward').then(setPlan).catch(() => setPlan(null))
  }, [])

  useEffect(() => {
    if (locationLoaded) loadPlan()
  }, [locationLoaded, loadPlan])

  // The curve is for the night on screen: picking another works it out again, and a slow answer for
  // the night or target before is dropped.
  const selectedId = selectedTarget?.id
  useEffect(() => {
    if (!selectedId || lat === null || lon === null) return
    let current = true
    setAltitudeCurve([])
    void Promise.all([
      invoke<{ points: AltitudePoint[] }>('sky:altitude-curve', { target_id: selectedId, date, lat, lon, elevation }).then(r => r.points),
      invoke<{ months: MonthlyVisibility[] }>('sky:target-visibility', { target_id: selectedId, lat, lon, elevation }).then(r => r.months)
    ]).then(([curve, vis]) => {
      if (!current) return
      setAltitudeCurve(curve)
      setVisibility(vis)
    })
    return () => { current = false }
  }, [selectedId, lat, lon, elevation, date])

  if (!locationLoaded) {
    return (
      <PageContainer>
        <Loading label="Loading your site" />
      </PageContainer>
    )
  }

  if (lat === null || lon === null) {
    return (
      <PageContainer>
        <Card title="Your site">
          <EmptyState action={<LinkButton onClick={() => navigate(settingsLink('location'))}>Set your site in Settings</LinkButton>}>
            The Sky planner works out tonight, the moon and each target's season from where your scopes stand. Set your latitude and
            longitude once in Settings and every page uses it.
          </EmptyState>
        </Card>
        <div className="mt-6">
          <MosaicPlanner />
        </div>
      </PageContainer>
    )
  }

  const found = findByName(up?.targets ?? [], find)

  return (
    <PageContainer
      subtitle={`Your site: ${lat.toFixed(2)}°N, ${lon.toFixed(2)}°E, set in Settings`}
      actions={
        <div className="flex items-center gap-2">
          <LinkButton onClick={() => navigate(settingsLink('location'))}>Change your site</LinkButton>
          <input
            type="date"
            aria-label="Night of"
            value={date}
            onChange={e => setPicked(e.target.value || null)}
            className="px-3 py-1.5 bg-astro-bg border border-astro-border rounded text-sm text-astro-text focus:outline-hidden focus:border-astro-accent"
          />
        </div>
      }
    >
      <div className="space-y-6">
        {/* Moon & Twilight */}
        {(moonInfo || twilight) && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {moonInfo && (
              <>
                <StatCard
                  label="Moon phase"
                  value={`${moonIcon(moonInfo.phaseName)} ${moonInfo.phaseName}`}
                  compact
                />
                <StatCard
                  label="Illumination"
                  value={formatMoonPhase(moonInfo.phase)}
                  compact
                />
              </>
            )}
            {twilight && (
              <>
                {twilight.astronomicalDusk && (
                  <StatCard label="Astro dusk" value={localTime(twilight.astronomicalDusk)} compact />
                )}
                {twilight.astronomicalDawn && (
                  <StatCard label="Astro dawn" value={localTime(twilight.astronomicalDawn)} compact />
                )}
              </>
            )}
          </div>
        )}

        {twilight && (
          <div className="bg-astro-surface border border-astro-border rounded-lg p-4">
            <h2 className="text-base font-semibold text-astro-text mb-3">
              Twilight times <Explain concept="twilight" />
            </h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
              <div>
                <span className="text-astro-muted text-xs">Sunset</span>
                <p className="text-astro-text">{clockOr(twilight.sunset)}</p>
              </div>
              <div>
                <span className="text-astro-muted text-xs">Civil Dusk</span>
                <p className="text-astro-text">{clockOr(twilight.civilDusk)}</p>
              </div>
              <div>
                <span className="text-astro-muted text-xs">Nautical Dusk</span>
                <p className="text-astro-text">{clockOr(twilight.nauticalDusk)}</p>
              </div>
              <div>
                <span className="text-astro-muted text-xs">Astronomical Dusk</span>
                <p className="text-astro-text">{clockOr(twilight.astronomicalDusk)}</p>
              </div>
              <div>
                <span className="text-astro-muted text-xs">Astronomical Dawn</span>
                <p className="text-astro-text">{clockOr(twilight.astronomicalDawn)}</p>
              </div>
              <div>
                <span className="text-astro-muted text-xs">Nautical Dawn</span>
                <p className="text-astro-text">{clockOr(twilight.nauticalDawn)}</p>
              </div>
              <div>
                <span className="text-astro-muted text-xs">Civil Dawn</span>
                <p className="text-astro-text">{clockOr(twilight.civilDawn)}</p>
              </div>
              <div>
                <span className="text-astro-muted text-xs">Sunrise</span>
                <p className="text-astro-text">{clockOr(twilight.sunrise)}</p>
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Best Targets */}
          <div className="lg:col-span-2 bg-astro-surface border border-astro-border rounded-lg p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-astro-text">{picked ? 'Up that night' : 'Up tonight'}</h2>
              <Input aria-label="Find a target" placeholder="Find a target, such as M42" value={find} onChange={e => setFind(e.target.value)} className="max-w-56" />
            </div>
            {upFailed ? (
              <p className="text-astro-muted text-sm">Could not work out what is up. <LinkButton onClick={loadUp}>Try again</LinkButton></p>
            ) : loading && !up ? (
              <Loading label="Working out what is up" />
            ) : siteRefused ? (
              <p className="text-astro-muted text-sm">Your site&rsquo;s latitude or longitude is not valid. <LinkButton onClick={() => navigate(settingsLink('location'))}>Set your site in Settings</LinkButton></p>
            ) : !up?.dark ? (
              <p className="text-astro-muted text-sm">The sky does not get dark enough that night.</p>
            ) : found.length === 0 ? (
              <p className="text-astro-muted text-sm">
                {find.trim() ? 'No target of that name clears your horizon in the dark that night.' : 'Nothing clears your horizon in the dark that night.'}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-astro-border text-left">
                      <th className="pb-2 pr-3 text-astro-muted font-medium">Target</th>
                      <th className="pb-2 pr-3 text-astro-muted font-medium">Type</th>
                      <th className="pb-2 pr-3 text-astro-muted font-medium">Up in the dark</th>
                      <th className="pb-2 pr-3 text-astro-muted font-medium text-right">Highest</th>
                      <th className="pb-2 text-astro-muted font-medium text-right">Hours</th>
                    </tr>
                  </thead>
                  <tbody className="tabular-nums">
                    {found.slice(0, UP_ROWS).map(t => (
                      <tr
                        key={t.targetId}
                        {...pressable(() => setSelectedTarget({ id: t.targetId, name: t.targetName }), { row: true })}
                        className={`border-b border-astro-border/50 cursor-pointer hover:bg-astro-bg/50 transition-colors ${selectedId === t.targetId ? 'bg-astro-accent/10' : ''}`}
                      >
                        <td className="py-2 pr-3 text-astro-text">
                          {t.targetName}
                          {t.messier && t.messier !== t.targetName && <span className="ml-2 text-xs text-astro-muted">{t.messier}</span>}
                        </td>
                        <td className="py-2 pr-3 text-astro-muted text-xs capitalize">{t.objectType.replace(/_/g, ' ')}</td>
                        <td className="py-2 pr-3 text-astro-text">{upWindows(t.times, localTime)}</td>
                        <td className="py-2 pr-3 text-astro-text text-right whitespace-nowrap">{localTime(t.times.highestAt)} at {t.times.highestDeg}°</td>
                        <td className="py-2 text-astro-text text-right">{t.hours.toFixed(1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-2 text-xs text-astro-muted">
                  {found.length > UP_ROWS ? `${UP_ROWS} of ${found.length}, Messier objects first and the highest first. Find any other by name. ` : ''}
                  Above <a href={`#${settingsLink('location')}`} className="text-astro-accent hover:underline">your horizon</a> between {localTime(up.dark.start)} and {localTime(up.dark.end)}, in this screen&rsquo;s time.
                </p>
              </div>
            )}
          </div>

          {/* Target Detail Panel */}
          <div className="bg-astro-surface border border-astro-border rounded-lg p-4">
            <h2 className="text-base font-semibold text-astro-text mb-3">
              {selectedTarget?.name ?? 'Select a target'}
            </h2>
            {selectedTarget && altitudeCurve.length > 0 ? (
              <div className="space-y-4">
                <div>
                  <h3 className="text-xs text-astro-muted mb-2">Altitude curve</h3>
                  <AltitudeChart data={altitudeCurve} />
                </div>
                {visibility.length > 0 && (
                  <div>
                    <h3 className="text-xs text-astro-muted mb-2">12-month visibility</h3>
                    <VisibilityCalendar data={visibility} />
                  </div>
                )}
              </div>
            ) : (
              <p className="text-astro-muted text-sm">Click a target from the list to see its altitude curve and seasonal visibility.</p>
            )}
          </div>
        </div>
      </div>

      {plan?.status === 'ok' && (
        <div className="mt-6 grid grid-cols-1 xl:grid-cols-3 gap-6">
          <div className="xl:col-span-2 bg-astro-surface border border-astro-border rounded-lg p-4">
            <h2 className="text-base font-semibold text-astro-text mb-4">
              Seasons for targets with work left <Explain concept="seasons" />
            </h2>
            <SeasonsTable plan={plan} />
          </div>
          <div className="bg-astro-surface border border-astro-border rounded-lg p-4">
            <h2 className="text-base font-semibold text-astro-text mb-4">New-moon windows</h2>
            {plan.windows.length === 0 && <p className="text-sm text-astro-muted">No new moon in the next 90 days.</p>}
            <ul className="space-y-3">
              {plan.windows.map(w => (
                <li key={w.newMoon}>
                  <p className="text-sm text-astro-text">{w.label}</p>
                  <p className="text-xs text-astro-muted">
                    {w.targets.length > 0 ? w.targets.map(t => `${t.targetName} (${t.detail})`).join(', ') : 'No target with work left is well placed.'}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <div className="mt-6">
        <MosaicPlanner />
      </div>
    </PageContainer>
  )
}
