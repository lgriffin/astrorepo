import type { UpTonight } from '@astro/application'
import type { UpTimes } from '@astro/domain'
import type { UpTonightView } from '@shared/types'
import type { UpTimesView } from '@shared/up-times'

export function toUpTimesView(times: UpTimes): UpTimesView {
  return {
    windows: times.windows.map(w => ({ start: w.start.toISOString(), end: w.end.toISOString() })),
    highestAt: times.highest.at.toISOString(),
    highestDeg: times.highest.altitudeDeg
  }
}

export function toUpTonightView(up: UpTonight): UpTonightView {
  if (up.status === 'no-site') return { status: 'no-site' }
  return {
    status: 'ok',
    night: up.night,
    dark: up.dark ? { start: up.dark.darkStart.toISOString(), end: up.dark.darkEnd.toISOString() } : null,
    targets: up.targets.map(t => ({ targetId: t.targetId, targetName: t.targetName, aliases: t.aliases, messier: t.messier, objectType: t.objectType, hours: t.times.hours, times: toUpTimesView(t.times) }))
  }
}
