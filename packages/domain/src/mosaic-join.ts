/**
 * Joining a mosaic's panels into one picture with Siril (specs/051-mosaic-join): which masters go
 * in, which stay out and why, the scripts Siril runs, and the record kept beside the picture. Pure.
 */

import { filterKey, NO_FILTER } from './mosaic-coverage'
import { solvedFootprint } from './mosaic-placement'
import { angularDistanceDeg, type SolvedField } from './sky-geometry'
import { centroid, intersectFootprints, sphericalArea } from './sky-polygons'

/** A master placed on the mosaic, or one that could not be, as the join plan sees it. */
export interface JoinCandidate {
  path: string
  targetId: string
  /** The panel it is on; null when it is on none. */
  panelId: string | null
  /** Why it cannot be used, from its placement; null when it can. */
  refused: string | null
  filter: string | null
  field: SolvedField | null
  /** Exposure of the whole stack, in seconds; null when its header does not say. */
  exposureSec: number | null
  /** How many frames went into it; null when its header does not say. */
  frames: number | null
  /** 1 for mono, 3 for colour; null when the index does not say. */
  channels: number | null
  sizeBytes: number
}

/** A master that goes into a joined picture. */
export interface JoinPanel {
  panelId: string
  path: string
  targetId: string
  field: SolvedField
  exposureSec: number | null
  frames: number | null
  sizeBytes: number
}

export interface LeftOut {
  path: string
  panelId: string | null
  why: string
}

/** One picture the mosaic's masters can make: one filter, one pixel scale, colour or mono. */
export interface PanelJoin {
  /** Names it between the page and the queue. */
  key: string
  /** The filter as its masters write it, or "No filter". */
  filter: string
  scaleArcsec: number
  /** In the grid's order. */
  panels: JoinPanel[]
  /** Panels of the grid that this picture would have a hole at. */
  missing: string[]
  /** Masters of this filter and scale that stay out. */
  leftOut: LeftOut[]
  /** The disk the join needs at its busiest. */
  neededBytes: number
}

export interface JoinPlan {
  joins: PanelJoin[]
  /** Masters that no join could use, with why. */
  leftOut: LeftOut[]
}

/** A picture needs at least this many panels to be a join. */
export const MIN_JOIN_PANELS = 2
/** Masters whose pixel scales are within this share of each other go into one picture. */
export const SAME_SCALE = 0.05
/** Two masters must share at least this much of the smaller one for Siril to match their skies. */
export const MIN_SHARED_FRACTION = 0.01
/** Pixels over which each panel fades in from its edge, so the seams do not show. */
export const FEATHER_PX = 200
/**
 * Working copies at the busiest: each master is kept as 32-bit colour four times over (solved,
 * levelled, and laid on the sky, where a turned panel takes up to twice its size), plus the picture.
 */
const WORKING_COPIES = 5

const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p
const pixelBytes = (f: SolvedField) => f.widthPx * f.heightPx * 4 * 3

/** The disk a join of these masters needs at its busiest. */
export function joinBytes(panels: Pick<JoinPanel, 'field' | 'sizeBytes'>[]): number {
  return panels.reduce((sum, p) => sum + p.sizeBytes + pixelBytes(p.field) * WORKING_COPIES, 0)
}

/** Whether two solved masters share enough sky to be levelled against each other. */
export function sharesSky(a: SolvedField, b: SolvedField): boolean {
  const [fa, fb] = [solvedFootprint(a), solvedFootprint(b)]
  const [ca, cb] = [centroid(fa.vertices), centroid(fb.vertices)]
  const reach = (vertices: typeof fa.vertices, from: typeof ca) => Math.max(...vertices.map(v => angularDistanceDeg(from.raDeg, from.decDeg, v.raDeg, v.decDeg)))
  // Footprints on opposite sides of the sky are not laid on one plane.
  if (angularDistanceDeg(ca.raDeg, ca.decDeg, cb.raDeg, cb.decDeg) > reach(fa.vertices, ca) + reach(fb.vertices, cb)) return false
  const meet = intersectFootprints(fa, fb)
  return meet !== null && meet.areaSqDeg >= MIN_SHARED_FRACTION * Math.min(sphericalArea(fa.vertices), sphericalArea(fb.vertices))
}

/**
 * The largest set of masters that hang together, each overlapping another of the set, in the
 * order given. Siril levels panels on the sky they share, so one that touches none has nothing to
 * be levelled against. Of two sets the same size, the one that comes first.
 */
export function touchingPanels<P extends { field: SolvedField }>(panels: P[]): P[] {
  const left = new Set(panels)
  let best = new Set<P>()
  for (const start of panels) {
    if (!left.delete(start)) continue
    const group = new Set([start])
    for (const p of group) {
      for (const q of left) {
        if (!sharesSky(p.field, q.field)) continue
        left.delete(q)
        group.add(q)
      }
    }
    if (group.size > best.size) best = group
  }
  return panels.filter(p => best.has(p))
}

