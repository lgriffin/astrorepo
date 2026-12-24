import { describe, expect, it } from 'vitest'
import type { JoinArea } from '@astro/application'
import { JOIN_RUN_FOLDER, MANIFEST_SUFFIX, type JoinManifest } from '@astro/domain'

export interface JoinAreaHarness {
  area: JoinArea
  /** A mosaic's own folder, not made yet. */
  folder: string
  /** A folder outside it, where masters live. */
  elsewhere: string
  /** Joins path parts as the adapter's paths are joined. */
  join(...parts: string[]): string
  /** Writes a file as Siril or the user would, outside the port. */
  write(path: string, text: string): Promise<void>
  /** A file's text, or null when it is not there. */
  read(path: string): Promise<string | null>
}

const record = (file: string) => ({ format: 'astrorepo-mosaic-manifest', result: { file } }) as unknown as JoinManifest

/**
 * Every JoinArea adapter must pass this suite. The join relies on: a run folder that starts
 * empty, masters that are only read, a missing master rejecting (its panel is then left out), and
 * a finished picture that never takes the place of an earlier one.
 */
export function joinAreaContract(adapterName: string, setup: () => Promise<JoinAreaHarness>): void {
  describe(`JoinArea contract: ${adapterName}`, () => {
    it("[NFR-006] [MPJ-006] Given files an earlier join left, When a join begins, Then its run folder is inside the mosaic's folder and empty", async () => {
      const h = await setup()
      const run = h.join(h.folder, JOIN_RUN_FOLDER)
      expect(await h.area.files(h.folder)).toEqual([])
      expect(await h.area.begin(h.folder)).toBe(run)
      await h.write(h.join(run, 's_00001.fit'), 'old')
      expect(await h.area.files(h.folder)).toEqual(['s_00001.fit'])
      expect(await h.area.begin(h.folder)).toBe(run)
      expect(await h.area.files(h.folder)).toEqual([])
    })

    it('[NFR-006] [MPJ-006] Given a master and a script, When put in the run folder, Then both are there under their names, and the master stays where it was after the run is cleared', async () => {
      const h = await setup()
      const master = h.join(h.elsewhere, 'M 31 a.fit')
      await h.write(master, 'pixels')
      await h.area.begin(h.folder)
      await h.area.stage(h.folder, master, 'panel_01.fit')
      const script = await h.area.writeScript(h.folder, 'join.ssf', 'requires 1.4.0\n')
      expect(script).toBe(h.join(h.folder, JOIN_RUN_FOLDER, 'join.ssf'))
      expect(await h.read(script)).toBe('requires 1.4.0\n')
      expect(await h.read(h.join(h.folder, JOIN_RUN_FOLDER, 'panel_01.fit'))).toBe('pixels')
      expect(await h.area.files(h.folder)).toEqual(['join.ssf', 'panel_01.fit'])
      await h.area.clear(h.folder)
      expect(await h.area.files(h.folder)).toEqual([])
      expect(await h.read(master)).toBe('pixels')
      await h.area.clear(h.folder)
    })

    it('[NFR-006] [MPJ-007] Given a master that is not there, or a name holding a path, When put in the run folder, Then it is refused', async () => {
      const h = await setup()
      const master = h.join(h.elsewhere, 'a.fit')
      await h.write(master, 'pixels')
      await expect(h.area.stage(h.folder, master, 'a.fit')).rejects.toThrow(/working folder/)
      await h.area.begin(h.folder)
      await expect(h.area.stage(h.folder, h.join(h.elsewhere, 'gone.fit'), 'gone.fit')).rejects.toThrow()
      for (const name of ['../a.fit', 'sub/a.fit', '..', '']) {
        await expect(h.area.stage(h.folder, master, name)).rejects.toThrow(/not a plain file name/)
        await expect(h.area.writeScript(h.folder, name, 'x')).rejects.toThrow(/not a plain file name/)
        await expect(h.area.publish(h.folder, name, 'x', record)).rejects.toThrow(/not a plain file name/)
      }
      expect(await h.area.files(h.folder)).toEqual([])
    })

    it("[NFR-006] [MPJ-008] Given finished pictures of one name, When published, Then each lands in the mosaic's folder with its record, and none replaces another", async () => {
      const h = await setup()
      const run = await h.area.begin(h.folder)
      const publish = async (text: string, file = 'joined.fit') => {
        await h.write(h.join(run, file), text)
        return h.area.publish(h.folder, file, 'M_31_r1.5', record)
      }
      const [first, second, packed] = [await publish('one'), await publish('two'), await publish('three', 'joined.fit.fz')]
      expect([first, second, packed]).toEqual(['M_31_r1.5.fit', 'M_31_r1.5_2.fit', 'M_31_r1.5.fit.fz'].map(n => h.join(h.folder, n)))
      expect(await h.read(first)).toBe('one')
      expect(await h.read(second)).toBe('two')
      expect(JSON.parse((await h.read(`${second}${MANIFEST_SUFFIX}`)) ?? '')).toEqual(record(second))
      expect(await h.area.files(h.folder)).toEqual([])
      await h.area.clear(h.folder)
      expect(await h.read(first)).toBe('one')
    })

    it('[NFR-006] [MPJ-005] Given a master that is there and one that is not, When asked, Then only the missing one is named', async () => {
      const h = await setup()
      const [here, gone] = [h.join(h.elsewhere, 'here.fit'), h.join(h.elsewhere, 'gone.fit')]
      await h.write(here, 'pixels')
      expect(await h.area.missing([here, gone])).toEqual([gone])
      expect(await h.area.missing([])).toEqual([])
    })

    it('[NFR-006] [MPJ-012] Given a picture a job published, When asked by job, Then it is found with its record, and another job or a record with no picture gives none', async () => {
      const h = await setup()
      expect(await h.area.published(h.folder, 'j1')).toBeNull()
      const run = await h.area.begin(h.folder)
      await h.write(h.join(run, 'joined.fit'), 'one')
      const manifest = (file: string) => ({ ...record(file), job: { id: 'j1' } }) as unknown as JoinManifest
      const path = await h.area.publish(h.folder, 'joined.fit', 'M_31', manifest)
      await h.write(`${h.join(h.folder, 'lost.fit')}${MANIFEST_SUFFIX}`, JSON.stringify({ job: { id: 'j2' } }))
      expect(await h.area.published(h.folder, 'j1')).toEqual({ path, manifest: manifest(path) })
      expect(await h.area.published(h.folder, 'j2')).toBeNull()
      expect(await h.area.published(h.folder, 'j3')).toBeNull()
    })

    it('[NFR-006] [MPJ-009] Given no such picture in the run folder, When published, Then it is refused and no record is left', async () => {
      const h = await setup()
      await h.area.begin(h.folder)
      await expect(h.area.publish(h.folder, 'joined.fit', 'M_31', record)).rejects.toThrow()
      expect(await h.read(`${h.join(h.folder, 'M_31.fit')}${MANIFEST_SUFFIX}`)).toBeNull()
    })
  })
}
