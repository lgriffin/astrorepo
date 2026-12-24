import { describe, expect, it } from 'vitest'
import { makeEstimateSirilRun, makeOneAtATime, makeOvernightBatch, makeQueueStack, type StackPlaces } from '@astro/application'
import type { StackingSuggestion, TargetFrames } from '@astro/domain'
import { FakeToolHub, FixedClock, FixedJobSettings, InMemoryJobStore, InMemorySirilWorkspace, InMemoryStackCatalogue } from '@astro/testkit'

const NOW = new Date(2026, 11, 24, 18)

/** M 42 and M 31 have colour lights to stack; NGC 7000 has no raw folder; M 1's folder cannot be read. */
function setup(freeBytes: number | null = 1e12) {
  const workspace = new InMemorySirilWorkspace()
  workspace.space = { freeBytes, usedBytes: 0 }
  const stacks = new InMemoryStackCatalogue()
  const suggestions: StackingSuggestion[] = []
  const targets: TargetFrames[] = []
  const captured = new Date(2026, 11, 20, 22)
  const add = (id: string, lights: number) => {
    stacks.addTarget(id, { name: id.toUpperCase() })
    suggestions.push({ kind: 'ready-to-stack', id: `ready-to-stack:${id}`, targetId: id, targetName: id.toUpperCase(), integrationSec: 7200, subCount: lights, nights: 1 })
    targets.push({ targetId: id, targetName: id, subs: [{ exposureSec: 10, capturedAt: captured, filter: null, scope: null, rejected: false }], stacks: [], goalSec: null, processedCount: 0, finalCount: 0 })
    const names = Array.from({ length: lights }, (_, i) => `Light_${i}.fit`)
    workspace.addSource(`/raw/${id}`, ...names.map(name => ({ name })))
    for (const name of names) workspace.describe(`/raw/${id}/${name}`, { width: 1080, height: 1920, colour: true })
  }
  add('m42', 40)
  add('m31', 40)
  add('ngc7000', 0)
  add('m1', 0)
  const places: StackPlaces = id => (id === 'ngc7000' ? null : { sourceDir: `/raw/${id}`, workDir: `/work/${id}` })
  const store = new InMemoryJobStore()
  const clock = new FixedClock(NOW)
  const real = makeEstimateSirilRun({ workspace })
  const estimate: typeof real = async (source, ...rest) => {
    if (source === '/raw/m1') throw new Error('ENOENT: the NAS is off')
    return real(source, ...rest)
  }
  const batch = makeOvernightBatch({
    suggestions: async () => suggestions,
    frames: { listTargetFrames: async () => targets },
    estimate,
    queueStack: makeQueueStack({ estimate, tools: new FakeToolHub().installAll(), stacks, store, clock }),
    places,
    workspace,
    workArea: () => '/work',
    store,
    settings: new FixedJobSettings(),
    clock,
    oneAtATime: makeOneAtATime()
  })
  return { batch, store, workspace, targets }
}

const SCRIPT = 'OSC_Preprocessing_WithoutDBF' as const
const both = [{ targetId: 'm42', script: SCRIPT }, { targetId: 'm31', script: SCRIPT }]

