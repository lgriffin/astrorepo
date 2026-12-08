import { describe, it, expect } from 'vitest'
import type { ObjectCatalogue, PictureFile, PictureFolder, PictureTones } from '@astro/application'

/** A file in the home folder, by its path relative to the home folder ("images/M42/final.png", "tif/M42.tif"). */
export interface SeedPicture {
  relative: string
  bytes: string
  modifiedAt: string
}

export interface PictureFolderSeed {
  /** False when no home folder is set. */
  hasHome: boolean
  /** The gallery folders the home folder has ("images", "tif"). */
  folders: string[]
  files: SeedPicture[]
}

export interface PictureFolderHarness {
  folder: PictureFolder
  /** The full paths of the seeded gallery folders, images first. */
  roots: string[]
  pathOf(relative: string): string
}

/** Every PictureFolder adapter must pass this suite. */
export function pictureFolderContract(adapterName: string, setup: (seed: PictureFolderSeed) => Promise<PictureFolderHarness>): void {
  const files: SeedPicture[] = [
    { relative: 'images/M31.png', bytes: 'andromeda', modifiedAt: '2026-10-01T20:00:00Z' },
    { relative: 'images/M42/final.png', bytes: 'orion', modifiedAt: '2026-09-01T20:00:00Z' },
    { relative: 'images/M42/v1/older.JPG', bytes: 'orion v1', modifiedAt: '2026-08-01T20:00:00Z' },
    { relative: 'images/NGC7000.tif', bytes: 'tiff', modifiedAt: '2026-08-01T20:00:00Z' },
    { relative: 'images/notes.txt', bytes: 'text', modifiedAt: '2026-08-01T20:00:00Z' },
    { relative: 'images/.thumbs/M31.png', bytes: 'hidden', modifiedAt: '2026-08-01T20:00:00Z' },
    { relative: 'tif/IC434.tif', bytes: 'horsehead', modifiedAt: '2026-07-01T20:00:00Z' },
    { relative: 'tif/2025/M16.TIFF', bytes: 'eagle', modifiedAt: '2026-07-01T20:00:00Z' },
    { relative: 'tif/IC434.fit', bytes: 'master', modifiedAt: '2026-07-01T20:00:00Z' }
  ]
  const sorted = (rows: unknown[][]) => rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])))

  describe(`PictureFolder contract: ${adapterName}`, () => {
    it('[GAL-001] [GAL-014] Given PNG, JPEG, TIFF and other files in the images and TIF folders, When listed, Then every PNG, JPEG and TIFF comes back with its folders under its own root, size and time, and nothing else', async () => {
      const h = await setup({ hasHome: true, folders: ['images', 'tif'], files })
      expect(await h.folder.roots()).toEqual(h.roots)
      const listed = await h.folder.list()
      expect(sorted(listed.map(p => [p.path, p.name, p.folders]))).toEqual(sorted([
        [h.pathOf('images/M31.png'), 'M31.png', []],
        [h.pathOf('images/M42/final.png'), 'final.png', ['M42']],
        [h.pathOf('images/M42/v1/older.JPG'), 'older.JPG', ['M42', 'v1']],
        [h.pathOf('images/NGC7000.tif'), 'NGC7000.tif', []],
        [h.pathOf('tif/IC434.tif'), 'IC434.tif', []],
        [h.pathOf('tif/2025/M16.TIFF'), 'M16.TIFF', ['2025']]
      ]))
      const m31 = listed.find(p => p.name === 'M31.png')!
      expect(m31.sizeBytes).toBe('andromeda'.length)
      expect(m31.modifiedAt?.toISOString()).toBe('2026-10-01T20:00:00.000Z')
    })

    it('[GAL-014] Given a home folder with a TIF folder but no images folder, When listed, Then the TIF folder is the one root and its pictures are listed', async () => {
      const h = await setup({ hasHome: true, folders: ['tif'], files: files.filter(f => f.relative.startsWith('tif/')) })
      expect(await h.folder.roots()).toEqual(h.roots)
      expect(h.roots).toHaveLength(1)
      expect((await h.folder.list()).map(p => p.name).sort()).toEqual(['IC434.tif', 'M16.TIFF'])
    })

    it('[GAL-012] Given no home folder, When listed, Then there is no root and nothing is listed', async () => {
      const h = await setup({ hasHome: false, folders: [], files: [] })
      expect(await h.folder.roots()).toEqual([])
      expect(await h.folder.list()).toEqual([])
    })

    it('[NFR-021] Given a listed PNG, When read, Then its bytes come back as base64 with its type', async () => {
      const h = await setup({ hasHome: true, folders: ['images', 'tif'], files })
      const picture = await h.folder.read(h.pathOf('images/M31.png'), 400)
      expect(picture.mime).toBe('image/png')
      expect(Buffer.from(picture.data, 'base64').toString()).toBe('andromeda')
      expect((await h.folder.read(h.pathOf('images/M42/v1/older.JPG'), 400)).mime).toBe('image/jpeg')
    })

    it('[GAL-013] Given a picture gone from disk, When read, Then the read fails with a reason', async () => {
      const h = await setup({ hasHome: true, folders: ['images', 'tif'], files })
      await expect(h.folder.read(h.pathOf('images/gone.png'), 400)).rejects.toThrow(/no longer there/)
      await expect(h.folder.read(h.pathOf('tif/gone.tif'), 400)).rejects.toThrow(/no longer there/)
    })
  })
}

