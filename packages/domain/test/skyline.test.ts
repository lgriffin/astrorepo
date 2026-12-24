import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  MAX_SKYLINE_POINTS, bearingDeg, clearsHorizon, closestMoonDeg, horizonFile, horizonLimitDeg, lowestAltitudeDeg, planTonight, readHorizonFile, readSkyline, skylineAltitudeDeg, upTimes, usableHours,
  type HorizonLimits, type NightSky, type Site, type SkylinePoint
} from '@astro/domain'

const line = (...pairs: [number, number][]): SkylinePoint[] => pairs.map(([bearing, altitudeDeg]) => ({ bearingDeg: bearing, altitudeDeg }))
const site = (horizon?: HorizonLimits): Site => ({ latitudeDeg: 51.5, longitudeDeg: 0, elevationM: 0, horizon })
const problem = (points: SkylinePoint[]) => { const r = readSkyline(points); return r.ok ? null : r.problem }

/** Dark for `hours` from 20:00 UTC, with sidereal time starting at `lst`, sampled each half hour. */
function night(lst: number, hours: number): NightSky {
  const start = Date.UTC(2026, 11, 24, 20)
  return {
    night: '2026-12-24', darkStart: new Date(start), darkEnd: new Date(start + hours * 3600_000), darkness: 'astronomical', stepHours: 0.5,
    samples: Array.from({ length: hours * 2 }, (_, i) => ({
      at: new Date(start + i * 1800_000), lstHours: (lst + i * 0.5 * 1.0027379) % 24, moonAltitudeDeg: 20, moonIllumination: 0.1, moonRaHours: 5, moonDecDeg: 0
    }))
  }
}
const M42 = { raHours: 5.588, decDeg: -5.39 }
const hhmm = (d: Date) => d.toISOString().slice(11, 16)

describe('a skyline', () => {
  it('[SKL-001] Given points in any order, When read, Then they are in bearing order, 360° is north, and the higher of two at one bearing is kept', () => {
    expect(readSkyline(line([200, 10], [360, 5], [0, 3], [90.04, 20.06], [200, 30], [200, 4]))).toEqual({ ok: true, points: line([0, 5], [90, 20.1], [200, 30]) })
    expect(readSkyline([])).toEqual({ ok: true, points: [] })
    expect(readSkyline(line([0, 0], [360, 90]))).toEqual({ ok: true, points: line([0, 90]) })
  })

  it('[SKL-002] Given a bearing or height out of range, or too many points, When read, Then it is refused with the value', () => {
    expect(problem(line([-1, 5]))).toBe('-1 is not a bearing from 0 to 360°.')
    expect(problem(line([360.1, 5]))).toBe('360.1 is not a bearing from 0 to 360°.')
    expect(problem(line([Number.NaN, 5]))).toBe('NaN is not a bearing from 0 to 360°.')
    expect(problem(line([10, -1]))).toBe('-1 is not a height from 0 to 90°.')
    expect(problem(line([10, 91]))).toBe('91 is not a height from 0 to 90°.')
    expect(problem(line([10, Number.NaN]))).toBe('NaN is not a height from 0 to 90°.')
    const many = (n: number) => Array.from({ length: n }, () => ({ bearingDeg: 1, altitudeDeg: 1 }))
    expect(problem(many(MAX_SKYLINE_POINTS))).toBeNull()
    expect(problem(many(MAX_SKYLINE_POINTS + 1))).toBe('A skyline can have at most 1441 points.')
  })

  it('[SKL-001] Given a bearing between two points, When its height is read, Then it is on the straight line between them, across north too', () => {
    const s = line([10, 20], [100, 50], [350, 10])
    expect(skylineAltitudeDeg(s, 10)).toBe(20)
    expect(skylineAltitudeDeg(s, 55)).toBeCloseTo(35, 9)
    expect(skylineAltitudeDeg(s, 100)).toBe(50)
    expect(skylineAltitudeDeg(s, 225)).toBeCloseTo(30, 9)
    expect(skylineAltitudeDeg(s, 0)).toBeCloseTo(15, 9)
    expect(skylineAltitudeDeg(s, 355)).toBeCloseTo(12.5, 9)
    expect(skylineAltitudeDeg(s, 365)).toBeCloseTo(17.5, 9)
    expect(skylineAltitudeDeg(s, -5)).toBeCloseTo(12.5, 9)
    expect(skylineAltitudeDeg([], 90)).toBe(0)
    expect(skylineAltitudeDeg(line([180, 25]), 3)).toBe(25)
  })

  it('[SKL-001] Given any skyline, When read at any bearing, Then the height is never outside its lowest and highest points', () => {
    const point = fc.record({ bearingDeg: fc.integer({ min: 0, max: 360 }), altitudeDeg: fc.integer({ min: 0, max: 90 }) })
    fc.assert(fc.property(fc.array(point, { minLength: 1, maxLength: 30 }), fc.double({ min: -720, max: 720, noNaN: true }), (points, bearing) => {
      const r = readSkyline(points)
      if (!r.ok) return false
      const heights = r.points.map(p => p.altitudeDeg)
      const h = skylineAltitudeDeg(r.points, bearing)
      return h >= Math.min(...heights) - 1e-9 && h <= Math.max(...heights) + 1e-9
    }))
  })
})

