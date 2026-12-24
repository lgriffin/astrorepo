import { describe, expect, it } from 'vitest'
import { DEFAULT_GRADE_LIMITS, buildNightReport, type NightLight } from '@astro/domain'
import { measurement } from '@astro/testkit'
import { toNightReportsView } from '../../src/main/adapters/night-report-presenter'
import { nightReportLink, reportNightFrom } from '../../src/shared/navigation'

const light = (minute: number, over: Partial<NightLight> = {}): NightLight => ({
  fileId: `f${minute}`, path: `/L_${minute}.fit`, capturedAt: new Date(Date.UTC(2026, 0, 10, 21, minute)), filter: 'L', camera: 'S50', exposureSec: 60,
  measurement: measurement(), measureError: null, override: null, targetId: 'm42', targetName: 'M 42', ...over
})
const run = (from: number, n: number, over: Partial<NightLight> = {}) => Array.from({ length: n }, (_, i) => light(from + i, over))
const present = (lights: NightLight[], now = '2026-01-11T09:00:00Z') =>
  toNightReportsView({ nights: [{ night: '2026-01-10', lights: lights.length }], report: buildNightReport('2026-01-10', lights, DEFAULT_GRADE_LIMITS) }, new Date(now))

describe('night report presenter', () => {
  it('[NRP-001] Given a night partly lost to cloud, When presented, Then the headline gives usable of captured and the detail names the worst cause', () => {
    const { report, nights } = present([...run(0, 6), ...run(6, 3, { measurement: measurement({ starCount: 20 }) }), ...run(9, 1, { measurement: measurement({ eccentricity: 0.9 }) })])
    expect(nights).toEqual([{ night: '2026-01-10', label: '10 Jan 2026 · 10 lights' }])
    expect(report).toMatchObject({ headline: '6 min usable of 10 min captured.', detail: 'Most of the time lost went to cloud or haze: 3 min.', toMeasure: 0, note: null })
    expect(report?.buckets.map(b => [b.label, b.time, b.percent])).toEqual([['Usable', '6 min', 60], ['Cloud or haze', '3 min', 30], ['Trailed', '1 min', 10]])
  })

  it('[NRP-005] Given nothing measured, or one unreadable, When presented, Then nothing is said to be usable and it says what is not measured', () => {
    const { report } = present([...run(0, 4, { measurement: null }), light(4, { measurement: null, measureError: 'Truncated.' })])
    expect(report).toMatchObject({ headline: '5 lights, 5 min captured. Measure them to see how much is usable.', detail: null, toMeasure: 4, unreadable: 1 })
  })

  it('[NRP-008] Given lights with no exposure, When presented, Then it counts frames, does not invent a time and says why', () => {
    const { report } = present([...run(0, 3, { exposureSec: null }), light(3, { exposureSec: null, override: 'reject' })])
    expect(report).toMatchObject({
      headline: '3 of 4 lights usable.', detail: 'The time lost went to frames you left out: 1 frame.', note: '4 lights with no exposure in the header add no time here.'
    })
    expect(report?.buckets[0]).toMatchObject({ time: '–', percent: 75 })
  })

  it('[NRP-003] Given gaps, When presented, Then each says how long and why in words', () => {
    const { report } = present([...run(0, 5), ...run(20, 5, { filter: 'Ha' }), ...run(40, 5, { filter: 'Ha' }), ...run(59, 1, { filter: 'Ha', targetId: 'm31', targetName: 'M 31' })])
    expect(report?.gaps.map(g => [g.time, g.reason])).toEqual([
      ['15 min', 'Changed filter from L to Ha.'],
      ['15 min', 'The files do not say why. The scope may have paused, refocused or thrown frames away.'],
      ['14 min', 'Changed from M 42 to M 31.']
    ])
  })

  it('[NRP-007] Given the latest night, When it is up to three nights ago, Then Home shows it, and later it does not', () => {
    expect(present(run(0, 3), '2026-01-13T20:00:00Z').recent).toBe(true)
    expect(present(run(0, 3), '2026-01-14T20:00:00Z').recent).toBe(false)
    expect(toNightReportsView({ nights: [], report: null }, new Date()).recent).toBe(false)
  })

  it('[NRP-007] Given a link to a night, When read, Then it opens that night, and anything else opens the latest', () => {
    expect(reportNightFrom(nightReportLink('2026-01-10').split('?')[1])).toBe('2026-01-10')
    expect(nightReportLink()).toBe('/night-report')
    expect(reportNightFrom('?night=yesterday')).toBeNull()
  })
})
