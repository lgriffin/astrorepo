import type { MosaicJoins, PlannedJoin } from '@astro/application'
import type { JoinPanel, LeftOut } from '@astro/domain'
import type { MosaicJoinOption, MosaicJoinView, MosaicLeftOut } from '@shared/types'
import { formatBytes } from './discovery-presenter'
import { formatDuration, JOB_STATE_LABEL } from './job-presenter'

/** Runs shown under the plan: the one in hand and the last few. */
const RUNS_SHOWN = 5

const fileName = (p: string) => p.split(/[\\/]/).pop() ?? p

function depth(p: JoinPanel): string | null {
  const parts = [p.exposureSec ? formatDuration(p.exposureSec) : null, p.frames ? `${p.frames} ${p.frames === 1 ? 'frame' : 'frames'}` : null].filter(Boolean)
  return parts.length > 0 ? parts.join(', ') : null
}

const toLeftOut = (l: LeftOut): MosaicLeftOut => ({ path: l.path, label: l.panelId ? `${l.panelId}: ${fileName(l.path)}` : fileName(l.path), why: l.why })

function toOption(j: PlannedJoin, freeBytes: number | null): MosaicJoinOption {
  const seconds = j.panels.reduce((sum, p) => sum + (p.exposureSec ?? 0), 0)
  const holes = j.missing.length
  return {
    key: j.key,
    filter: j.filter,
    summary: `${j.panels.length} of ${j.panels.length + holes} panels${seconds > 0 ? `, ${formatDuration(seconds)}` : ''}`,
    panels: j.panels.map(p => ({ panelId: p.panelId, name: fileName(p.path), path: p.path, depth: depth(p) })),
    missing: holes === 0 ? null : `${j.missing.join(', ')} ${holes === 1 ? 'has' : 'have'} no master to join here, so the picture has ${holes === 1 ? 'a hole' : 'holes'} there.`,
    leftOut: j.leftOut.map(toLeftOut),
    space: `Needs up to ${formatBytes(j.neededBytes)} while it runs${freeBytes === null ? '' : `; ${formatBytes(freeBytes)} is free`}.`,
    refusal: j.refusal
  }
}

/** What a mosaic's masters can be joined into, and the joins made so far, for its page. */
export function toMosaicJoinView(m: MosaicJoins): MosaicJoinView {
  return {
    revision: m.revision.revision,
    joins: m.joins.map(j => toOption(j, m.freeBytes)),
    leftOut: m.leftOut.map(toLeftOut),
    folder: m.folder,
    runs: m.jobs.slice(0, RUNS_SHOWN).map(j => ({
      id: j.id,
      title: j.title,
      state: j.state,
      stateLabel: JOB_STATE_LABEL[j.state],
      at: (j.finishedAt ?? j.queuedAt).toISOString(),
      note: j.note,
      output: j.progress?.published?.[0] ?? null
    }))
  }
}
