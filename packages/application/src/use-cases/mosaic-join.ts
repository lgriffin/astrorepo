import {
  joinedFile,
  joinedName,
  joinManifest,
  joinScript,
  MIN_JOIN_PANELS,
  parentDir,
  panelCopyName,
  placedNumbers,
  placePanelScript,
  planJoins,
  sirilStackCommand,
  touchingPanels,
  type Job,
  type JobTiming,
  type JoinCandidate,
  type JoinPanel,
  type JoinPlan,
  type JoinTask,
  type LeftOut,
  type PanelJoin,
  type SkyFile
} from '@astro/domain'
import type { Clock } from '../ports/clock'
import type { JobStore } from '../ports/jobs'
import type { JoinArea } from '../ports/mosaic-join'
import type { StoredRevision, WorkspaceRecord } from '../ports/mosaic-workspace'
import type { SirilWorkspace } from '../ports/siril-workspace'
import type { SolveStore } from '../ports/sky-geometry'
import type { ToolHub } from '../ports/tool-hub'
import type { Capture, CapturePlacements, PlaceCaptures } from './mosaic-placement'
import { JobRefusedError } from './queue-jobs'
import type { SolveJobIO } from './sky-geometry'

export interface JoinPlanDeps {
  captures: PlaceCaptures
  /** The same index the captures come from, for each master's frames, exposure and colour planes. */
  solves: Pick<SolveStore, 'files'>
  tools: Pick<ToolHub, 'locate'>
  jobs: Pick<JobStore, 'list'>
  workspace: Pick<SirilWorkspace, 'workAreaSpace'>
  area: Pick<JoinArea, 'missing'>
  /** The mosaic's own folder in the work area. */
  folder: (workspace: WorkspaceRecord) => string
}

export interface PlannedJoin extends PanelJoin {
  /** Why this join cannot be queued now, in the page's words; null when it can. */
  refusal: string | null
}

export interface MosaicJoins {
  workspace: WorkspaceRecord
  revision: StoredRevision
  joins: PlannedJoin[]
  leftOut: LeftOut[]
  /** Where pictures go. */
  folder: string
  /** The free space there; null when the disk will not say. */
  freeBytes: number | null
  /** This mosaic's joins in the queue and finished ones, newest first. */
  jobs: Job[]
}

export type DescribeJoins = (workspaceId: string) => Promise<MosaicJoins | null>

/** Whether a path is inside a folder, on Windows or elsewhere. */
const within = (folder: string, path: string) => {
  const plain = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  return plain(path).startsWith(`${plain(folder)}/`)
}

/**
 * Every master of the mosaic as a candidate, but for pictures this app joined, which hold the
 * panels already (MPJ-010). Those are all in the folder the mosaics' own folders share, so one
 * joined before its mosaic was renamed, or on another mosaic, is known too. A master the index has
 * but the disk does not is left out here, so the user sees it before confirming (MPJ-005).
 */
async function candidates(placed: CapturePlacements, files: SkyFile[], folder: string, area: JoinPlanDeps['area']): Promise<JoinCandidate[]> {
  const byPath = new Map(files.map(f => [f.path, f]))
  const candidate = (c: Capture, panelId: string | null, refused: string | null): JoinCandidate => {
    const file = byPath.get(c.anchorPath)
    return {
      path: c.anchorPath,
      targetId: c.targetId,
      panelId,
      refused: refused ?? (gone.has(c.anchorPath) ? 'Its file is missing or cannot be read. Scan the library again if it has moved.' : null),
      filter: file?.filter ?? null,
      field: c.field,
      exposureSec: file?.totalExposureSec ?? file?.exposureSec ?? null,
      frames: file?.frames ?? null,
      channels: file?.channels ?? null,
      sizeBytes: file?.sizeBytes ?? 0
    }
  }
  const own = (c: Capture) => c.kind === 'master' && !within(parentDir(folder).dir, c.anchorPath)
  const gone = new Set(await area.missing(placed.placed.map(p => p.capture).filter(own).map(c => c.anchorPath)))
  return [
    ...placed.placed.filter(p => own(p.capture)).map(p => candidate(p.capture, p.assignment.panelId, p.assignment.state === 'accepted' ? null : (p.assignment.note ?? 'Its place on the mosaic is not settled yet.'))),
    ...placed.outside.filter(p => own(p.capture)).map(p => candidate(p.capture, null, 'It is outside every panel of this mosaic.')),
    ...placed.unsolved.filter(own).map(c => candidate(c, null, c.solveError ? `It could not be plate solved: ${c.solveError}` : 'It is not plate solved yet.'))
  ]
}

