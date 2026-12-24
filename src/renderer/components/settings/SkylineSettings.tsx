import React, { useEffect, useRef, useState } from 'react'
import { Button, Field, Input, Loading } from '../ui'
import { useToast } from '../../contexts/ToastContext'
import { invoke } from '../../hooks/useIPC'
import { tokenColor } from '../../theme'
import { MAX_EDITABLE_POINTS, SKYLINE_CHART, chartX, chartY, compassPoint, placeAt, skylinePath, type HorizonView, type SkylinePointView } from '@shared/skyline'

type Reading = { ok: true; points: SkylinePointView[] } | { ok: false; problem: string }
/** A point being edited, with a key that stays its own while it is dragged past its neighbours. */
type Point = SkylinePointView & { key: number }

const TICKS = [['N', 0], ['E', 90], ['S', 180], ['W', 270], ['N', 360]] as const
const { width, height } = SKYLINE_CHART

const reason = (error: unknown): string => (error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, '') : String(error))

/**
 * Settings, Your site: the user's horizon (specs/050-measured-skyline). The skyline is drawn on a
 * chart or typed point by point, or read from a horizon file; every plan keeps to it once saved.
 */
export function SkylineSettings(): React.ReactElement {
  const { addToast } = useToast()
  const [points, setPoints] = useState<Point[] | null>(null)
  const [lowest, setLowest] = useState('')
  const [state, setState] = useState<'clean' | 'changed' | 'saving' | 'saved'>('clean')
  const [problem, setProblem] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [exportable, setExportable] = useState(false)
  const [dragging, setDragging] = useState<number | null>(null)
  const chart = useRef<SVGSVGElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const nextKey = useRef(0)

  const keyed = (list: SkylinePointView[]): Point[] => list.map(p => ({ bearingDeg: p.bearingDeg, altitudeDeg: p.altitudeDeg, key: nextKey.current++ }))
  const load = (): void => {
    setFailed(false)
    invoke<HorizonView>('horizon:get')
      .then(h => {
        setPoints(keyed(h.skyline))
        setLowest(String(h.lowestAltitudeDeg))
        setExportable(h.skyline.length > 0)
      })
      .catch(() => setFailed(true))
  }
  useEffect(load, [])

  if (failed) return <Section><p className="text-sm text-astro-muted">Could not read your horizon. <Button size="sm" onClick={load}>Try again</Button></p></Section>
  if (points === null) return <Section><Loading label="Reading your horizon" /></Section>

  const change = (next: Point[]): void => {
    setPoints(next)
    setState('changed')
    setProblem(null)
  }
  const place = (e: React.PointerEvent): SkylinePointView | null => {
    const box = chart.current?.getBoundingClientRect()
    return box && box.width > 0 ? placeAt(((e.clientX - box.left) / box.width) * width, ((e.clientY - box.top) / box.height) * height) : null
  }
  const move = (key: number, to: Partial<SkylinePointView>): void => change(points.map(p => (p.key === key ? { ...p, ...to } : p)))
  const editable = points.length <= MAX_EDITABLE_POINTS

  const press = (e: React.PointerEvent<SVGSVGElement>): void => {
    const at = place(e)
    if (!at || !editable || points.length === MAX_EDITABLE_POINTS) return
    const [added] = keyed([at])
    change([...points, added])
    setDragging(added.key)
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const readFile = async (file: File): Promise<void> => {
    try {
      const reading = await invoke<Reading>('horizon:read-file', { text: await file.text() })
      if (reading.ok) change(keyed(reading.points))
      else setProblem(`${file.name} was not read. ${reading.problem}`)
    } catch {
      setProblem(`${file.name} was not read. It is too big to be a horizon file, or it is not text.`)
    }
  }

  const save = async (): Promise<void> => {
    setState('saving')
    setProblem(null)
    try {
      const saved = await invoke<HorizonView>('horizon:save', {
        lowest_altitude_deg: Number(lowest),
        skyline: points.map(p => ({ bearing_deg: p.bearingDeg, altitude_deg: p.altitudeDeg }))
      })
      setPoints(keyed(saved.skyline))
      setLowest(String(saved.lowestAltitudeDeg))
      setExportable(saved.skyline.length > 0)
      setState('saved')
    } catch (error) {
      setProblem(`Not saved. ${reason(error)}`)
      setState('changed')
    }
  }

  const exportFile = async (): Promise<void> => {
    try {
      const result = await invoke<{ saved: boolean }>('horizon:export')
      if (result.saved) addToast('Horizon file saved', 'success')
    } catch (error) {
      addToast(`Could not export the skyline: ${reason(error)}`, 'error')
    }
  }

  const sorted = [...points].sort((a, b) => a.bearingDeg - b.bearingDeg)
  const lowestDeg = Number(lowest)
  return (
    <Section>
      <Field className="mb-4 max-w-xs" label="Lowest altitude (°)" hint="Targets lower than this are never planned, even over an open skyline. Low targets are blurred by more air.">
        {c => (
          <Input id={c.id} aria-describedby={c.describedBy} type="number" min={5} max={60} step={1} value={lowest} onChange={e => { setLowest(e.target.value); setState('changed') }} />
        )}
      </Field>

      <p className="text-sm font-medium text-astro-text">Skyline</p>
      <p className="mb-2 text-xs text-astro-muted">
        {editable
          ? 'Click the chart to add a point and drag to move it, or type points below. Bearings run from true north through east.'
          : `${points.length} points, from a file. Clear it to draw by hand.`}
      </p>
      <svg
        ref={chart}
        viewBox={`0 0 ${width} ${height}`}
        className={`w-full touch-none rounded border border-astro-border bg-astro-bg ${editable ? 'cursor-crosshair' : ''}`}
        role="img"
        aria-label={points.length === 0 ? 'No skyline yet' : `Skyline of ${points.length} points, highest ${Math.max(...points.map(p => p.altitudeDeg))}°`}
        onPointerDown={press}
        onPointerMove={e => {
          const at = dragging === null ? null : place(e)
          if (dragging !== null && at) move(dragging, at)
        }}
        onPointerUp={() => setDragging(null)}
        onPointerCancel={() => setDragging(null)}
      >
        {[30, 60].map(a => (
          <g key={a}>
            <line x1={0} x2={width} y1={chartY(a)} y2={chartY(a)} stroke={tokenColor('border')} strokeWidth={0.5} />
            <text x={2} y={chartY(a) - 2} className="fill-astro-muted text-[7px]">{a}°</text>
          </g>
        ))}
        {[90, 180, 270].map(b => <line key={b} x1={b} x2={b} y1={0} y2={height} stroke={tokenColor('border')} strokeWidth={0.5} />)}
        <path d={skylinePath(points)} fill={tokenColor('muted')} fillOpacity={0.35} stroke={tokenColor('muted')} strokeWidth={1} />
        {Number.isFinite(lowestDeg) && lowest !== '' && (
          <line x1={0} x2={width} y1={chartY(lowestDeg)} y2={chartY(lowestDeg)} stroke={tokenColor('warning')} strokeWidth={0.75} strokeDasharray="4,3" />
        )}
        {editable && points.map(p => (
          <circle
            key={p.key}
            cx={chartX(p.bearingDeg)}
            cy={chartY(p.altitudeDeg)}
            r={4}
            fill={tokenColor('accent')}
            className="cursor-grab"
            onPointerDown={e => {
              e.stopPropagation()
              setDragging(p.key)
              chart.current?.setPointerCapture(e.pointerId)
            }}
          />
        ))}
      </svg>
      <div aria-hidden className="mb-3 flex justify-between text-xs text-astro-muted">{TICKS.map(([name, b]) => <span key={b}>{name}</span>)}</div>

      {editable && sorted.length > 0 && (
        <ul className="mb-3 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
          {/* In the order they were added, so a row does not jump away while its bearing is typed. */}
          {points.map((p, i) => (
            <li key={p.key} className="flex items-center gap-2 text-xs text-astro-muted">
              <Input aria-label={`Point ${i + 1} bearing in degrees`} type="number" min={0} max={360} value={p.bearingDeg} onChange={e => move(p.key, { bearingDeg: Number(e.target.value) })} />
              <span className="w-24 shrink-0">° {compassPoint(p.bearingDeg)}</span>
              <Input aria-label={`Point ${i + 1} height in degrees`} type="number" min={0} max={90} value={p.altitudeDeg} onChange={e => move(p.key, { altitudeDeg: Number(e.target.value) })} />
              <span>°</span>
              <Button size="sm" variant="ghost" aria-label={`Remove point ${i + 1}`} onClick={() => change(points.filter(q => q.key !== p.key))}>Remove</Button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" busy={state === 'saving'} disabled={lowest.trim() === ''} onClick={() => void save()}>Save your horizon</Button>
        {editable && points.length < MAX_EDITABLE_POINTS && <Button onClick={() => change([...points, ...keyed([{ bearingDeg: 180, altitudeDeg: 20 }])])}>Add a point</Button>}
        <Button onClick={() => picker.current?.click()}>Import a horizon file</Button>
        <Button disabled={!exportable} onClick={() => void exportFile()}>Export the saved skyline</Button>
        {points.length > 0 && <Button variant="ghost" onClick={() => change([])}>Clear</Button>}
        <input
          ref={picker}
          type="file"
          accept=".hrz,.txt,.csv"
          className="hidden"
          aria-label="Horizon file"
          onChange={e => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void readFile(file)
          }}
        />
        {state === 'saved' && <span role="status" className="text-xs text-astro-success">Saved</span>}
        {state === 'changed' && !problem && <span className="text-xs text-astro-muted">Not saved yet</span>}
      </div>
      {problem && <p role="alert" className="mt-2 text-xs text-astro-danger">{problem}</p>}
      <p className="mt-3 text-xs text-astro-muted">
        A horizon file is the .hrz text file N.I.N.A., KStars and Cartes du Ciel use. A skyline belongs to one spot, so draw it again if your scope moves.
      </p>
    </Section>
  )
}

function Section({ children }: { children: React.ReactNode }): React.ReactElement {
  return (
    <section aria-label="Your horizon" className="mt-4 rounded-lg border border-astro-border bg-astro-surface p-4">
      <h2 className="text-base font-semibold text-astro-text">Your horizon</h2>
      <p className="mt-1 mb-4 text-xs text-astro-muted">
        How high your roofs, hedges and trees stand. Every plan, and the times it gives for tonight, starts when a target clears them.
      </p>
      {children}
    </section>
  )
}
