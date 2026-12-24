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

/** JoinArea on the local disk. Every write lands in the mosaic's own folder of the work area. */
export class NodeJoinArea implements JoinArea {
  /** The run folder, which must be a plain folder: a link there could empty or fill one elsewhere. */
  private async run(folder: string): Promise<string> {
    const dir = await ownFolder(folder, JOIN_RUN_FOLDER)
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
    const dir = await ownFolder(folder, JOIN_RUN_FOLDER)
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
        await fs.promises.rename(from, to)
      } catch (error) {
        await fs.promises.rm(record, { force: true })
        throw error
      }
      return to
    }
  }

  async clear(folder: string): Promise<void> {
    const dir = await ownFolder(folder, JOIN_RUN_FOLDER)
    if (dir) await fs.promises.rm(dir, { recursive: true, force: true })
  }
}
