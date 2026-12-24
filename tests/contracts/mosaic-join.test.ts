import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { InMemoryJoinArea } from '@astro/testkit'
import { joinAreaContract } from '@astro/testkit/contracts/mosaic-join.contract'
import { NodeJoinArea } from '../../src/main/adapters/node-join-area'

joinAreaContract('in-memory', async () => {
  const area = new InMemoryJoinArea()
  return { area, folder: '/work/mosaics/m31', elsewhere: '/astro', join: (...parts) => parts.join('/'), write: async (p, text) => void area.texts.set(p, text), read: async p => area.texts.get(p) ?? null }
})

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})
const tempDir = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'astro-join-'))
  dirs.push(d)
  return d
}

joinAreaContract('Node', async () => ({
  area: new NodeJoinArea(),
  folder: path.join(tempDir(), 'mosaics', 'm31'),
  elsewhere: tempDir(),
  join: (...parts) => path.join(...parts),
  write: (p, text) => fs.promises.writeFile(p, text),
  read: p => fs.promises.readFile(p, 'utf8').catch(() => null)
}))

describe('NodeJoinArea', () => {
  it('[MPJ-006] Given the run folder is a link to a folder elsewhere, When a join begins, Then it is refused and nothing there is removed', async () => {
    const folder = path.join(tempDir(), 'mosaics', 'm31')
    fs.mkdirSync(folder, { recursive: true })
    const elsewhere = tempDir()
    fs.writeFileSync(path.join(elsewhere, 'precious.fit'), 'x')
    fs.symlinkSync(elsewhere, path.join(folder, 'run'), 'dir')
    const area = new NodeJoinArea()
    await expect(area.begin(folder)).rejects.toThrow(/links to a folder outside the work area/)
    await expect(area.clear(folder)).rejects.toThrow(/links to a folder outside the work area/)
    expect(fs.readdirSync(elsewhere)).toEqual(['precious.fit'])
  })

  it("[MPJ-006] Given the mosaic's folder, or the one all mosaics share, is a link to a folder elsewhere, When a join begins, Then it is refused and nothing there is touched", async () => {
    for (const linked of ['mosaics', path.join('mosaics', 'm31')]) {
      const work = tempDir()
      const elsewhere = tempDir()
      const run = linked === 'mosaics' ? path.join(elsewhere, 'm31', 'run') : path.join(elsewhere, 'run')
      fs.mkdirSync(run, { recursive: true })
      fs.writeFileSync(path.join(run, 'precious.fit'), 'x')
      fs.mkdirSync(path.dirname(path.join(work, linked)), { recursive: true })
      fs.symlinkSync(elsewhere, path.join(work, linked), 'dir')
      const area = new NodeJoinArea()
      const folder = path.join(work, 'mosaics', 'm31')
      // Started one at a time: a rejection nobody awaits yet is an unhandled one, which fails the whole test run.
      for (const act of [() => area.begin(folder), () => area.clear(folder), () => area.files(folder), () => area.published(folder, 'j1')]) await expect(act()).rejects.toThrow(/links to a folder outside the work area/)
      expect(fs.readdirSync(run)).toEqual(['precious.fit'])
    }
  })

  it('[MPJ-008] Given a picture that takes the name while one is being published, or a disk with no links, When published, Then the other is not replaced and the new one still lands', async () => {
    const folder = path.join(tempDir(), 'mosaics', 'm31')
    const area = new NodeJoinArea()
    const run = await area.begin(folder)
    const publish = (manifest: (file: string) => unknown) => {
      fs.writeFileSync(path.join(run, 'joined.fit'), 'new')
      return area.publish(folder, 'joined.fit', 'M_31', manifest as never)
    }
    const landed = await publish(file => {
      if (file.endsWith('M_31.fit')) fs.writeFileSync(file, 'other')
      return {}
    })
    expect(landed).toBe(path.join(folder, 'M_31_2.fit'))
    expect(fs.readFileSync(path.join(folder, 'M_31.fit'), 'utf8')).toBe('other')
    expect(fs.existsSync(path.join(folder, 'M_31.fit.astrorepo.json'))).toBe(false)
    const link = vi.spyOn(fs.promises, 'link').mockRejectedValue(Object.assign(new Error('no links'), { code: 'EPERM' }))
    try {
      expect(fs.readFileSync(await publish(() => ({})), 'utf8')).toBe('new')
    } finally {
      link.mockRestore()
    }
    expect(await area.files(folder)).toEqual([])
  })

  it('[MPJ-012] Given a record that cannot be parsed, When a published picture is looked for, Then it is not taken for one', async () => {
    const folder = path.join(tempDir(), 'mosaics', 'm31')
    fs.mkdirSync(folder, { recursive: true })
    fs.writeFileSync(path.join(folder, 'M_31.fit'), 'x')
    fs.writeFileSync(path.join(folder, 'M_31.fit.astrorepo.json'), '{')
    expect(await new NodeJoinArea().published(folder, 'j1')).toBeNull()
  })
})
