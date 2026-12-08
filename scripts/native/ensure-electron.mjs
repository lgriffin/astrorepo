// Before `npm run dev` (DEV-027): makes sure the Electron binary is there. Electron fetches it in
// its own install script, which npm skips when install scripts are not allowed (--ignore-scripts,
// or npm's allow-scripts list), and electron-vite then fails with the bare "Electron uninstall".
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** Electron writes path.txt once its binary is in place; without it there is nothing to run. */
export function electronBinaryMissing(electronDir, exists = existsSync) {
  return !exists(join(electronDir, 'path.txt'))
}

/**
 * Fetches the binary with Electron's own installer when it is missing. Returns what it did:
 * 'present', 'fetched', or 'failed' (the dev start then fails as before, after saying why).
 */
export function ensureElectron({ electronDir, exists = existsSync, run, log = console.log }) {
  if (!electronBinaryMissing(electronDir, exists)) return 'present'
  log('The Electron binary is missing (its install script did not run). Downloading it now...')
  try {
    run(electronDir)
  } catch (err) {
    log(`Could not download Electron: ${err instanceof Error ? err.message : String(err)}`)
    log('Run `node node_modules/electron/install.js`, then `npm run doctor` to check the rest.')
    return 'failed'
  }
  return electronBinaryMissing(electronDir, exists) ? 'failed' : 'fetched'
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const require = createRequire(import.meta.url)
  const electronDir = dirname(require.resolve('electron/package.json'))
  const outcome = ensureElectron({
    electronDir,
    run: dir => execFileSync(process.execPath, ['install.js'], { cwd: dir, stdio: 'inherit' })
  })
  if (outcome === 'failed') process.exitCode = 1
}