const depth = (c: { exposureSec: number | null }) => c.exposureSec ?? 0

/** The deeper master first; then the one with more frames; then by path, so the choice never wavers. */
const deeper = (a: JoinCandidate, b: JoinCandidate) => depth(b) - depth(a) || (b.frames ?? 0) - (a.frames ?? 0) || a.path.localeCompare(b.path)

/**
 * The pictures a mosaic's masters can make: one per filter and pixel scale, colour apart from
 * mono, each with the deepest master of every panel, and every master left out with why. A group
 * with fewer than two touching panels is no join, and its masters are listed as left out.
 */
export function planJoins(candidates: JoinCandidate[], panelIds: string[]): JoinPlan {
  const plan: JoinPlan = { joins: [], leftOut: [] }
  const groups: { filter: string; channels: number | null; scale: number; members: JoinCandidate[] }[] = []
  const usable: JoinCandidate[] = []
  for (const c of candidates) {
    if (c.refused || !c.panelId || !c.field) plan.leftOut.push({ path: c.path, panelId: c.panelId, why: c.refused ?? (c.field ? 'It is on no panel of this mosaic.' : 'It is not plate solved yet.') })
    else usable.push(c)
  }
  for (const c of [...usable].sort((a, b) => (a.field as SolvedField).scaleArcsec - (b.field as SolvedField).scaleArcsec || a.path.localeCompare(b.path))) {
    const scale = (c.field as SolvedField).scaleArcsec
    const group = groups.find(g => filterKey(g.filter) === filterKey(c.filter) && g.channels === c.channels && scale <= g.scale * (1 + SAME_SCALE))
    if (group) group.members.push(c)
    else groups.push({ filter: c.filter?.trim() || '', channels: c.channels, scale, members: [c] })
  }
  for (const g of groups) {
    const leftOut: LeftOut[] = []
    const chosen: JoinPanel[] = []
    for (const panelId of panelIds) {
      const [best, ...others] = g.members.filter(c => c.panelId === panelId).sort(deeper)
      if (!best) continue
      chosen.push({ panelId, path: best.path, targetId: best.targetId, field: best.field as SolvedField, exposureSec: best.exposureSec, frames: best.frames, sizeBytes: best.sizeBytes })
      for (const o of others) leftOut.push({ path: o.path, panelId, why: `${panelId} uses ${baseName(best.path)}, which has at least as much exposure.` })
    }
    const panels = touchingPanels(chosen)
    const inside = new Set(panels)
    if (panels.length < MIN_JOIN_PANELS) {
      const why = chosen.length < MIN_JOIN_PANELS ? 'No other panel has a master with the same filter and pixel scale yet.' : 'It overlaps no other panel with the same filter and pixel scale.'
      plan.leftOut.push(...chosen.map(p => ({ path: p.path, panelId: p.panelId, why })), ...leftOut)
      continue
    }
    leftOut.push(...chosen.filter(p => !inside.has(p)).map(p => ({ path: p.path, panelId: p.panelId, why: 'It does not overlap the panels that are joined, so its sky cannot be matched to theirs.' })))
    const joined = new Set(panels.map(p => p.panelId))
    plan.joins.push({
      key: `${filterKey(g.filter)}|${g.channels ?? '?'}|${g.scale.toFixed(2)}`,
      filter: g.filter || NO_FILTER,
      scaleArcsec: g.scale,
      panels,
      missing: panelIds.filter(id => !joined.has(id)),
      leftOut,
      neededBytes: joinBytes(panels)
    })
  }
  plan.joins.sort((a, b) => b.panels.length - a.panels.length || a.key.localeCompare(b.key))
  return plan
}

// ── The job ─────────────────────────────────────────────────────────────

/** What a queued join runs. */
export interface JoinTask {
  workspaceId: string
  workspaceName: string
  revision: number
  filter: string
  program: string
  /** The mosaic's own folder in the work area: pictures land here. */
  folder: string
  /** The picture's name, without its extension. */
  name: string
  panels: JoinPanel[]
  leftOut: LeftOut[]
}

/** The folder a join works in, inside the mosaic's own folder; emptied before and after. */
export const JOIN_RUN_FOLDER = 'run'
/** The picture as Siril leaves it in the run folder, before it is published. */
export const JOINED_NAME = 'joined'

/** The folder a mosaic's pictures go in, inside the work area's mosaics folder: readable, and its own. */
export function mosaicFolderName(name: string, workspaceId: string): string {
  const safe = name.replace(/[^\w.-]+/g, '_').replace(/^[_.]+|[_.]+$/g, '')
  return `${safe || 'mosaic'}-${workspaceId.replace(/[^\w-]+/g, '_')}`
}

