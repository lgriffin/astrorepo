import { describe, expect, it } from 'vitest'
import { isTiffName, PICTURE_KIND_LABEL, PICTURE_KINDS, pictureKind } from '../src/picture-kind'

describe('picture kind', () => {
  it('[GAL-015] Given file names, When asked if TIFF, Then .tif and .tiff in any case are, others are not', () => {
    expect(['M42.tif', 'M42.TIF', 'M42.tiff', 'a.b.TiFf'].every(isTiffName)).toBe(true)
    expect(['M42.png', 'M42.jpg', 'M42.tif.png', 'tif', 'M42.tiffany'].some(isTiffName)).toBe(false)
  })

  it('[GAL-015] Given a picture and what its pixels show, When classed, Then PNG and JPEG are finished, a linear TIFF is a stack, a stretched one processed, an unread one has no kind', () => {
    expect(pictureKind('M31.png', null)).toBe('finished')
    expect(pictureKind('M31.jpg', true)).toBe('finished')
    expect(pictureKind('M42.tif', true)).toBe('linear-stack')
    expect(pictureKind('M42.TIFF', false)).toBe('processed-tiff')
    expect(pictureKind('M42.tif', null)).toBeNull()
  })

  it('[GAL-015] Given the kinds, When offered, Then work still to do comes first, each with its label', () => {
    expect(PICTURE_KINDS).toEqual(['linear-stack', 'processed-tiff', 'finished'])
    expect(PICTURE_KINDS.map(k => PICTURE_KIND_LABEL[k])).toEqual(['Linear stack', 'Processed TIFF', 'Finished picture'])
  })
})
