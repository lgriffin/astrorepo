import { describe, expect, it } from 'vitest'
import { MEASURE_BATCH, makeNightReports } from '@astro/application'
import { FakeFrameMeasurer, FixedClock, FixedGradeLimits, InMemoryFrameGradeStore, measurement } from '@astro/testkit'

function setup() {
  const store = new InMemoryFrameGradeStore()
  const measurer = new FakeFrameMeasurer()
  const add = (id: string, at: string, target = 'm42') => {
    store.add(target, { fileId: id, path: `/${id}.fit`, capturedAt: new Date(at), exposureSec: 60 })
    measurer.set(`/${id}.fit`, measurement())
  }
  return { store, measurer, add, reports: makeNightReports({ store, measurer, limits: new FixedGradeLimits(), clock: new FixedClock(new Date('2026-01-12T08:00:00Z')) }) }
}

describe('night reports', () => {
  it('[NRP-001] Given several nights, When none is named, Then the latest is reported and all are listed newest first', async () => {
    const { add, reports } = setup()
    add('a', '2026-01-10T22:00:00Z')
    add('b', '2026-01-11T03:00:00Z', 'm31')
    add('c', '2026-01-11T22:00:00Z')
    const latest = await reports.report()
    expect(latest.nights).toEqual([{ night: '2026-01-11', lights: 1 }, { night: '2026-01-10', lights: 2 }])
    expect(latest.report?.night).toBe('2026-01-11')
    expect((await reports.report('2026-01-10')).report?.targets.map(t => t.targetId)).toEqual(['m31', 'm42'])
  })

  it('[NRP-008] Given no lights, or none on the night asked for, When reported, Then there is no report', async () => {
    const { add, reports } = setup()
    expect(await reports.report()).toEqual({ nights: [], report: null })
    add('a', '2026-01-10T22:00:00Z')
    expect((await reports.report('2025-01-01')).report).toBeNull()
  })

  it('[NRP-006] Given two nights, When one is measured, Then only its lights are, a batch at a time, and an unreadable one is tried again only when asked', async () => {
    const { store, add, measurer, reports } = setup()
    for (let i = 0; i <= MEASURE_BATCH; i++) add(`a${i}`, `2026-01-10T22:${10 + i}:00Z`)
    add('other', '2026-01-11T22:00:00Z')
    measurer.set('/a0.fit', 'Truncated.')
    expect(await reports.measure('2026-01-10')).toMatchObject({ measured: MEASURE_BATCH - 1, failed: 1, remaining: 1 })
    expect(await reports.measure('2026-01-10')).toMatchObject({ measured: 1, failed: 0, remaining: 0 })
    expect(await reports.measure('2026-01-10')).toEqual({ measured: 0, failed: 0, remaining: 0, last: null })
    measurer.set('/a0.fit', measurement())
    expect(await reports.measure('2026-01-10', { retry: true })).toMatchObject({ measured: 1 })
    expect(measurer.measured).not.toContain('/other.fit')
    expect(store.lights.get('other')?.measurement).toBeNull()
  })
})
