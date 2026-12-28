/** Which character the arc chart should open on, asked for from elsewhere in the app. */
let wanted: { name?: string } | null = null
export function askForArc(name?: string) { wanted = { name }; dispatchEvent(new Event('goldenrod:arc')) }
export function takeArc() { const w = wanted; wanted = null; return w }
