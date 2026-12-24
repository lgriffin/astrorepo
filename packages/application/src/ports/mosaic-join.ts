import type { JoinManifest } from '@astro/domain'

/**
 * Driven port: the folders a mosaic's panels are joined in (specs/051-mosaic-join). `folder` is the
 * mosaic's own folder in the work area, where finished pictures stay; the join itself works in
 * a run folder inside it, which is emptied before and after. Masters are only ever read.
 */
export interface JoinArea {
  /** Those of these masters that are not there, or cannot be read, now. */
  missing(paths: string[]): Promise<string[]>
  /** Makes the run folder, empty, and returns its path. */
  begin(folder: string): Promise<string>
  /** Puts a master in the run folder under a plain name, as a link or a copy. */
  stage(folder: string, source: string, name: string): Promise<void>
  /** Saves a script in the run folder and returns its path. */
  writeScript(folder: string, name: string, text: string): Promise<string>
  /** The names of the files in the run folder; empty when there is none. */
  files(folder: string): Promise<string[]>
  /**
   * Moves a file of the run folder into the mosaic's folder as `name` with its own extension, and
   * its record beside it. A picture already there is never replaced: the new one takes the next
   * free name. Returns the picture's path.
   */
  publish(folder: string, file: string, name: string, manifest: (file: string) => JoinManifest): Promise<string>
  /** The picture a job already published here, by the job its record names; null when there is none. */
  published(folder: string, jobId: string): Promise<{ path: string; manifest: JoinManifest } | null>
  /** Removes the run folder and what is in it. */
  clear(folder: string): Promise<void>
}
