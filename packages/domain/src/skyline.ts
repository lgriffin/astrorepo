/**
 * The skyline round a site: how high the roofs, hedges and trees stand at each bearing, so a plan
 * never offers a target that is behind one (specs/050-measured-skyline). Also reads and writes the
 * custom horizon file other programs use: "bearing altitude" in degrees, one pair a line. Pure.
 */

export interface SkylinePoint {
  /** Degrees from true north through east, 0 up to but not including 360. */
  bearingDeg: number
  /** How high the skyline stands there, 0 to 90 degrees. */
  altitudeDeg: number
}

/** How low the user can shoot: what stands round the site, and the lowest altitude worth using. */
export interface HorizonLimits {
  /** Null until the user chooses one; the planning policy's altitude is used then. */
  lowestAltitudeDeg: number | null
  /** In bearing order; empty until one is drawn or imported. */
  skyline: SkylinePoint[]
}

/** The lowest altitude the user may choose, in degrees. */
export const LOWEST_ALTITUDE_RANGE = { min: 5, max: 60 } as const

/** More points than any horizon file for whole or half degrees holds. */
export const MAX_SKYLINE_POINTS = 1441

export type SkylineReading = { ok: true; points: SkylinePoint[] } | { ok: false; problem: string }

const round1 = (n: number) => Math.round(n * 10) / 10

/**
 * Points as a skyline: in bearing order, 360° folded onto 0°, and one height a bearing, the higher
 * of any two, so a mistake hides sky rather than promising it.
 */
export function readSkyline(points: SkylinePoint[]): SkylineReading {
  if (points.length > MAX_SKYLINE_POINTS) return { ok: false, problem: `A skyline can have at most ${MAX_SKYLINE_POINTS} points.` }
  const highest = new Map<number, number>()
  for (const p of points) {
    if (!Number.isFinite(p.bearingDeg) || p.bearingDeg < 0 || p.bearingDeg > 360) return { ok: false, problem: `${p.bearingDeg} is not a bearing from 0 to 360°.` }
    if (!Number.isFinite(p.altitudeDeg) || p.altitudeDeg < 0 || p.altitudeDeg > 90) return { ok: false, problem: `${p.altitudeDeg} is not a height from 0 to 90°.` }
    const bearing = round1(p.bearingDeg) % 360
    highest.set(bearing, Math.max(highest.get(bearing) ?? 0, round1(p.altitudeDeg)))
  }
  return { ok: true, points: [...highest].map(([bearingDeg, altitudeDeg]) => ({ bearingDeg, altitudeDeg })).sort((a, b) => a.bearingDeg - b.bearingDeg) }
}

/** The skyline's height at a bearing, on the straight line between the points either side; 0 with no skyline. */
export function skylineAltitudeDeg(skyline: SkylinePoint[], bearingDeg: number): number {
  if (skyline.length === 0) return 0
  const bearing = ((bearingDeg % 360) + 360) % 360
  // The first point past the bearing, by halving: an imported skyline has a point every degree.
  let lo = 0
  let hi = skyline.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (skyline[mid].bearingDeg <= bearing) lo = mid + 1
    else hi = mid
  }
  const after = skyline[lo % skyline.length]
  const before = skyline[(lo + skyline.length - 1) % skyline.length]
  const span = (after.bearingDeg - before.bearingDeg + 360) % 360
  if (span === 0) return before.altitudeDeg
  const along = (bearing - before.bearingDeg + 360) % 360
  return before.altitudeDeg + ((after.altitudeDeg - before.altitudeDeg) * along) / span
}

const COMMENT = /^(#|;|\/\/)/

/**
 * Reads a horizon file as N.I.N.A., KStars and Cartes du Ciel use it: a bearing and a height on
 * each line, with comment lines and blank lines left out. Any other line is refused by number, so a
 * file of another kind is never half read.
 */
export function readHorizonFile(text: string): SkylineReading {
  const points: SkylinePoint[] = []
  for (const [i, raw] of text.replace(/^\uFEFF/, '').split(/\r?\n/).entries()) {
    const line = raw.trim()
    if (line === '' || COMMENT.test(line)) continue
    const parts = line.split(/[\s,;]+/)
    const [bearingDeg, altitudeDeg] = parts.map(Number)
    if (parts.length !== 2 || !Number.isFinite(bearingDeg) || !Number.isFinite(altitudeDeg)) {
      return { ok: false, problem: `Line ${i + 1} is not a bearing and a height: "${line.slice(0, 40)}".` }
    }
    // Some programs write a skyline seen from a height as below level; the ground is as low as it goes here.
    points.push({ bearingDeg, altitudeDeg: altitudeDeg < 0 && altitudeDeg >= -90 ? 0 : altitudeDeg })
    if (points.length > MAX_SKYLINE_POINTS) break
  }
  if (points.length === 0) return { ok: false, problem: 'The file has no bearings and heights in it.' }
  return readSkyline(points)
}

/**
 * The skyline as a horizon file: every whole degree from 0 to 360, each at the highest the skyline
 * reaches within half a degree and rounded up to a tenth, so a chimney between two degrees is kept.
 */
export function horizonFile(skyline: SkylinePoint[]): string {
  const heightAt = (degree: number): number => {
    const near = skyline.filter(p => Math.abs(((p.bearingDeg - degree + 540) % 360) - 180) <= 0.5).map(p => p.altitudeDeg)
    const highest = Math.max(skylineAltitudeDeg(skyline, degree - 0.5), skylineAltitudeDeg(skyline, degree), skylineAltitudeDeg(skyline, degree + 0.5), ...near)
    return Math.ceil(Math.round(highest * 1000) / 100) / 10
  }
  const rows = Array.from({ length: 361 }, (_, degree) => `${degree} ${heightAt(degree % 360).toFixed(1)}`)
  return ['# Skyline from astrorepo', '# bearing altitude, in degrees, bearing from true north through east', ...rows, ''].join('\n')
}
