import path from 'path'
import type { JobScheduler, JobsSnapshot } from '@astro/application'
import { awakeForBatch } from '@astro/domain'
import { composeJobs } from './composition'
import { getSqlite } from './db/connection'

/** How often the queue is checked against the run window and the PC's load. */
const TICK_MS = 60_000

/**
 * What the job runner needs from the machine it runs on (specs/035-pi-variant, PI-005): where its
 * logs go, how long the user has been away, a way to keep the machine awake while a job runs, and
 * a call when the app quits. The desktop app answers with Electron; a headless host its own way.
 */
export interface JobsHostEnvironment {
  dataFolder: string
  userIdleSeconds: () => number
  /** False where the run window must never start a job (the headless server, PI-013). */
  windowJobs?: false
  /** Keeps the machine from sleeping; returns a handle for `allowSleep`. */
  preventSleep: () => number
  allowSleep: (handle: number) => void
  onQuit: (listener: () => void) => void
}

let scheduler: JobScheduler | null = null
let environment: JobsHostEnvironment | null = null
let blocker: number | null = null
let ticking = false
let again = false
/** A batch is waiting for the coming run window, which a sleeping PC would miss (OVN-009). */
let batchWaits = false

/** Checks the queue now; a check already under way runs once more when it ends. */
export function kickJobs(): void {
  if (!scheduler) return
  if (ticking) {
    again = true
    return
  }
  ticking = true
  scheduler
    .tick()
    .then(noteBatch)
    .catch(error => {
      console.error('Job runner check failed', error)
      // Whether a batch still waits is unknown, so the PC is not held awake on an old answer.
      batchWaits = false
      holdAwake()
    })
    .finally(() => {
      ticking = false
      if (again) {
        again = false
        kickJobs()
      }
    })
}

/** Whether the run window may start jobs here: not on the headless server (PI-013). */
export const windowJobsRun = (): boolean => environment?.windowJobs !== false

/** After each check: hold the PC awake for a waiting batch, or stop once none waits. */
function noteBatch(snap: JobsSnapshot): void {
  batchWaits = windowJobsRun() && awakeForBatch(snap.jobs, new Date(), snap.settings)
  holdAwake()
}

/** Keeps the PC from sleeping while a job runs or a batch waits for tonight, and lets it sleep again after. */
function holdAwake(): void {
  if (!environment) return
  const busy = batchWaits || (scheduler?.busy() ?? false)
  if (busy && blocker === null) blocker = environment.preventSleep()
  if (!busy && blocker !== null) {
    environment.allowSleep(blocker)
    blocker = null
  }
}

/** Starts the job runner: recovers jobs the last session left running, then checks every minute. */
export async function startJobs(host: JobsHostEnvironment): Promise<JobScheduler> {
  environment = host
  scheduler = composeJobs(getSqlite(), {
    logsDir: path.join(host.dataFolder, 'jobs'),
    userIdleSeconds: host.userIdleSeconds,
    windowJobs: host.windowJobs,
    onChange: () => {
      holdAwake()
      setTimeout(kickJobs, 0)
    }
  })
  await scheduler.recover()
  const timer = setInterval(kickJobs, TICK_MS)
  host.onQuit(() => {
    clearInterval(timer)
    scheduler?.shutdown()
  })
  kickJobs()
  return scheduler
}

export function jobs(): JobScheduler {
  if (!scheduler) throw new Error('The job runner has not started.')
  return scheduler
}
