import { describe, expect, it } from 'vitest'
import {
  awakeForBatch, batchRunKey, batchSpace, DEFAULT_JOB_SETTINGS, forecastBatch, lastPublishedStack, latestBatch, reportOnHome,
  reservedWorkBytes, runOutcome, runsTickedFirst, type Job, type JobSettings
} from '@astro/domain'

const GB = 1024 ** 3
const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m)
/** 23:00 to 07:00: a real overnight window. */
const NIGHT: JobSettings = { ...DEFAULT_JOB_SETTINGS, windowStart: 23 * 60, windowEnd: 7 * 60 }

let n = 0
function job(over: Partial<Job> = {}): Job {
  return {
    id: `j${++n}`, kind: 'stack', targetId: 'm42', title: 'Stack M 42', timing: 'window', state: 'queued',
    command: { program: 'siril-cli', args: [], cwd: '/w' }, prepare: { sourceDir: '/a', workDir: '/w' }, spaceDir: '/w', neededBytes: 10 * GB,
    queuedAt: at(24, 18), startedAt: null, finishedAt: null, exitCode: null, note: null, attempts: 0, progress: null, batch: null, ...over
  }
}
const published = (paths: string[]) => ({ step: 9, of: 9, key: 'k', label: null, published: paths })
/** 90 seconds a GB is the first-run guess, so 20 GB is 30 minutes. */
const run = (key: string, gb: number) => ({ key, neededBytes: gb * GB })

describe('space for a batch', () => {
  it('[OVN-003] Given stacks and a mosaic join already in Jobs, When more are picked, Then the space of all of them counts and what is missing is said', () => {
    const jobs = [job({ neededBytes: 5 * GB }), job({ state: 'running', neededBytes: 4 * GB }), job({ kind: 'join', neededBytes: 3 * GB }), job({ state: 'succeeded' }), job({ kind: 'join', state: 'succeeded' }), job({ kind: 'post-process' })]
    expect(reservedWorkBytes(jobs)).toBe(12 * GB)
    expect(batchSpace([run('a', 4), run('b', 4)], 12 * GB, 20 * GB)).toEqual({ neededBytes: 8 * GB, reservedBytes: 12 * GB, freeBytes: 20 * GB, fits: true, shortBytes: 0 })
    expect(batchSpace([run('a', 4), run('b', 5)], 12 * GB, 20 * GB)).toMatchObject({ fits: false, shortBytes: GB })
    expect(batchSpace([], 0, null)).toMatchObject({ fits: false, shortBytes: null })
  })

  it('[OVN-001] Given more than the disk can hold, When the plan opens, Then stacks are ticked in order while they fit', () => {
    const ok = { canQueue: true, alreadyStacked: false }
    const runs = [{ ...run('a', 6), ...ok }, { ...run('big', 9), ...ok }, { ...run('c', 4), ...ok }, { ...run('blocked', 0), canQueue: false, alreadyStacked: false }, { ...run('done', 0), canQueue: true, alreadyStacked: true }]
    expect(runsTickedFirst(runs, 0, 10 * GB)).toEqual(['a', 'c'])
    expect(runsTickedFirst(runs, 6 * GB, 10 * GB)).toEqual(['c'])
    expect(runsTickedFirst(runs, 0, null)).toEqual([])
  })
})

