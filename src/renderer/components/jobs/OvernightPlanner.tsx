import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { OvernightForecastView, OvernightPlanView, OvernightQueueResult } from '@shared/types'
import { settingsLink } from '@shared/navigation'
import { tickedRuns, toggled } from '@shared/overnight'
import { invoke } from '../../hooks/useIPC'
import { Button, Checkbox, Loading } from '../ui'
import { Card, EmptyState, LinkButton } from '../common/Card'

/**
 * Plan tonight's run (specs/048-overnight-batch): every target ready to stack, ticked while the
 * disk has room, with when each would start; then the ticked ones queue together.
 */
export function OvernightPlanner({ startOpen, onQueued }: { startOpen: boolean; onQueued: () => void }): React.ReactElement {
  const navigate = useNavigate()
  const [open, setOpen] = useState(startOpen)
  const [plan, setPlan] = useState<OvernightPlanView | null>(null)
  const [forecast, setForecast] = useState<OvernightForecastView | null>(null)
  const [ticked, setTicked] = useState<string[]>([])
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<OvernightQueueResult | { error: string } | null>(null)
  // Only the newest answer may land: a slow plan or forecast never shows over a newer choice.
  const request = useRef(0)

  const load = useCallback(() => {
    const mine = ++request.current
    setPlan(null)
    setFailed(false)
    invoke<OvernightPlanView>('overnight:plan')
      .then(p => {
        if (mine !== request.current) return
        setPlan(p)
        setTicked(p.ticked)
        setForecast(p.forecast)
      })
      .catch(() => mine === request.current && setFailed(true))
  }, [])
  useEffect(() => {
    if (open) load()
  }, [open, load])

  function choose(keys: string[]): void {
    if (!plan) return
    const mine = ++request.current
    setTicked(keys)
    // Nothing can be queued against the old forecast while the new one is worked out.
    setForecast(null)
    invoke<OvernightForecastView>('overnight:forecast', { runs: tickedRuns(plan.candidates, keys).map(c => ({ key: c.key, needed_bytes: c.neededBytes })) })
      .then(f => mine === request.current && setForecast(f))
      .catch(() => mine === request.current && setFailed(true))
  }

  async function queue(timing: 'window' | 'now'): Promise<void> {
    if (!plan) return
    setBusy(true)
    try {
      setResult(await invoke<OvernightQueueResult>('overnight:queue', {
        runs: tickedRuns(plan.candidates, ticked).map(c => ({ target_id: c.targetId, script: c.script, ...(c.filter ? { filter: c.filter } : {}) })),
        timing
      }))
      setOpen(false)
      onQueued()
    } catch (error) {
      setResult({ error: error instanceof Error ? error.message : String(error) })
    } finally {
      setBusy(false)
    }
  }

  const canQueue = ticked.length > 0 && forecast?.fits === true && !busy
  const body = failed ? (
    <EmptyState action={<LinkButton onClick={load}>Try again</LinkButton>}>The overnight run could not be worked out.</EmptyState>
  ) : !plan ? (
    <Loading label="Reading the frames of every target ready to stack" />
  ) : plan.candidates.length === 0 ? (
    <EmptyState>Nothing is ready to stack. A target appears here with two hours of light never stacked, or an hour more since its last stack.</EmptyState>
  ) : (
      <div className="space-y-3">
        <ul className="divide-y divide-astro-border">
          {plan.candidates.map(c => (
            <li key={c.key} className="py-2">
              <Checkbox
                label={c.title}
                disabled={c.blocked !== null || busy}
                checked={ticked.includes(c.key)}
                onChange={() => choose(toggled(plan.candidates, ticked, c.key))}
                hint={
                  <>
                    {c.detail}
                    {c.blocked && <span className="block text-astro-warning">{c.blocked}</span>}
                    {c.stacked && <span className="block">{c.stacked}</span>}
                    {ticked.includes(c.key) && forecast?.starts[c.key] && <span className="block text-astro-text">{forecast.starts[c.key]}</span>}
                  </>
                }
              />
            </li>
          ))}
        </ul>
        <div aria-live="polite" className="text-xs space-y-1">
          {ticked.length === 0 ? (
            <p className="text-astro-muted">Tick at least one stack to queue.</p>
          ) : forecast === null ? (
            <Loading label="Working out the times and space" rows={1} />
          ) : (
            <>
              <p className={forecast.fits ? 'text-astro-text' : 'text-astro-danger'}>{forecast.space}</p>
              {forecast.summary && <p className={forecast.spills ? 'text-astro-warning' : 'text-astro-text'}>{forecast.summary}</p>}
              {forecast.spills && <LinkButton onClick={() => navigate(settingsLink('run-window'))}>Widen the run window in Settings</LinkButton>}
            </>
          )}
          <p className="text-astro-muted">{plan.reminder}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" disabled={!canQueue} onClick={() => void queue('window')}>Queue for the run window</Button>
          <Button disabled={!canQueue} onClick={() => void queue('now')}>Run as soon as possible</Button>
          <Button variant="ghost" disabled={busy} onClick={() => setOpen(false)}>Back</Button>
        </div>
      </div>
  )

  return (
    <Card title="Overnight run">
      {open ? body : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-astro-muted">Pick from every target that is ready to stack and queue them together.</p>
          <Button variant="primary" onClick={() => { setResult(null); setOpen(true) }}>Plan tonight's run</Button>
        </div>
      )}
      {result && ('error' in result ? (
        <p role="alert" className="mt-2 text-xs text-astro-danger">{result.error}</p>
      ) : (
        <div role="status" className="mt-2 text-xs">
          <p className={result.queued > 0 ? 'text-astro-success' : 'text-astro-danger'}>{result.queued === 0 ? 'Nothing was queued.' : `Queued ${result.queued} ${result.queued === 1 ? 'stack' : 'stacks'}.`}</p>
          {result.refused.map(r => <p key={r.title} className="text-astro-danger">{r.title} was not queued: {r.reason}</p>)}
        </div>
      ))}
    </Card>
  )
}
