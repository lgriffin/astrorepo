import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, describe, expect, it } from 'vitest'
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
    const folder = tempDir()
    const elsewhere = tempDir()
    fs.writeFileSync(path.join(elsewhere, 'precious.fit'), 'x')
    fs.symlinkSync(elsewhere, path.join(folder, 'run'), 'dir')
    const area = new NodeJoinArea()
    await expect(area.begin(folder)).rejects.toThrow(/links to a folder outside the work area/)
    await expect(area.clear(folder)).rejects.toThrow(/links to a folder outside the work area/)
    expect(fs.readdirSync(elsewhere)).toEqual(['precious.fit'])
  })
})