describe('overnight batch', () => {
  it('[OVN-001] Given two targets ready to stack, When planned, Then both are ticked with their script, space and start, and nothing is queued', async () => {
    const { batch, store } = setup()
    const plan = await batch.plan()
    expect(plan.ticked).toEqual(['m42', 'm31'])
    expect(plan.candidates[0]).toMatchObject({ key: 'm42', script: SCRIPT, lights: 40, waitingSec: 7200, blocked: null, stackedAt: null })
    expect(plan.candidates[0].neededBytes).toBeGreaterThan(0)
    expect(plan.forecast.space).toMatchObject({ neededBytes: plan.candidates[0].neededBytes + plan.candidates[1].neededBytes, fits: true })
    expect(plan.forecast.runs.map(r => r.key)).toEqual(['m42', 'm31'])
    expect(await store.list()).toEqual([])
  })

  it('[OVN-002] Given a target with no raw folder and one whose folder cannot be read, When planned, Then each says why and is not ticked', async () => {
    const plan = await setup().batch.plan()
    expect(plan.candidates.map(c => [c.key, c.blocked])).toEqual([
      ['m42', null],
      ['m31', null],
      ['ngc7000', 'This target has no raw folder to stack from.'],
      ['m1', 'Its frames could not be read: ENOENT: the NAS is off']
    ])
  })

  it('[OVN-002] Given a stack already queued, When planned or queued again, Then it is refused as already in Jobs', async () => {
    const { batch, store } = setup()
    await batch.queue([both[0]], 'window')
    const plan = await batch.plan()
    expect(plan.candidates[0].blocked).toBe('Already queued or running in Jobs.')
    expect(plan.ticked).toEqual(['m31'])
    expect((await batch.queue([both[0]], 'window')).refused[0].reason).toBe('Already queued or running in Jobs.')
    expect(await store.list()).toHaveLength(1)
  })

  it('[OVN-002] Given a disk with room for no stack, When planned, Then the reason is the space and nothing is ticked', async () => {
    const plan = await setup(1).batch.plan()
    expect(plan.candidates[0].blocked).toMatch(/short of the space/)
    expect(plan.ticked).toEqual([])
  })

  it('[OVN-002] Given mono lights in two filters, When planned, Then each filter is its own entry, and one with no calibration is not ticked', async () => {
    const { batch, workspace, store } = setup()
    workspace.source.set('/raw/m42', [])
    const settings = { exposureSec: 60, gain: null, sensorTempC: null, capturedAt: null, focalMm: null, pixelUm: null }
    const frame = (name: string, filter: string | null, imageType: string) => {
      workspace.addSource('/raw/m42', { name, imageType })
      workspace.describe(`/raw/m42/${name}`, { width: 1000, height: 1000, colour: false, settings: { ...settings, filter } as never })
    }
    for (let i = 0; i < 5; i++) {
      frame(`ha_${i}.fit`, 'Ha', 'Light')
      frame(`oiii_${i}.fit`, 'OIII', 'Light')
      frame(`flat_${i}.fit`, 'Ha', 'Flat')
      frame(`dark_${i}.fit`, null, 'Dark')
      frame(`bias_${i}.fit`, null, 'Bias')
    }
    const mono = (await batch.plan()).candidates.filter(c => c.targetId === 'm42')
    expect(mono.map(c => [c.key, c.script, c.blocked === null])).toEqual([['m42|ha', 'Mono_Preprocessing', true], ['m42|oiii', 'Mono_Preprocessing', false]])
    expect(mono[1].blocked).toMatch(/needs flats/)
    const { queued } = await batch.queue([{ targetId: 'm42', filter: 'Ha', script: 'Mono_Preprocessing' }], 'now')
    expect(queued[0]).toMatchObject({ timing: 'now', prepare: { filter: 'Ha' } })
    expect((await batch.plan()).candidates.find(c => c.key === 'm42|ha')?.blocked).toBe('Already queued or running in Jobs.')
    expect(await store.list()).toHaveLength(1)
  })

  it('[OVN-010] Given our own run stacked a target, When planned with no newer light, Then it is left unticked, and ticked once there is one', async () => {
    const { batch, store } = setup()
    const { queued } = await batch.queue([both[0]], 'window')
    const finishedAt = new Date(2026, 11, 22, 3)
    const progress = { step: 1, of: 1, key: 'k', label: null, published: ['/work/m42/result.fit'] }
    await store.update(queued[0].id, { state: 'succeeded', startedAt: new Date(2026, 11, 22, 2), finishedAt, progress })
    const plan = await batch.plan()
    expect(plan.candidates[0]).toMatchObject({ blocked: null, stackedAt: finishedAt })
    expect(plan.ticked).toEqual(['m31'])
    await store.update(queued[0].id, { startedAt: new Date(2026, 11, 19, 2) })
    expect((await batch.plan()).ticked).toEqual(['m42', 'm31'])
  })

  it('[OVN-010] Given Ha was stacked and only OIII has newer lights, When planned, Then Ha still counts as stacked', async () => {
    const { batch, store, workspace, targets } = setup()
    workspace.source.set('/raw/m42', [])
    for (const filter of ['Ha', 'OIII']) {
      workspace.addSource('/raw/m42', { name: `${filter}.fit`, imageType: 'Light' })
      workspace.describe(`/raw/m42/${filter}.fit`, { width: 1000, height: 1000, colour: false, settings: { filter } as never })
    }
    const light = (filter: string, day: number) => ({ exposureSec: 60, capturedAt: new Date(2026, 11, day, 22), filter, scope: null, rejected: false })
    targets[0].subs = [light('Ha', 20), light('OIII', 23)]
    const job = await store.add({ kind: 'stack', targetId: 'm42', title: 'Ha', timing: 'window', command: { program: '', args: [], cwd: '' }, prepare: { sourceDir: '', workDir: '', filter: 'Ha' }, spaceDir: '', neededBytes: 1 }, NOW)
    const finishedAt = new Date(2026, 11, 22, 3)
    await store.update(job.id, { state: 'succeeded', startedAt: new Date(2026, 11, 22, 2), finishedAt })
    const stacked = async () => (await batch.plan()).candidates.find(c => c.key === 'm42|ha')?.stackedAt
    expect(await stacked()).toEqual(finishedAt)
    targets[0].subs.push(light('ha', 23))
    expect(await stacked()).toBeNull()
  })

  it('[OVN-002] Given the same stack queued twice at once, When both are worked out, Then one is refused as already in Jobs', async () => {
    const { batch, store } = setup()
    const results = await Promise.all([batch.queue([both[0]], 'window'), batch.queue([both[0]], 'window')])
    expect(results.map(r => r.queued.length)).toEqual([1, 0])
    expect(await store.list()).toHaveLength(1)
  })

  it('[OVN-006] Given work that fails, When more is waiting, Then the next still runs', async () => {
    const run = makeOneAtATime()
    const failed = run(async () => { throw new Error('no') })
    const next = run(async () => 'ran')
    await expect(failed).rejects.toThrow('no')
    expect(await next).toBe('ran')
  })

  it('[OVN-005] Given two ticked stacks, When queued, Then both are window jobs of one batch', async () => {
    const { batch, store } = setup()
    const result = await batch.queue(both, 'window')
    expect(result.refused).toEqual([])
    const jobs = await store.list()
    expect(jobs.map(j => [j.targetId, j.timing, j.batch])).toEqual([['m42', 'window', NOW.toISOString()], ['m31', 'window', NOW.toISOString()]])
  })

  it('[OVN-006] Given a stack that no longer holds, When the batch is queued, Then the others are queued and it is refused with the reason', async () => {
    const { batch } = setup()
    const result = await batch.queue([{ targetId: 'ngc7000', script: SCRIPT }, { targetId: 'm42', script: 'OSC_Preprocessing' }, both[1]], 'window')
    expect(result.queued.map(j => j.targetId)).toEqual(['m31'])
    expect(result.refused.map(r => r.reason)).toEqual(['This target has no raw folder to stack from.', expect.stringContaining('OSC_Preprocessing needs')])
  })

  it('[OVN-003] Given room for one stack but not two, When both are queued, Then the second is refused for the space the first takes', async () => {
    const need = (await setup().batch.plan()).candidates[0].neededBytes
    const { batch } = setup(need * 1.5)
    expect((await batch.plan()).ticked).toEqual(['m42'])
    expect((await batch.forecast([{ key: 'm42', neededBytes: need }, { key: 'm31', neededBytes: need }])).space).toMatchObject({ fits: false, shortBytes: need * 0.5 })
    const result = await batch.queue(both, 'window')
    expect(result.queued).toHaveLength(1)
    expect(result.refused[0].reason).toMatch(/not after the stacks queued before it/)
  })
})