/** A joined picture's name: the mosaic, its filter, its revision and how many panels it has. */
export function joinedName(workspaceName: string, filter: string, revision: number, panels: number): string {
  const safe = (text: string) => text.replace(/[^\w.-]+/g, '_').replace(/^[_.]+|[_.]+$/g, '')
  return [safe(workspaceName) || 'mosaic', ...(filter === NO_FILTER ? [] : [safe(filter)]), `r${revision}`, `${panels}panels`].filter(Boolean).join('_')
}

const extension = (path: string) => /\.(fits?|fts)$/i.exec(path)?.[0].toLowerCase() ?? '.fit'

/** The plain name a master's copy takes in the run folder. */
export const panelCopyName = (path: string, at: number): string => `panel_${String(at + 1).padStart(2, '0')}${extension(path)}`

/** Siril 1.4 is the first with the mosaic options; an older one stops at this line and says so. */
const REQUIRES = 'requires 1.4.0'
/** Siril works a scale out from a focal length and a pixel size, so any pair giving the solved scale will do. */
const PIXEL_UM = 3
const optics = (f: SolvedField) => `-focal=${((PIXEL_UM * 206.265) / f.scaleArcsec).toFixed(2)} -pixelsize=${PIXEL_UM}`
const at = (raDeg: number, decDeg: number) => `${raDeg.toFixed(5)},${decDeg.toFixed(5)}`

/** Places one panel on the sky and saves it as image `number` of the sequence to join. */
export function placePanelScript(panel: JoinPanel, copyName: string, number: number): string {
  const { field } = panel
  return [REQUIRES, `load ${copyName}`, `platesolve ${at(field.raDeg, field.decDeg)} ${optics(field)}`, `save s_${String(number).padStart(5, '0')}`, ''].join('\n')
}

/**
 * Joins the placed panels: a flat gradient taken off each, every panel laid on one sky, then
 * stacked with their skies matched where they overlap and their edges faded in. Weighted by the
 * frames in each master only when every master says how many it has: Siril counts a silent one as one.
 */
export function joinScript(panels: JoinPanel[]): string {
  const middle = centroid(panels.map(p => ({ raDeg: p.field.raDeg, decDeg: p.field.decDeg })))
  const weight = panels.every(p => p.frames !== null && p.frames > 0) ? ' -weight=nbstack' : ''
  return [
    REQUIRES,
    'seqsubsky s_ 1',
    `seqplatesolve bkg_s_ ${at(middle.raDeg, middle.decDeg)} ${optics(panels[0].field)} -nocache`,
    'seqapplyreg bkg_s_ -framing=max',
    `stack r_bkg_s_ rej 3 3 -norm=addscale -maximize -overlap_norm -feather=${FEATHER_PX}${weight} -output_norm -32b -out=${JOINED_NAME}`,
    ''
  ].join('\n')
}

/** Which images of the sequence Siril laid on the sky, from the names in the run folder: 1 for the first. */
export function placedNumbers(names: string[]): number[] {
  return names
    .map(n => /^r_bkg_s_0*(\d+)\.(fits?|fts)(\.fz)?$/i.exec(n)?.[1])
    .filter((n): n is string => n !== undefined)
    .map(Number)
    .sort((a, b) => a - b)
}

/** The picture Siril wrote, among the names in the run folder; null when there is none. */
export function joinedFile(names: string[]): string | null {
  return names.find(n => new RegExp(`^${JOINED_NAME}\\.(fits?|fts)(\\.fz)?$`, 'i').test(n)) ?? null
}

// ── The record ──────────────────────────────────────────────────────────

/** What made a joined picture, kept beside it. */
export interface JoinManifest {
  format: 'astrorepo-mosaic-manifest'
  version: 1
  result: { file: string }
  mosaic: { id: string; name: string; revision: number }
  filter: string
  job: { id: string; title: string; finishedAt: string }
  siril: { program: string; script: string[] }
  panels: { panelId: string; source: string; exposureSec: number | null; frames: number | null }[]
  leftOut: LeftOut[]
}

export function joinManifest(input: { task: JoinTask; file: string; job: { id: string; title: string }; finishedAt: Date; script: string; panels: JoinPanel[]; leftOut: LeftOut[] }): JoinManifest {
  const { task } = input
  return {
    format: 'astrorepo-mosaic-manifest',
    version: 1,
    result: { file: baseName(input.file) },
    mosaic: { id: task.workspaceId, name: task.workspaceName, revision: task.revision },
    filter: task.filter,
    job: { id: input.job.id, title: input.job.title, finishedAt: input.finishedAt.toISOString() },
    siril: { program: task.program, script: input.script.trim().split('\n') },
    panels: input.panels.map(p => ({ panelId: p.panelId, source: p.path, exposureSec: p.exposureSec, frames: p.frames })),
    leftOut: input.leftOut
  }
}
