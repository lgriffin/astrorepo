import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { isTiff, readTiffImage } from '../../src/main/fits/tiff-reader'
import { picturePath, tonesPath } from '../../src/main/fits/inspect-image'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

interface TiffSpec {
  width: number
  height: number
  samples: number
  bits: 8 | 16 | 32
  float?: boolean
  planar?: boolean
  bigEndian?: boolean
  rowsPerStrip?: number
  /** The value of sample `c` of the pixel at x, y. */
  value: (x: number, y: number, c: number) => number
  /** Extra or replaced directory entries: tag, type (3 SHORT, 4 LONG) and value. */
  extra?: [number, number, number][]
}

/** Writes a baseline TIFF as Seestar and Siril do: header, pixel strips, then the directory at the end. */
function writeTiff(spec: TiffSpec): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'astro-tiff-'))
  dirs.push(dir)
  const le = !spec.bigEndian
  const bps = spec.bits / 8
  const rps = spec.rowsPerStrip ?? spec.height
  const stripsPerPlane = Math.ceil(spec.height / rps)
  const planes = spec.planar ? spec.samples : 1
  const perPixel = spec.planar ? 1 : spec.samples
  const strips: Buffer[] = []
  for (let p = 0; p < planes; p++) {
    for (let s = 0; s < stripsPerPlane; s++) {
      const rows = Math.min(rps, spec.height - s * rps)
      const buf = Buffer.alloc(rows * spec.width * perPixel * bps)
      for (let r = 0; r < rows; r++) {
        for (let x = 0; x < spec.width; x++) {
          for (let k = 0; k < perPixel; k++) {
            const c = spec.planar ? p : k
            const v = spec.value(x, s * rps + r, c)
            const o = ((r * spec.width + x) * perPixel + k) * bps
            if (spec.float && le) buf.writeFloatLE(v, o)
            else if (spec.float) buf.writeFloatBE(v, o)
            else if (bps === 2 && le) buf.writeUInt16LE(v, o)
            else if (bps === 2) buf.writeUInt16BE(v, o)
            else buf[o] = v
          }
        }
      }
      strips.push(buf)
    }
  }
  const offsets: number[] = []
  let at = 8
  for (const s of strips) {
    offsets.push(at)
    at += s.length
  }
  // Arrays that do not fit in an entry go after the strips.
  const arrays: Buffer[] = []
  const arrayAt = (values: number[], size: 2 | 4): number => {
    const b = Buffer.alloc(values.length * size)
    values.forEach((v, i) => (size === 2 ? (le ? b.writeUInt16LE(v, i * 2) : b.writeUInt16BE(v, i * 2)) : le ? b.writeUInt32LE(v, i * 4) : b.writeUInt32BE(v, i * 4)))
    const where = at
    arrays.push(b)
    at += b.length
    return where
  }
  const entries = new Map<number, { type: number; count: number; value: number }>()
  const set = (tag: number, type: number, values: number[]) => {
    const size = type === 3 ? 2 : 4
    entries.set(tag, values.length * size <= 4 ? { type, count: values.length, value: values[0] } : { type, count: values.length, value: arrayAt(values, size) })
  }
  set(256, 4, [spec.width])
  set(257, 4, [spec.height])
  set(258, 3, Array(spec.samples).fill(spec.bits))
  set(259, 3, [1])
  set(262, 3, [spec.samples >= 3 ? 2 : 1])
  set(273, 4, offsets)
  set(277, 3, [spec.samples])
  set(278, 4, [rps])
  set(279, 4, strips.map(s => s.length))
  set(284, 3, [spec.planar ? 2 : 1])
  set(339, 3, Array(spec.samples).fill(spec.float ? 3 : 1))
  for (const [tag, type, value] of spec.extra ?? []) set(tag, type, [value])
  const ifdAt = at
  const sorted = [...entries.entries()].sort((a, b) => a[0] - b[0])
  const ifd = Buffer.alloc(2 + sorted.length * 12 + 4)
  const w16 = (b: Buffer, v: number, o: number) => (le ? b.writeUInt16LE(v, o) : b.writeUInt16BE(v, o))
  const w32 = (b: Buffer, v: number, o: number) => (le ? b.writeUInt32LE(v, o) : b.writeUInt32BE(v, o))
  w16(ifd, sorted.length, 0)
  sorted.forEach(([tag, e], i) => {
    const o = 2 + i * 12
    w16(ifd, tag, o)
    w16(ifd, e.type, o + 2)
    w32(ifd, e.count, o + 4)
    if (e.type === 3 && e.count === 1) w16(ifd, e.value, o + 8)
    else w32(ifd, e.value, o + 8)
  })
  const head = Buffer.alloc(8)
  head.write(le ? 'II' : 'MM', 0, 'latin1')
  w16(head, 42, 2)
  w32(head, ifdAt, 4)
  const file = path.join(dir, 'image.tif')
  fs.writeFileSync(file, Buffer.concat([head, ...strips, ...arrays, ifd]))
  return file
}

