/** An instant as the time on this screen's clock: "21:05". */
export const localTime = (iso: string): string => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