describe('when a batch runs', () => {
  const forecast = (over: Partial<Parameters<typeof forecastBatch>[0]> = {}) =>
    forecastBatch({ now: at(24, 18), settings: DEFAULT_JOB_SETTINGS, jobs: [], runs: [], history: [], ...over })

  it('[OVN-004] Given a one-hour window, When three 25-minute stacks are picked, Then two start tonight and the third waits for the next night', () => {
    const runs = [run('a', 50 / 3), run('b', 50 / 3), run('c', 50 / 3)]
    expect(forecast({ runs })).toEqual([
      { key: 'a', startsAt: at(25, 2), finishesAt: at(25, 2, 25), night: 0 },
      { key: 'b', startsAt: at(25, 2, 25), finishesAt: at(25, 2, 50), night: 0 },
      { key: 'c', startsAt: at(26, 2), finishesAt: at(26, 2, 25), night: 1 }
    ])
  })

  it('[OVN-004] Given a window from 23:00 to 07:00, When planned in the evening or inside it after midnight, Then this window is still tonight', () => {
    const runs = [run('a', 160), run('b', 200)]
    expect(forecast({ settings: NIGHT, runs }).map(r => [r.startsAt, r.night])).toEqual([[at(24, 23), 0], [at(25, 23), 1]])
    expect(forecast({ settings: NIGHT, runs, now: at(25, 1) }).map(r => [r.startsAt, r.night])).toEqual([[at(25, 1), 0], [at(25, 23), 1]])
  })

  it('[OVN-004] Given a stack longer than the whole window, When planned, Then it starts at the opening and the next waits for the night after', () => {
    expect(forecast({ runs: [run('long', 120), run('b', 20)] }).map(r => [r.key, r.startsAt])).toEqual([['long', at(25, 2)], ['b', at(26, 2)]])
  })

  it('[OVN-004] Given a job running and one queued, When planned, Then the batch goes after both', () => {
    const jobs = [
      job({ state: 'running', startedAt: at(25, 2), neededBytes: 20 * GB }),
      job({ neededBytes: 10 * GB }),
      job({ state: 'failed' })
    ]
    expect(forecast({ now: at(25, 2, 10), jobs, runs: [run('a', 8)] })).toEqual([{ key: 'a', startsAt: at(25, 2, 45), finishesAt: at(25, 2, 57), night: 0 }])
  })

  it('[OVN-004] Given a running job past its predicted end, When planned, Then nothing is placed in the past', () => {
    const jobs = [job({ state: 'running', startedAt: at(25, 2), neededBytes: GB })]
    expect(forecast({ now: at(25, 2, 30), jobs, runs: [run('a', 8)] })[0].startsAt).toEqual(at(25, 2, 30))
  })

  it('[OVN-004] Given an all-day window, When planned, Then runs follow on from now', () => {
    const settings = { ...DEFAULT_JOB_SETTINGS, windowStart: 0, windowEnd: 0 }
    expect(forecast({ settings, runs: [run('a', 20), run('b', 20)] }).map(r => [r.startsAt, r.night])).toEqual([[at(24, 18), 0], [at(24, 18, 30), 0]])
  })

  it('[OVN-004] Given more nights of work than it looks ahead, When planned, Then the forecast stops at 60 windows', () => {
    const runs = Array.from({ length: 70 }, (_, i) => run(`r${i}`, 100 / 3))
    const out = forecast({ runs })
    expect(out).toHaveLength(60)
    expect(out.at(-1)?.night).toBe(59)
  })

  it('[OVN-009] Given a batch waiting, When its window is within 12 hours or open, Then the PC stays awake, and not otherwise', () => {
    const waiting = [job({ batch: 'b' })]
    expect(awakeForBatch(waiting, at(24, 14), DEFAULT_JOB_SETTINGS)).toBe(true)
    expect(awakeForBatch(waiting, at(24, 13, 59), DEFAULT_JOB_SETTINGS)).toBe(false)
    expect(awakeForBatch(waiting, at(25, 2, 30), DEFAULT_JOB_SETTINGS)).toBe(true)
    for (const other of [job(), job({ batch: 'b', state: 'succeeded' }), job({ batch: 'b', timing: 'now' })]) {
      expect(awakeForBatch([other], at(25, 2, 30), DEFAULT_JOB_SETTINGS)).toBe(false)
    }
  })
})

