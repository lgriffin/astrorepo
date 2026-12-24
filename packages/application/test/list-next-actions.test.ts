import { describe, it, expect } from 'vitest'
import { makeListNextActions, makeListStackingSuggestions, makePlanForward } from '@astro/application'
import {
  FakeEphemeris,
  FixedClock,
  InMemoryDismissalStore,
  InMemoryFrameCatalogue,
  InMemoryPlanningSettings,
  InMemoryTargetPositions,
  subs,
  target
} from '@astro/testkit'

function setup(site: { latitudeDeg: number; longitudeDeg: number; elevationM: number } | null) {
  const frames = new InMemoryFrameCatalogue()
    .add(target('M 42', { subs: subs(36, 300, '2026-02-01T20:00:00Z') }))
    .add(target('M 31', { subs: subs(12, 300, '2026-09-20T21:00:00Z'), goalSec: 36000 }))
  const positions = new InMemoryTargetPositions()
    .add({ targetId: 'target-m-42', targetName: 'target-m-42', raHours: 5.59, decDeg: -5.39, objectType: 'emission_nebula' })
    .add({ targetId: 'target-m-31', targetName: 'target-m-31', raHours: 0.71, decDeg: 41.27, objectType: 'galaxy' })
  const planForward = makePlanForward({
    frames,
    positions,
    settings: new InMemoryPlanningSettings(site),
    ephemeris: new FakeEphemeris(),
    clock: new FixedClock(new Date('2026-09-29T15:00:00Z'))
  })
  const listStackingSuggestions = makeListStackingSuggestions({ frames, dismissals: new InMemoryDismissalStore() })
  return { planForward, listStackingSuggestions }
}

describe('ListNextActions', () => {
  it('[DSC-007] Given a site and targets, When next actions are listed, Then tonight’s capture comes before stacking', async () => {
    const deps = setup({ latitudeDeg: 51.5, longitudeDeg: -0.13, elevationM: 0 })
    const actions = await makeListNextActions(deps)()
    expect(actions.map(a => (a.kind === 'capture' ? `shoot ${a.targetName}` : a.kind === 'stack' ? `stack ${a.suggestion.targetName}` : a.kind === 'mosaic-tile' ? `tile ${a.tile}` : `messier ${a.number}`))).toEqual([
      'shoot M 31',
      'stack M 42'
    ])
    const [m31] = actions
    expect(m31.kind === 'capture' && m31.shortOfGoalSec).toBe(36000 - 3600)
  })

  it('[DSC-017] Given no site, When next actions are listed, Then the stacking suggestions still come back and nothing is reported as failing', async () => {
    const errors: unknown[] = []
    const actions = await makeListNextActions({ ...setup(null), onPlanError: e => errors.push(e) })()
    expect(actions.map(a => a.kind)).toEqual(['stack'])
    expect(errors).toEqual([])
  })

  it('[DSC-017] Given planning that fails, When next actions are listed, Then the stacking suggestions still come back and the failure is reported', async () => {
    const { listStackingSuggestions } = setup(null)
    const failure = new Error('ephemeris down')
    const errors: unknown[] = []
    const actions = await makeListNextActions({
      listStackingSuggestions,
      planForward: () => Promise.reject(failure),
      onPlanError: e => errors.push(e)
    })()
    expect(actions.map(a => a.kind)).toEqual(['stack'])
    expect(errors).toEqual([failure])
  })

  it('[NFR-009] Given next actions, When they are listed, Then only tonight and the closing-season nights are computed', async () => {
    const deps = setup({ latitudeDeg: 51.5, longitudeDeg: -0.13, elevationM: 0 })
    const scopes: unknown[] = []
    await makeListNextActions({ ...deps, planForward: options => (scopes.push(options), deps.planForward(options)) })()
    expect(scopes).toEqual([{ scope: 'tonight' }])
  })
})
