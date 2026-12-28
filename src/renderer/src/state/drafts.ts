/** Side fields hold what is being typed until it is finished. Saving and closing collect it first. */
const open = new Set<() => void>()
export const draft = { hold: (commit: () => void) => { open.add(commit) }, drop: (commit: () => void) => { open.delete(commit) } }
export function settleDrafts() { for (const commit of [...open]) commit() }
