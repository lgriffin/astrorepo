export declare function electronBinaryMissing(electronDir: string, exists?: (path: string) => boolean): boolean
export type EnsureOutcome = 'present' | 'fetched' | 'failed'
export interface EnsureOptions {
  electronDir: string
  exists?: (path: string) => boolean
  run: (electronDir: string) => void
  log?: (line: string) => void
}
export declare function ensureElectron(options: EnsureOptions): EnsureOutcome
