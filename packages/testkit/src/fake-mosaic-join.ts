import type { JoinArea } from '@astro/application'
import { JOIN_RUN_FOLDER, MANIFEST_SUFFIX, type JoinManifest } from '@astro/domain'

const plain = (name: string) => {
  if (name === '' || name === '.' || name === '..' || /[\\/]/.test(name)) throw new Error(`${name} is not a plain file name.`)
  return name
}

/** JoinArea over a map of path to text. Masters to stage are added to `texts` first. */
export class InMemoryJoinArea implements JoinArea {
  readonly texts = new Map<string, string>()
  private readonly made = new Set<string>()

  private run(folder: string): string {
    const dir = `${folder}/${JOIN_RUN_FOLDER}`
    if (!this.made.has(dir)) throw new Error(`The join's working folder in ${folder} is missing.`)
    return dir
  }

  async missing(paths: string[]): Promise<string[]> {
    return paths.filter(p => !this.texts.has(p))
  }

  async begin(folder: string): Promise<string> {
    await this.clear(folder)
    this.made.add(`${folder}/${JOIN_RUN_FOLDER}`)
    return this.run(folder)
  }

  async stage(folder: string, source: string, name: string): Promise<void> {
    const text = this.texts.get(source)
    const to = `${this.run(folder)}/${plain(name)}`
    if (text === undefined) throw new Error(`ENOENT: no such file, ${source}`)
    this.texts.set(to, text)
  }

  async writeScript(folder: string, name: string, text: string): Promise<string> {
    const file = `${this.run(folder)}/${plain(name)}`
    this.texts.set(file, text)
    return file
  }

  async files(folder: string): Promise<string[]> {
    const dir = `${folder}/${JOIN_RUN_FOLDER}/`
    return [...this.texts.keys()].filter(p => p.startsWith(dir)).map(p => p.slice(dir.length)).sort()
  }

  async publish(folder: string, file: string, name: string, manifest: (file: string) => JoinManifest): Promise<string> {
    const from = `${this.run(folder)}/${plain(file)}`
    const text = this.texts.get(from)
    if (text === undefined) throw new Error(`ENOENT: no such file, ${from}`)
    const extension = /\.[^.]+(\.fz)?$/i.exec(file)?.[0] ?? ''
    let to = `${folder}/${plain(name)}${extension}`
    for (let n = 2; this.texts.has(to) || this.texts.has(`${to}${MANIFEST_SUFFIX}`); n++) to = `${folder}/${name}_${n}${extension}`
    this.texts.set(`${to}${MANIFEST_SUFFIX}`, JSON.stringify(manifest(to)))
    this.texts.set(to, text)
    this.texts.delete(from)
    return to
  }

  async published(folder: string, jobId: string): Promise<{ path: string; manifest: JoinManifest } | null> {
    for (const [file, text] of this.texts) {
      const path = file.slice(0, -MANIFEST_SUFFIX.length)
      if (!file.startsWith(`${folder}/`) || !file.endsWith(MANIFEST_SUFFIX) || !this.texts.has(path)) continue
      const manifest = JSON.parse(text) as JoinManifest
      if (manifest.job?.id === jobId) return { path, manifest }
    }
    return null
  }

  async clear(folder: string): Promise<void> {
    const dir = `${folder}/${JOIN_RUN_FOLDER}`
    this.made.delete(dir)
    for (const p of [...this.texts.keys()]) if (p.startsWith(`${dir}/`)) this.texts.delete(p)
  }
}
