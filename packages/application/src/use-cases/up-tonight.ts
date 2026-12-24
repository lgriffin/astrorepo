import { DEFAULT_PLANNING_POLICY, upTimes, type NightSky, type PlanningPolicy, type UpTimes } from '@astro/domain'
import type { Clock } from '../ports/clock'
import type { Ephemeris, PlanningSettings, TargetPositions } from '../ports/sky'
import { tonightAt } from './plan-forward'

export interface UpTarget {
  targetId: string
  targetName: string
  aliases: string[]
  /** "M42" when it is a Messier object. */
  messier: string | null
  objectType: string
  times: UpTimes
}

export type UpTonight =
  | { status: 'no-site' }
  | {
      status: 'ok'
      night: string
      /** The dark window; null when the night has none, and then nothing is listed. */
      dark: Pick<NightSky, 'darkStart' | 'darkEnd' | 'darkness'> | null
      /** Messier objects first, as the best known, then the rest; highest first in each. */
      targets: UpTarget[]
    }

/** The Messier number among a target's names, or null. */
const messierOf = (names: string[]): string | null => names.find(n => /^M ?\d{1,3}$/.test(n)) ?? null

export type ListUpTonight = (night?: string) => Promise<UpTonight>

/**
 * Every catalogue target that clears the user's horizon in a night's dark window, and when
 * (SKL-006): the night asked for, or the one in progress or coming next.
 */
export function makeListUpTonight(
  deps: { positions: TargetPositions; settings: PlanningSettings; ephemeris: Ephemeris; clock: Clock },
  policy: PlanningPolicy = DEFAULT_PLANNING_POLICY
): ListUpTonight {
  return async asked => {
    const site = await deps.settings.site()
    if (!site) return { status: 'no-site' }
    const night = asked ?? (await tonightAt(deps.clock.now(), site, n => deps.ephemeris.nightSky(site, n)))
    const sky = await deps.ephemeris.nightSky(site, night)
    if (!sky) return { status: 'ok', night, dark: null, targets: [] }
    const targets: UpTarget[] = []
    for (const p of await deps.positions.listPositions()) {
      const times = upTimes(sky, site, p, policy)
      const aliases = p.aliases ?? []
      if (times) targets.push({ targetId: p.targetId, targetName: p.targetName, aliases, messier: messierOf([p.targetName, ...aliases]), objectType: p.objectType, times })
    }
    targets.sort((a, b) => Number(b.messier !== null) - Number(a.messier !== null) || b.times.highest.altitudeDeg - a.times.highest.altitudeDeg || a.targetName.localeCompare(b.targetName))
    return { status: 'ok', night, dark: { darkStart: sky.darkStart, darkEnd: sky.darkEnd, darkness: sky.darkness }, targets }
  }
}
