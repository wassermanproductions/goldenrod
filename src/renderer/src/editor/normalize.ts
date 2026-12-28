/** Invariants kept after every edit: unique ids, stored capitals, tidy parentheticals, revision marks. */
import { Plugin, type Transaction, type EditorState } from 'prosemirror-state'
import type { Node } from 'prosemirror-model'
import { AttrStep } from 'prosemirror-transform'
import { uid } from '@core/model'
import { N, lineAttrs, schema } from './schema'
import { indexDoc } from './convert'
import { CAPS_STORED, META, isEmptyLine, isHistory, lineAt, removeLine, type EditorEnv } from './lines'
import { changedRanges, revisionMarks } from './changes'

/** Upper-case a line's text in place, run by run. */
export function capitalize(tr: Transaction, pos: number): void {
  const line = tr.doc.nodeAt(pos)!
  const parts: { at: number; node: Node; next: string }[] = []
  line.forEach((n, off) => { const next = n.text!.toUpperCase(); if (next !== n.text) parts.push({ at: pos + 1 + off, node: n, next }) })
  if (!parts.length) return
  const { $anchor, $head } = tr.selection
  const sel = tr.selection
  for (const p of parts.reverse()) tr.replaceWith(p.at, p.at + p.node.nodeSize, schema.text(p.next, p.node.marks))
  // Same length in practice, so the caret can simply go back where it was.
  if (tr.doc.content.size === $anchor.doc.content.size) tr.setSelection((sel.constructor as any).create(tr.doc, $anchor.pos, $head.pos))
}

/** Text as the writer typed it, by line, for lines that store capitals. */
export const typedCase = new Map<string, string>()
export function rememberCase(id: string, text: string): void {
  if (typedCase.size > 500) typedCase.clear()
  typedCase.set(id, text)
}
/** Put back the letters a line had before a capitals-only element took them, run by run. */
function recase(tr: Transaction, pos: number, mixed: string): void {
  const parts: { at: number; node: Node; next: string }[] = []
  let i = 0
  tr.doc.nodeAt(pos)!.forEach((n, off) => { const next = mixed.slice(i, i += n.nodeSize); if (n.isText && next !== n.text) parts.push({ at: pos + 1 + off, node: n, next }) })
  const { anchor, head } = tr.selection, sel = tr.selection
  for (const p of parts) tr.replaceWith(p.at, p.at + p.node.nodeSize, schema.text(p.next, p.node.marks))
  if (parts.length) tr.setSelection((sel.constructor as any).create(tr.doc, anchor, head))
}

export function normalizePlugin(env: EditorEnv): Plugin {
  return new Plugin({
    appendTransaction(trs, old, state) {
      if (trs.some(isHistory)) return null
      const changed = trs.some(t => t.docChanged)
      const external = trs.some(t => t.getMeta(META.external))
      const tr = state.tr
      const composing = env.composing()

      if (changed) {
        const touched = new Set<number>(), retyped = new Set<number>()
        const ranges = changedRanges(trs as any)
        for (const r of ranges) {
          state.doc.nodesBetween(r.newFrom, Math.min(state.doc.content.size, Math.max(r.newTo, r.newFrom + 1)), (n, pos) => {
            if (n.type === N.line) touched.add(pos)
            return n.type !== N.line
          })
        }
        // Changing an element's type moves no text, so it leaves no range; find those steps by hand.
        trs.forEach((t, ti) => t.steps.forEach((s, si) => {
          if (!(s instanceof AttrStep) || s.attr !== 'type') return
          let pos = t.mapping.slice(si + 1).map(s.pos)
          for (const later of trs.slice(ti + 1)) pos = later.mapping.map(pos)
          touched.add(pos); retyped.add(pos)
        }))
        const structural = touched.size !== 1 || old.doc.childCount !== state.doc.childCount
        if (structural) fixIds(tr, state)
        const styles = env.doc().styles
        for (const pos of touched) {
          const n = tr.doc.nodeAt(pos)
          if (!n || n.type !== N.line) continue
          const a = lineAttrs(n)
          if (a.type === 'scene' && !a.scene) tr.setNodeAttribute(pos, 'scene', {})
        }
        if (!composing && !external) for (const pos of [...touched].reverse()) {
          const n = tr.doc.nodeAt(pos)
          if (n?.type !== N.line) continue
          const { id, type } = lineAttrs(n), text = n.textContent
          if (CAPS_STORED.includes(type) && styles[type].caps) {
            if (retyped.has(pos) && text !== text.toUpperCase() && text.length === text.toUpperCase().length) {
              rememberCase(id, text)
            }
            capitalize(tr, pos)
          } else if (retyped.has(pos)) {
            // Tab pressed once too often should not cost the writer their lower case.
            const mixed = typedCase.get(id)
            if (mixed && mixed.toUpperCase() === text) recase(tr, pos, mixed)
          }
        }
      }

      if (!external && !composing) {
        const was = lineAt(old.selection.$from)
        if (was?.type === 'parenthetical') {
          const now = lineAt(tr.selection.$from)
          const l = now?.attrs.id === was.attrs.id ? null : indexDoc(tr.doc).byId.get(was.attrs.id)
          if (l && lineAttrs(l.node).type === 'parenthetical' && isEmptyLine(l.node) && tr.doc.resolve(l.pos).parent.childCount > 1) removeLine(tr, l.pos)
          else if (l && lineAttrs(l.node).type === 'parenthetical') {
            const t = l.node.textContent
            if (!t.endsWith(')')) tr.insert(l.pos + 1 + l.node.content.size, schema.text(')'))
            if (!t.startsWith('(')) tr.insert(l.pos + 1, schema.text('('))
          }
        }
        const { revisions } = env.doc()
        if (changed && revisions.mode && revisions.active && !trs.some(t => t.getMeta(META.noRev))) {
          const marks = revisionMarks([...trs, tr], old.doc, { doc: tr.doc, tr: tr } as unknown as EditorState, revisions.active)
          if (marks) return marks
        }
      }
      return tr.docChanged ? tr : null
    },
  })
}

function fixIds(tr: Transaction, state: EditorState) {
  const seen = new Set<string>()
  for (const l of indexDoc(state.doc).lines) {
    const id = lineAttrs(l.node).id
    if (!id || seen.has(id)) tr.setNodeAttribute(l.pos, 'id', uid('e'))
    else seen.add(id)
  }
}
