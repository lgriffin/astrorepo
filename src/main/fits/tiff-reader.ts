import fs from 'fs'
import type { RasterImage } from '@astro/domain'
import { MAX_SAMPLES } from './image-reader'

/** Whether these bytes open a TIFF file, either byte order. */
export function isTiff(head: Buffer): boolean {
  return head.length >= 4 && ((head[0] === 0x49 && head[1] === 0x49 && head[2] === 42 && head[3] === 0) || (head[0] === 0x4d && head[1] === 0x4d && head[2] === 0 && head[3] === 42))
}

const TAG = {
  width: 256,
  height: 257,
  bitsPerSample: 258,
  compression: 259,
  stripOffsets: 273,
  samplesPerPixel: 277,
  rowsPerStrip: 278,
  stripByteCounts: 279,
  planarConfig: 284,
  tileWidth: 322,
  sampleFormat: 339
} as const

/** Bytes per value of each TIFF field type the reader needs: BYTE, SHORT, LONG. */
const TYPE_SIZE: Record<number, number> = { 1: 1, 3: 2, 4: 4 }

/** The most directory entries read: a real image has a few dozen. */
const MAX_ENTRIES = 512

/**
 * A TIFF's first image as floating-point planes, grey as one and colour as red, green and blue
 * (alpha and other extra samples dropped). Reads uncompressed stripped images of 8 or 16-bit
 * unsigned or 32-bit floating-point samples, interleaved or planar, as Seestar, Siril and most
 * stacking tools export them. With `maxWidth`, keeps every nth row and column so the result is at
 * most that wide, and reads only the rows it keeps: a 75 MB stack becomes a thumbnail from a few
 * megabytes of reads. Reads the file; never writes it.
 */
export async function readTiffImage(filePath: string, options: { maxWidth?: number } = {}): Promise<RasterImage> {
  const handle = await fs.promises.open(filePath, 'r')
  try {
    const size = (await handle.stat()).size
    const read = async (offset: number, length: number): Promise<Buffer> => {
      if (offset < 0 || length < 0 || offset + length > size) throw new Error('The TIFF file is truncated.')
      const buf = Buffer.alloc(length)
      await handle.read(buf, 0, length, offset)
      return buf
    }
    const head = await read(0, 8)
    if (!isTiff(head)) throw new Error('This is not a TIFF file.')
    const le = head[0] === 0x49
    const u16 = (b: Buffer, o: number) => (le ? b.readUInt16LE(o) : b.readUInt16BE(o))
    const u32 = (b: Buffer, o: number) => (le ? b.readUInt32LE(o) : b.readUInt32BE(o))

    const ifd = u32(head, 4)
    const count = u16(await read(ifd, 2), 0)
    if (count === 0 || count > MAX_ENTRIES) throw new Error('The TIFF file has no image directory the app reads.')
    const entries = await read(ifd + 2, count * 12)
    const fields = new Map<number, number[]>()
    for (let i = 0; i < count; i++) {
      const e = i * 12
      const tag = u16(entries, e)
      const type = u16(entries, e + 2)
      const n = u32(entries, e + 4)
      const bytes = TYPE_SIZE[type]
      if (!bytes || n === 0 || n > 1_000_000) continue
      const inline = n * bytes <= 4
      const data = inline ? entries.subarray(e + 8, e + 12) : await read(u32(entries, e + 8), n * bytes)
      const values: number[] = []
      for (let k = 0; k < n; k++) values.push(bytes === 1 ? data[k] : bytes === 2 ? u16(data, k * 2) : u32(data, k * 4))
      fields.set(tag, values)
    }
    const one = (tag: number, fallback?: number): number => {
      const v = fields.get(tag)?.[0] ?? fallback
      if (v === undefined) throw new Error('The TIFF file has no image header the app reads.')
      return v
    }

    const width = one(TAG.width)
    const height = one(TAG.height)
    const samples = one(TAG.samplesPerPixel, 1)
    const bits = one(TAG.bitsPerSample, 1)
    const format = one(TAG.sampleFormat, 1)
    const compression = one(TAG.compression, 1)
    const planar = one(TAG.planarConfig, 1) === 2
    if (!width || !height) throw new Error('The TIFF file has no image header the app reads.')
    if (fields.has(TAG.tileWidth)) throw new Error('The TIFF is stored in tiles, which the app does not read. Save it again in strips.')
    if (compression !== 1) throw new Error('The TIFF is compressed, which the app does not read. Save it again uncompressed.')
    const kind = format === 3 && bits === 32 ? 'float' : format === 1 && (bits === 8 || bits === 16) ? 'uint' : null
    if (!kind) throw new Error(`The TIFF uses ${bits}-bit ${format === 3 ? 'floating-point' : 'integer'} samples; the app reads 8 and 16-bit integers and 32-bit floats.`)

    const step = options.maxWidth ? Math.max(1, Math.ceil(width / Math.max(1, options.maxWidth))) : 1
    const outWidth = Math.ceil(width / step)
    const outHeight = Math.ceil(height / step)
    const outChannels = samples >= 3 ? 3 : 1
    if (outWidth * outHeight * outChannels > MAX_SAMPLES) {
      throw new Error(`The image is ${width} × ${height}, larger than the app measures (${MAX_SAMPLES / 1e6} megapixels).`)
    }

    const bps = bits / 8
    const offsets = fields.get(TAG.stripOffsets)
    if (!offsets?.length) throw new Error('The TIFF file has no image data the app reads.')
    const rowsPerStrip = Math.min(height, one(TAG.rowsPerStrip, height)) || height
    const stripsPerPlane = Math.ceil(height / rowsPerStrip)
    if (offsets.length < stripsPerPlane * (planar ? samples : 1)) throw new Error('The TIFF image data is truncated.')

    const value = (b: Buffer, o: number) => (kind === 'float' ? (le ? b.readFloatLE(o) : b.readFloatBE(o)) : bps === 2 ? u16(b, o) : b[o])
    const planes = Array.from({ length: outChannels }, () => new Float32Array(outWidth * outHeight))
    const rowAt = (plane: number, y: number) => offsets[plane * stripsPerPlane + Math.floor(y / rowsPerStrip)] + (y % rowsPerStrip) * width * bps * (planar ? 1 : samples)

    for (let oy = 0; oy < outHeight; oy++) {
      const y = oy * step
      if (planar) {
        for (let c = 0; c < outChannels; c++) {
          const row = await read(rowAt(c, y), width * bps)
          for (let ox = 0; ox < outWidth; ox++) planes[c][oy * outWidth + ox] = value(row, ox * step * bps)
        }
      } else {
        const row = await read(rowAt(0, y), width * bps * samples)
        for (let ox = 0; ox < outWidth; ox++) {
          const at = ox * step * samples * bps
          for (let c = 0; c < outChannels; c++) planes[c][oy * outWidth + ox] = value(row, at + c * bps)
        }
      }
    }
    return { width: outWidth, height: outHeight, planes, bayer: null, saturation: kind === 'float' ? null : bits === 16 ? 65535 : 255, black: 0, bottomUp: false }
  } finally {
    await handle.close()
  }
}
