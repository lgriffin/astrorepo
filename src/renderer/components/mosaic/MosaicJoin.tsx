import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Card, EmptyState } from '../common/Card'
import { Button, Loading, Table, Td, Th, Tr } from '../ui'
import { QueueJob, type QueueResult } from '../jobs/QueueJob'
import { invoke } from '../../hooks/useIPC'
import type { MosaicJoinRun, MosaicJoinView, MosaicLeftOut } from '@shared/types'

/** How often a join in hand is looked at again. */
const REFRESH_MS = 10_000

const inHand = (run: MosaicJoinRun) => run.state === 'queued' || run.state === 'running'

function LeftOut({ items }: { items: MosaicLeftOut[] }): React.ReactElement | null {
  if (items.length === 0) return null
  return (
    <details className="text-xs">
      <summary className="cursor-pointer text-astro-muted">
        {items.length === 1 ? 'One master is left out' : `${items.length} masters are left out`}
      </summary>
      <ul className="mt-2 space-y-0.5">
        {items.map(l => (
          <li key={l.path} className="text-astro-text break-all" title={l.path}>
            {l.label} <span className="text-astro-muted">({l.why})</span>
          </li>
        ))}
      </ul>
    </details>
  )
}

/**
 * Joining a mosaic's panels into one picture with Siril (specs/051-mosaic-join): for each filter,
 * the master each panel gives, what stays out and why, a button that queues the join, and the
 * joins made so far.
 */
export function MosaicJoin({ workspaceId, version }: { workspaceId: string; version: number }): React.ReactElement {
  const [view, setView] = useState<MosaicJoinView | null | undefined>(undefined)
  const [failed, setFailed] = useState<string | null>(null)
  const loading = useRef(0)

  const load = useCallback(async () => {
    const mine = ++loading.current
    try {
      const v = await invoke<MosaicJoinView | null>('workspace:joins', { workspace_id: workspaceId })
      if (mine !== loading.current) return
      setView(v)
      setFailed(null)
    } catch (error) {
      if (mine === loading.current) setFailed(error instanceof Error ? error.message : String(error))
    }
  }, [workspaceId])

  useEffect(() => {
    load()
  }, [load, version])

  const waiting = view?.runs.some(inHand) ?? false
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(load, REFRESH_MS)
    return () => clearInterval(timer)
  }, [waiting, load])

  if (failed && !view)
    return (
      <Card title="Join the panels">
        <div className="space-y-2 text-sm">
          <p className="text-astro-danger">What can be joined could not be worked out: {failed}</p>
          <Button size="sm" onClick={() => load()}>
            Try again
          </Button>
        </div>
      </Card>
    )
  if (view === undefined) return <Card title="Join the panels"><Loading label="Working out what can be joined" /></Card>
  if (view === null) return <Card title="Join the panels">This mosaic no longer exists.</Card>

  return (
    <Card title="Join the panels">
      <div className="space-y-4 text-sm">
        {view.joins.length === 0 ? (
          <EmptyState>
            Stack each panel first. Once two panels that overlap have a plate solved master with the same filter, Siril can join them into one picture from here.
          </EmptyState>
        ) : (
          <p className="text-astro-muted">
            Siril places each panel&apos;s master on the sky, matches their backgrounds where they overlap and fades the edges in. The panels are those of revision {view.revision}.
          </p>
        )}

        {view.joins.map(j => (
          <section key={j.key} className="space-y-2 border-t border-astro-border pt-3">
            <h3 className="font-medium text-astro-text">
              {j.filter}: {j.summary}
            </h3>
            <Table className="text-xs">
              <thead>
                <tr>
                  <Th>Panel</Th>
                  <Th>Master</Th>
                  <Th>Exposure</Th>
                </tr>
              </thead>
              <tbody>
                {j.panels.map(p => (
                  <Tr key={p.panelId}>
                    <Td>{p.panelId}</Td>
                    <Td className="break-all">
                      <span title={p.path}>{p.name}</span>
                    </Td>
                    <Td className="text-astro-muted">{p.depth ?? 'Not in its header'}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            {j.missing && <p className="text-xs text-astro-warning">{j.missing}</p>}
            <LeftOut items={j.leftOut} />
            {j.refusal ? (
              <p className="text-xs text-astro-warning">{j.refusal}</p>
            ) : (
              <QueueJob
                key={`${j.key}-${view.runs[0]?.id ?? ''}`}
                label={`Join ${j.panels.length} panels`}
                confirm={[
                  `Siril joins ${j.panels.map(p => p.panelId).join(', ')} into one picture in ${view.folder}.`,
                  'The masters are only read, and a picture joined earlier is never replaced.',
                  ...(j.missing ? [j.missing] : []),
                  j.space
                ]}
                onQueue={timing => invoke<QueueResult>('workspace:queue-join', { workspace_id: workspaceId, key: j.key, timing })}
                onQueued={load}
              />
            )}
          </section>
        ))}

        <LeftOut items={view.leftOut} />

        {view.runs.length > 0 && (
          <section className="space-y-1 border-t border-astro-border pt-3 text-xs">
            <h3 className="text-sm font-medium text-astro-text">Joins so far</h3>
            <ul className="space-y-1">
              {view.runs.map(r => (
                <li key={r.id} className="text-astro-text break-all">
                  {r.title}, {new Date(r.at).toLocaleString()}: <span className={r.state === 'failed' ? 'text-astro-danger' : 'text-astro-muted'}>{r.stateLabel}</span>
                  {r.note && <span className="text-astro-muted">. {r.note}</span>}
                  {r.output && <span className="block text-astro-muted">Saved as {r.output}, with a record of what went in beside it.</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
        {failed && <p className="text-xs text-astro-danger">This could not be brought up to date: {failed}</p>}
      </div>
    </Card>
  )
}
