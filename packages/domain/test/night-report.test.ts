import { describe, expect, it } from 'vitest'
import { DEFAULT_GRADE_LIMITS, GAP_MIN_SEC, bucketOf, buildNightReport, referenceOf, gradeFrames, withoutCopies, type FrameMeasurement, type NightLight } from '@astro/domain'

const m = (over: Partial<FrameMeasurement> = {}): FrameMeasurement => ({ fwhm: 3, eccentricity: 0.3, starCount: 400, background: 1000, noise: 20, snr: 50, ...over })
const NIGHT = '2026-01-10'
const at = (minutes: number) => new Date(Date.UTC(2026, 0, 10, 21, 0) + minutes * 60_000)
let n = 0
const light = (minute: number, over: Partial<NightLight> = {}): NightLight => ({
  fileId: `f${++n}`, path: `/data/L_${n}.fit`, capturedAt: at(minute), filter: 'L', camera: 'S50', exposureSec: 60,
  measurement: m(), measureError: null, override: null, targetId: 'm42', targetName: 'M 42', ...over
})
/** One light a minute from `from`. */
const run = (from: number, count: number, over: Partial<NightLight> = {}) => Array.from({ length: count }, (_, i) => light(from + i, over))
const report = (lights: NightLight[]) => buildNightReport(NIGHT, lights, DEFAULT_GRADE_LIMITS)
const split = (lights: NightLight[]) => report(lights).buckets.map(b => [b.bucket, b.frames, b.seconds])

const cloudy = m({ starCount: 60 })

describe('the bar a night is judged against', () => {
  it('[GRD-004] Given a night that was mostly cloud, When graded, Then the cloudy frames are rejected against its clear ones', () => {
    const lights = [...run(0, 10), ...run(10, 30, { measurement: cloudy })]
    const grades = gradeFrames(lights, DEFAULT_GRADE_LIMITS)
    expect([grades.kept, grades.rejected]).toEqual([10, 30])
    expect(grades.grades[20]).toMatchObject({ causes: ['cloud'], reasons: ["60 stars is under 50% of the night's best frames (400): cloud or haze."] })
  })

  it('[GRD-004] Given sharp frames through cloud and softer clear ones, When the best are chosen, Then the most stars come first and then the sharper half', () => {
    const clear = [3.4, 3.2, 3, 3.6, 3.8, 4].map(fwhm => m({ fwhm, starCount: 400 + fwhm * 10, background: 1000 }))
    const thin = Array.from({ length: 6 }, () => m({ fwhm: 2, starCount: 150, background: 1500 }))
    expect(referenceOf([...thin, ...clear])).toEqual({ of: 'best frames', fwhm: 3.2, stars: 432, background: 1000 })
  })

  it('[GRD-004] Given a clear minority softer than the cloud after it, When graded, Then sharp cloudy frames do not set the star bar', () => {
    const lights = [...run(0, 10), ...run(10, 30, { measurement: m({ starCount: 40, fwhm: 2 }) })]
    expect(referenceOf(lights.map(l => l.measurement as FrameMeasurement))).toMatchObject({ fwhm: 3, stars: 400 })
    const grades = gradeFrames(lights, DEFAULT_GRADE_LIMITS)
    expect([grades.kept, grades.rejected]).toEqual([10, 30])
    // Half the third-best frame's stars still counts as clear; one star fewer does not.
    const spread = (stars: number) => [...Array.from({ length: 3 }, () => m()), ...Array.from({ length: 9 }, () => m({ starCount: stars, fwhm: 2 }))]
    expect(referenceOf(spread(200)).stars).toBe(200)
    expect(referenceOf(spread(199)).stars).toBe(400)
  })

  it('[GRD-004] Given equal star counts, When the best are chosen, Then the sharper frames win the tie', () => {
    const list = [5, 5, 5, 2, 2, 2, 2, 2].map(fwhm => m({ fwhm }))
    expect(referenceOf(list).fwhm).toBe(2)
  })

  it('[GRD-004] Given two exposures or two cameras on one night, When graded, Then each is judged against its own', () => {
    const short = { exposureSec: 10, measurement: m({ starCount: 100, background: 200 }) }
    expect(gradeFrames([...run(0, 5), ...run(5, 5, short)], DEFAULT_GRADE_LIMITS).rejected).toBe(0)
    const other = { camera: 'Vespera', measurement: m({ starCount: 100, background: 9000, fwhm: 9 }) }
    expect(gradeFrames([...run(0, 5), ...run(5, 5, other)], DEFAULT_GRADE_LIMITS).rejected).toBe(0)
  })

  it('[GRD-012] Given fewer than three frames with measured stars, When graded, Then best frames are missing and the median is used', () => {
    const none = m({ fwhm: null, eccentricity: null, snr: null, starCount: 2, background: 1400 })
    expect(referenceOf([m({ fwhm: 2 }), m({ fwhm: 4 }), none])).toEqual({ of: 'median', fwhm: 3, stars: 400, background: 1000 })
    expect(referenceOf([m(), m(), m()]).of).toBe('best frames')
    expect(referenceOf([m(), m(), m({ starCount: 0 })]).of).toBe('median')
    expect(referenceOf([])).toEqual({ of: 'median', fwhm: null, stars: null, background: null })
    const [, , soft] = gradeFrames([light(0), light(1), light(2, { measurement: m({ fwhm: null, starCount: 10 }) })], DEFAULT_GRADE_LIMITS).grades
    expect(soft.reasons).toEqual(["10 stars is under 50% of the night's median (400): cloud or haze."])
  })
})

