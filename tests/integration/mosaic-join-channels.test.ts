import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type Database from 'better-sqlite3'
import { layoutGrid } from '@astro/domain'
import { gridDefinition, solvedField } from '@astro/testkit'
import { seedFitsFile, seedFitsScan, seedTarget, setupTestDb, teardownTestDb } from '../helpers/setup'
import type { Desktop } from '../../src/main/transport/desktop'
import type { MosaicJoinView, WorkspaceSaveView } from '../../src/shared/types'

let sqlite: Database.Database
const kickJobs = vi.fn()
vi.mock('../../src/main/db/connection', () => ({ getSqlite: () => sqlite, resetDatabase: () => ({ cleared: true }) }))
vi.mock('../../src/main/jobs-host', () => ({ kickJobs: () => kickJobs(), jobs: () => ({}), startJobs: async () => ({}) }))
const { ChannelRouter } = await import('../../src/main/transport/router')
const { registerHandlers } = await import('../../src/main/ipc/handlers')
const { SqliteSolveStore } = await import('../../src/main/adapters/sqlite-sky-geometry')
const { SqliteJobStore } = await import('../../src/main/adapters/sqlite-jobs')

const grid = gridDefinition({ centre: { raDeg: 10.6847, decDeg: 41.2688 }, rows: 1, columns: 3 })

describe('Joining a mosaic over the real database (specs/051-mosaic-join)', () => {
  const router = new ChannelRouter()
  registerHandlers(router, {} as Desktop)
  const call = <T>(channel: string, args?: unknown) => router.invoke(channel, args) as Promise<T>
  let work: string
  let id: string
  const setting = (key: string, value: string) => sqlite.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)').run(key, value)

  beforeEach(async () => {
    work = fs.mkdtempSync(path.join(os.tmpdir(), 'astro-join-ipc-'))
    kickJobs.mockClear()
    sqlite = setupTestDb()
    seedTarget(sqlite, { id: 'm31', canonicalName: 'M 31' })
    setting('work_area_path', work)
    const scan = seedFitsScan(sqlite)
    const solves = new SqliteSolveStore(sqlite)
    for (const p of layoutGrid(grid).slice(0, 2)) {
      const file = path.join(work, 'library', `${p.id}.fit`)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, 'pixels')
      const fileId = seedFitsFile(sqlite, scan, { filePath: file, targetId: 'm31', isStacked: true, exposureSec: 10, ncombine: 360, filter: 'Ha' })
      sqlite.prepare('UPDATE fits_files SET naxis1 = 1080, naxis2 = 1920, total_exposure = 3600 WHERE id = ?').run(fileId)
      await solves.save({ path: file, field: solvedField(p.centre.raDeg, p.centre.decDeg), source: 'astap', solvedAt: new Date(), error: null })
    }
    const made = await call<WorkspaceSaveView>('workspace:create', {
      name: 'Andromeda',
      target_id: 'm31',
      grid: { ra_deg: grid.centre.raDeg, dec_deg: grid.centre.decDeg, position_angle_deg: grid.positionAngleDeg, rows: 1, columns: 3, overlap_x: grid.overlapX, overlap_y: grid.overlapY, field_width_deg: grid.field.widthDeg, field_height_deg: grid.field.heightDeg, field_source: 'manual' }
    })
    id = made.workspaceId as string
  })
  afterEach(() => {
    teardownTestDb()
    fs.rmSync(work, { recursive: true, force: true })
  })

  it('[MPJ-001, MPJ-005] Given masters on two of three panels and no Siril, When the page asks, Then it shows what would be joined, the hole, the space, and why it cannot be queued', async () => {
    setting('tool_path_siril', path.join(work, 'nowhere'))
    const view = await call<MosaicJoinView>('workspace:joins', { workspace_id: id })
    expect(view.folder).toBe(path.join(work, 'mosaics', `Andromeda-${id}`))
    expect(view.joins).toHaveLength(1)
    expect(view.joins[0]).toMatchObject({
      filter: 'Ha',
      summary: '2 of 3 panels, 2 h',
      panels: [{ panelId: 'R1C1', name: 'R1C1.fit', depth: '1 h, 360 frames' }, { panelId: 'R1C2' }],
      missing: 'R1C3 has no master to join here, so the picture has a hole there.',
      leftOut: []
    })
    expect(view.joins[0].space).toMatch(/^Needs up to .+ while it runs; .+ is free\.$/)
    expect(view.joins[0].refusal).toMatch(/^Siril was not found/)
    expect(await call('workspace:queue-join', { workspace_id: id, key: view.joins[0].key, timing: 'now' })).toMatchObject({ ok: false, error: expect.stringMatching(/^Siril was not found/) })
    expect(kickJobs).not.toHaveBeenCalled()
    expect(await call('workspace:joins', { workspace_id: 'gone' })).toBeNull()
  })

  it('[MPJ-004, MPJ-011] Given Siril is set, When a join is queued, Then it is in Jobs with its masters and the page lists it, then its picture once it is done', async () => {
    const siril = path.join(work, process.platform === 'win32' ? 'siril-cli.exe' : 'siril-cli')
    fs.writeFileSync(siril, '', { mode: 0o755 })
    setting('tool_path_siril', siril)
    const [join] = (await call<MosaicJoinView>('workspace:joins', { workspace_id: id })).joins
    expect(join.refusal).toBeNull()
    expect(await call('workspace:queue-join', { workspace_id: id, key: join.key, timing: 'window' })).toEqual({ ok: true, title: 'Join 2 panels of Andromeda (Ha)' })
    expect(kickJobs).toHaveBeenCalledOnce()
    const store = new SqliteJobStore(sqlite)
    const [job] = await store.list()
    expect(job).toMatchObject({ kind: 'join', timing: 'window', targetId: 'm31', join: { workspaceId: id, program: siril, name: 'Andromeda_Ha_r1_2panels' } })
    const waiting = await call<MosaicJoinView>('workspace:joins', { workspace_id: id })
    expect(waiting.runs).toEqual([{ id: job.id, title: job.title, state: 'queued', stateLabel: 'Queued', at: job.queuedAt.toISOString(), note: null, output: null }])
    expect(waiting.joins[0].refusal).toBe('This mosaic already has a join waiting in Jobs.')
    await store.update(job.id, { state: 'succeeded', finishedAt: new Date(), note: 'Joined R1C1 and R1C2.', progress: { step: 3, of: 3, key: 'join', label: null, published: ['/w/a.fit'] } })
    expect((await call<MosaicJoinView>('workspace:joins', { workspace_id: id })).runs[0]).toMatchObject({ stateLabel: 'Done', note: 'Joined R1C1 and R1C2.', output: '/w/a.fit' })
  })
})
