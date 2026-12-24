import fs from 'fs'
import path from 'path'
import type { JoinArea } from '@astro/application'
import { JOIN_RUN_FOLDER, MANIFEST_SUFFIX, type JoinManifest } from '@astro/domain'
import { ownFolder } from './shared/work-folders'

/** A name with no folder in it, so nothing lands outside the folder it is meant for. */
function plain(name: string): string {
  if (name === '' || name === '.' || name === '..' || /[\\/]/.test(name)) throw new Error(`${name} is not a plain file name.`)
  return name
}

/** ".fit", or ".fit.fz" for a picture Siril compressed. */
const extensionOf = (name: string) => /\.[^.]+(\.fz)?$/i.exec(name)?.[0] ?? ''

/** Moves a file to a name nothing has. A link fails when the name is taken, where a rename would replace it. */
async function moveNew(from: string, to: string): Promise<void> {
  try {
    await fs.promises.link(from, to)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw error
    // Some disks (exFAT, some network shares) have no links; the caller has just seen the name is free.
    return fs.promises.rename(from, to)
  }
  // The run folder is emptied next, so a name left there loses nothing.
  await fs.promises.rm(from, { force: true }).catch(() => undefined)
}

/** JoinArea on the local disk. Every write lands in the mosaic's own folder of the work area. */
export class NodeJoinArea implements JoinArea {
  async missing(paths: string[]): Promise<string[]> {
    const there = await Promise.all(paths.map(p => fs.promises.access(p, fs.constants.R_OK).then(() => true, () => false)))
    return paths.filter((_, i) => !there[i])
  }

  /**
   * Whether the mosaic's folder is there. Neither it nor the folder all mosaics share may be a link:
   * emptying the run folder through one would remove a folder outside the work area.
   */
  private async own(folder: string): Promise<boolean> {
    const shared = path.dirname(folder)
    const root = path.dirname(shared)
    if (!(await ownFolder(root, path.basename(shared)))) return false
    return (await ownFolder(root, `${path.basename(shared)}/${path.basename(folder)}`)) !== null
  }

  /** The run folder, which must be a plain folder: a link there could empty or fill one elsewhere. */
  private async run(folder: string): Promise<string> {
    const dir = (await this.own(folder)) ? await ownFolder(folder, JOIN_RUN_FOLDER) : null
    if (!dir) throw new Error(`The join's working folder in ${folder} is missing.`)
    return dir
  }

  async begin(folder: string): Promise<string> {
    await this.clear(folder)
    await fs.promises.mkdir(path.join(folder, JOIN_RUN_FOLDER), { recursive: true })
    return this.run(folder)
  }

  async stage(folder: string, source: string, name: string): Promise<void> {
    const to = path.join(await this.run(folder), plain(name))
    try {
      await fs.promises.link(source, to)
    } catch {
      await fs.promises.copyFile(source, to)
    }
  }

  async writeScript(folder: string, name: string, text: string): Promise<string> {
    const file = path.join(await this.run(folder), plain(name))
    await fs.promises.writeFile(file, text, 'utf8')
    return file
  }

  async files(folder: string): Promise<string[]> {
    const dir = (await this.own(folder)) ? await ownFolder(folder, JOIN_RUN_FOLDER) : null
    return dir ? (await fs.promises.readdir(dir)).sort() : []
  }

  async publish(folder: string, file: string, name: string, manifest: (file: string) => JoinManifest): Promise<string> {
    const from = path.join(await this.run(folder), plain(file))
    await fs.promises.access(from)
    const extension = extensionOf(file)
    for (let n = 1; ; n++) {
      const to = path.join(folder, `${plain(name)}${n === 1 ? '' : `_${n}`}${extension}`)
      const record = `${to}${MANIFEST_SUFFIX}`
      if (await fs.promises.lstat(to).then(() => true, () => false)) continue
      try {
        // The record is made first and only if new, so it claims the name and no picture is ever without one.
        await fs.promises.writeFile(record, `${JSON.stringify(manifest(to), null, 2)}\n`, { encoding: 'utf8', flag: 'wx' })
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue
        throw error
      }
      try {
        await moveNew(from, to)
      } catch (error) {
        await fs.promises.rm(record, { force: true })
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue
        throw error
      }
      return to
    }
  }

  async published(folder: string, jobId: string): Promise<{ path: string; manifest: JoinManifest } | null> {
    if (!(await this.own(folder))) return null
    for (const name of (await fs.promises.readdir(folder)).filter(n => n.endsWith(MANIFEST_SUFFIX)).sort()) {
      const picture = path.join(folder, name.slice(0, -MANIFEST_SUFFIX.length))
      const manifest = await fs.promises.readFile(path.join(folder, name), 'utf8').then(text => JSON.parse(text) as JoinManifest).catch(() => null)
      if (manifest?.job?.id === jobId && (await this.missing([picture])).length === 0) return { path: picture, manifest }
    }
    return null
  }

  async clear(folder: string): Promise<void> {
    const dir = (await this.own(folder)) ? await ownFolder(folder, JOIN_RUN_FOLDER) : null
    if (dir) await fs.promises.rm(dir, { recursive: true, force: true })
  }
}
