import type { OvernightCandidateView } from './types'

/** Where Home sends you to plan tonight's run: Jobs, with the planner already open (OVN-001). */
export const OVERNIGHT_PLAN_LINK = '/jobs?plan=tonight'

export function plansTonight(search: string): boolean {
  return new URLSearchParams(search).get('plan') === 'tonight'
}

/** The runs to queue, in the order the plan lists them: ticked, with a script, and not blocked. */
export function tickedRuns<C extends Pick<OvernightCandidateView, 'key' | 'script' | 'blocked'>>(candidates: C[], ticked: string[]): (C & { script: string })[] {
  return candidates.filter((c): c is C & { script: string } => ticked.includes(c.key) && c.script !== null && c.blocked === null)
}

/** The ticks after pressing one, kept in the plan's order. */
export function toggled(candidates: Pick<OvernightCandidateView, 'key'>[], ticked: string[], key: string): string[] {
  const on = ticked.includes(key) ? ticked.filter(k => k !== key) : [...ticked, key]
  return candidates.map(c => c.key).filter(k => on.includes(k))
}
