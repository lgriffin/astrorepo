/** The skyline chart in Settings, Your site: north to north across, level to overhead up (SKL-003). */

export interface SkylinePointView {
  bearingDeg: number
  altitudeDeg: number
}

export interface HorizonView {
  lowestAltitudeDeg: number
  skyline: SkylinePointView[]
}

/** The chart's box in its own units: one a degree across, two a degree up. */
export const SKYLINE_CHART = { width: 360, height: 180 } as const

/** Above this many points a skyline is shown as a line, not as points to drag: it came from a file. */
export const MAX_EDITABLE_POINTS = 40

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']

/** The nearest of the eight compass points: 185 is "south". */
export function compassPoint(bearingDeg: number): string {
  return COMPASS[Math.round((((bearingDeg % 360) + 360) % 360) / 45) % 8]
}

export const chartX = (bearingDeg: number): number => bearingDeg
export const chartY = (altitudeDeg: number): number => SKYLINE_CHART.height - altitudeDeg * 2

/** The whole-degree place under a point of the chart, held inside it. */
export function placeAt(x: number, y: number): SkylinePointView {
  const clamp = (n: number, max: number) => Math.min(max, Math.max(0, Math.round(n)))
  return { bearingDeg: clamp(x, 359), altitudeDeg: clamp((SKYLINE_CHART.height - y) / 2, 90) }
}

/** The skyline as the chart's outline, joined up across north; '' with no points. */
export function skylinePath(points: SkylinePointView[]): string {
  if (points.length === 0) return ''
  const sorted = [...points].sort((a, b) => a.bearingDeg - b.bearingDeg)
  const first = sorted[0]
  const last = sorted[sorted.length - 1]
  const span = first.bearingDeg + 360 - last.bearingDeg
  const north = last.altitudeDeg + ((first.altitudeDeg - last.altitudeDeg) * (360 - last.bearingDeg)) / span
  const line = [{ bearingDeg: 0, altitudeDeg: first.bearingDeg === 0 ? first.altitudeDeg : north }, ...sorted, { bearingDeg: 360, altitudeDeg: north }]
  const fmt = (n: number) => Number(n.toFixed(1))
  const top = line.map(p => `L ${fmt(chartX(p.bearingDeg))} ${fmt(chartY(p.altitudeDeg))}`).join(' ')
  return `M 0 ${SKYLINE_CHART.height} ${top} L 360 ${SKYLINE_CHART.height} Z`
}
