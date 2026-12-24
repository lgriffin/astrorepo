import { afterEach, describe, expect, it } from 'vitest'
import { FixedGradeLimits, InMemoryFrameGradeStore, measurement } from '@astro/testkit'
import { frameGradeStoreContract, gradeLimitsSourceContract } from '@astro/testkit/contracts/frame-grades.contract'
import { SqliteFrameGradeStore, SqliteGradeLimits } from '../../src/main/adapters/sqlite-frame-grades'
import { DEFAULT_GRADE_LIMITS, GRADE_LIMIT_KEYS, type GradeLimits } from '@astro/domain'
import { seedFitsFile, seedFitsScan, seedTarget, setupTestDb, teardownTestDb } from '../helpers/setup'

frameGradeStoreContract('in-memory', async lights => {
  const store = new InMemoryFrameGradeStore()
  for (const l of lights) store.add(l.targetId, { fileId: l.fileId, path: l.path, capturedAt: new Date(l.capturedAt), filter: l.filter })
  return store
})

afterEach(() => teardownTestDb())

function target(db: ReturnType<typeof setupTestDb>, id: string) {
  if (db.prepare('SELECT 1 FROM targets WHERE id = ?').get(id)) return
  seedTarget(db, { id, canonicalName: id.toUpperCase() })
}

frameGradeStoreContract('SQLite', async lights => {
  const db = setupTestDb()
  const scan = seedFitsScan(db)
  for (const l of lights) {
    target(db, l.targetId)
    seedFitsFile(db, scan, { id: l.fileId, filePath: l.path, targetId: l.targetId, dateObs: l.capturedAt.replace('Z', ''), filter: l.filter, imageType: 'Light', exposureSec: 10 })
  }
  // A stack and a dark of the same target are never graded.
  seedFitsFile(db, scan, { filePath: '/data/m42/stack.fit', targetId: 'm42', isStacked: true })
  seedFitsFile(db, scan, { filePath: '/data/m42/Dark_001.fit', targetId: 'm42', imageType: 'Dark' })
  return new SqliteFrameGradeStore(db)
})

gradeLimitsSourceContract('fixed', () => {
  const source = new FixedGradeLimits()
  return { source, save: async limits => void (source.limits = { ...source.limits, ...limits }) }
})

gradeLimitsSourceContract('SQLite', () => {
  const db = setupTestDb()
  const put = db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)')
  return {
    source: new SqliteGradeLimits(db),
    // Settings saves a cleared limit as an empty value.
    save: async limits => {
      for (const [key, value] of Object.entries(limits) as [keyof GradeLimits, number | null][]) put.run(GRADE_LIMIT_KEYS[key], value === null ? '' : String(value))
    }
  }
})

describe('SqliteFrameGradeStore', () => {
  it('[GRD-001] Given a measured frame that changed on disk since, When listed, Then the old measurement is not used, and the override is kept', async () => {
    const db = setupTestDb()
    const scan = seedFitsScan(db)
    target(db, 'm42')
    seedFitsFile(db, scan, { id: 'a', filePath: '/data/a.fit', targetId: 'm42', imageType: 'Light', fileSizeBytes: 100 })
    const store = new SqliteFrameGradeStore(db)
    await store.saveMeasurement('a', { measurement: measurement() }, new Date())
    await store.setOverride('a', 'keep', new Date())
    db.prepare("UPDATE fits_files SET file_size_bytes = 200 WHERE id = 'a'").run()
    expect((await store.lightsOf('m42'))[0]).toMatchObject({ measurement: null, measureError: null, override: 'keep' })
  })

  it('[NRP-002] Given lights with and without a target, When a night is listed, Then each is named by its target, its header or neither, with its camera', async () => {
    const db = setupTestDb()
    const scan = seedFitsScan(db)
    target(db, 'm42')
    seedFitsFile(db, scan, { id: 'a', filePath: '/a.fit', targetId: 'm42', imageType: 'Light', dateObs: '2026-01-10T21:00:00' })
    seedFitsFile(db, scan, { id: 'b', filePath: '/b.fit', imageType: 'Light', dateObs: '2026-01-10T21:01:00.123' })
    seedFitsFile(db, scan, { id: 'c', filePath: '/c.fit', imageType: 'Light', dateObs: '2026-01-10T21:02:00' })
    db.prepare("UPDATE fits_files SET object_name = 'Mystery', instrument = ' S50 ' WHERE id = 'b'").run()
    db.prepare("UPDATE fits_files SET object_name = ' ', instrument = '' WHERE id = 'c'").run()
    const lights = await new SqliteFrameGradeStore(db).lightsOfNight('2026-01-10')
    expect(lights.map(l => [l.targetId, l.targetName])).toEqual([['m42', 'M42'], [null, 'Mystery'], [null, 'No target name']])
    expect(lights.slice(1).map(l => l.camera)).toEqual(['S50', null])
  })

  it('[AI-004] Given a light the quality analysis flagged, When listed, Then it says so', async () => {
    const db = setupTestDb()
    const scan = seedFitsScan(db)
    target(db, 'm42')
    seedFitsFile(db, scan, { id: 'a', filePath: '/data/a.fit', targetId: 'm42', imageType: 'Light' })
    seedFitsFile(db, scan, { id: 'b', filePath: '/data/b.fit', targetId: 'm42', imageType: 'Light' })
    db.prepare("UPDATE fits_files SET quality_flag = 'reject' WHERE id = 'a'").run()
    expect((await new SqliteFrameGradeStore(db).lightsOf('m42')).map(l => [l.fileId, l.qualityRejected])).toEqual([['a', true], ['b', false]])
  })

  it('[GRD-007] Given more paths than one query may bind, When looked up, Then every known one comes back', async () => {
    const db = setupTestDb()
    const scan = seedFitsScan(db)
    const paths = Array.from({ length: 1200 }, (_, i) => `/data/L_${i}.fit`)
    db.transaction(() => paths.forEach((p, i) => seedFitsFile(db, scan, { id: `f${i}`, filePath: p, imageType: 'Light' })))()
    expect(await new SqliteFrameGradeStore(db).lightsAlongside(paths)).toHaveLength(1200)
  })

  it('[GRD-010] Given limits saved in Settings, some out of range, When read, Then valid ones are used and the rest fall back', async () => {
    const db = setupTestDb()
    const set = db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)')
    set.run(GRADE_LIMIT_KEYS.maxEccentricity, '0.5')
    set.run(GRADE_LIMIT_KEYS.maxFwhmRatio, '0.2')
    set.run(GRADE_LIMIT_KEYS.maxFwhmPixels, '4.5')
    expect(await new SqliteGradeLimits(db).read()).toEqual({ ...DEFAULT_GRADE_LIMITS, maxEccentricity: 0.5, maxFwhmPixels: 4.5 })
  })
})
