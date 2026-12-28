/** The one place a review bar is pointing at, drawn with a decoration so the text and the cursor are left alone. */
import { Plugin, PluginKey, type EditorState } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'
import type { Node } from 'prosemirror-model'
import { listChanges } from './changes'
import { indexDoc } from './convert'

export type SpotTarget = { change: string } | { line: string }
const spotKey = new PluginKey<DecorationSet>('gr-spot')

export const spotPlugin = () => new Plugin<DecorationSet>({
  key: spotKey,
  state: {
    init: () => DecorationSet.empty,
    apply: (tr, set) => (tr.getMeta(spotKey) as DecorationSet | undefined) ?? (tr.docChanged ? set.map(tr.mapping, tr.doc) : set),
  },
  props: { decorations: s => spotKey.getState(s) },
})

/** Where a target is now. Null once it is gone. */
export function placeOf(doc: Node, t: SpotTarget): { from: number; to: number; line: boolean } | null {
  if ('change' in t) { const c = listChanges(doc).find(x => x.id === t.change); return c ? { from: c.from, to: c.to, line: false } : null }
  const l = indexDoc(doc).byId.get(t.line)
  return l ? { from: l.pos, to: l.pos + l.node.nodeSize, line: true } : null
}
export function spotTr(state: EditorState, t: SpotTarget | null) {
  const p = t && placeOf(state.doc, t)
  if (!p && spotKey.getState(state) === DecorationSet.empty) return null
  const set = p ? DecorationSet.create(state.doc, [p.line ? Decoration.node(p.from, p.to, { class: 'gr-spot-line' }) : Decoration.inline(p.from, p.to, { class: 'gr-spot' })]) : DecorationSet.empty
  return state.tr.setMeta(spotKey, set).setMeta('addToHistory', false)
}
