import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type Database from 'better-sqlite3'
import { seedTarget, setupTestDb, teardownTestDb } from '../helpers/setup'
import type { Desktop } from '../../src/main/transport/desktop'
import type { AltitudePoint, UpTonightView } from '../../src/shared/types'

let sqlite: Database.Database
vi.mock('../../src/main/db/connection', () => ({ getSqlite: () => sqlite, resetDatabase: () => ({ cleared: true }) }))
const { ChannelRouter } = await import('../../src/main/transport/router')
const { registerHandlers } = await import('../../src/main/ipc/handlers')

const saveText = vi.fn(async (name: string) => ({ saved: true as const, path: `/exports/${name}` }))
const TREE = [{ bearing_deg: 100, altitude_deg: 0 }, { bearing_deg: 120, altitude_deg: 45 }, { bearing_deg: 140, altitude_deg: 45 }, { bearing_deg: 160, altitude_deg: 0 }]

describe('The horizon over the real ephemeris and database (specs/050-measured-skyline)', () => {
  const router = new ChannelRouter()
  registerHandlers(router, { saveText } as unknown as Desktop)
  const call = <T>(channel: string, args?: unknown) => router.invoke(channel, args) as Promise<T>
  const m42 = async (night: string) => {
    const up = await call<UpTonightView>('sky:up-tonight', { night })
    return up.status === 'ok' ? up.targets.find(t => t.targetId === 'm42') ?? null : null
  }

  beforeEach(async () => {
    sqlite = setupTestDb()
    seedTarget(sqlite, { id: 'm42', canonicalName: 'M42', raHours: 5.588, decDegrees: -5.39, objectType: 'emission_nebula' })
    await call('settings:set-site', { latitude: 51.5, longitude: 0 })
  })
  afterEach(() => teardownTestDb())

  it('[SKL-006] Given M42 on Christmas Eve from 51.5°N, When a lower altitude and then a tree are saved, Then its times follow each', async () => {
    const flat = await m42('2026-12-24')
    // It peaks at 33°, so it is over 30° for under three hours either side of 23:25.
    expect(flat?.times).toMatchObject({ highestDeg: 33 })
    expect(flat?.times.highestAt).toMatch(/^2026-12-24T23:2/)
    expect(flat?.hours).toBeGreaterThan(2)
    expect(flat?.hours).toBeLessThan(3)

    await call('horizon:save', { lowest_altitude_deg: 15, skyline: [] })
    const open = await m42('2026-12-24')
    expect(open?.times.windows[0].start).toMatch(/^2026-12-24T19:/)

    await call('horizon:save', { lowest_altitude_deg: 15, skyline: TREE })
    const behindTree = await m42('2026-12-24')
    expect(behindTree && open && behindTree.times.windows[0].start > open.times.windows[0].start).toBe(true)
  })

  it('[SKL-007] Given a skyline, When a target\'s altitude curve is asked for, Then each point carries what the target must clear at its bearing', async () => {
    await call('horizon:save', { lowest_altitude_deg: 15, skyline: TREE })
    const { points } = await call<{ points: AltitudePoint[] }>('sky:altitude-curve', { target_id: 'm42', date: '2026-12-24', lat: 51.5, lon: 0 })
    const behind = points.find(p => p.azimuth > 135 && p.azimuth < 145)
    expect(behind?.limit).toBeGreaterThan(30)
    expect(points.find(p => p.azimuth > 180)?.limit).toBe(15)
  })

  it('[SKL-007] Given sites far east and far west, When a night is planned, Then the curve and the twilight are for the evening the list is for', async () => {
    for (const longitude of [150, -150, 175]) {
      await call('settings:set-site', { latitude: 20, longitude })
      await call('horizon:save', { lowest_altitude_deg: 15, skyline: [] })
      const up = await call<UpTonightView>('sky:up-tonight', { night: '2026-12-24' })
      const at = { date: '2026-12-24', lat: 20, lon: longitude }
      const twilight = await call<{ astronomicalDusk: string; astronomicalDawn: string }>('sky:twilight', at)
      const { points } = await call<{ points: AltitudePoint[] }>('sky:altitude-curve', { target_id: 'm42', ...at })
      const dark = up.status === 'ok' ? up.dark : null
      expect([twilight.astronomicalDusk, twilight.astronomicalDawn].map(t => t.slice(0, 16))).toEqual([dark?.start, dark?.end].map(t => t?.slice(0, 16)))
      expect(points[0].time < (dark?.start ?? '') && points[points.length - 1].time > (dark?.end ?? '')).toBe(true)
    }
  })

  it('[SKL-004] Given a horizon file, When read, saved and exported, Then nothing is saved by reading, and the export is a horizon file', async () => {
    const reading = await call<{ ok: boolean; points: unknown[] }>('horizon:read-file', { text: '0 10\n90 20\n' })
    expect(reading).toEqual({ ok: true, points: [{ bearingDeg: 0, altitudeDeg: 10 }, { bearingDeg: 90, altitudeDeg: 20 }] })
    expect(await call('horizon:get')).toEqual({ lowestAltitudeDeg: 30, skyline: [] })
    await call('horizon:save', { lowest_altitude_deg: 30, skyline: [{ bearing_deg: 90, altitude_deg: 20 }] })
    await call('horizon:export')
    expect(saveText).toHaveBeenCalledWith('skyline.hrz', expect.stringContaining('\n90 20.0\n'), [{ name: 'Horizon file', extensions: ['hrz'] }])
  })
})