export interface PictureTonesHarness {
  tones: PictureTones
  /** Sets what reading a path's pixels finds: linear or not, or that it cannot be read. */
  answer(path: string, linear: boolean | 'unreadable'): void
  /** Every path whose pixels were read, in order. */
  measured(): string[]
}

/** Every PictureTones adapter must pass this suite. */
export function pictureTonesContract(adapterName: string, setup: () => Promise<PictureTonesHarness>): void {
  const file = (path: string, sizeBytes = 100, modifiedAt: string | null = '2026-12-01T20:00:00Z'): PictureFile => ({
    path, name: path.split('/').pop()!, folders: [], sizeBytes, modifiedAt: modifiedAt === null ? null : new Date(modifiedAt)
  })

  describe(`PictureTones contract: ${adapterName}`, () => {
    it('[GAL-015] Given linear and processed TIFFs, When judged, Then each answer comes from its pixels', async () => {
      const h = await setup()
      h.answer('/tif/M42.tif', true)
      h.answer('/tif/M31.tif', false)
      expect(await h.tones.linear(file('/tif/M42.tif'))).toBe(true)
      expect(await h.tones.linear(file('/tif/M31.tif'))).toBe(false)
    })

    it('[GAL-015] Given a TIFF judged before, When judged again unchanged, Then its pixels are not read again; once its size or time changes, they are', async () => {
      const h = await setup()
      h.answer('/tif/M42.tif', true)
      await h.tones.linear(file('/tif/M42.tif'))
      expect(await h.tones.linear(file('/tif/M42.tif'))).toBe(true)
      expect(h.measured()).toEqual(['/tif/M42.tif'])
      h.answer('/tif/M42.tif', false)
      expect(await h.tones.linear(file('/tif/M42.tif', 200))).toBe(false)
      expect(await h.tones.linear(file('/tif/M42.tif', 200, '2026-12-02T20:00:00Z'))).toBe(false)
      expect(await h.tones.linear(file('/tif/M42.tif', 200, null))).toBe(false)
      expect(await h.tones.linear(file('/tif/M42.tif', 200, null))).toBe(false)
      expect(h.measured()).toEqual(['/tif/M42.tif', '/tif/M42.tif', '/tif/M42.tif', '/tif/M42.tif'])
    })

    it('[GAL-015] Given a TIFF that cannot be read, When judged twice, Then it is unknown and is not read again until it changes', async () => {
      const h = await setup()
      h.answer('/tif/broken.tif', 'unreadable')
      expect(await h.tones.linear(file('/tif/broken.tif'))).toBeNull()
      expect(await h.tones.linear(file('/tif/broken.tif'))).toBeNull()
      expect(h.measured()).toEqual(['/tif/broken.tif'])
    })
  })
}

/** An object of the catalogue as the contract seeds it. */
export interface SeedCatalogueObject {
  id: string
  /** Its canonical name: a common name, or a designation for an object that has none. */
  name: string
  entries: { catalogue: 'M' | 'NGC' | 'IC' | 'C' | 'Sh2'; designation: string }[]
  aliases: string[]
  objectType: string
  constellation: string | null
  magnitude: number | null
  sizeArcmin: number | null
  raHours: number | null
  decDeg: number | null
  stage: string
  collections: string[]
}