/** The script that puts the panels together, in the run folder; the job shows it as its command. */
const JOIN_SCRIPT = 'join.ssf'

const ACTIVE: Job['state'][] = ['queued', 'running']

/**
 * What a mosaic's masters can be joined into, on its latest revision (MPJ-001 to MPJ-003): each
 * filter's picture, the master it uses for each panel, what stays out and why, the disk it needs,
 * and why it cannot be queued when it cannot (MPJ-005). Nothing is written.
 */
export function makeDescribeJoins(deps: JoinPlanDeps): DescribeJoins {
  return async workspaceId => {
    const placed = await deps.captures(workspaceId)
    if (!placed) return null
    const folder = deps.folder(placed.workspace)
    const [files, tools, all, space] = await Promise.all([deps.solves.files(), deps.tools.locate(), deps.jobs.list(), deps.workspace.workAreaSpace(folder)])
    const plan: JoinPlan = planJoins(await candidates(placed, files, folder, deps.area), placed.revision.panels.map(p => p.id))
    const jobs = all.filter(j => j.kind === 'join' && j.join?.workspaceId === workspaceId).reverse()
    const siril = tools.find(t => t.id === 'siril')?.path
    const busy = jobs.find(j => ACTIVE.includes(j.state))
    const refusal = (join: PanelJoin): string | null => {
      if (!siril) return 'Siril was not found. Set where siril-cli is in Settings → Tools.'
      if (busy) return `This mosaic already has a join ${busy.state === 'running' ? 'running' : 'waiting'} in Jobs.`
      if (space.freeBytes === null) return "The work area's disk does not report its free space, so the join could fill it."
      if (join.neededBytes > space.freeBytes) return "The work area's disk is short of the space this join needs."
      return null
    }
    return { workspace: placed.workspace, revision: placed.revision, joins: plan.joins.map(j => ({ ...j, refusal: refusal(j) })), leftOut: plan.leftOut, folder, freeBytes: space.freeBytes, jobs }
  }
}

export interface QueueJoinDeps {
  describe: DescribeJoins
  tools: Pick<ToolHub, 'locate'>
  store: JobStore
  clock: Clock
}

export type QueueJoin = (workspaceId: string, key: string, timing: JobTiming) => Promise<Job>

/**
 * Queues one join the user confirmed (MPJ-004). The plan is worked out again from the index and
 * the disk, so a join only ever uses masters the mosaic still has.
 */
export function makeQueueJoin(deps: QueueJoinDeps): QueueJoin {
  return async (workspaceId, key, timing) => {
    const found = await deps.describe(workspaceId)
    if (!found) throw new JobRefusedError('That mosaic no longer exists.')
    const join = found.joins.find(j => j.key === key)
    if (!join) throw new JobRefusedError('These masters can no longer be joined: fewer than two touching panels have one with this filter.')
    const program = (await deps.tools.locate()).find(t => t.id === 'siril')?.path
    if (join.refusal || !program) throw new JobRefusedError(join.refusal ?? 'Siril was not found. Set where siril-cli is in Settings → Tools.')
    const { workspace, revision, folder } = found
    const task: JoinTask = {
      workspaceId,
      workspaceName: workspace.name,
      revision: revision.revision,
      filter: join.filter,
      program,
      folder,
      name: joinedName(workspace.name, join.filter, revision.revision, join.panels.length),
      panels: join.panels,
      leftOut: join.leftOut
    }
    return deps.store.add(
      {
        kind: 'join',
        // A mosaic drawn without a target still files its job under one: its first master's.
        targetId: workspace.targetId ?? join.panels[0].targetId,
        title: `Join ${join.panels.length} panels of ${workspace.name} (${join.filter})`,
        timing,
        command: sirilStackCommand(program, JOIN_SCRIPT, folder),
        prepare: null,
        spaceDir: folder,
        neededBytes: join.neededBytes,
        join: task
      },
      deps.clock.now()
    )
  }
}

// ── Running a join ──────────────────────────────────────────────────────

