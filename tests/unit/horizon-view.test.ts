import { describe, expect, it } from 'vitest'
import { toUpTimesView, toUpTonightView } from '../../src/main/adapters/horizon-presenter'
import { findByName, upTimesLine } from '../../src/shared/up-times'
import { compassPoint, placeAt, skylinePath } from '../../src/shared/skyline'
import { LOWEST_ALTITUDE_RANGE, skylineAltitudeDeg } from '@astro/domain'
import { schemas } from '../../src/main/ipc/schemas'

const at = (time: string) => new Date(`2026-12-24T${time}:00Z`)
const clock = (iso: string) => iso.slice(11, 16)
const times = { windows: [{ start: at('19:10'), end: at('20:40') }, { start: at('21:00'), end: at('23:30') }], highest: { at: at('22:25'), altitudeDeg: 33 }, hours: 4 }

describe('when a target is up, in words', () => {
  it('[SKL-005] Given one stretch or two, When said, Then each has its start and end, then the highest moment', () => {
    expect(upTimesLine(toUpTimesView(times), clock)).toBe('Up 19:10 to 20:40 and 21:00 to 23:30, highest 22:25 at 33°')
    expect(upTimesLine(toUpTimesView({ ...times, windows: times.windows.slice(1) }), clock)).toBe('Up 21:00 to 23:30, highest 22:25 at 33°')
  })

  it('[SKL-006] Given a night worked out, When presented, Then instants are ISO for the screen to show in its own time', () => {
    const dark = { darkStart: at('18:30'), darkEnd: at('23:50'), darkness: 'astronomical' as const }
    expect(toUpTonightView({ status: 'ok', night: '2026-12-24', dark, targets: [{ targetId: 'm42', targetName: 'Orion Nebula', aliases: ['M42'], messier: 'M42', objectType: 'emission_nebula', times }] })).toEqual({
      status: 'ok', night: '2026-12-24', dark: { start: '2026-12-24T18:30:00.000Z', end: '2026-12-24T23:50:00.000Z' },
      targets: [{ targetId: 'm42', targetName: 'Orion Nebula', aliases: ['M42'], messier: 'M42', objectType: 'emission_nebula', hours: 4, times: toUpTimesView(times) }]
    })
    expect(toUpTonightView({ status: 'ok', night: '2026-06-24', dark: null, targets: [] })).toMatchObject({ dark: null })
    expect(toUpTonightView({ status: 'no-site' })).toEqual({ status: 'no-site' })
  })
})

describe('finding a target by name', () => {
  const targets = [{ targetName: 'Orion Nebula', aliases: ['M42', 'Sh2-281'] }, { targetName: 'M4', aliases: ['NGC 6121'] }, { targetName: 'NGC 4244', aliases: [] }]
  const names = (text: string) => findByName(targets, text).map(t => t.targetName)

  it('[SKL-006] Given a name, a catalogue number or part of one, When looked for, Then every name counts and an exact one comes first', () => {
    expect(names('m 42')).toEqual(['Orion Nebula'])
    expect(names('ORION')).toEqual(['Orion Nebula'])
    expect(names('sh2 281')).toEqual(['Orion Nebula'])
    expect(names('m4')).toEqual(['M4', 'Orion Nebula'])
    expect(names('  ')).toHaveLength(3)
    expect(names('m99')).toEqual([])
  })
})

describe('the skyline chart', () => {
  it('[SKL-003] Given a press on the chart, When placed, Then it is a whole bearing and height held inside the chart', () => {
    expect(placeAt(180.4, 100)).toEqual({ bearingDeg: 180, altitudeDeg: 40 })
    expect(placeAt(-5, 500)).toEqual({ bearingDeg: 0, altitudeDeg: 0 })
    expect(placeAt(400, -5)).toEqual({ bearingDeg: 359, altitudeDeg: 90 })
  })

  it('[SKL-003] Given a skyline, When drawn, Then the outline joins across north at the height plans use there', () => {
    const points = [{ bearingDeg: 270, altitudeDeg: 40 }, { bearingDeg: 90, altitudeDeg: 10 }]
    expect(skylinePath(points)).toBe('M 0 180 L 0 130 L 90 160 L 270 100 L 360 130 L 360 180 Z')
    expect(skylineAltitudeDeg([points[1], points[0]], 0)).toBe(25)
    expect(skylinePath([{ bearingDeg: 0, altitudeDeg: 45 }])).toBe('M 0 180 L 0 90 L 0 90 L 360 90 L 360 180 Z')
    expect(skylinePath([])).toBe('')
  })

  it('[SKL-003] Given a bearing, When named, Then it is the nearest compass point', () => {
    expect([0, 22, 23, 185, 340, 337, 360].map(compassPoint)).toEqual(['north', 'north', 'north-east', 'south', 'north', 'north-west', 'north'])
  })

  it('[SKL-002] Given a request that is not a horizon, When checked, Then it is refused', () => {
    expect(LOWEST_ALTITUDE_RANGE).toEqual({ min: 5, max: 60 })
    expect(schemas['horizon:save'].safeParse({ lowest_altitude_deg: Number.NaN, skyline: [] }).success).toBe(false)
    expect(schemas['horizon:save'].safeParse({ lowest_altitude_deg: 20, skyline: [{ bearing_deg: '1', altitude_deg: 2 }] }).success).toBe(false)
    expect(schemas['sky:up-tonight'].safeParse({ night: '2026-02-30' }).success).toBe(false)
  })
})
