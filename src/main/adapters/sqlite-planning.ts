import type Database from 'better-sqlite3'
import type { HorizonSettings, PlanningSettings, SiteWriter, SkyQualitySettings, TargetPosition, TargetPositions } from '@astro/application'
import { LOWEST_ALTITUDE_RANGE, SKY_QUALITY_KEYS, isValidSite, readSkyline, type HorizonLimits, type Site, type SkylinePoint } from '@astro/domain'
import { settingReader } from './shared/app-settings'

/** Settings keys the Sky Planner and Settings pages already write. */
export const SITE_KEYS = { latitude: 'observer_latitude', longitude: 'observer_longitude', elevation: 'observer_elevation' } as const
export const NARROWBAND_KEY = 'has_narrowband_filter'
/** The user's horizon as JSON: { lowestAltitudeDeg, skyline }. */
export const HORIZON_KEY = 'site_horizon'

/** A saved horizon, with any part that is not usable left out rather than planned with. */
function readHorizon(json: string | null): HorizonLimits {
  let saved: { lowestAltitudeDeg?: unknown; skyline?: unknown } | null = null
  try {
    saved = json ? JSON.parse(json) : null
  } catch {
    // Not JSON: as if nothing was saved.
  }
  const lowest = saved?.lowestAltitudeDeg
  const inRange = typeof lowest === 'number' && lowest >= LOWEST_ALTITUDE_RANGE.min && lowest <= LOWEST_ALTITUDE_RANGE.max
  const points = Array.isArray(saved?.skyline) ? saved.skyline.map((p: Partial<SkylinePoint> | null) => ({ bearingDeg: Number(p?.bearingDeg ?? NaN), altitudeDeg: Number(p?.altitudeDeg ?? NaN) })) : []
  const reading = readSkyline(points)
  return { lowestAltitudeDeg: inRange ? lowest : null, skyline: reading.ok ? reading.points : [] }
}

/** PlanningSettings over the app_settings table; it saves the site too, both coordinates in one transaction. */
export class SqlitePlanningSettings implements PlanningSettings, SiteWriter, HorizonSettings {
  constructor(private readonly db: Database.Database) {}

  private read(key: string): string | null {
    const value = settingReader(this.db)(key)?.trim()
    return value ? value : null
  }

  async site(): Promise<Site | null> {
    const lat = this.read(SITE_KEYS.latitude)
    const lon = this.read(SITE_KEYS.longitude)
    if (lat === null || lon === null) return null
    const site = { latitudeDeg: Number(lat), longitudeDeg: Number(lon), elevationM: Number(this.read(SITE_KEYS.elevation) ?? 0) || 0 }
    if (!isValidSite(site)) return null
    const horizon = await this.horizon()
    return horizon.lowestAltitudeDeg === null && horizon.skyline.length === 0 ? site : { ...site, horizon }
  }

  async horizon(): Promise<HorizonLimits> {
    return readHorizon(this.read(HORIZON_KEY))
  }

  async saveHorizon(limits: HorizonLimits): Promise<void> {
    this.db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)').run(HORIZON_KEY, JSON.stringify(limits))
  }

  async saveLocation(latitudeDeg: number, longitudeDeg: number): Promise<void> {
    const write = this.db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)')
    this.db.transaction(() => {
      write.run(SITE_KEYS.latitude, String(latitudeDeg))
      write.run(SITE_KEYS.longitude, String(longitudeDeg))
    })()
  }

  /** Defaults to yes: the Seestar S50's built-in light-pollution filter is dual-band. */
  async hasNarrowbandFilter(): Promise<boolean> {
    const value = this.read(NARROWBAND_KEY)
    return value === null ? true : !['false', '0', 'no'].includes(value.toLowerCase())
  }
}

/** SkyQualitySettings over the app_settings table: Settings → Your site saves both (specs/043-sky-insight). */
export class SqliteSkyQualitySettings implements SkyQualitySettings {
  constructor(private readonly db: Database.Database) {}

  async skyQuality(): Promise<{ bortle: string | null; sqm: string | null }> {
    const read = settingReader(this.db)
    const value = (key: string) => {
      const v = read(key)?.trim()
      return v ? v : null
    }
    return { bortle: value(SKY_QUALITY_KEYS.bortle), sqm: value(SKY_QUALITY_KEYS.sqm) }
  }
}

/** TargetPositions over the targets table. */
export class SqliteTargetPositions implements TargetPositions {
  constructor(private readonly db: Database.Database) {}

  async listPositions(): Promise<TargetPosition[]> {
    const rows = this.db
      .prepare(
        `SELECT id, canonical_name, ra_hours, dec_degrees, object_type FROM targets
         WHERE ra_hours IS NOT NULL AND dec_degrees IS NOT NULL ORDER BY id`
      )
      .all() as { id: string; canonical_name: string; ra_hours: number; dec_degrees: number; object_type: string }[]
    const aliases = new Map<string, string[]>()
    for (const a of this.db.prepare('SELECT target_id, alias FROM target_aliases ORDER BY rowid').all() as { target_id: string; alias: string }[]) {
      aliases.set(a.target_id, [...(aliases.get(a.target_id) ?? []), a.alias])
    }
    return rows.map(r => ({ targetId: r.id, aliases: aliases.get(r.id) ?? [], targetName: r.canonical_name, raHours: r.ra_hours, decDeg: r.dec_degrees, objectType: r.object_type }))
  }
}
