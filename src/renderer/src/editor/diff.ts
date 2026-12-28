/** Bring the editor up to date with elements changed elsewhere, touching only what differs. */
import type { EditorState, Transaction } from 'prosemirror-state'
import { closeHistory } from 'prosemirror-history'
import { Fragment, type Node } from 'prosemirror-model'
import type { ScriptElement } from '@core/model'
import { N } from './schema'
import { elementsToDoc } from './convert'
import { META, lineAt, restoreCaret } from './lines'

const keyOf = (n: Node): string => (n.type === N.line ? n.attrs.id : 'dual:' + n.firstChild!.firstChild!.attrs.id)

/** Indices of the longest run of blocks that keep their relative order. Pairs of [old, new]. */
function anchors(a: Node[], b: Node[]): [number, number][] {
  const at = new Map<string, number>()
  a.forEach((n, i) => at.set(keyOf(n), i))
  const pairs: [number, number][] = []
  b.forEach((n, j) => { const i = at.get(keyOf(n)); if (i !== undefined) pairs.push([i, j]) })
  const tails: number[] = [], prev: number[] = []
  pairs.forEach(([i], k) => {
    let lo = 0, hi = tails.length
    while (lo < hi) { const mid = (lo + hi) >> 1; if (pairs[tails[mid]][0] < i) lo = mid + 1; else hi = mid }
    prev[k] = lo ? tails[lo - 1] : -1
    tails[lo] = k
  })
  const out: [number, number][] = []
  for (let k = tails.length ? tails[tails.length - 1] : -1; k >= 0; k = prev[k]) out.push(pairs[k])
  return out.reverse()
}

function patchLine(tr: Transaction, pos: number, old: Node, next: Node) {
  const start = old.content.findDiffStart(next.content)
  if (start !== null) {
    let { a, b } = old.content.findDiffEnd(next.content as any)!
    const overlap = start - Math.min(a, b)
    if (overlap > 0) { a += overlap; b += overlap }
    tr.replace(pos + 1 + start, pos + 1 + a, next.slice(start, b))
  }
  for (const k of Object.keys(next.attrs)) {
    if (JSON.stringify(old.attrs[k]) !== JSON.stringify(next.attrs[k])) tr.setNodeAttribute(pos, k, next.attrs[k])
  }
}

export function externalTransaction(state: EditorState, elements: ScriptElement[]): Transaction | null {
  const next = elementsToDoc(elements)
  const a: Node[] = [], b: Node[] = []
  const at: number[] = []
  state.doc.forEach((n, off) => { a.push(n); at.push(off) })
  at.push(state.doc.content.size)
  next.forEach(n => { b.push(n) })
  const tr = state.tr
  const { $anchor, $head } = state.selection
  const from = lineAt($anchor), to = lineAt($head)
  const pairs: [number, number][] = [[-1, -1], ...anchors(a, b), [a.length, b.length]]
  // Back to front, so earlier positions stay valid. Insert before deleting: the document is never empty.
  for (let k = pairs.length - 1; k > 0; k--) {
    const [i, j] = pairs[k], [pi, pj] = pairs[k - 1]
    if (i < a.length && a[i] !== b[j]) {
      if (a[i].type === N.line && b[j].type === N.line) patchLine(tr, at[i], a[i], b[j])
      else if (!a[i].eq(b[j])) tr.replaceWith(at[i], at[i + 1], b[j])
    }
    const fresh = b.slice(pj + 1, j)
    if (fresh.length || i - pi > 1) tr.replaceWith(at[pi + 1], at[i], Fragment.fromArray(fresh))
  }
  if (!tr.docChanged) return null
  if (to && restoreCaret(tr, to.attrs.id, to.offset) && from && !state.selection.empty) {
    const head = tr.selection.head
    if (restoreCaret(tr, from.attrs.id, from.offset)) tr.setSelection((state.selection.constructor as any).between(tr.doc.resolve(tr.selection.head), tr.doc.resolve(head)))
  }
  return closeHistory(tr.setMeta(META.external, true).setMeta(META.noTrack, true).setMeta(META.noRev, true))
}
