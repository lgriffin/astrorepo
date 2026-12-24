import type { HorizonLimits, NightSky, Site, Vec3 } from '@astro/domain'

/**
 * Driven port: sun, moon and sidereal time for a site.
 * Adapters: astronomy-engine (desktop today), a fixed table (testkit).
 */
export interface Ephemeris {
  /**
   * The dark window of the night whose evening begins on `night` (YYYY-MM-DD, site time): from
   * astronomical dusk to dawn, or nautical when the sun never reaches -18°, sampled every half
   * hour. Null when the sun never gets 12° below the horizon.
   */
  nightSky(site: Site, night: string): Promise<NightSky | null>
  /** Moments of new moon between two instants, in order. */
  newMoons(from: Date, to: Date): Promise<Date[]>
  /**
   * Where the observer is at each UTC instant: heliocentric, J2000 equatorial, in AU. The Earth's
   * centre, plus the site's offset from it when a site is given. For comet positions (RIG-013).
   */
  observerPositions(site: Site | null, times: Date[]): Promise<Vec3[]>
}

/** Driven port: the planning settings the user has entered. */
export interface PlanningSettings {
  /** The observing site with the user's horizon, when one is saved; null when latitude and longitude are not set. */
  site(): Promise<Site | null>
  /** Whether the user has a dual-band or narrowband filter (the Seestar's LP filter counts). */
  hasNarrowbandFilter(): Promise<boolean>
}

/** Where the site is saved: latitude and longitude together or not at all (specs/046-everyday-ux, EUX-001). */
export interface SiteWriter {
  saveLocation(latitudeDeg: number, longitudeDeg: number): Promise<void>
}

/** Driven port: the user's horizon at the site, kept whether or not the site is set (specs/050-measured-skyline). */
export interface HorizonSettings {
  /** What was saved; no lowest altitude and an empty skyline when nothing was. */
  horizon(): Promise<HorizonLimits>
  /** Replaces the lowest altitude and the skyline together. */
  saveHorizon(limits: HorizonLimits): Promise<void>
}

export interface TargetPosition {
  targetId: string
  targetName: string
  /** Its other names, such as "M42" for the Orion Nebula. */
  aliases?: string[]
  raHours: number
  decDeg: number
  objectType: string
}

/** Driven port: J2000 positions of catalogue targets that have them. */
export interface TargetPositions {
  listPositions(): Promise<TargetPosition[]>
}

/** Driven port: how dark the user's sky is, as saved in Settings → Your site (specs/043-sky-insight). */
export interface SkyQualitySettings {
  /** The Bortle class and the Sky Quality Meter reading exactly as saved, each null when not saved. */
  skyQuality(): Promise<{ bortle: string | null; sqm: string | null }>
}