describe('horizon files', () => {
  it('[SKL-004] Given comments, blank lines and any of the usual separators, When read, Then only the bearings and heights are taken', () => {
    const text = '\uFEFF# made by hand\r\n; note\r\n// note\r\n\r\n 0 10\r\n90,20.5\r\n180\t-3\r\n270 ; 40\r\n360 12\r\n'
    expect(readHorizonFile(text)).toEqual({ ok: true, points: line([0, 12], [90, 20.5], [180, 0], [270, 40]) })
  })

  it('[SKL-002] Given a line that is not a bearing and a height, or nothing at all, When read, Then the file is refused with the line', () => {
    expect(readHorizonFile('0 10\nAz Alt\n')).toEqual({ ok: false, problem: 'Line 2 is not a bearing and a height: "Az Alt".' })
    expect(readHorizonFile('0 10 5')).toEqual({ ok: false, problem: 'Line 1 is not a bearing and a height: "0 10 5".' })
    expect(readHorizonFile('12')).toMatchObject({ ok: false })
    expect(readHorizonFile('x 5')).toMatchObject({ ok: false })
    expect(readHorizonFile(`${'a'.repeat(60)}`)).toEqual({ ok: false, problem: `Line 1 is not a bearing and a height: "${'a'.repeat(40)}".` })
    expect(readHorizonFile('# only a comment\n')).toEqual({ ok: false, problem: 'The file has no bearings and heights in it.' })
    expect(readHorizonFile('0 -91')).toEqual({ ok: false, problem: '-91 is not a height from 0 to 90°.' })
    expect(readHorizonFile('0 -90')).toEqual({ ok: true, points: line([0, 0]) })
    expect(readHorizonFile('1 1\n'.repeat(1442))).toEqual({ ok: false, problem: 'A skyline can have at most 1441 points.' })
  })

  it('[SKL-004] Given a skyline with a chimney between two degrees, When written, Then every whole degree is there and the chimney is not lost', () => {
    const rows = horizonFile(line([0, 10], [99.9, 10], [100.4, 45], [100.9, 10])).split('\n')
    expect(rows[0]).toMatch(/^# /)
    expect(rows[1]).toMatch(/^# bearing altitude/)
    expect(rows).toHaveLength(2 + 361 + 1)
    expect(rows[2]).toBe('0 10.0')
    expect(rows[2 + 100]).toBe('100 45.0')
    expect(rows[2 + 102]).toBe('102 10.0')
    expect(rows[2 + 360]).toBe('360 10.0')
    expect(horizonFile(line([0, 0], [180, 90])).split('\n')[2 + 90]).toBe('90 45.0')
  })

  it('[SKL-004] Given a chimney between two whole degrees, When written, Then both stand at its height and the ones beyond do not', () => {
    const rows = horizonFile(line([0, 0], [0.4, 90], [0.8, 0], [180, 0])).split('\n').slice(2)
    expect([rows[359], rows[0], rows[1], rows[2]]).toEqual(['359 0.0', '0 90.0', '1 90.0', '2 0.0'])
  })

  it('[SKL-004] Given any skyline, When written and read back, Then it is nowhere lower than it was', () => {
    const point = fc.record({ bearingDeg: fc.integer({ min: 0, max: 3599 }).map(n => n / 10), altitudeDeg: fc.integer({ min: 0, max: 900 }).map(n => n / 10) })
    fc.assert(fc.property(fc.array(point, { minLength: 1, maxLength: 12 }), points => {
      const before = readSkyline(points)
      const after = readHorizonFile(horizonFile(before.ok ? before.points : []))
      if (!before.ok || !after.ok) return false
      return after.points.length === 360 && Array.from({ length: 3600 }, (_, b) => b / 10).every(b => skylineAltitudeDeg(after.points, b) >= skylineAltitudeDeg(before.points, b) - 1e-9)
    }), { numRuns: 50 })
  })
})

describe('the horizon in a plan', () => {
  it('[SKL-001] Given a target rising, at its highest and setting, When its bearing is worked out, Then it is east, south and west, or north of the zenith', () => {
    expect(bearingDeg(51.5, 0, 6, 0)).toBeCloseTo(90, 6)
    expect(bearingDeg(51.5, 6, 6, 0)).toBeCloseTo(180, 6)
    expect(bearingDeg(51.5, 12, 6, 0)).toBeCloseTo(270, 6)
    expect(bearingDeg(51.5, 6, 6, 80)).toBeCloseTo(0, 6)
    expect(bearingDeg(-33, 6, 6, 0)).toBeCloseTo(0, 6)
  })

  it('[SKL-001] Given a skyline and a lowest altitude, When a target is judged, Then it must clear the higher of the two at its bearing', () => {
    const horizon = { lowestAltitudeDeg: 20, skyline: line([90, 60], [170, 10], [350, 10]) }
    expect(horizonLimitDeg(site(horizon), 90)).toBe(60)
    expect(horizonLimitDeg(site(horizon), 180)).toBe(20)
    expect(horizonLimitDeg(site(), 180)).toBe(30)
    expect(lowestAltitudeDeg(site({ lowestAltitudeDeg: null, skyline: [] }))).toBe(30)
    // On the meridian M42 stands 33.1° up, due south.
    expect(clearsHorizon(site(horizon), M42.raHours, M42)).toBe(true)
    expect(clearsHorizon(site({ ...horizon, lowestAltitudeDeg: 34 }), M42.raHours, M42)).toBe(false)
    expect(clearsHorizon(site({ lowestAltitudeDeg: 20, skyline: line([180, 34]) }), M42.raHours, M42)).toBe(false)
    expect(clearsHorizon(site({ lowestAltitudeDeg: 20, skyline: line([180, 33]) }), M42.raHours, M42)).toBe(true)
  })

  it('[SKL-001] Given a roof in the south, When a night is planned, Then hours, the moon and tonight\'s choices all leave out what is behind it', () => {
    const sky = night(1, 9)
    const open = site({ lowestAltitudeDeg: 20, skyline: [] })
    const roof = site({ lowestAltitudeDeg: 20, skyline: line([0, 0], [120, 0], [121, 80], [239, 80], [240, 0]) })
    expect(usableHours(sky, open, M42)).toBeGreaterThan(5)
    expect(usableHours(sky, roof, M42)).toBe(0)
    expect(closestMoonDeg(sky, open, M42)).not.toBeNull()
    expect(closestMoonDeg(sky, roof, M42)).toBeNull()
    const target = { ...M42, targetId: 'm42', targetName: 'M42', objectType: 'emission_nebula', integrationSec: 60, shortOfGoalSec: null, hasFinal: false }
    const [choice] = planTonight(sky, open, [target], { hasNarrowbandFilter: true }).choices
    expect(choice.times?.hours).toBe(choice.usableHours)
    expect(planTonight(sky, roof, [target], { hasNarrowbandFilter: true }).choices).toEqual([])
  })
})

describe('when a target is up', () => {
  it('[SKL-005] Given M42 rising over an open horizon, When its times are worked out, Then they are to the minute, with its highest moment', () => {
    // Sidereal time 1 h at 20:00: M42 is on the meridian 4 h 34.5 m of clock time later, and stands
    // 20° up 3 h 11 m either side: cos H = (sin 20° - sin 51.5° sin δ) / (cos 51.5° cos δ).
    const up = upTimes(night(1, 9), site({ lowestAltitudeDeg: 20, skyline: [] }), M42)
    expect(up?.windows.map(w => [hhmm(w.start), hhmm(w.end)])).toEqual([['21:24', '03:46']])
    expect(up && [hhmm(up.highest.at), up.highest.altitudeDeg]).toEqual(['00:35', 33])
    expect(up?.hours).toBe(6.37)
  })

  it('[SKL-005] Given a target already up when it gets dark and still up at dawn, When its times are worked out, Then they are the dark window', () => {
    const sky = night(4, 2)
    const short = { ...sky, darkEnd: new Date(sky.darkEnd.getTime() - 30_000) }
    expect(upTimes(short, site(), { raHours: 5, decDeg: 51.5 })).toMatchObject({ windows: [{ start: short.darkStart, end: short.darkEnd }], hours: 1.99 })
  })

  it('[SKL-005] Given a tree part way and a thin pole, When the times are worked out, Then the tree splits them and the pole does not, though its minutes are not counted', () => {
    const tree = site({ lowestAltitudeDeg: 20, skyline: line([0, 0], [160, 0], [161, 80], [180, 80], [181, 0]) })
    const windows = upTimes(night(1, 9), tree, M42)?.windows ?? []
    expect(windows).toHaveLength(2)
    expect(windows[0].end.getTime()).toBeLessThan(windows[1].start.getTime())
    const pole = site({ lowestAltitudeDeg: 20, skyline: line([0, 0], [179.6, 0], [179.7, 80], [180.2, 80], [180.3, 0]) })
    const past = upTimes(night(1, 9), pole, M42)
    expect(past?.windows).toHaveLength(1)
    // The window is as long as with no pole (6.37 h); the pole hides a few minutes of it.
    expect(past?.hours).toBeLessThan(6.36)
    expect(past?.hours).toBeGreaterThan(6.28)
  })

  it('[SKL-005] Given a target that never clears the horizon, or a night with no samples, When asked, Then there are no times', () => {
    expect(upTimes(night(1, 9), site(), { raHours: 5, decDeg: -40 })).toBeNull()
    expect(upTimes({ ...night(1, 9), samples: [] }, site(), M42)).toBeNull()
  })
})
