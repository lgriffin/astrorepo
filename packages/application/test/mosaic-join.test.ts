import { describe, expect, it } from 'vitest'
import {
  JobRefusedError,
  makeAssignCapture,
  makeCreateWorkspace,
  makeDescribeJoins,
  makeJobScheduler,
  makePlaceCaptures,
  makeQueueJoin,
  makeRunJoinJob,
  type PrepareSirilWorkspace
} from '@astro/application'
import { DEFAULT_JOB_SETTINGS, layoutGrid, MANIFEST_SUFFIX, type SkyFile } from '@astro/domain'
import {
  FakeMachine,
  FakeProcessRunner,
  FakeToolHub,
  FixedClock,
  FixedJobSettings,
  gridDefinition,
  InMemoryJobLogs,
  InMemoryJobStore,
  InMemoryJoinArea,
  InMemoryMosaicAssignmentStore,
  InMemoryMosaicStore,
  InMemoryMosaicWorkspaceStore,
  InMemorySolveStore,
  skyFile,
  solvedField,
  type FakeRun
} from '@astro/testkit'

const FOLDER = '/work/mosaics/Test-w1'
const RUN = `${FOLDER}/run`
const PANELS = ['R1C1', 'R1C2', 'R1C3']

/** What Siril leaves in the run folder for each script, unless the test says otherwise. */
type Siril = (script: string, run: FakeRun, area: InMemoryJoinArea) => void

const works: Siril = (script, run, area) => {
  const name = run.command.args[3].split('/').pop() ?? ''
  const count = [...area.texts.keys()].filter(p => /\/s_\d+\.fit$/.test(p)).length
  if (name.startsWith('place-')) area.texts.set(`${RUN}/s_${String(count + 1).padStart(5, '0')}.fit`, script)
  else {
    for (let n = 1; n <= count; n++) area.texts.set(`${RUN}/r_bkg_s_${String(n).padStart(5, '0')}.fit`, '')
    area.texts.set(`${RUN}/joined.fit`, 'the picture')
  }
  run.exit(0)
}

/** A 1 by 3 mosaic with a solved Ha master on each panel, and everything a join needs. */
async function rig(options: { siril?: Siril; targetId?: string | null; freeBytes?: number | null } = {}) {
  const workspaces = new InMemoryMosaicWorkspaceStore()
  const assignments = new InMemoryMosaicAssignmentStore()
  const solves = new InMemorySolveStore()
  const mosaics = new InMemoryMosaicStore()
  const clock = new FixedClock(new Date(2026, 11, 24, 2, 30))
  const grid = gridDefinition({ centre: { raDeg: 180, decDeg: 0 }, rows: 1, columns: 3 })
  await makeCreateWorkspace({ store: workspaces, clock })({ name: 'Test', targetId: options.targetId === undefined ? 'm31' : options.targetId, grid })
  const at = Object.fromEntries(layoutGrid(grid).map(p => [p.id, p.centre]))
  const area = new InMemoryJoinArea()
  const master = async (panelId: string, over: Partial<SkyFile> = {}, solved = true) => {
    const file = skyFile({ path: `/lib/${panelId}.fit`, targetId: 'm31', kind: 'master', capturedAt: null, filter: 'Ha', frames: 100, totalExposureSec: 3600, channels: 1, ...over })
    solves.add(file)
    area.texts.set(file.path, `pixels of ${file.path}`)
    if (solved) await solves.save({ path: file.path, field: solvedField(at[panelId].raDeg, at[panelId].decDeg), source: 'astap', solvedAt: clock.now(), error: null })
    return file.path
  }
  for (const id of PANELS) await master(id)
  const tools = new FakeToolHub().install('siril', 'siril-cli')
  const jobs = new InMemoryJobStore()
  const disk = { freeBytes: options.freeBytes === undefined ? 10 ** 12 : options.freeBytes }
  const workspace = { workAreaSpace: async () => ({ ...disk, usedBytes: 0 }) }
  const placing = { workspaces, assignments, solves, mosaics }
  const describe = makeDescribeJoins({ captures: makePlaceCaptures(placing), solves, tools, jobs, workspace, area, folder: w => `/work/mosaics/${w.name}-${w.id}` })
  const queue = makeQueueJoin({ describe, tools, store: jobs, clock })
  const siril = options.siril ?? works
  const runner = new FakeProcessRunner(run => siril(area.texts.get(run.command.args[3]) ?? '', run, area))
  const logs = new InMemoryJobLogs()
  const scheduler = makeJobScheduler({
    store: jobs,
    settings: new FixedJobSettings(DEFAULT_JOB_SETTINGS),
    machine: new FakeMachine(),
    runner,
    logs,
    workspace,
    prepare: (async () => {
      throw new Error('not for joins')
    }) as PrepareSirilWorkspace,
    readOnlyDirs: () => [],
    clock,
    join: makeRunJoinJob({ area, clock })
  })
  const run = async () => {
    const job = await queue('w1', 'ha|1|2.39', 'now')
    await scheduler.tick()
    await scheduler.idle()
    return (await jobs.get(job.id))!
  }
  return { workspaces, solves, clock, area, master, tools, jobs, disk, describe, queue, runner, logs, scheduler, run, assign: makeAssignCapture({ workspaces, assignments, clock }) }
}

