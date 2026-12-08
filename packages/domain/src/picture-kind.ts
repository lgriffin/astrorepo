/**
 * What a gallery picture is, for choosing what to process next (GAL-015): a linear stack straight
 * from the Seestar or a stacking tool still needs stretching and processing; a processed TIFF has
 * been stretched but is kept at full depth for more work; a finished picture is a PNG or JPEG.
 */
export type PictureKind = 'linear-stack' | 'processed-tiff' | 'finished'

/** In the order the gallery offers them: work still to do first. */
export const PICTURE_KINDS: readonly PictureKind[] = ['linear-stack', 'processed-tiff', 'finished']

export const PICTURE_KIND_LABEL: Readonly<Record<PictureKind, string>> = {
  'linear-stack': 'Linear stack',
  'processed-tiff': 'Processed TIFF',
  finished: 'Finished picture'
}

/** Whether a file's name says it is a TIFF. */
export function isTiffName(name: string): boolean {
  return /\.tiff?$/i.test(name)
}

/**
 * A picture's kind from its name and, for a TIFF, whether its pixels look linear (`looksLinear`).
 * A TIFF that could not be read (`linear` null) has no kind: it is not counted as either.
 */
export function pictureKind(name: string, linear: boolean | null): PictureKind | null {
  if (!isTiffName(name)) return 'finished'
  if (linear === null) return null
  return linear ? 'linear-stack' : 'processed-tiff'
}
