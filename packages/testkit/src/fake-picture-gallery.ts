import type { ObjectCatalogue, ObjectFacts, Picture, PictureFile, PictureFolder, PictureTones } from '@astro/application'
import type { NamedObject } from '@astro/domain'

/**
 * Pictures from a script: the home folder's images and TIF folders, and the files in them by path
 * relative to the home folder ("images/M31.png", "tif/M42.tif"); a path with no folder of its own
 * ("M31.png") is in images. Reads answer with the file's own bytes and say how wide they were asked
 * to be, and every read is kept.
 */
export class InMemoryPictureFolder implements PictureFolder {
  /** The home folder; null when none is set. */
  home: string | null = '/home'
  /** The gallery folders the home folder has. */
  folders: string[] = ['images', 'tif']
  readonly files = new Map<string, { sizeBytes: number; modifiedAt: Date | null; bytes: string }>()
  readonly failures = new Map<string, string>()
  readonly reads: { path: string; maxWidth: number }[] = []
  listings = 0

  /** Adds a picture at a path under the home folder ("images/M42/final.png"), or under images when it names no gallery folder ("M31.png"). */
  add(relative: string, options: { modifiedAt?: string | null; sizeBytes?: number; bytes?: string } = {}): this {
    this.files.set(this.underFolder(relative), {
      sizeBytes: options.sizeBytes ?? 1000,
      modifiedAt: options.modifiedAt === null ? null : new Date(options.modifiedAt ?? '2026-10-01T12:00:00Z'),
      bytes: options.bytes ?? relative
    })
    return this
  }

  /** The full path of a picture added at `relative`. */
  pathOf(relative: string): string {
    return `${this.home ?? '/home'}/${this.underFolder(relative)}`
  }

  async roots(): Promise<string[]> {
    return this.home === null ? [] : this.folders.map(f => `${this.home}/${f}`)
  }

  async list(): Promise<PictureFile[]> {
    this.listings++
    if (this.home === null) return []
    return [...this.files.entries()]
      .filter(([rel]) => this.folders.includes(rel.split('/')[0]) && /\.(png|jpe?g|tiff?)$/i.test(rel) && !rel.split('/').some(p => p.startsWith('.')))
      .map(([rel, f]) => {
        const parts = rel.split('/')
        return { path: `${this.home}/${rel}`, name: parts[parts.length - 1], folders: parts.slice(1, -1), sizeBytes: f.sizeBytes, modifiedAt: f.modifiedAt }
      })
  }

  async read(path: string, maxWidth: number): Promise<Picture> {
    this.reads.push({ path, maxWidth })
    const failure = this.failures.get(path)
    if (failure) throw new Error(failure)
    const rel = this.home !== null && path.startsWith(`${this.home}/`) ? path.slice(this.home.length + 1) : null
    const file = rel === null || !this.folders.includes(rel.split('/')[0]) ? undefined : this.files.get(rel)
    if (!file) throw new Error(`${path} is no longer there.`)
    const mime = /\.png$/i.test(path) ? 'image/png' : /\.tiff?$/i.test(path) ? 'image/tiff' : 'image/jpeg'
    return { data: Buffer.from(file.bytes).toString('base64'), mime, width: null, height: null }
  }

  private underFolder(relative: string): string {
    return GALLERY_FOLDER_NAMES.includes(relative.split('/')[0]) ? relative : `images/${relative}`
  }
}

const GALLERY_FOLDER_NAMES = ['images', 'tif']

/**
 * Tones from a script: each TIFF's answer by path (linear unless set), kept until the file's size or
 * time changes, as the real adapter keeps it. `measured` lists every path whose pixels were read.
 */
export class InMemoryPictureTones implements PictureTones {
  readonly answers = new Map<string, boolean | 'unreadable'>()
  readonly measured: string[] = []
  private readonly kept = new Map<string, { stamp: string; linear: boolean | null }>()

  async linear(file: PictureFile): Promise<boolean | null> {
    const stamp = `${file.sizeBytes}|${file.modifiedAt?.getTime() ?? null}`
    const kept = this.kept.get(file.path)
    if (kept?.stamp === stamp) return kept.linear
    this.measured.push(file.path)
    const answer = this.answers.get(file.path) ?? true
    const linear = answer === 'unreadable' ? null : answer
    this.kept.set(file.path, { stamp, linear })
    return linear
  }
}

/** An object's facts with nothing known but its name, for tests that set only what they need. */
export function objectFacts(id: string, overrides: Partial<ObjectFacts> = {}): ObjectFacts {
  return {
    id,
    name: id,
    objectType: null,
    constellation: null,
    magnitude: null,
    sizeArcmin: null,
    raHours: null,
    decDeg: null,
    description: null,
    designations: [],
    aliases: [],
    collections: [],
    stage: 'not_observed',
    data: { lightFrames: 0, integrationSec: 0, nights: 0, lastNight: null, masters: 0, hasMosaicPlan: false },
    ...overrides
  }
}

/** A catalogue from a script: each object's facts, its designations and names taken from them. */
export class InMemoryObjectCatalogue implements ObjectCatalogue {
  readonly objects = new Map<string, ObjectFacts>()
  /** How many times the names were read, so a test can see the gallery read them afresh. */
  namesRead = 0

  add(facts: ObjectFacts): this {
    this.objects.set(facts.id, facts)
    return this
  }

  async namedObjects(): Promise<NamedObject[]> {
    this.namesRead++
    return [...this.objects.values()].map(o => ({
      id: o.id,
      designations: [...o.designations],
      names: [...(o.designations.includes(o.name) ? [] : [o.name]), ...o.aliases]
    }))
  }

  async objectFacts(objectId: string): Promise<ObjectFacts | null> {
    const o = this.objects.get(objectId)
    return o ? structuredClone(o) : null
  }
}
