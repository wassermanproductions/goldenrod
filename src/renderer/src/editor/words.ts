/** Finding, showing and replacing single words for the spelling check and the thesaurus. Offsets are in live text. */
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'
import type { Node } from 'prosemirror-model'
import { wordsOf } from '@core/spelling'
import type { WordEdit, WordSpot } from '../state/store'
import { schema, isDeleted, lineAttrs } from './schema'
import { indexDoc, liveToNode, nodeToLive } from './convert'
import { lineAt, ownStep } from './lines'

interface WordState { mark: { from: number; to: number } | null; held: { from: number; to: number } | null; set: DecorationSet }
export const wordKey = new PluginKey<WordState>('gr-word')
const NONE: WordState = { mark: null, held: null, set: DecorationSet.empty }
/** One word drawn as found, and a selection remembered while the keyboard is elsewhere. Both follow the text. */
export const wordPlugin = () => new Plugin<WordState>({
  key: wordKey,
  state: {
    init: () => NONE,
    apply(tr, s) {
      const next = tr.getMeta(wordKey) as Partial<WordState> | undefined
      if (!next && (!tr.docChanged || (!s.mark && !s.held))) return s
      const map = (r: WordState['mark']) => { if (!r) return null; const from = tr.mapping.map(r.from, 1), to = tr.mapping.map(r.to, -1); return to > from ? { from, to } : null }
      // A held selection grows with a word replaced at its edge.
      const hold = (r: WordState['held']) => r && { from: tr.mapping.map(r.from, -1), to: tr.mapping.map(r.to, 1) }
      const mark = next && 'mark' in next ? next.mark ?? null : map(s.mark), held = next && 'held' in next ? next.held ?? null : hold(s.held)
      return { mark, held, set: mark ? DecorationSet.create(tr.doc, [Decoration.inline(mark.from, mark.to, { class: 'gr-hit gr-hit-now' })]) : DecorationSet.empty }
    },
  },
  props: { decorations: s => wordKey.getState(s)!.set },
})

const liveText = (line: Node) => { let s = ''; line.forEach(n => { if (!isDeleted(n)) s += n.text }); return s }
/** Node offsets of a live range, in pieces where struck text lies between. */
export function pieces(line: Node, from: number, to: number): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = []
  let live = 0
  line.forEach((n, off) => {
    if (isDeleted(n)) return
    const a = Math.max(from, live), b = Math.min(to, live + n.nodeSize)
    if (b > a) {
      const p = { from: off + a - live, to: off + b - live }, last = out.at(-1)
      if (last?.to === p.from) last.to = p.to; else out.push(p)
    }
    live += n.nodeSize
  })
  return out
}
export function rangeOf(state: EditorState, id: string, from: number, to: number): { from: number; to: number } | null {
  const l = indexDoc(state.doc).byId.get(id), p = l && pieces(l.node, from, to)
  return p?.length ? { from: l!.pos + 1 + p[0].from, to: l!.pos + 1 + p.at(-1)!.to } : null
}

/** One undo step for all of `edits`. Words that have changed since they were found are left alone. */
export function replaceWords(state: EditorState, edits: WordEdit[]): { tr: Transaction; count: number } {
  const tr = state.tr, { byId } = indexDoc(state.doc)
  const at = edits.flatMap(e => {
    const l = byId.get(e.elementId)
    if (!l || lineAttrs(l.node).scene?.omitted || liveText(l.node).slice(e.from, e.to) !== e.was) return []
    const p = pieces(l.node, e.from, e.to).map(x => ({ from: l.pos + 1 + x.from, to: l.pos + 1 + x.to }))
    return p.length ? [{ p, text: e.text }] : []
  }).sort((a, b) => b.p[0].from - a.p[0].from)
  for (const { p, text } of at) {
    for (const x of p.slice(1).reverse()) tr.delete(x.from, x.to)
    const { from, to } = p[0]
    if (text) tr.replaceWith(from, to, schema.text(text, state.doc.resolve(from + 1).marks())); else tr.delete(from, to)
  }
  return { tr: ownStep(tr), count: at.length }
}

/** The word at a position, or the few words selected. Null where there is none, and in cues, which hold names. */
export function wordAt(state: EditorState, pos?: number): WordSpot | null {
  const { from, to, empty } = state.selection
  const inside = !empty && (pos === undefined || (pos >= from && pos <= to))
  const l = lineAt(state.doc.resolve(inside ? from : pos ?? from))
  if (!l || l.type === 'character' || l.attrs.scene?.omitted) return null
  const text = liveText(l.node), a = nodeToLive(l.node, l.offset)
  const spot = (x: number, y: number): WordSpot => ({ elementId: l.attrs.id, from: x, to: y, text: text.slice(x, y), before: text.slice(Math.max(0, x - 40), x) })
  if (inside && to <= l.end) {
    const b = nodeToLive(l.node, to - l.start), picked = text.slice(a, b), core = picked.trim()
    if (core && core.split(/\s+/).length <= 4) { const x = a + picked.indexOf(core); return spot(x, x + core.length) }
  }
  const w = wordsOf(text).find(x => x.from <= a && x.to >= a)
  return w ? spot(w.from, w.from + w.text.replace(/['\u2019]s$/i, '').length) : null
}

/** Live offsets of a range in each line it touches. */
export function spans(state: EditorState, from: number, to: number): Map<string, [number, number]> {
  const out = new Map<string, [number, number]>()
  for (const l of indexDoc(state.doc).lines) {
    const start = l.pos + 1, end = start + l.node.content.size
    if (end < from || start > to) continue
    out.set(lineAttrs(l.node).id, [nodeToLive(l.node, Math.max(0, from - start)), nodeToLive(l.node, Math.min(to, end) - start)])
  }
  return out
}
export function selectWord(state: EditorState, id: string, from: number, to: number): Transaction | null {
  const l = indexDoc(state.doc).byId.get(id)
  return l ? state.tr.setSelection(TextSelection.create(state.doc, l.pos + 1 + liveToNode(l.node, from), l.pos + 1 + liveToNode(l.node, to))) : null
}
