/** Building blocks shared by the editing commands: locating, creating, retyping, splitting and merging lines. */
import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state'
import { closeHistory } from 'prosemirror-history'
import type { Node, ResolvedPos } from 'prosemirror-model'
import { uid, type ElementType, type ScriptDocument } from '@core/model'
import type { Prefs } from '../state/store'
import { M, N, schema, lineAttrs, type LineAttrs } from './schema'
import { indexDoc, type Line } from './convert'

/** What the commands need to know about the world outside the EditorState. */
export interface EditorEnv {
  doc(): ScriptDocument
  prefs(): Pick<Prefs, 'smartQuotes' | 'autoCapitalize' | 'highlightColor'>
  author(): string
  composing(): boolean
}

/** Transaction flags. */
export const META = {
  /** Content came from the store or another surface: leave it exactly as it is. */
  external: 'gr-external',
  /** Bypass track changes. */
  noTrack: 'gr-no-track',
  /** Bypass revision marking. */
  noRev: 'gr-no-rev',
  /** Accepting tracked deletions: the struck text now really goes, so it counts as revised. */
  accept: 'gr-accept',
  /** Forward delete, so the caret ends up after a tracked deletion. */
  forward: 'gr-forward',
} as const
export const isHistory = (tr: Transaction) => !!tr.getMeta('history$')

export const CAPS_STORED: ElementType[] = ['scene', 'character', 'transition']
export const SPEECH: ElementType[] = ['character', 'parenthetical', 'dialogue', 'lyrics']

export interface Here extends Line { $pos: ResolvedPos; offset: number; type: ElementType; attrs: LineAttrs; text: string; start: number; end: number }

export function lineAt($pos: ResolvedPos): Here | null {
  if ($pos.parent.type !== N.line) return null
  const pos = $pos.before()
  const node = $pos.parent
  const line = indexDoc($pos.doc).lines.find(l => l.pos === pos)
  if (!line) return null
  return { ...line, node, $pos, offset: $pos.parentOffset, type: lineAttrs(node).type, attrs: lineAttrs(node), text: node.textContent, start: pos + 1, end: pos + 1 + node.content.size }
}
export const here = (state: EditorState) => lineAt(state.selection.$from)
export const lineBefore = (doc: Node, l: Line): Line | undefined => indexDoc(doc).lines[l.index - 1]
export const lineAfter = (doc: Node, l: Line): Line | undefined => indexDoc(doc).lines[l.index + 1]

export const makeLine = (type: ElementType, text = type === 'parenthetical' ? '()' : '', extra: Partial<LineAttrs> = {}): Node =>
  N.line.create({ id: uid('e'), type, scene: type === 'scene' ? {} : null, ...extra }, text ? schema.text(text) : null)

export const caret = (tr: Transaction, pos: number) => tr.setSelection(TextSelection.create(tr.doc, pos))
/** Start a fresh undo step. */
export const ownStep = (tr: Transaction) => closeHistory(tr)

export const isEmptyLine = (n: Node) => {
  const t = n.textContent
  return !t || (lineAttrs(n).type === 'parenthetical' && !t.replace(/^\(|\)$/g, '').trim())
}
/** Offsets of the text inside a parenthetical's parens. */
export function parenInner(n: Node): [number, number] {
  const t = n.textContent
  const from = t.startsWith('(') ? 1 : 0
  return [from, t.endsWith(')') && t.length > from ? t.length - 1 : t.length]
}

export function insertLineAt(tr: Transaction, pos: number, node: Node, select = true): Transaction {
  tr.insert(pos, node)
  if (select) caret(tr, pos + 1 + (lineAttrs(node).type === 'parenthetical' && node.textContent === '()' ? 1 : 0))
  return tr.scrollIntoView()
}

/** Change a line's type, adding or removing the parentheses that belong to the type. Text positions keep their place. */
export function retype(tr: Transaction, pos: number, type: ElementType, kind: Partial<Pick<LineAttrs, 'outline' | 'custom'>> = {}): Transaction {
  const node = tr.doc.nodeAt(pos)!
  const a = lineAttrs(node)
  for (const k of ['outline', 'custom'] as const) if (a[k] !== (kind[k] ?? null)) tr.setNodeAttribute(pos, k, kind[k] ?? null)
  if (a.type === type) return tr
  const text = node.textContent
  if (a.type === 'parenthetical') {
    const [f, t] = parenInner(node)
    if (t < text.length) tr.delete(pos + 1 + t, pos + 1 + text.length)
    if (f) tr.delete(pos + 1, pos + 2)
  } else if (type === 'parenthetical') {
    const caretAt = tr.selection.empty ? tr.selection.from : -1
    if (!text.endsWith(')') || !text.startsWith('(')) {
      const end = pos + 1 + node.content.size
      tr.insert(end, schema.text(')'))
      tr.insert(pos + 1, schema.text('('))
      if (caretAt >= pos + 1 && caretAt <= end) caret(tr, caretAt + 1)
    }
  }
  tr.setNodeAttribute(pos, 'type', type)
  if (type === 'scene') { if (!a.scene) tr.setNodeAttribute(pos, 'scene', {}) } else if (a.scene) tr.setNodeAttribute(pos, 'scene', null)
  return tr
}

/** Remove a line. Its parent must keep at least one, so the last line of a column is emptied instead. */
export function removeLine(tr: Transaction, pos: number): boolean {
  const $p = tr.doc.resolve(pos)
  const node = $p.nodeAfter!
  if ($p.parent.childCount > 1) { tr.delete(pos, pos + node.nodeSize); return true }
  if (node.content.size) tr.delete(pos + 1, pos + 1 + node.content.size)
  return false
}

/** Turn a dual block back into consecutive lines. */
export function unwrapDual(tr: Transaction, dualPos: number): Transaction {
  const dual = tr.doc.nodeAt(dualPos)!
  const kids: Node[] = []
  const sel = tr.selection
  const at = lineAt(sel.$from)
  dual.forEach(col => col.forEach(l => { kids.push(l) }))
  tr.replaceWith(dualPos, dualPos + dual.nodeSize, kids)
  if (at) restoreCaret(tr, at.attrs.id, at.offset)
  return tr
}
export function restoreCaret(tr: Transaction, id: string, offset: number): boolean {
  const l = indexDoc(tr.doc).byId.get(id)
  if (!l) return false
  caret(tr, l.pos + 1 + Math.min(offset, l.node.content.size))
  return true
}
/** Position of the dual block around a position, or -1. */
export function dualAround($pos: ResolvedPos): number {
  for (let d = $pos.depth; d > 0; d--) if ($pos.node(d).type === N.dual) return $pos.before(d)
  return -1
}
export const plainMarks = (marks: readonly import('prosemirror-model').Mark[]) => marks.filter(m => m.type !== M.change)
