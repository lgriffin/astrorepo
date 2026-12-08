import type { GalleryPictureKind, GalleryPictureView } from './types'

/** How wide the gallery's thumbnails are sent, in pixels (NFR-021). */
export const GALLERY_THUMB_WIDTH = 400

/** How wide the gallery's larger view is sent, in pixels (NFR-021); also the most the window may ask for. */
export const GALLERY_VIEW_WIDTH = 2048

/** What the gallery's kind filter shows (GAL-015): every picture, or one kind. */
export type KindFilter = 'all' | GalleryPictureKind

/** The filter's choices in order, work still to do first, with how many pictures each holds; a kind with none is left out. */
export function kindChoices(pictures: Pick<GalleryPictureView, 'kind'>[]): { id: KindFilter; label: string; count: number }[] {
  const kinds: { id: GalleryPictureKind; label: string }[] = [
    { id: 'linear-stack', label: 'Linear stacks' },
    { id: 'processed-tiff', label: 'Processed TIFFs' },
    { id: 'finished', label: 'Finished pictures' }
  ]
  return [
    { id: 'all' as KindFilter, label: 'All', count: pictures.length },
    ...kinds.map(k => ({ ...k, count: pictures.filter(p => p.kind === k.id).length })).filter(k => k.count > 0)
  ]
}

/** The pictures of the kind picked. */
export function filterByKind<T extends Pick<GalleryPictureView, 'kind'>>(pictures: T[], filter: KindFilter): T[] {
  return filter === 'all' ? pictures : pictures.filter(p => p.kind === filter)
}
