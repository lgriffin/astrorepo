import { describe, expect, it } from 'vitest'
import { forecastBatch, batchSpace, latestBatch, DEFAULT_JOB_SETTINGS, type Job } from '@astro/domain'
import type { BatchCandidate, BatchForecast } from '@astro/application'
import { toOvernightForecastView, toOvernightPlanView, toOvernightQueueResult, toOvernightReportView } from '../../src/main/adapters/overnight-presenter'
import { plansTonight, tickedRuns, toggled, OVERNIGHT_PLAN_LINK } from '../../src/shared/overnight'
import { locate } from '../../src/shared/navigation'

const GB = 1024 ** 3
const NOW = new Date(2026, 11, 24, 18)
const candidate = (key: string, over: Partial<BatchCandidate> = {}): BatchCandidate => ({
  key, targetId: key, targetName: key.toUpperCase(), filter: null, lights: 240, waitingSec: 3 * 3600, kind: 'ready-to-stack',
  script: 'OSC_Preprocessing', neededBytes: 50 / 3 * GB, blocked: null, stackedAt: null, ...over
})
const forecast = (keys: string[], free: number | null = 200 * GB, reserved = 0): BatchForecast => {
  const runs = keys.map(key => ({ key, neededBytes: 50 / 3 * GB }))
  return { space: batchSpace(runs, reserved, free), runs: forecastBatch({ now: NOW, settings: DEFAULT_JOB_SETTINGS, jobs: [], runs, history: [] }) }
}

describe('overnight presenter', () => {
  it('[OVN-001] Given a plan, When shown, Then each target reads as a sentence with its script and space', () => {
    const view = toOvernightPlanView({ candidates: [candidate('m42'), candidate('m31', { filter: 'Ha', kind: 'restack', stackedAt: new Date(2026, 11, 24, 3) })], ticked: ['m42'], forecast: forecast(['m42']) }, NOW)
    expect(view.candidates[0]).toMatchObject({ title: 'M42', detail: '3 h never stacked · 240 lights · OSC_Preprocessing · needs 16.7 GB', stacked: null })
    expect(view.candidates[1]).toMatchObject({ title: 'M31 (Ha)', stacked: 'Stacked at 03:00 today, with no new lights since. The stack is in its work folder.' })
    expect(view.forecast.summary).toBe('It runs in the next run window, done by about 02:25 tomorrow.')
  })

  it('[OVN-004] Given three stacks and time for two, When shown, Then it says one waits and offers a wider window', () => {
    const view = toOvernightForecastView(forecast(['a', 'b', 'c']), NOW)
    expect(view.summary).toBe('2 of 3 start in the next run window. The window closes before the last one, so it waits for a later night.')
    expect(view.spills).toBe(true)
    expect(view.starts.a).toBe('Starts about 02:00 tomorrow, takes about 25 min.')
    expect(toOvernightForecastView(forecast(['a', 'b']), NOW)).toMatchObject({ spills: false, summary: 'All 2 run in the next run window, done by about 02:50 tomorrow.' })
    expect(toOvernightForecastView(forecast([]), NOW).summary).toBeNull()
  })

  it('[OVN-004] Given the headless server, When shown, Then it promises no start from the run window', () => {
    const view = toOvernightForecastView(forecast(['a', 'b', 'c']), NOW, false)
    expect(view).toMatchObject({ spills: false, starts: {} })
    expect(view.summary).toContain('choose Run as soon as possible')
  })

  it('[OVN-003] Given a disk that is short or does not report its space, When shown, Then it says it cannot queue and why', () => {
    expect(toOvernightForecastView(forecast(['a'], 10 * GB, 5 * GB), NOW)).toMatchObject({ fits: false, space: expect.stringContaining('11.7 GB more than the disk has after the 5.0 GB that stacks and joins already in Jobs need') })
    expect(toOvernightForecastView(forecast(['a'], null), NOW)).toMatchObject({ fits: false, space: expect.stringContaining('does not report') })
  })

  it('[OVN-006] Given a refused stack, When shown, Then it is named with its reason', () => {
    const refused = [{ request: { targetId: 'm42', filter: 'Ha', script: 'Mono_Preprocessing' as const }, reason: 'No room.' }]
    expect(toOvernightQueueResult({ queued: [], refused }, () => 'M 42')).toEqual({ queued: 0, refused: [{ title: 'M 42 (Ha)', reason: 'No room.' }] })
  })

  it('[OVN-007] Given a success, a failure, an empty stack and one waiting, When reported, Then each says how it went', () => {
    const job = (id: string, over: Partial<Job>): Job => ({
      id, kind: 'stack', targetId: 'm42', title: `Stack ${id}`, timing: 'window', state: 'succeeded', command: { program: 's', args: [], cwd: '' }, prepare: null, spaceDir: '', neededBytes: 1,
      queuedAt: new Date(2026, 11, 23, 20), startedAt: new Date(2026, 11, 24, 2), finishedAt: new Date(2026, 11, 24, 2, 40), exitCode: 0, note: null, attempts: 1, progress: null, batch: 'b', ...over
    })
    const progress = (published: string[]) => ({ step: 1, of: 1, key: 'k', label: null, published })
    const report = latestBatch([
      job('a', { progress: progress(['D:/work/result.fit']) }),
      job('b', { state: 'failed', exitCode: 1, note: 'Not enough stars.' }),
      job('c', { progress: progress([]) }),
      job('d', { state: 'queued', startedAt: null, finishedAt: null }),
      job('e', { state: 'running', finishedAt: null, startedAt: new Date(2026, 11, 24, 17) }),
      job('f', { state: 'cancelled', startedAt: null })
    ])!
    const view = toOvernightReportView(report, NOW)
    expect(view.headline).toBe('1 of 6 stacks succeeded, 1 failed, 1 left no stack, 1 cancelled, 1 running, 1 waiting.')
    expect(view).toMatchObject({ problems: true, onHome: true })
    expect(view.runs.map(r => r.outcomeLabel)).toEqual(['Succeeded', 'Failed', 'No stack found', 'Waiting', 'Running', 'Cancelled'])
    expect(view.runs[0]).toMatchObject({ when: 'Started at 02:00 today, ran 40 min.', outputs: ['D:/work/result.fit'] })
    expect(view.runs[1].note).toBe('Not enough stars.')
    expect(view.runs.slice(3).map(r => r.when)).toEqual(['Waits for the run window.', 'Started at 17:00 today, running for 1 h.', 'Never started.'])
  })

  it('[OVN-005] Given ticks pressed in any order, When queued, Then the runs go in the plan order and never a blocked one', () => {
    const list = [{ key: 'a', script: 'S', blocked: null }, { key: 'b', script: 'S', blocked: null }, { key: 'c', script: 'S', blocked: 'no' }, { key: 'd', script: null, blocked: null }]
    expect(toggled(list, ['b'], 'a')).toEqual(['a', 'b'])
    expect(toggled(list, ['a', 'b'], 'a')).toEqual(['b'])
    expect(tickedRuns(list, ['d', 'c', 'b', 'a']).map(c => c.key)).toEqual(['a', 'b'])
  })

  it('[OVN-001] Given the link on Home, When followed, Then it lands on Jobs with the planner open', () => {
    const [path, search] = OVERNIGHT_PLAN_LINK.split('?')
    expect(locate(path)).not.toBeNull()
    expect(plansTonight(`?${search}`)).toBe(true)
    expect(plansTonight('')).toBe(false)
  })
})