describe('where the night went', () => {
  it('[NRP-001] Given lights spoiled in different ways, When reported, Then each is counted once under its likeliest cause', () => {
    const lights = [
      ...run(0, 8),
      light(8, { measurement: m({ starCount: 50, fwhm: 9, background: 3000, eccentricity: 0.9 }) }),
      light(9, { measurement: m({ background: 3000, eccentricity: 0.9 }) }),
      light(10, { measurement: m({ eccentricity: 0.9, fwhm: 9 }), exposureSec: 60 }),
      light(11, { measurement: m({ fwhm: 9 }) }),
      light(12, { override: 'reject' }),
      light(13, { override: 'keep', measurement: m({ fwhm: 9 }) })
    ]
    expect(split(lights)).toEqual([['usable', 9, 540], ['cloud', 1, 60], ['bright-sky', 1, 60], ['trailed', 1, 60], ['soft', 1, 60], ['left-out', 1, 60]])
    expect(report(lights)).toMatchObject({ night: NIGHT, frames: 14, capturedSec: 840, start: at(0), end: at(14) })
  })

  it('[NRP-001] Given a verdict and its causes, When placed, Then a kept light is usable whatever it failed', () => {
    expect(bucketOf({ verdict: 'keep', causes: ['soft'], measurement: m() })).toBe('usable')
    expect(bucketOf({ verdict: 'reject', causes: ['soft', 'trailed'], measurement: m() })).toBe('trailed')
    expect(bucketOf({ verdict: 'reject', causes: [], measurement: null })).toBe('left-out')
    expect(bucketOf({ verdict: 'unmeasured', causes: [], measurement: null })).toBe('not-measured')
  })

  it('[NRP-002] Given two targets and two filters, When reported, Then each has its lights, captured and usable time, the longest first', () => {
    const lights = [
      ...run(0, 4, { filter: 'Ha' }), ...run(4, 4), light(8, { measurement: cloudy }),
      ...run(9, 3, { targetId: null, targetName: 'Mystery', exposureSec: 30 }), ...run(12, 3, { targetId: null, targetName: 'Another', filter: null, exposureSec: 30 })
    ]
    expect(report(lights).targets).toEqual([
      { targetId: 'm42', name: 'M 42', filter: 'L', frames: 5, capturedSec: 300, usableSec: 240 },
      { targetId: 'm42', name: 'M 42', filter: 'Ha', frames: 4, capturedSec: 240, usableSec: 240 },
      { targetId: null, name: 'Another', filter: null, frames: 3, capturedSec: 90, usableSec: 90 },
      { targetId: null, name: 'Mystery', filter: 'L', frames: 3, capturedSec: 90, usableSec: 90 }
    ])
  })

  it('[NRP-004] Given a light copied into a second folder, When reported, Then it is not counted twice, and another camera at the same moment is', () => {
    const a = light(0, { path: 'D:\\nas\\M42\\Light_1.fit' })
    const copy = { ...a, fileId: 'copy', path: '/backup/light_1.FIT' }
    const other = { ...a, fileId: 'other', camera: 'Vespera' }
    const undated = light(0, { capturedAt: null })
    expect(withoutCopies([a, copy, other, undated, { ...undated, fileId: 'u2' }]).map(l => l.fileId)).toEqual([a.fileId, 'other', undated.fileId, 'u2'])
    expect(report([a, copy]).frames).toBe(1)
  })

  it('[NRP-004] Given two scopes of one model saving the same file name at the same moment, When their lights measure differently, Then neither is dropped as a copy', () => {
    const a = light(0, { path: '/one/Light_1.fit' })
    const same = (over: Partial<FrameMeasurement>, fileId: string) => ({ ...a, fileId, path: `/${fileId}/Light_1.fit`, measurement: m(over) })
    for (const over of [{ starCount: 390 }, { background: 1010 }, { noise: 21 }]) {
      expect(withoutCopies([a, same(over, 'two'), same(over, 'copy-of-two')]).map(l => l.fileId)).toEqual([a.fileId, 'two'])
    }
    expect(withoutCopies([a, { ...a, fileId: 'unmeasured', measurement: null }])).toHaveLength(1)
  })

  it('[NRP-005] Given an unmeasured light kept by hand, and an unreadable one left out by hand, When reported, Then the first is not counted as usable nor the second as unreadable', () => {
    const lights = [...run(0, 3), light(3, { measurement: null, override: 'keep' }), light(4, { measurement: null, measureError: 'Truncated.', override: 'reject' })]
    expect(split(lights)).toEqual([['usable', 3, 180], ['left-out', 1, 60], ['not-measured', 1, 60]])
    expect(report(lights).unreadable).toBe(0)
  })

  it('[NRP-005] Given lights not measured, one of them unreadable, When reported, Then they are not counted as usable', () => {
    const lights = [...run(0, 3), light(3, { measurement: null }), light(4, { measurement: null, measureError: 'Truncated.' })]
    expect(split(lights)).toEqual([['usable', 3, 180], ['not-measured', 2, 120]])
    expect(report(lights).unreadable).toBe(1)
  })

  it('[NRP-008] Given lights with no exposure or no capture time, When reported, Then they are counted and no time is invented', () => {
    expect(report([light(0, { exposureSec: null }), light(1, { exposureSec: null })])).toMatchObject({ frames: 2, capturedSec: 0, withoutExposure: 2 })
    expect(report([light(0, { capturedAt: null })])).toMatchObject({ frames: 1, start: null, end: null, gaps: [] })
  })
})

