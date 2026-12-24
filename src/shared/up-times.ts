/** When a target can be shot on a night, as the pages say it (specs/050-measured-skyline, SKL-005). */

/** ISO instants; the renderer shows them in local time. */
export interface UpTimesView {
  windows: { start: string; end: string }[]
  highestAt: string
  highestDeg: number
}

/** "Up 21:00 to 02:15, highest 23:25 at 33°", or two stretches when something hides it part way. */
export function upTimesLine(times: UpTimesView, clock: (iso: string) => string): string {
  return `Up ${upWindows(times, clock)}, highest ${clock(times.highestAt)} at ${times.highestDeg}°`
}

/** "21:00 to 02:15" or "19:10 to 20:40 and 22:05 to 02:15". */
export function upWindows(times: UpTimesView, clock: (iso: string) => string): string {
  return times.windows.map(w => `${clock(w.start)} to ${clock(w.end)}`).join(' and ')
}

const plain = (name: string): string => name.toLowerCase().replace(/[\s-]+/g, '')

/** The targets any of whose names hold the text, an exact name first, so "m4" leads with M4 before M42 (SKL-006). */
export function findByName<T extends { targetName: string; aliases: string[] }>(targets: T[], text: string): T[] {
  const wanted = plain(text)
  if (wanted === '') return targets
  const names = (t: T) => [t.targetName, ...t.aliases].map(plain)
  const found = targets.filter(t => names(t).some(n => n.includes(wanted)))
  return [...found.filter(t => names(t).includes(wanted)), ...found.filter(t => !names(t).includes(wanted))]
}