export interface ObjectCatalogueSeed {
  objects: SeedCatalogueObject[]
  /** Light frames: the target, DATE-OBS (UTC) and the exposure. */
  lights: { targetId: string; dateObs: string; exposureSec: number }[]
  /** Stacked masters, one per entry. */
  masters: string[]
  /** Targets with a saved mosaic plan. */
  mosaics: string[]
}

/** Every ObjectCatalogue adapter must pass this suite. */
export function objectCatalogueContract(adapterName: string, setup: (seed: ObjectCatalogueSeed) => Promise<ObjectCatalogue>): void {
  const seed: ObjectCatalogueSeed = {
    objects: [
      {
        id: 't-m31', name: 'Andromeda Galaxy', entries: [{ catalogue: 'NGC', designation: 'NGC 224' }, { catalogue: 'M', designation: 'M31' }],
        aliases: ['Great Andromeda Nebula', 'NGC 224'], objectType: 'galaxy', constellation: 'Andromeda', magnitude: 3.4, sizeArcmin: 178,
        raHours: 0.7122, decDeg: 41.2689, stage: 'raw_captured', collections: ['Messier']
      },
      {
        id: 't-ngc9', name: 'NGC 9', entries: [{ catalogue: 'NGC', designation: 'NGC 9' }], aliases: [], objectType: 'galaxy',
        constellation: 'Pegasus', magnitude: 13.5, sizeArcmin: 1.5, raHours: 0.1489, decDeg: 23.8167, stage: 'not_observed', collections: []
      }
    ],
    lights: [
      { targetId: 't-m31', dateObs: '2026-09-20T21:00:00', exposureSec: 300 },
      { targetId: 't-m31', dateObs: '2026-09-21T02:00:00', exposureSec: 300 },
      { targetId: 't-m31', dateObs: '2026-09-25T22:00:00', exposureSec: 120 }
    ],
    masters: ['t-m31'],
    mosaics: ['t-m31']
  }

  describe(`ObjectCatalogue contract: ${adapterName}`, () => {
    it('[GAL-003] Given objects with catalogue entries and aliases, When named, Then designations come in catalogue order and names hold the common name and other aliases, not designations', async () => {
      const catalogue = await setup(seed)
      const named = (await catalogue.namedObjects()).sort((a, b) => a.id.localeCompare(b.id))
      expect(named).toEqual([
        { id: 't-m31', designations: ['M31', 'NGC 224'], names: ['Andromeda Galaxy', 'Great Andromeda Nebula'] },
        { id: 't-ngc9', designations: ['NGC 9'], names: [] }
      ])
    })

    it('[GAL-005] [GAL-006] Given an object with frames, a master, a mosaic plan and a collection, When its facts are read, Then the catalogue facts and the user’s data come back', async () => {
      const catalogue = await setup(seed)
      expect(await catalogue.objectFacts('t-m31')).toEqual({
        id: 't-m31',
        name: 'Andromeda Galaxy',
        objectType: 'galaxy',
        constellation: 'Andromeda',
        magnitude: 3.4,
        sizeArcmin: 178,
        raHours: 0.7122,
        decDeg: 41.2689,
        description: null,
        designations: ['M31', 'NGC 224'],
        aliases: ['Great Andromeda Nebula'],
        collections: [{ id: expect.any(String), name: 'Messier' }],
        stage: 'raw_captured',
        data: { lightFrames: 3, integrationSec: 720, nights: 2, lastNight: '2026-09-25', masters: 1, hasMosaicPlan: true }
      })
    })

    it('[GAL-006] Given an object without frames, When its facts are read, Then its data is empty; and an unknown object has no facts', async () => {
      const catalogue = await setup(seed)
      expect((await catalogue.objectFacts('t-ngc9'))?.data).toEqual({ lightFrames: 0, integrationSec: 0, nights: 0, lastNight: null, masters: 0, hasMosaicPlan: false })
      expect((await catalogue.objectFacts('t-ngc9'))?.aliases).toEqual([])
      expect(await catalogue.objectFacts('nope')).toBeNull()
    })
  })
}