export type RunJoinJob = (job: Job, io: SolveJobIO) => Promise<{ state: 'succeeded' | 'failed'; note: string | null; published?: string[] }>

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error))
const listed = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`)

/**
 * Runs a queued join (MPJ-006 to MPJ-009). Each master is copied into the run folder and placed on
 * the sky by Siril on its own, so one that Siril cannot place is left out by name and the rest go
 * on. The picture is published, with its record, only when Siril finished it; the working copies
 * are removed however the run ends.
 */
export function makeRunJoinJob(deps: { area: JoinArea; clock: Clock }): RunJoinJob {
  const work = async (job: Job, task: JoinTask, io: SolveJobIO): ReturnType<RunJoinJob> => {
    const { folder } = task
    const steps = task.panels.length + 1
    // The app can close after the picture is published but before the job is marked done (MPJ-012).
    const before = await deps.area.published(folder, job.id)
    if (before) {
      await io.progress(steps, steps, null)
      io.log(`The picture was already published as ${before.path}.\n`)
      return { state: 'succeeded', note: `Joined ${listed(before.manifest.panels.map(p => p.panelId))}.`, published: [before.path] }
    }
    const runDir = await deps.area.begin(folder)
    const leftOut: LeftOut[] = [...task.leftOut]
    /** The panels saved as images 1, 2, … of the sequence, in that order. */
    const placed: JoinPanel[] = []
    const siril = async (name: string, script: string) => {
      const run = await io.run(sirilStackCommand(task.program, await deps.area.writeScript(folder, name, script), runDir))
      return run.exitCode === 0 ? null : (run.error ?? `Siril stopped with exit code ${run.exitCode ?? 'unknown'}`)
    }
    const stopped = { state: 'failed' as const, note: null }

    for (let i = 0; i < task.panels.length; i++) {
      const panel = task.panels[i]
      if (io.cancelled()) return stopped
      await io.progress(i, steps, `place ${panel.panelId}`)
      io.log(`── Step ${i + 1} of ${steps}: place ${panel.panelId}, ${panel.path}\n`)
      const copy = panelCopyName(panel.path, i)
      const failure = await deps.area.stage(folder, panel.path, copy).then(
        async () => {
          const reason = await siril(`place-${panel.panelId}.ssf`, placePanelScript(panel, copy, placed.length + 1))
          return reason === null ? null : `Siril could not place it on the sky: ${reason}`
        },
        error => `It could not be copied into the work area: ${reasonOf(error)}`
      )
      if (io.cancelled()) return stopped
      if (failure === null) placed.push(panel)
      else {
        leftOut.push({ path: panel.path, panelId: panel.panelId, why: failure })
        io.log(`${panel.panelId} is left out: ${failure}\n\n`)
      }
    }
    const names = (panels: JoinPanel[]) => listed(panels.map(p => p.panelId))
    const lost = task.panels.filter(p => !placed.includes(p))
    const without = lost.length > 0 ? ` ${names(lost)} could not be used; the job's log says why.` : ''
    if (placed.length < MIN_JOIN_PANELS) return { state: 'failed', note: `Fewer than two panels could be placed on the sky, so nothing was joined.${without}` }
    // With a panel gone, the rest may no longer hang together.
    if (touchingPanels(placed).length < placed.length) return { state: 'failed', note: `Without ${names(lost)} the other panels no longer all overlap, so nothing was joined.${without}` }

    await io.progress(task.panels.length, steps, 'join the panels')
    io.log(`── Step ${steps} of ${steps}: join ${names(placed)}\n`)
    const script = joinScript(placed)
    const failure = await siril(JOIN_SCRIPT, script)
    if (io.cancelled()) return stopped
    if (failure !== null) return { state: 'failed', note: `Joining the panels failed: ${failure}.${without}` }
    const files = await deps.area.files(folder)
    const picture = joinedFile(files)
    if (!picture) return { state: 'failed', note: `Siril finished, but left no joined picture.${without}` }
    const numbers = placedNumbers(files)
    const inPicture = placed.filter((_, i) => numbers.includes(i + 1))
    const dropped = placed.filter(p => !inPicture.includes(p))
    if (inPicture.length < MIN_JOIN_PANELS) return { state: 'failed', note: `Siril laid fewer than two panels on one sky, so its picture is not a join.${without}` }
    leftOut.push(...dropped.map(p => ({ path: p.path, panelId: p.panelId, why: 'Siril dropped it while laying the panels on one sky.' })))
    const path = await deps.area.publish(folder, picture, task.name, file => joinManifest({ task, file, job, finishedAt: deps.clock.now(), script, panels: inPicture, leftOut }))
    await io.progress(steps, steps, null)
    const missed = dropped.length > 0 ? ` Siril dropped ${names(dropped)} while joining.` : ''
    io.log(`\nPublished ${path}.\n`)
    return { state: 'succeeded', note: `Joined ${names(inPicture)}.${without}${missed}`, published: [path] }
  }

  return async (job, io) => {
    if (!job.join) return { state: 'failed', note: 'This job has no panels to join.' }
    try {
      return await work(job, job.join, io)
    } finally {
      // Working copies left behind are cleared by the next join, so failing to remove them now loses nothing.
      await deps.area.clear(job.join.folder).catch(error => io.log(`The working copies could not be removed: ${reasonOf(error)}\n`))
    }
  }
}
