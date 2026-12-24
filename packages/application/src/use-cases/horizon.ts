import { DEFAULT_PLANNING_POLICY, LOWEST_ALTITUDE_RANGE, horizonFile, readSkyline, type HorizonLimits, type SkylinePoint } from '@astro/domain'
import type { HorizonSettings } from '../ports/sky'

/** A horizon that cannot be saved or exported, with the reason in words. */
export class HorizonRefusedError extends Error {}

export interface HorizonDescription {
  /** The altitude in use, whether chosen or the default. */
  lowestAltitudeDeg: number
  skyline: SkylinePoint[]
}

/** The user's horizon for Settings, Your site: describe, save and export it (specs/050-measured-skyline). */
export function makeHorizon(deps: { settings: HorizonSettings }) {
  return {
    async describe(): Promise<HorizonDescription> {
      const saved = await deps.settings.horizon()
      return { lowestAltitudeDeg: saved.lowestAltitudeDeg ?? DEFAULT_PLANNING_POLICY.minAltitudeDeg, skyline: saved.skyline }
    },

    /** Saves both together; a value out of range is refused and nothing is written (SKL-002). */
    async save(limits: HorizonLimits): Promise<HorizonDescription> {
      const { min, max } = LOWEST_ALTITUDE_RANGE
      const lowest = limits.lowestAltitudeDeg
      if (lowest !== null && !(lowest >= min && lowest <= max)) throw new HorizonRefusedError(`The lowest altitude must be from ${min} to ${max}°.`)
      const reading = readSkyline(limits.skyline)
      if (!reading.ok) throw new HorizonRefusedError(reading.problem)
      await deps.settings.saveHorizon({ lowestAltitudeDeg: lowest, skyline: reading.points })
      return this.describe()
    },

    /** The saved skyline as a file other programs load (SKL-004). */
    async exportFile(): Promise<{ fileName: string; text: string }> {
      const { skyline } = await deps.settings.horizon()
      if (skyline.length === 0) throw new HorizonRefusedError('There is no saved skyline to export.')
      return { fileName: 'skyline.hrz', text: horizonFile(skyline) }
    }
  }
}

export type Horizon = ReturnType<typeof makeHorizon>
