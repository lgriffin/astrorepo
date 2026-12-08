import type Database from 'better-sqlite3'
import type { Clock, PictureFile, PictureTones } from '@astro/application'

/** Reads a TIFF's pixels and says whether they look linear; throws when the file cannot be read. */
export type ToneMeasurer = (path: string) => Promise<boolean>

/**
 * PictureTones over the index (GAL-015): a TIFF's pixels are read once, by `measure`, and the
 * answer kept in picture_tones until the file's size or modified time changes. A file that could
 * not be read is kept as unknown too, so it is not read again on every visit.
 */
export class SqlitePictureTones implements PictureTones {
  constructor(
    private readonly db: Database.Database,
    private readonly measure: ToneMeasurer,
    private readonly clock: Clock
  ) {}

  async linear(file: PictureFile): Promise<boolean | null> {
    const modifiedMs = file.modifiedAt?.getTime() ?? null
    const kept = this.db.prepare('SELECT size_bytes, modified_ms, linear FROM picture_tones WHERE path = ?').get(file.path) as
      | { size_bytes: number; modified_ms: number | null; linear: number | null }
      | undefined
    if (kept && kept.size_bytes === file.sizeBytes && kept.modified_ms === modifiedMs) return kept.linear === null ? null : kept.linear === 1
    let linear: boolean | null
    try {
      linear = await this.measure(file.path)
    } catch {
      linear = null
    }
    this.db
      .prepare(
        `INSERT INTO picture_tones (path, size_bytes, modified_ms, linear, measured_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(path) DO UPDATE SET size_bytes = excluded.size_bytes, modified_ms = excluded.modified_ms,
           linear = excluded.linear, measured_at = excluded.measured_at`
      )
      .run(file.path, file.sizeBytes, modifiedMs, linear === null ? null : linear ? 1 : 0, this.clock.now().toISOString())
    return linear
  }
}