const at = (planes: Float32Array[], width: number, x: number, y: number) => planes.map(p => p[y * width + x])

describe('reading a TIFF', () => {
  it('[GAL-014] Given TIFF and other bytes, When checked, Then both byte orders are TIFF and nothing else is', () => {
    expect(isTiff(Buffer.from([0x49, 0x49, 42, 0]))).toBe(true)
    expect(isTiff(Buffer.from([0x4d, 0x4d, 0, 42]))).toBe(true)
    expect(isTiff(Buffer.from([0x49, 0x49, 0, 42]))).toBe(false)
    expect(isTiff(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBe(false)
    expect(isTiff(Buffer.from([0x49, 0x49, 42]))).toBe(false)
  })

  it('[GAL-014] Given a 16-bit RGB stack as Seestar writes it, When read whole, Then every sample lands in its plane, top row first', async () => {
    const file = writeTiff({ width: 4, height: 3, samples: 3, bits: 16, rowsPerStrip: 2, value: (x, y, c) => 1000 * c + 10 * y + x })
    const image = await readTiffImage(file)
    expect(image).toMatchObject({ width: 4, height: 3, bayer: null, saturation: 65535, black: 0, bottomUp: false })
    expect(image.planes).toHaveLength(3)
    expect(at(image.planes, 4, 3, 2)).toEqual([23, 1023, 2023])
    expect(at(image.planes, 4, 0, 0)).toEqual([0, 1000, 2000])
  })

  it('[GAL-014] Given a wide TIFF and a width asked for, When read, Then every nth row and column is kept, so it is no wider than asked', async () => {
    const file = writeTiff({ width: 10, height: 7, samples: 3, bits: 16, rowsPerStrip: 3, value: (x, y, c) => 100 * y + x + c })
    const image = await readTiffImage(file, { maxWidth: 4 })
    // A step of 3: columns 0, 3, 6, 9 and rows 0, 3, 6.
    expect([image.width, image.height]).toEqual([4, 3])
    expect(at(image.planes, 4, 1, 1)).toEqual([303, 304, 305])
    expect(at(image.planes, 4, 3, 2)).toEqual([609, 610, 611])
    expect((await readTiffImage(file, { maxWidth: 100 })).width).toBe(10)
  })

  it('[GAL-014] Given planar, big-endian, 8-bit grey and floating-point TIFFs, When read, Then each reads its own way', async () => {
    const planar = await readTiffImage(writeTiff({ width: 3, height: 2, samples: 3, bits: 16, planar: true, rowsPerStrip: 1, value: (x, y, c) => 10 * c + 3 * y + x }))
    expect(at(planar.planes, 3, 2, 1)).toEqual([5, 15, 25])
    const big = await readTiffImage(writeTiff({ width: 2, height: 2, samples: 3, bits: 16, bigEndian: true, value: (x, y, c) => 300 + c + x + y }))
    expect(at(big.planes, 2, 1, 1)).toEqual([302, 303, 304])
    const grey = await readTiffImage(writeTiff({ width: 2, height: 2, samples: 1, bits: 8, value: (x, y) => 100 + 2 * y + x }))
    expect(grey.planes).toHaveLength(1)
    expect(grey.saturation).toBe(255)
    expect([...grey.planes[0]]).toEqual([100, 101, 102, 103])
    const float = await readTiffImage(writeTiff({ width: 2, height: 1, samples: 3, bits: 32, float: true, bigEndian: true, value: (x, _y, c) => 0.25 * (x + c) }))
    expect(float.saturation).toBeNull()
    expect(at(float.planes, 2, 1, 0)).toEqual([0.25, 0.5, 0.75])
    const littleFloat = await readTiffImage(writeTiff({ width: 1, height: 1, samples: 1, bits: 32, float: true, value: () => 0.125 }))
    expect([...littleFloat.planes[0]]).toEqual([0.125])
  })

  it('[GAL-014] Given RGBA, When read, Then the alpha is dropped', async () => {
    const image = await readTiffImage(writeTiff({ width: 1, height: 1, samples: 4, bits: 8, value: (_x, _y, c) => 10 + c }))
    expect(image.planes.map(p => p[0])).toEqual([10, 11, 12])
  })

  it('[GAL-014] Given TIFFs the app does not read, When read, Then each is refused with a reason the user can act on', async () => {
    const base = { width: 2, height: 2, samples: 3, bits: 16 as const, value: () => 1 }
    await expect(readTiffImage(writeTiff({ ...base, extra: [[259, 3, 5]] }))).rejects.toThrow(/compressed/)
    await expect(readTiffImage(writeTiff({ ...base, extra: [[322, 4, 16]] }))).rejects.toThrow(/tiles/)
    await expect(readTiffImage(writeTiff({ ...base, extra: [[339, 3, 2]] }))).rejects.toThrow(/16-bit integer samples/)
    await expect(readTiffImage(writeTiff({ ...base, bits: 32, value: () => 1 }))).rejects.toThrow(/32-bit integer samples/)
    await expect(readTiffImage(writeTiff({ ...base, extra: [[339, 3, 3]] }))).rejects.toThrow(/16-bit floating-point samples/)
    await expect(readTiffImage(writeTiff({ ...base, extra: [[256, 4, 0]] }))).rejects.toThrow(/no image header/)
  })

  it('[GAL-014] Given a file that is not a TIFF, is cut short, or claims more pixels than the app measures, When read, Then it is refused', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'astro-tiff-'))
    dirs.push(dir)
    const png = path.join(dir, 'a.png')
    fs.writeFileSync(png, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    await expect(readTiffImage(png)).rejects.toThrow(/not a TIFF/)
    const whole = fs.readFileSync(writeTiff({ width: 4, height: 4, samples: 3, bits: 16, value: () => 1 }))
    const cut = path.join(dir, 'cut.tif')
    fs.writeFileSync(cut, whole.subarray(0, 6))
    await expect(readTiffImage(cut)).rejects.toThrow(/truncated/)
    const huge = writeTiff({ width: 2, height: 2, samples: 3, bits: 16, value: () => 1, extra: [[256, 4, 100_000], [257, 4, 100_000]] })
    await expect(readTiffImage(huge)).rejects.toThrow(/larger than the app measures/)
    // With a width asked for, only the kept pixels count: a huge stack can still be a thumbnail, but its rows are missing here.
    await expect(readTiffImage(huge, { maxWidth: 400 })).rejects.toThrow(/truncated/)
  })

  it('[GAL-014] Given a linear Seestar-like stack, When drawn as a gallery picture, Then it is auto-stretched out of the dark', async () => {
    // A faint sky at 1.5% of the range with one bright star: linear, as Seestar saves it.
    const file = writeTiff({ width: 40, height: 40, samples: 3, bits: 16, value: (x, y) => (x === 20 && y === 20 ? 60000 : 1000 + ((x * 7 + y * 13) % 50)) })
    const preview = await picturePath(file, { maxWidth: 400 })
    expect(preview).toMatchObject({ width: 40, height: 40, channels: 3 })
    const mean = preview.data.reduce((s, v) => s + v, 0) / preview.data.length
    // Drawn as is, the sky would be about 1025 / 65535 of white: 4 of 255. Stretched, it sits near a quarter grey.
    expect(mean).toBeGreaterThan(40)
  })

  it('[GAL-015] Given a linear stack, a stretched TIFF and a broken one, When their tones are judged, Then the first is linear, the second not, and the third is refused', async () => {
    const linear = writeTiff({ width: 40, height: 40, samples: 3, bits: 16, value: (x, y) => 1000 + ((x * 7 + y * 13) % 50) })
    const stretched = writeTiff({ width: 40, height: 40, samples: 3, bits: 16, value: (x, y) => (x * 1600 + y * 13) % 65535 })
    expect(await tonesPath(linear)).toBe(true)
    expect(await tonesPath(stretched)).toBe(false)
    const broken = writeTiff({ width: 2, height: 2, samples: 3, bits: 16, value: () => 1, extra: [[259, 3, 5]] })
    await expect(tonesPath(broken)).rejects.toThrow(/compressed/)
  })
})
