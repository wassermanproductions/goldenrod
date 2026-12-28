/** Revision marks for changes made outside the script editor: scenes omitted, restored, removed, moved, copied or added. */
import { liveTextOf, type ScriptDocument, type ScriptElement } from '@core/model'
import { reviseElement } from '@core/revisions'

/** Places in `at` of a longest run that kept its order. Everything else moved. */
function settled(at: number[]): Set<number> {
  const tails: number[] = [], back: number[] = []
  at.forEach((v, i) => {
    let lo = 0, hi = tails.length
    while (lo < hi) { const mid = (lo + hi) >> 1; if (at[tails[mid]] < v) lo = mid + 1; else hi = mid }
    back[i] = lo ? tails[lo - 1] : -1
    tails[lo] = i
  })
  const out = new Set<number>()
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = back[i]) out.add(i)
  return out
}

/** `next`, with what it changed in the text of `doc` marked in the current set while revision mode is on. */
export function markStructure(doc: ScriptDocument, next: ScriptDocument): ScriptDocument {
  const { mode, active, sets } = doc.revisions
  if (!mode || next.elements === doc.elements || next.revisions !== doc.revisions || !sets.some(s => s.id === active)) return next
  const old = new Map(doc.elements.map((e, i) => [e.id, i]))
  const printed = (e: ScriptElement) => e.type !== 'outline' && liveTextOf(e).trim() !== ''
  const fresh = (e: ScriptElement) => e.runs.every(r => r.rev === active || r.change?.kind === 'del')

  // Lines an omitted scene hides or gives back are spoken for by its heading.
  const hidden = new Set<string>(), back = new Set<string>(), quiet = new Set<string>()
  for (const e of next.elements) {
    const was = doc.elements[old.get(e.id) ?? -1]
    if (!was) continue
    if (e.scene?.omitted && !was.scene?.omitted) for (const x of e.scene.omitted) hidden.add(x.id)
    // Putting back what this same set took out leaves the page as it was.
    if (was.scene?.omitted && !e.scene?.omitted && fresh(was)) { quiet.add(e.id); for (const x of was.scene.omitted) back.add(x.id) }
  }

  const kept = next.elements.filter(e => old.has(e.id))
  const order = kept.map(e => old.get(e.id)!), still = settled(order)
  const moved = new Set(kept.filter((_, i) => !still.has(i)).map(e => e.id))
  const stamp = new Set<string>()
  next.elements.forEach(e => {
    const was = doc.elements[old.get(e.id) ?? -1]
    if (quiet.has(e.id) || back.has(e.id) || !printed(e)) return
    // Dialogs that mark the exact words they changed have already done so.
    if (!was || moved.has(e.id) || (liveTextOf(was) !== liveTextOf(e) && !e.runs.some(r => r.rev === active))) stamp.add(e.id)
  })

  // Whatever left its place leaves a mark on the line that now stands there.
  const alive = new Set(next.elements.map(e => e.id)), gaps = new Set<string>()
  let open = false
  for (const e of doc.elements) {
    if (e.type === 'outline') continue
    if (alive.has(e.id) && !moved.has(e.id)) { if (open) gaps.add(e.id); open = false }
    else if (!hidden.has(e.id) && printed(e) && !(fresh(e) && !moved.has(e.id))) open = true
  }
  const last = next.elements.findLast(e => e.type !== 'outline')
  if (open && last) gaps.add(last.id)
  if (!stamp.size && !gaps.size) return next
  return { ...next, elements: next.elements.map(e => {
    const out = stamp.has(e.id) ? reviseElement(e, active) : e
    return gaps.has(e.id) && (e.revDeleted ?? 0) < active ? { ...out, revDeleted: active } : out
  }) }
}