/** Fails the script whose name holds `part`; the rest work. */
const failing =
  (part: string, exitCode: number | null = 1, output = ''): Siril =>
  (script, run, area) => {
    if (!run.command.args[3].includes(part)) return works(script, run, area)
    run.output(output)
    run.exit(exitCode, exitCode === null ? 'siril-cli was killed.' : null)
  }

describe('what a mosaic can be joined into', () => {
  it('[MPJ-001, MPJ-002] Given a solved master on every panel, When described, Then the picture, its masters, where it goes and the free space are given', async () => {
    const r = await rig()
    const found = (await r.describe('w1'))!
    expect(found).toMatchObject({ folder: FOLDER, freeBytes: 10 ** 12, leftOut: [], jobs: [], revision: { revision: 1 }, workspace: { name: 'Test' } })
    expect(found.joins).toHaveLength(1)
    expect(found.joins[0]).toMatchObject({ filter: 'Ha', missing: [], refusal: null })
    expect(found.joins[0].panels[0]).toMatchObject({ panelId: 'R1C1', path: '/lib/R1C1.fit', targetId: 'm31', exposureSec: 3600, frames: 100, sizeBytes: 4_000_000 })
    expect(await r.describe('gone')).toBeNull()
  })

  it('[MPJ-002] Given masters whose headers say less, When described, Then the exposure falls back and the rest is unknown', async () => {
    const r = await rig()
    await r.master('R1C1', { path: '/lib/bare.fit', totalExposureSec: undefined, exposureSec: 9000, frames: undefined, channels: 1 })
    expect((await r.describe('w1'))!.joins[0].panels[0]).toMatchObject({ path: '/lib/bare.fit', exposureSec: 9000, frames: null })
  })

  it('[MPJ-001] Given lights, and masters unsolved, failed, outside, to review or left out by hand, When described, Then no lights are used and each master not used says why', async () => {
    const r = await rig()
    r.solves.add(skyFile({ path: '/lib/lights/L1.fit', targetId: 'm31' }))
    await r.master('R1C1', { path: '/lib/new.fit' }, false)
    await r.master('R1C1', { path: '/lib/bad.fit' }, false)
    await r.solves.save({ path: '/lib/bad.fit', field: null, source: 'astap', solvedAt: r.clock.now(), error: 'No stars.' })
    await r.master('R1C1', { path: '/lib/far.fit' })
    await r.solves.save({ path: '/lib/far.fit', field: solvedField(50, 50), source: 'astap', solvedAt: r.clock.now(), error: null })
    await r.master('R1C1', { path: '/lib/between.fit' })
    await r.solves.save({ path: '/lib/between.fit', field: solvedField(180.3, 0), source: 'astap', solvedAt: r.clock.now(), error: null })
    await r.assign('w1', '/lib/R1C3.fit', { action: 'exclude', reason: 'Trailed' })
    const found = (await r.describe('w1'))!
    expect(found.joins[0].panels.map(p => p.panelId)).toEqual(['R1C1', 'R1C2'])
    const why = Object.fromEntries(found.leftOut.map(l => [l.path, l.why]))
    expect(Object.keys(why).sort()).toEqual(['/lib/R1C3.fit', '/lib/bad.fit', '/lib/between.fit', '/lib/far.fit', '/lib/new.fit'])
    expect(why['/lib/new.fit']).toBe('It is not plate solved yet.')
    expect(why['/lib/bad.fit']).toBe('It could not be plate solved: No stars.')
    expect(why['/lib/far.fit']).toBe('It is outside every panel of this mosaic.')
    expect(why['/lib/between.fit']).toMatch(/check which panel it belongs to/)
    expect(why['/lib/R1C3.fit']).toBe('Left out: Trailed')
  })

  it('[MPJ-005] Given a master the library has but the disk does not, When described or queued, Then it is left out as missing before anything is confirmed', async () => {
    const r = await rig()
    r.area.texts.delete('/lib/R1C3.fit')
    const found = (await r.describe('w1'))!
    expect(found.joins[0].panels.map(p => p.panelId)).toEqual(['R1C1', 'R1C2'])
    expect(found.leftOut).toEqual([expect.objectContaining({ path: '/lib/R1C3.fit', why: 'Its file is missing or cannot be read. Scan the library again if it has moved.' })])
    r.area.texts.delete('/lib/R1C2.fit')
    await expect(r.queue('w1', 'ha|1|2.39', 'now')).rejects.toThrow(/can no longer be joined/)
  })

  it('[MPJ-010] Given a picture this app joined, on this mosaic or another, When described, Then it is not offered to be joined again', async () => {
    const r = await rig()
    await r.master('R1C1', { path: `${FOLDER}/Test_Ha_r1_3panels.fit`, totalExposureSec: 99999 })
    await r.master('R1C1', { path: '\\WORK\\Mosaics\\old-w9\\x.fit', totalExposureSec: 99999 })
    const found = (await r.describe('w1'))!
    expect(found.joins[0].panels[0].path).toBe('/lib/R1C1.fit')
    expect([...found.joins[0].leftOut, ...found.leftOut]).toEqual([])
    // A folder that only starts with the same letters is not the app's.
    await r.master('R1C1', { path: '/work/mosaics-mine/x.fit', totalExposureSec: 99999 })
    expect((await r.describe('w1'))!.joins[0].panels[0].path).toBe('/work/mosaics-mine/x.fit')
  })
})