describe('gaps', () => {
  const gaps = (lights: NightLight[]) => report(lights).gaps

  it('[NRP-003] Given a stretch of exactly the limit beyond the usual, When reported, Then it is a gap, and a second less is not', () => {
    const limitMin = GAP_MIN_SEC / 60
    // Frames touch, so the usual time between them is none.
    expect(gaps([...run(0, 5), ...run(5 + limitMin, 5)])).toEqual([
      { camera: 'S50', from: at(5), to: at(5 + limitMin), seconds: GAP_MIN_SEC, reason: 'unexplained', before: null, after: null }
    ])
    const early = run(5 + limitMin, 5).map(l => ({ ...l, capturedAt: new Date((l.capturedAt as Date).getTime() - 1000) }))
    expect(gaps([...run(0, 5), ...early])).toEqual([])
  })

  it('[NRP-003] Given frames always two minutes apart, When one stretch is longer, Then only the time beyond the usual is lost', () => {
    const slow = [0, 3, 6, 9, 21, 24].map(t => light(t))
    expect(gaps(slow).map(g => g.seconds)).toEqual([9 * 60])
  })

  it('[NRP-003] Given a run where most stretches are long pauses, When reported, Then every pause is a gap at its full length', () => {
    expect(gaps([0, 21, 42].map(t => light(t))).map(g => g.seconds)).toEqual([20 * 60, 20 * 60])
    // Half the stretches are pauses: the usual is the short one, not halfway between.
    expect(gaps([0, 2, 23, 25, 46].map(t => light(t))).map(g => g.seconds)).toEqual([19 * 60, 19 * 60])
  })

  it('[NRP-003] Given a change of target, filter or exposure across a gap, or cloud beside it, When reported, Then that is the reason', () => {
    expect(gaps([...run(0, 5), ...run(20, 5, { targetId: 'm31', targetName: 'M 31' })])[0]).toMatchObject({ reason: 'target', before: 'M 42', after: 'M 31' })
    expect(gaps([...run(0, 5), ...run(20, 5, { filter: 'Ha' })])[0]).toMatchObject({ reason: 'filter', before: 'L', after: 'Ha' })
    expect(gaps([...run(0, 5), ...run(20, 5, { exposureSec: 30 })])[0].reason).toBe('settings')
    expect(gaps([...run(0, 5), light(5, { measurement: cloudy }), ...run(20, 5)])[0].reason).toBe('cloud')
    expect(gaps([...run(0, 5), light(20, { measurement: cloudy }), ...run(21, 5)])[0].reason).toBe('cloud')
  })

  it('[NRP-003] Given two scopes at once, When one pauses, Then the other does not hide its gap, and gaps come in time order', () => {
    const found = gaps([...run(0, 40, { camera: 'Vespera' }), ...run(60, 3, { camera: 'Vespera' }), ...run(0, 5), ...run(20, 5)])
    expect(found.map(g => [g.camera, g.from])).toEqual([['S50', at(5)], ['Vespera', at(40)]])
  })

  it('[NRP-003] Given one light, When reported, Then there is no gap to name', () => {
    expect(gaps([light(0)])).toEqual([])
  })
})
