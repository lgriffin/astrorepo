import { describe, expect, it } from 'vitest'
import { HorizonRefusedError, makeHorizon, makeListUpTonight } from '@astro/application'
import { FakeEphemeris, FixedClock, InMemoryPlanningSettings, InMemoryTargetPositions } from '@astro/testkit'

const london = { latitudeDeg: 51.5, longitudeDeg: 0, elevationM: 0 }
const roof = [{ bearingDeg: 100, altitudeDeg: 0 }, { bearingDeg: 101, altitudeDeg: 80 }, { bearingDeg: 259, altitudeDeg: 80 }, { bearingDeg: 260, altitudeDeg: 0 }]

describe('the saved horizon', () => {
  it('[SKL-001] Given nothing saved, When described, Then the lowest altitude is the planner\'s 30° and there is no skyline', async () => {
    expect(await makeHorizon({ settings: new InMemoryPlanningSettings() }).describe()).toEqual({ lowestAltitudeDeg: 30, skyline: [] })
  })

  it('[SKL-003] Given a skyline drawn in any order, When saved, Then it is kept in bearing order and described as saved', async () => {
    const settings = new InMemoryPlanningSettings(london)
    const saved = await makeHorizon({ settings }).save({ lowestAltitudeDeg: 15, skyline: [...roof].reverse() })
    expect(saved).toEqual({ lowestAltitudeDeg: 15, skyline: roof })
    expect((await settings.site())?.horizon).toEqual(saved)
  })

  it('[SKL-002] Given a lowest altitude or a point out of range, When saved, Then it is refused and nothing changes', async () => {
    const settings = new InMemoryPlanningSettings(london)
    const horizon = makeHorizon({ settings })
    for (const lowestAltitudeDeg of [4, 61, Number.NaN]) {
      await expect(horizon.save({ lowestAltitudeDeg, skyline: [] })).rejects.toThrow(new HorizonRefusedError('The lowest altitude must be from 5 to 60°.'))
    }
    await expect(horizon.save({ lowestAltitudeDeg: 5, skyline: [{ bearingDeg: 5, altitudeDeg: 95 }] })).rejects.toThrow('95 is not a height from 0 to 90°.')
    expect(await settings.horizon()).toEqual({ lowestAltitudeDeg: null, skyline: [] })
    for (const lowestAltitudeDeg of [5, 60, null]) expect((await horizon.save({ lowestAltitudeDeg, skyline: [] })).lowestAltitudeDeg).toBe(lowestAltitudeDeg ?? 30)
  })

  it('[SKL-004] Given a saved skyline, When exported, Then it is a horizon file', async () => {
    const horizon = makeHorizon({ settings: new InMemoryPlanningSettings(london) })
    await horizon.save({ lowestAltitudeDeg: null, skyline: roof })
    const file = await horizon.exportFile()
    expect(file.fileName).toBe('skyline.hrz')
    expect(file.text).toContain('\n180 80.0\n')
  })

  it('[SKL-002] Given no saved skyline, When exported, Then it is refused', async () => {
    await expect(makeHorizon({ settings: new InMemoryPlanningSettings() }).exportFile()).rejects.toThrow('There is no saved skyline to export.')
  })
})

describe('what is up on a night', () => {
  const setup = (now = '2026-12-24T18:00:00Z') => {
    const settings = new InMemoryPlanningSettings(london)
    const ephemeris = new FakeEphemeris()
    const positions = new InMemoryTargetPositions()
      .add({ targetId: 'm42', targetName: 'Orion Nebula', aliases: ['NGC 1976', 'M42'], raHours: 5.588, decDeg: -5.39, objectType: 'emission_nebula' })
      .add({ targetId: 'm1', targetName: 'M1', raHours: 5.575, decDeg: 22.01, objectType: 'supernova_remnant' })
      .add({ targetId: 'twin-b', targetName: 'Twin B', raHours: 5.575, decDeg: 10.2, objectType: 'galaxy' })
      .add({ targetId: 'twin-a', targetName: 'Twin A', raHours: 5.575, decDeg: 10.2, objectType: 'galaxy' })
      .add({ targetId: 'south', targetName: 'Omega Centauri', raHours: 13.4, decDeg: -47.5, objectType: 'globular_cluster' })
    return { settings, ephemeris, list: makeListUpTonight({ settings, ephemeris, positions, clock: new FixedClock(new Date(now)) }) }
  }

  it('[SKL-006] Given a site, When tonight is asked for, Then every target that clears the horizon is listed with its times, Messier objects first and then the highest', async () => {
    const { list } = setup()
    const up = await list()
    expect(up).toMatchObject({ status: 'ok', night: '2026-12-24', dark: { darkness: 'astronomical', darkStart: new Date('2026-12-24T20:00:00Z'), darkEnd: new Date('2026-12-25T04:00:00Z') } })
    expect(up.status === 'ok' && up.targets.map(t => [t.targetName, t.times.highest.altitudeDeg])).toEqual([['M1', 61], ['Orion Nebula', 33], ['Twin A', 49], ['Twin B', 49]])
    expect(up.status === 'ok' && up.targets[0]).toMatchObject({ targetId: 'm1', messier: 'M1', aliases: [], objectType: 'supernova_remnant' })
    expect(up.status === 'ok' && up.targets.slice(1, 3).map(t => t.messier)).toEqual(['M42', null])
  })

  it('[SKL-006] Given another night, or the small hours before dawn, When asked, Then it is the night picked, or the one in progress', async () => {
    expect(await setup().list('2027-06-01')).toMatchObject({ night: '2027-06-01' })
    expect(await setup('2026-12-25T02:00:00Z').list()).toMatchObject({ night: '2026-12-24' })
    expect(await setup('2026-12-25T05:00:00Z').list()).toMatchObject({ night: '2026-12-25' })
  })

  it('[SKL-006] Given a roof across the south, When asked, Then a target that only shows over the south is left out', async () => {
    const { settings, list } = setup()
    await settings.saveHorizon({ lowestAltitudeDeg: 20, skyline: roof })
    const up = await list()
    expect(up.status === 'ok' && up.targets.map(t => t.targetName)).toEqual(['M1', 'Twin A', 'Twin B'])
  })

  it('[SKL-006] Given no site, or a night that never gets dark, When asked, Then nothing is listed and it says why', async () => {
    const { settings, ephemeris, list } = setup()
    ephemeris.noDarkness('2027-06-21')
    expect(await list('2027-06-21')).toEqual({ status: 'ok', night: '2027-06-21', dark: null, targets: [] })
    settings.setSite(null)
    expect(await list()).toEqual({ status: 'no-site' })
  })
})