describe('queueing a join', () => {
  it('[MPJ-004] Given a join the user confirmed, When queued, Then the job holds the masters worked out again, the disk it needs and its timing', async () => {
    const r = await rig()
    await r.master('R1C2', { path: '/lib/deeper.fit', totalExposureSec: 7200 })
    const job = await r.queue('w1', 'ha|1|2.39', 'window')
    expect(job).toMatchObject({ kind: 'join', targetId: 'm31', title: 'Join 3 panels of Test (Ha)', timing: 'window', state: 'queued', prepare: null, spaceDir: FOLDER })
    expect(job.command).toMatchObject({ program: 'siril-cli', cwd: FOLDER })
    expect(job.neededBytes).toBe((await r.describe('w1'))!.joins[0].neededBytes)
    expect(job.join).toMatchObject({ workspaceId: 'w1', workspaceName: 'Test', revision: 1, filter: 'Ha', program: 'siril-cli', folder: FOLDER, name: 'Test_Ha_r1_3panels' })
    expect(job.join?.panels.map(p => p.path)).toEqual(['/lib/R1C1.fit', '/lib/deeper.fit', '/lib/R1C3.fit'])
    expect(job.join?.leftOut.map(l => l.path)).toEqual(['/lib/R1C2.fit'])
  })

  it('[MPJ-004] Given a mosaic drawn without a target, When a join is queued, Then it is filed under its first master', async () => {
    const r = await rig({ targetId: null })
    await r.assign('w1', '/lib/R1C1.fit', { action: 'assign', panelId: 'R1C1' })
    expect((await r.queue('w1', 'ha|1|2.39', 'now')).targetId).toBe('m31')
  })

  it('[MPJ-005] Given no Siril, a disk short or silent, a join already in hand, or masters gone, When queued, Then it is refused with the reason and nothing is added', async () => {
    const refused = async (r: Awaited<ReturnType<typeof rig>>, key = 'ha|1|2.39', id = 'w1') => {
      const before = (await r.jobs.list()).length
      const error = await r.queue(id, key, 'now').then(() => null, e => e)
      expect(error).toBeInstanceOf(JobRefusedError)
      expect((await r.jobs.list()).length).toBe(before)
      return error.message as string
    }
    const none = await rig()
    none.tools.found.clear()
    expect(await refused(none)).toMatch(/^Siril was not found/)
    expect(await refused(await rig({ freeBytes: null }))).toMatch(/does not report its free space/)
    expect(await refused(await rig({ freeBytes: 1000 }))).toMatch(/short of the space/)
    const exact = await rig()
    exact.disk.freeBytes = (await exact.describe('w1'))!.joins[0].neededBytes
    expect((await exact.describe('w1'))!.joins[0].refusal).toBeNull()

    const busy = await rig()
    const first = await busy.queue('w1', 'ha|1|2.39', 'window')
    expect(await refused(busy)).toBe('This mosaic already has a join waiting in Jobs.')
    await busy.jobs.update(first.id, { state: 'running' })
    expect(await refused(busy)).toBe('This mosaic already has a join running in Jobs.')
    await busy.jobs.update(first.id, { state: 'failed' })
    expect((await busy.queue('w1', 'ha|1|2.39', 'now')).state).toBe('queued')

    expect(await refused(busy, 'oiii|1|2.39')).toMatch(/no longer be joined/)
    expect(await refused(busy, 'ha|1|2.39', 'gone')).toMatch(/no longer exists/)
  })

  it('[MPJ-011] Given joins of this mosaic and of others, When described, Then only its own are listed, newest first', async () => {
    const r = await rig()
    const one = await r.queue('w1', 'ha|1|2.39', 'now')
    await r.jobs.update(one.id, { state: 'failed' })
    r.clock.set(new Date(2026, 11, 25).toISOString())
    const two = await r.queue('w1', 'ha|1|2.39', 'now')
    await r.jobs.add({ ...two, join: { ...two.join!, workspaceId: 'w2' } }, r.clock.now())
    await r.jobs.add({ ...two, kind: 'stack', join: null }, r.clock.now())
    expect((await r.describe('w1'))!.jobs.map(j => j.id)).toEqual([two.id, one.id])
  })
})

