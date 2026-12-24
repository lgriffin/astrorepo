import { buildNightReport, type NightReport } from '@astro/domain'
import { measureLights, type FrameGradingDeps, type MeasureBatchResult, type MeasureOptions } from './frame-grading'

/** Nights offered in the picker: over a year of clear ones. */
export const NIGHTS_LISTED = 400

export interface NightReportResult {
  /** The nights with lights, newest first. */
  nights: { night: string; lights: number }[]
  /** Null when no light has a capture time yet, or none was taken on the night asked for. */
  report: NightReport | null
}

/** Where a night went (specs/049-night-report): the latest night with lights, or the one asked for. */
export function makeNightReports(deps: FrameGradingDeps) {
  return {
    async report(night?: string): Promise<NightReportResult> {
      const nights = await deps.store.nights(NIGHTS_LISTED)
      const wanted = night ?? nights[0]?.night
      if (!wanted) return { nights, report: null }
      const [lights, limits] = await Promise.all([deps.store.lightsOfNight(wanted), deps.limits.read()])
      return { nights, report: lights.length > 0 ? buildNightReport(wanted, lights, limits) : null }
    },

    /** Measures the next few of that night's lights. */
    async measure(night: string, options: MeasureOptions = {}): Promise<MeasureBatchResult> {
      return measureLights(deps, await deps.store.lightsOfNight(night), options)
    }
  }
}
