import { runFeature } from '@astro/testkit/bdd'
import { nightSteps } from './night.steps'

runFeature(new URL('./night-report.feature', import.meta.url), nightSteps)
