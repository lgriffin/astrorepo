import fs from 'fs'
import path from 'path'
import { nativeImage } from 'electron'
import type { Picture } from '@astro/application'
import type { ImagePreview } from '@astro/domain'
import { MAX_UNSHRUNK_BYTES } from '../adapters/node-picture-folder'

/** How much shrunk picture data is kept, so scrolling back through the gallery does not decode it again. */
const KEEP_BYTES = 64 * 1024 * 1024

/** Least recently used first: a hit moves to the end, and the oldest go once the total is over KEEP_BYTES. */
const kept = new Map<string, Picture>()
let keptBytes = 0

function keep(key: string, picture: Picture): void {
  if (kept.has(key)) return
  kept.set(key, picture)
  keptBytes += picture.data.length
  for (const [oldest, p] of kept) {
    if (keptBytes <= KEEP_BYTES || oldest === key) break
    kept.delete(oldest)
    keptBytes -= p.data.length
  }
}

/** Draws a TIFF at preview size, stretched when it looks linear: the inspect worker's TIFF reader (GAL-014). */
export type TiffPreviewer = (filePath: string, maxWidth: number) => Promise<ImagePreview>

/** A preview's grey or RGB bytes as the BGRA bitmap Electron's native images are made from. */
export function previewBitmap(preview: ImagePreview): Buffer {
  const out = Buffer.alloc(preview.width * preview.height * 4)
  for (let i = 0, p = 0; i < preview.width * preview.height; i++, p += preview.channels) {
    const r = preview.data[p]
    const g = preview.channels === 3 ? preview.data[p + 1] : r
    const b = preview.channels === 3 ? preview.data[p + 2] : r
    out[i * 4] = b
    out[i * 4 + 1] = g
    out[i * 4 + 2] = r
    out[i * 4 + 3] = 255
  }
  return out
}

/**
 * The gallery's shrinker (NFR-021). PNG and JPEG go to Electron's image decoder: on Windows and
 * macOS the system's own thumbnailer does it off the main thread and from its cache; elsewhere the
 * picture is decoded and resized here. A TIFF is read by `tiff` on the inspect worker, so a linear
 * stack is stretched rather than drawn near black (GAL-014). Sent as JPEG, which is a fraction of a
 * PNG's size for a photograph.
 */
export function pictureShrinker(tiff: TiffPreviewer): (filePath: string, maxWidth: number, modifiedMs: number) => Promise<Picture> {
  return async (filePath, maxWidth, modifiedMs) => {
    const key = `${maxWidth}|${modifiedMs}|${filePath}`
    const hit = kept.get(key)
    if (hit) {
      kept.delete(key)
      kept.set(key, hit)
      return hit
    }
    const picture = /\.tiff?$/i.test(filePath) ? await shrinkTiff(tiff, filePath, maxWidth) : await shrinkNative(filePath, maxWidth)
    keep(key, picture)
    return picture
  }
}

async function shrinkTiff(tiff: TiffPreviewer, filePath: string, maxWidth: number): Promise<Picture> {
  let preview: ImagePreview
  try {
    preview = await tiff(filePath, maxWidth)
  } catch (error) {
    throw new Error(`${path.basename(filePath)} could not be read: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
  }
  const image = nativeImage.createFromBitmap(previewBitmap(preview), { width: preview.width, height: preview.height })
  return { data: image.toJPEG(88).toString('base64'), mime: 'image/jpeg', width: null, height: null }
}

async function shrinkNative(filePath: string, maxWidth: number): Promise<Picture> {
  let image: Electron.NativeImage
  let own: { width: number; height: number } | null = null
  if (process.platform === 'win32' || process.platform === 'darwin') {
    image = await nativeImage.createThumbnailFromPath(filePath, { width: maxWidth, height: maxWidth })
  } else {
    // Decoded here on the main thread, so a huge export is not decoded at all.
    if (fs.statSync(filePath).size > MAX_UNSHRUNK_BYTES) throw new Error(`${path.basename(filePath)} is too large to show here. Open its folder to view it.`)
    const full = nativeImage.createFromPath(filePath)
    own = full.isEmpty() ? null : full.getSize()
    image = own && own.width > maxWidth ? full.resize({ width: maxWidth, quality: 'good' }) : full
  }
  if (image.isEmpty()) throw new Error(`${path.basename(filePath)} could not be decoded. It may be damaged; open its folder to view it in another app.`)
  return { data: image.toJPEG(88).toString('base64'), mime: 'image/jpeg', width: own?.width ?? null, height: own?.height ?? null }
}
