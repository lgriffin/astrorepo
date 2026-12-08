import fs from 'fs'
import path from 'path'
import type { Picture, PictureFile, PictureFolder } from '@astro/application'
import type { LibraryRole } from '@astro/domain'
import type { SettingReader } from './shared/app-settings'
import { libraryFolder } from './shared/library-folders'

/**
 * Pictures the gallery shows: PNG, as Siril_Scripts and most editors export, JPEG, and TIFF, as
 * Seestar and stacking tools export (GAL-014). The window draws PNG and JPEG; a TIFF needs the shrinker.
 */
const PICTURE = /\.(png|jpe?g|tiff?)$/i
const TIFF = /\.tiff?$/i

/** The library's parts the gallery shows, in order: finished pictures, then exported stacks. */
export const GALLERY_FOLDERS = ['images', 'tif'] as const satisfies readonly LibraryRole[]

/** How deep under a root the gallery looks; deeper folders are left out. */
export const MAX_FOLDER_DEPTH = 8

/** The largest file read when it cannot be shrunk first, so one huge export cannot stall the window. */
export const MAX_UNSHRUNK_BYTES = 50 * 1024 * 1024

/**
 * Shrinks a picture to at most `maxWidth` wide; the time it was saved lets the shrinker keep what it
 * made until the file changes. The app passes one over Electron's image decoder and the TIFF reader;
 * tests leave it out.
 */
export type PictureShrinker = (filePath: string, maxWidth: number, modifiedMs: number) => Promise<Picture>

const isInside = (root: string, file: string) => {
  const rel = path.relative(root, file)
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}

const MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' }

/**
 * PictureFolder over the images and TIF folders of the home folder (spec 031, GAL-014). Walks them
 * for PNG, JPEG and TIFF files, leaving out hidden folders and links so a loop or a link out of a
 * folder is never followed, and reads a picture only to send it to the window.
 */
export class NodePictureFolder implements PictureFolder {
  constructor(
    private readonly setting: SettingReader,
    private readonly shrink: PictureShrinker | null = null
  ) {}

  async roots(): Promise<string[]> {
    // The library's pictures and TIFF folders: each chosen in Settings, else found in the home folder in any case (LAY-004, GAL-014).
    const dirs = GALLERY_FOLDERS.map(role => libraryFolder(this.setting, role)).filter((dir): dir is string => dir !== null)
    return [...new Set(dirs)].filter(dir => {
      try {
        // lstat, so a gallery folder that is a link to somewhere else is not followed (GAL-011).
        return fs.lstatSync(dir).isDirectory()
      } catch {
        return false
      }
    })
  }

  async list(): Promise<PictureFile[]> {
    const out: PictureFile[] = []
    const walk = (dir: string, folders: string[]) => {
      let entries: fs.Dirent[]
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true })
      } catch {
        return
      }
      for (const e of entries) {
        if (e.name.startsWith('.')) continue
        const full = path.join(dir, e.name)
        if (e.isDirectory()) {
          if (folders.length < MAX_FOLDER_DEPTH) walk(full, [...folders, e.name])
        } else if (e.isFile() && PICTURE.test(e.name)) {
          try {
            const st = fs.statSync(full)
            out.push({ path: full, name: e.name, folders, sizeBytes: st.size, modifiedAt: st.mtime })
          } catch {
            // Gone between the listing and the look: left out.
          }
        }
      }
    }
    for (const root of await this.roots()) walk(root, [])
    return out
  }

  async read(filePath: string, maxWidth: number): Promise<Picture> {
    const name = path.basename(filePath)
    const roots = await this.roots()
    let st: fs.Stats
    let real: string
    try {
      st = fs.lstatSync(filePath)
      real = fs.realpathSync(filePath)
    } catch {
      throw new Error(`${name} is no longer there. Open the gallery again to see what is.`)
    }
    // Checked again on every read, as the file may have been swapped for a link since it was listed (GAL-011).
    if (!st.isFile() || !roots.some(root => isInside(fs.realpathSync(root), real))) {
      throw new Error(`${name} is no longer a picture in the images or TIF folder. Open the gallery again to see what is.`)
    }
    if (this.shrink) return this.shrink(filePath, maxWidth, st.mtimeMs)
    if (TIFF.test(name)) throw new Error(`${name} is a TIFF, which only the desktop app draws. Open its folder to view it.`)
    if (st.size > MAX_UNSHRUNK_BYTES) throw new Error(`${name} is too large to show here. Open its folder to view it.`)
    const mime = MIME[path.extname(filePath).toLowerCase()]
    if (!mime) throw new Error(`${name} is not a PNG, JPEG or TIFF.`)
    return { data: fs.readFileSync(filePath).toString('base64'), mime, width: null, height: null }
  }
}