describe('what a batch did', () => {
  it('[OVN-008] Given Siril ended well, When no stack was published, Then the run is not a success', () => {
    expect(runOutcome(job({ state: 'succeeded', progress: published([]) }))).toBe('no-result')
    expect(runOutcome(job({ state: 'succeeded', progress: published(['/w/r.fit']) }))).toBe('succeeded')
    expect(runOutcome(job({ state: 'succeeded' }))).toBe('succeeded')
    expect(runOutcome(job({ state: 'succeeded', kind: 'solve', progress: published([]) }))).toBe('succeeded')
    expect(runOutcome(job())).toBe('waiting')
    expect((['running', 'failed', 'cancelled'] as const).map(state => runOutcome(job({ state })))).toEqual(['running', 'failed', 'cancelled'])
  })

  it('[OVN-010] Given several runs for a target, When asked for its last stack, Then the newest that published one for that filter answers', () => {
    const done = (day: number, over: Partial<Job> = {}) => job({ state: 'succeeded', startedAt: at(day, 2), finishedAt: at(day, 3), progress: published(['/w/r.fit']), ...over })
    const ha = { sourceDir: '/a', workDir: '/w', filter: 'Ha' }
    const jobs = [done(3), done(5), done(4), done(8, { progress: published([]) }), done(9, { targetId: 'm31' }), done(7, { prepare: ha }), job({ state: 'failed', finishedAt: at(10, 3) })]
    expect(lastPublishedStack(jobs, 'm42', null)?.finishedAt).toEqual(at(5, 3))
    expect(lastPublishedStack(jobs, 'm42', 'ha')?.finishedAt).toEqual(at(7, 3))
    expect(lastPublishedStack(jobs, 'm42', 'OIII')).toBeNull()
    expect(batchRunKey('m42', ' Ha ')).toBe(batchRunKey('m42', 'HA'))
  })

  it('[OVN-007] Given last night ran and tonight is only queued, When reported, Then last night shows until tonight starts', () => {
    const last = [
      job({ batch: 'one', queuedAt: at(23, 20, 1), state: 'failed', startedAt: at(24, 3), finishedAt: at(24, 4), title: 'second' }),
      job({ batch: 'one', queuedAt: at(23, 20), state: 'succeeded', startedAt: at(24, 2), finishedAt: at(24, 3), title: 'first' })
    ]
    const tonight = job({ batch: 'two', queuedAt: at(24, 20) })
    const report = latestBatch([...last, tonight, job()])
    expect(report).toMatchObject({ batch: 'one', queuedAt: at(23, 20), lastFinishedAt: at(24, 4), done: true, counts: { succeeded: 1, failed: 1, waiting: 0, running: 0, cancelled: 0, 'no-result': 0 } })
    expect(report?.runs.map(r => r.job.title)).toEqual(['first', 'second'])
    expect(latestBatch([...last, { ...tonight, state: 'running', startedAt: at(25, 2) }])).toMatchObject({ batch: 'two', done: false, lastFinishedAt: null })
    expect(latestBatch([tonight])).toMatchObject({ batch: 'two', done: false })
    expect(latestBatch([job()])).toBeNull()
  })

  it('[OVN-011] Given a batch, When time passes, Then Home shows it from its first start to three days after its last run', () => {
    const report = (over: Partial<Job>) => latestBatch([job({ batch: 'b', ...over })])!
    const done = { state: 'succeeded' as const, startedAt: at(1, 2), finishedAt: at(1, 3) }
    expect(reportOnHome(report({}), at(1, 1))).toBe(false)
    expect(reportOnHome(report({ state: 'cancelled', finishedAt: at(1, 1) }), at(1, 1))).toBe(false)
    expect(reportOnHome(report({ state: 'running', startedAt: at(1, 2) }), at(9, 2))).toBe(true)
    expect(reportOnHome(report(done), at(4, 3))).toBe(true)
    expect(reportOnHome(report(done), at(4, 3, 1))).toBe(false)
    const partly = latestBatch([job({ batch: 'b', ...done }), job({ batch: 'b' })])!
    expect(reportOnHome(partly, at(9, 3))).toBe(true)
  })
})