describe('running a join', () => {
  it('[MPJ-006, MPJ-008] Given a queued join, When it runs, Then each panel is placed, the panels are joined, and the picture is published with its record and no working copies', async () => {
    const r = await rig()
    const job = await r.run()
    expect(job).toMatchObject({ state: 'succeeded', exitCode: 0, note: 'Joined R1C1, R1C2 and R1C3.' })
    const picture = `${FOLDER}/Test_Ha_r1_3panels.fit`
    expect(job.progress).toMatchObject({ step: 4, of: 4, published: [picture] })
    expect(r.runner.runs.map(x => x.command)).toEqual(['place-R1C1', 'place-R1C2', 'place-R1C3', 'join'].map(n => ({ program: 'siril-cli', args: ['-d', RUN, '-s', `${RUN}/${n}.ssf`], cwd: RUN })))
    expect(r.area.texts.get(picture)).toBe('the picture')
    const record = JSON.parse(r.area.texts.get(`${picture}${MANIFEST_SUFFIX}`)!)
    expect(record).toMatchObject({ result: { file: 'Test_Ha_r1_3panels.fit' }, job: { id: job.id, title: job.title }, leftOut: [] })
    expect(record.panels.map((p: { source: string }) => p.source)).toEqual(['/lib/R1C1.fit', '/lib/R1C2.fit', '/lib/R1C3.fit'])
    expect(record.siril.script).toContain('seqsubsky s_ 1')
    expect([...r.area.texts.keys()].filter(p => p.startsWith(RUN))).toEqual([])
    // The masters are as they were.
    for (const id of PANELS) expect(r.area.texts.get(`/lib/${id}.fit`)).toBe(`pixels of /lib/${id}.fit`)
    const log = r.logs.text.get(job.id)!
    expect(log).toContain('── Step 1 of 4: place R1C1, /lib/R1C1.fit')
    expect(log).toContain('── Step 4 of 4: join R1C1, R1C2 and R1C3')
    expect(log).toContain(`Published ${picture}.`)
  })

  it('[MPJ-008] Given a picture already joined, When joined again, Then the first is kept and the new one takes the next name', async () => {
    const r = await rig()
    await r.run()
    const second = await r.run()
    expect(second.progress?.published).toEqual([`${FOLDER}/Test_Ha_r1_3panels_2.fit`])
    expect(r.area.texts.has(`${FOLDER}/Test_Ha_r1_3panels.fit`)).toBe(true)
  })

  it('[MPJ-012] Given the app closed after the picture was published, When the join is queued again, Then that picture is its result and no second one is made', async () => {
    const r = await rig()
    const first = await r.run()
    const runs = r.runner.runs.length
    await r.jobs.update(first.id, { state: 'queued', note: null, progress: null })
    await r.scheduler.tick()
    await r.scheduler.idle()
    const again = (await r.jobs.get(first.id))!
    expect(again).toMatchObject({ state: 'succeeded', note: 'Joined R1C1, R1C2 and R1C3.', progress: { step: 4, of: 4, published: [`${FOLDER}/Test_Ha_r1_3panels.fit`] } })
    expect(r.logs.text.get(first.id)).toContain(`The picture was already published as ${FOLDER}/Test_Ha_r1_3panels.fit.`)
    expect(r.runner.runs).toHaveLength(runs)
    expect([...r.area.texts.keys()].filter(p => p.startsWith(FOLDER) && p.endsWith('.fit'))).toHaveLength(1)
  })

  it('[MPJ-007] Given a panel at the edge that Siril cannot place, When joined, Then it is not in the picture, the rest are, and the job and record name it', async () => {
    const r = await rig({ siril: failing('place-R1C1') })
    const job = await r.run()
    expect(job).toMatchObject({ state: 'succeeded', note: "Joined R1C2 and R1C3. R1C1 could not be used; the job's log says why." })
    const record = JSON.parse(r.area.texts.get(`${job.progress!.published![0]}${MANIFEST_SUFFIX}`)!)
    expect(record.panels.map((p: { panelId: string }) => p.panelId)).toEqual(['R1C2', 'R1C3'])
    expect(record.leftOut).toEqual([{ path: '/lib/R1C1.fit', panelId: 'R1C1', why: 'Siril could not place it on the sky: Siril stopped with exit code 1' }])
    // The panels that were placed are numbered without a gap.
    expect(r.logs.text.get(job.id)).toContain('R1C1 is left out: Siril could not place it on the sky: Siril stopped with exit code 1')
  })

  it('[MPJ-007] Given a panel in the middle, or all but one, that Siril cannot place, When joined, Then the job fails and nothing is published', async () => {
    const middle = await rig({ siril: failing('place-R1C2', null) })
    const job = await middle.run()
    expect(job).toMatchObject({ state: 'failed', note: "Without R1C2 the other panels no longer all overlap, so nothing was joined. R1C2 could not be used; the job's log says why." })
    expect(middle.logs.text.get(job.id)).toContain('siril-cli was killed.')
    expect([...middle.area.texts.keys()].filter(p => p.startsWith(FOLDER))).toEqual([])
    const one = await rig({ siril: (s, run, area) => (run.command.args[3].includes('R1C3') ? works(s, run, area) : failing('place-')(s, run, area)) })
    expect((await one.run()).note).toBe("Fewer than two panels could be placed on the sky, so nothing was joined. R1C1 and R1C2 could not be used; the job's log says why.")
  })

  it('[MPJ-007] Given a master gone since it was queued, When joined, Then that panel is left out as missing and the rest go on', async () => {
    const r = await rig()
    const { id } = await r.queue('w1', 'ha|1|2.39', 'now')
    r.area.texts.delete('/lib/R1C3.fit')
    await r.scheduler.tick()
    await r.scheduler.idle()
    const job = (await r.jobs.get(id))!
    expect(job.note).toBe("Joined R1C1 and R1C2. R1C3 could not be used; the job's log says why.")
    const record = JSON.parse(r.area.texts.get(`${job.progress!.published![0]}${MANIFEST_SUFFIX}`)!)
    expect(record.leftOut[0].why).toMatch(/^It could not be copied into the work area: ENOENT/)
    expect(r.logs.text.get(job.id)).toContain('It could not be copied into the work area: ENOENT')
    expect(r.runner.runs).toHaveLength(3)
  })

  it('[MPJ-007] Given a panel Siril drops while laying them on one sky, When joined, Then the picture does not claim it, and one with a single panel left is refused', async () => {
    const dropping = (kept: number): Siril => (s, run, area) => {
      works(s, run, area)
      if (run.command.args[3].endsWith('join.ssf')) for (let n = kept + 1; n <= 3; n++) area.texts.delete(`${RUN}/r_bkg_s_0000${n}.fit`)
    }
    const r = await rig({ siril: dropping(2) })
    const job = await r.run()
    expect(job).toMatchObject({ state: 'succeeded', note: 'Joined R1C1 and R1C2. Siril dropped R1C3 while joining.' })
    const record = JSON.parse(r.area.texts.get(`${job.progress!.published![0]}${MANIFEST_SUFFIX}`)!)
    expect(record.leftOut).toEqual([{ path: '/lib/R1C3.fit', panelId: 'R1C3', why: 'Siril dropped it while laying the panels on one sky.' }])
    const single = await rig({ siril: dropping(1) })
    expect(await single.run()).toMatchObject({ state: 'failed', note: 'Siril laid fewer than two panels on one sky, so its picture is not a join.' })
    expect([...single.area.texts.keys()].filter(p => p.startsWith(FOLDER))).toEqual([])
  })

  it('[MPJ-009] Given Siril failing at the join, or leaving no picture, When it ends, Then the job fails saying why, nothing is published and the working copies are gone', async () => {
    const failed = await rig({ siril: failing('join.ssf', 1, 'log: Out of memory, aborting\n') })
    const job = await failed.run()
    expect(job.state).toBe('failed')
    expect(job.note).toMatch(/^Joining the panels failed: Siril stopped with exit code 1\. Siril ran out of memory\./)
    expect([...failed.area.texts.keys()].filter(p => p.startsWith(FOLDER))).toEqual([])
    const empty = await rig({ siril: (s, run, area) => (run.command.args[3].endsWith('join.ssf') ? run.exit(0) : works(s, run, area)) })
    expect(await empty.run()).toMatchObject({ state: 'failed', note: 'Siril finished, but left no joined picture.' })
  })

  it('[MPJ-009] Given a join cancelled while a panel is placed or while joining, When it stops, Then it is cancelled, not published, and starts nothing more', async () => {
    for (const part of ['place-R1C2', 'join.ssf']) {
      const r = await rig({ siril: (s, run, area) => (run.command.args[3].includes(part) ? undefined : works(s, run, area)) })
      const { id } = await r.queue('w1', 'ha|1|2.39', 'now')
      await r.scheduler.tick()
      while (!r.runner.last?.command.args[3].includes(part)) await new Promise(resolve => setTimeout(resolve, 0))
      const runs = r.runner.runs.length
      expect(await r.scheduler.cancel(id)).toMatchObject({ state: 'cancelled', note: 'Cancelled while it ran.' })
      expect(r.runner.runs).toHaveLength(runs)
      expect([...r.area.texts.keys()].filter(p => p.startsWith(FOLDER))).toEqual([])
    }
  })

  it('[MPJ-009] Given working copies that cannot be removed, When the join ends, Then its picture is kept and the log says they are not removed', async () => {
    const r = await rig()
    const clear = r.area.clear.bind(r.area)
    let calls = 0
    r.area.clear = async folder => (++calls > 1 ? Promise.reject(new Error('in use')) : clear(folder))
    const job = await r.run()
    expect(job.state).toBe('succeeded')
    expect(r.logs.text.get(job.id)).toContain('The working copies could not be removed: in use')
  })

  it('[MPJ-009] Given a join job with no panels, When it runs, Then it fails rather than running Siril', async () => {
    const r = await rig()
    const job = await r.queue('w1', 'ha|1|2.39', 'now')
    const bare = await r.jobs.add({ ...job, join: null }, new Date(2026, 11, 1))
    await r.scheduler.tick()
    await r.scheduler.idle()
    expect(await r.jobs.get(bare.id)).toMatchObject({ state: 'failed', note: 'This job has no panels to join.' })
    expect(await makeRunJoinJob({ area: r.area, clock: r.clock })({ ...job, join: null }, {} as never)).toEqual({ state: 'failed', note: 'This job has no panels to join.' })
    expect(r.runner.runs).toEqual([])
  })
})
