import type { FrameMeasurement, GradableLight, GradeLimits, GradeOverride, NightLight } from '@astro/domain'

/**
 * Driven port: the lights a target holds, with what was measured and what the user chose.
 * Adapters: SQLite (desktop), in-memory (testkit).
 */
export interface FrameGradeStore {
  /** A target's lights, oldest capture first. */
  lightsOf(targetId: string): Promise<GradableLight[]>
  /**
   * The indexed lights among these paths, then every other light of the targets they belong to,
   * so each is graded against the same nights as on its target's page. Paths the index does not
   * know are left out.
   */
  lightsAlongside(paths: string[]): Promise<GradableLight[]>
  /** The nights lights were taken on, newest first, at most `limit` (observingNightOf). */
  nights(limit: number): Promise<{ night: string; lights: number }[]>
  /** Every light of one night, whatever its target, oldest capture first. */
  lightsOfNight(night: string): Promise<NightLight[]>
  /** Saves a measurement, or why the frame could not be measured. */
  saveMeasurement(fileId: string, result: { measurement: FrameMeasurement } | { error: string }, at: Date): Promise<void>
  /** Sets or clears the user's keep or reject on one frame. */
  setOverride(fileId: string, override: GradeOverride | null, at: Date): Promise<void>
  /**
   * In one step: leaving out rejects each of these lights that has no keep or reject of its own;
   * using them again clears only the rejects leaving out made. Returns how many changed.
   */
  setNightLeftOut(fileIds: string[], leftOut: boolean, at: Date): Promise<number>
}

/** Driven port: measures one light from its pixels. Reads the file; never writes it. */
export interface FrameMeasurer {
  /** Throws with a reason the user can act on when the file cannot be measured. */
  measure(path: string): Promise<FrameMeasurement>
}

/** Driven port: the grading limits the user set. */
export interface GradeLimitsSource {
  read(): Promise<GradeLimits>
}
