/** Return, Tab, Backspace and the structural script commands, as plain EditorState commands. */
import { TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state'
import { Fragment, type MarkType, type Node } from 'prosemirror-model'
import { toggleMark } from 'prosemirror-commands'
import { styleOf, type ElementType, type Run } from '@core/model'
import { detectType } from '@core/smart'
import { M, N, lineAttrs, schema, type LineAttrs } from './schema'
import { neighbor } from './outline'
import { fragmentToRuns, indexDoc, runsToFragment, type Line } from './convert'
import {
  META, SPEECH, caret, dualAround, here, insertLineAt, isEmptyLine, lineAfter, lineAt, makeLine, ownStep,
  parenInner, removeLine, restoreCaret, retype, unwrapDual, type EditorEnv,
} from './lines'

const endOf = (l: Line) => {
  const inner = lineAttrs(l.node).type === 'parenthetical' ? parenInner(l.node)[1] : l.node.content.size
  return l.pos + 1 + inner
}
const go = (dispatch: ((tr: Transaction) => void) | undefined, tr: Transaction) => { dispatch?.(tr.scrollIntoView()); return true }

/** Types given to the second half when Return splits a line in the middle. */
const SPLIT: Record<ElementType, ElementType> = {
  general: 'general', scene: 'action', action: 'action', character: 'dialogue', parenthetical: 'dialogue', dialogue: 'dialogue',
  transition: 'action', shot: 'action', act: 'general', castlist: 'castlist', lyrics: 'lyrics', outline: 'outline',
}

/** Return. `openPicker` is called for an empty scene heading, where no single next type is obvious. */
export const enter = (env: EditorEnv, openPicker?: () => void): Command => (state, dispatch) => {
  const tr = state.tr
  if (!state.selection.empty) tr.deleteSelection()
  const l = lineAt(tr.selection.$from)
  if (!l) return false

  if (isEmptyLine(l.node)) {
    if (l.dual) {
      // An empty line at the foot of a column leaves the block.
      const $p = tr.doc.resolve(l.pos)
      if ($p.parent.childCount > 1 && $p.index() === $p.parent.childCount - 1) {
        const dualPos = dualAround(tr.selection.$from)
        if (l.dual === 'left') { removeLine(tr, l.pos); const d = tr.doc.nodeAt(dualPos)!; caret(tr, dualPos + 1 + d.child(0).nodeSize + 2); return go(dispatch, tr) }
        removeLine(tr, l.pos)
        return go(dispatch, insertLineAt(tr, dualPos + tr.doc.nodeAt(dualPos)!.nodeSize, makeLine('action')))
      }
      return true
    }
    if (l.type === 'scene') { if (dispatch && openPicker) openPicker(); return true }
    const type: ElementType = l.type === 'action' ? 'scene' : 'action'
    return go(dispatch, retype(tr, l.pos, type))
  }

  const [pf, pt] = l.type === 'parenthetical' ? parenInner(l.node) : [0, l.text.length]
  if (l.offset >= pt) {
    // "INT. BARN - " with no time chosen: the dash was only waiting for one.
    const dash = l.type === 'scene' ? l.text.match(/\s+[-\u2013\u2014]\s*$/) : null
    if (dash) tr.delete(l.start + dash.index!, l.start + l.text.length)
    let type = l.type
    if (type === 'action' || type === 'general') {
      const found = detectType(l.text)
      if (found === 'act' || found === 'transition' || found === 'scene') { retype(tr, l.pos, found); type = found }
    }
    if (l.dual && type !== 'character' && type !== 'parenthetical') {
      const $p = tr.doc.resolve(l.pos)
      if ($p.index() === $p.parent.childCount - 1) {
        const dualPos = dualAround(tr.selection.$from)
        const dual = tr.doc.nodeAt(dualPos)!
        if (l.dual === 'left') return go(dispatch, caret(tr, dualPos + 1 + dual.child(0).nodeSize + 2))
        return go(dispatch, insertLineAt(tr, dualPos + dual.nodeSize, makeLine('action')))
      }
    }
    const custom = type === l.type ? l.attrs.custom : null
    const next = l.dual && type === 'dialogue' ? 'dialogue' : styleOf(env.doc(), { type, custom }).next
    return go(dispatch, insertLineAt(tr, l.pos + tr.doc.nodeAt(l.pos)!.nodeSize, makeLine(next, undefined, next === type ? { custom } : {})))
  }
  if (l.offset <= pf) {
    // Push the line down; the caret stays with its text.
    const above = l.type === 'scene' || l.type === 'character' || l.type === 'parenthetical' ? (l.dual ? 'dialogue' : 'action') : l.type
    tr.insert(l.pos, makeLine(above, ''))
    return go(dispatch, tr)
  }
  const type = SPLIT[l.type]
  if (l.type === 'parenthetical') {
    const at = l.start + l.offset
    if (l.text.endsWith(')')) tr.delete(l.end - 1, l.end)
    tr.split(at, 1, [{ type: N.line, attrs: { ...makeLine(type).attrs } }])
    tr.insertText(')', at)
    trimStart(tr, at + 3)
    return go(dispatch, caret(tr, at + 3))
  }
  tr.split(l.start + l.offset, 1, [{ type: N.line, attrs: { ...makeLine(type).attrs, ...(type === l.type ? { align: l.attrs.align, custom: l.attrs.custom } : {}) } }])
  const second = l.start + l.offset + 2
  // The space that separated the halves belongs to neither.
  trimStart(tr, second)
  return go(dispatch, caret(tr, second))
}

function trimStart(tr: Transaction, start: number) {
  const lead = tr.doc.resolve(start).parent.textContent.match(/^ +/)?.[0].length ?? 0
  if (lead) tr.delete(start, start + lead)
}

export const softBreak: Command = (state, dispatch) => {
  if (!here(state)) return false
  dispatch?.(state.tr.replaceSelectionWith(schema.text('\n', state.storedMarks ?? state.selection.$from.marks()), false).scrollIntoView())
  return true
}

/** Shift+Tab on an empty line walks this ring backwards. */
const RING: ElementType[] = ['scene', 'action', 'character', 'parenthetical', 'dialogue', 'transition']

export const tab = (env: EditorEnv, dir: 1 | -1, afterHeadingDash?: () => void): Command => (state, dispatch) => {
  const l = here(state)
  if (!l) return false
  if (!state.selection.empty) return true
  const styles = env.doc().styles
  const tr = state.tr
  if (isEmptyLine(l.node)) {
    const at = RING.indexOf(l.type)
    const type = dir === 1 ? styles[l.type].tab : at < 0 ? 'action' : RING[(at - 1 + RING.length) % RING.length]
    retype(tr, l.pos, type)
    return go(dispatch, tr)
  }
  if (dir === -1) return true
  const atEnd = l.offset >= (l.type === 'parenthetical' ? parenInner(l.node)[1] : l.text.length)
  const after = l.pos + l.node.nodeSize
  switch (l.type) {
    case 'scene':
      if (!atEnd) return true
      if (!/\s-+(\s|$)/.test(l.text) && /^\S+\s+\S/.test(l.text)) {
        dispatch?.(tr.insertText(l.text.endsWith(' ') ? '- ' : ' - ').scrollIntoView())
        afterHeadingDash?.()
        return true
      }
      return go(dispatch, insertLineAt(tr, after, makeLine('action')))
    case 'character':
      return atEnd ? go(dispatch, insertLineAt(tr, after, makeLine('parenthetical'))) : true
    case 'dialogue':
    case 'lyrics': {
      if (atEnd) return go(dispatch, insertLineAt(tr, after, makeLine('parenthetical')))
      if (l.offset === 0) return go(dispatch, insertLineAt(tr, l.pos, makeLine('parenthetical')))
      const at = l.start + l.offset
      tr.split(at, 1, [{ type: N.line, attrs: { ...makeLine(l.type).attrs } }])
      return go(dispatch, insertLineAt(tr, at + 1, makeLine('parenthetical')))
    }
    case 'parenthetical': {
      const next = lineAfter(state.doc, l)
      if (next && next.dual === l.dual && lineAttrs(next.node).type === 'dialogue') return go(dispatch, caret(tr, next.pos + 1))
      return go(dispatch, insertLineAt(tr, after, makeLine('dialogue')))
    }
    default: {
      if (!atEnd || l.dual) return true
      return go(dispatch, insertLineAt(tr, after, makeLine(l.type === 'transition' ? 'scene' : styles[l.type].tab)))
    }
  }
}

/** Join `b` onto the end of `a`; `a` keeps its type and identity. */
function merge(tr: Transaction, a: Line, b: Line): Transaction {
  const at = endOf(a)
  if (b.index > a.index + 1) {
    // Hidden outline text lies between the two; it stays, below the joined line.
    tr.delete(b.pos, b.pos + b.node.nodeSize)
    tr.insert(at, b.node.content)
    return caret(tr, at)
  }
  const tail = tr.doc.textBetween(at, a.pos + 1 + a.node.content.size)
  tr.delete(a.pos + 1 + a.node.content.size, b.pos + 1)
  if (tail) { tr.delete(at, at + tail.length); tr.insertText(tail, a.pos + 1 + tr.doc.nodeAt(a.pos)!.content.size) }
  return caret(tr, at)
}

/** Backspace where the browser's own behaviour would be wrong: line starts and parentheses. */
export const backspace: Command = (state, dispatch) => {
  if (!state.selection.empty) return deleteRange(state, dispatch)
  const l = here(state)
  if (!l) return false
  const inner = l.type === 'parenthetical' ? parenInner(l.node)[0] : 0
  if (l.offset > inner) return false
  const tr = state.tr
  const prev = neighbor(state, l.index, -1)
  const empty = isEmptyLine(l.node)
  if (l.type === 'parenthetical' && !empty) return go(dispatch, retype(tr, l.pos, 'dialogue'))
  const sameParent = !!prev && prev.dual === l.dual && dualAround(state.selection.$from) === dualAround(state.doc.resolve(prev.pos + 1))
  if (!sameParent) {
    const dualPos = dualAround(state.selection.$from)
    if (dualPos >= 0) {
      const dual = state.doc.nodeAt(dualPos)!
      const blank = (c: Node) => { let all = true; c.forEach(n => { if (!isEmptyLine(n)) all = false }); return all }
      const side = l.dual === 'left' ? 0 : 1
      if (blank(dual.child(side))) {
        // An abandoned column: keep the other speech on its own.
        const keep: Node[] = []
        dual.child(1 - side).forEach(n => { keep.push(n) })
        tr.replaceWith(dualPos, dualPos + dual.nodeSize, keep)
        const last = indexDoc(tr.doc).byId.get(lineAttrs(keep[keep.length - 1]).id)!
        return go(dispatch, caret(tr, endOf(last)))
      }
      if (empty && state.selection.$from.node(-1).childCount > 1) { removeLine(tr, l.pos); return go(dispatch, caret(tr, l.pos + 1)) }
    } else if (empty && prev) {
      if (removeLine(tr, l.pos)) return go(dispatch, caret(tr, endOf(prev)))
    }
    if (prev) dispatch?.(caret(tr, endOf(prev)).scrollIntoView())
    else if (empty && !l.dual) {
      if (state.doc.childCount > 1) { removeLine(tr, l.pos); return go(dispatch, TextOrNothing(tr, 1)) }
      if (l.type !== 'scene') return go(dispatch, retype(tr, l.pos, l.type === 'action' ? 'scene' : 'action'))
    }
    return true
  }
  if (empty) { removeLine(tr, l.pos); return go(dispatch, caret(tr, endOf(prev!))) }
  if (isEmptyLine(prev!.node)) { removeLine(tr, prev!.pos); return go(dispatch, tr) }
  if (apart(prev!, l)) return go(dispatch, caret(tr, endOf(prev!)))
  return go(dispatch, merge(tr, prev!, l))
}
/** Outline text and script text never run together: one prints and the other does not. */
const apart = (a: Line, b: Line) => (lineAttrs(a.node).type === 'outline') !== (lineAttrs(b.node).type === 'outline')
const TextOrNothing = (tr: Transaction, pos: number) => tr.setSelection(TextSelection.near(tr.doc.resolve(pos)))

export const deleteForward: Command = (state, dispatch) => {
  if (!state.selection.empty) return deleteRange(state, dispatch)
  const l = here(state)
  if (!l) return false
  const inner = l.type === 'parenthetical' ? parenInner(l.node) : [0, l.node.content.size]
  if (l.offset < inner[1]) return false
  const next = neighbor(state, l.index, 1)
  if (!next) return true
  if (next.dual !== l.dual || dualAround(state.selection.$from) !== dualAround(state.doc.resolve(next.pos + 1))) {
    if (isEmptyLine(l.node) && !l.dual) { const tr = state.tr; removeLine(tr, l.pos); return go(dispatch, TextOrNothing(tr, l.pos + 1)) }
    return true
  }
  const tr = state.tr
  if (isEmptyLine(l.node)) { removeLine(tr, l.pos); return go(dispatch, caret(tr, l.pos + 1)) }
  if (isEmptyLine(next.node)) { removeLine(tr, next.pos); return go(dispatch, tr) }
  if (apart(l, next)) return go(dispatch, caret(tr, next.pos + 1))
  if (lineAttrs(next.node).type === 'parenthetical') retype(tr, next.pos, 'dialogue')
  const b = indexDoc(tr.doc).lines[next.index]
  return go(dispatch, merge(tr, { ...l, node: tr.doc.nodeAt(l.pos)! }, b))
}

/** Delete the selection. Lines that were covered completely go away instead of leaving an empty shell. */
export const deleteRange: Command = (state, dispatch) => {
  const { from, to, $from, $to, empty } = state.selection
  if (empty) return false
  if (!dispatch) return true
  const tr = state.tr
  const a = lineAt($from), b = lineAt($to)
  const { lines } = indexDoc(state.doc)
  const after = b && lines[b.index + 1]
  if (a && b && a.pos !== b.pos && a.type === 'scene' && a.offset === 0 && to === b.pos + 1 + b.node.content.size &&
    (!after || ['scene', 'act'].includes(lineAttrs(after.node).type)) && $to.after(1) - a.pos < state.doc.content.size) {
    // Whole scenes go completely; an empty heading would keep a number and a place on the page.
    tr.delete(a.pos, $to.after(1))
    dispatch(ownStep(TextOrNothing(tr, Math.min(a.pos + 1, tr.doc.content.size))).scrollIntoView())
    return true
  }
  const crossesDual = !!a && !!b && dualAround($from) !== dualAround($to) || (!!a && !!b && a.dual !== b.dual)
  if (a && b && a.pos !== b.pos && crossesDual) {
    // Columns cannot be joined with text outside them: clear each line, dropping the ones fully covered.
    for (const l of lines.slice(a.index, b.index + 1).reverse()) {
      const f = Math.max(from, l.pos + 1), t = Math.min(to, l.pos + 1 + l.node.content.size)
      if (l.index !== a.index && f === l.pos + 1 && t === l.pos + 1 + l.node.content.size) removeLine(tr, l.pos)
      else if (t > f) tr.delete(f, t)
    }
    dropEmptyDuals(tr)
    if (!restoreCaret(tr, a.attrs.id, a.offset)) TextOrNothing(tr, Math.min(from, tr.doc.content.size))
  } else if (a && b && a.pos !== b.pos && a.offset === 0 && !isEmptyLine(b.node) && $to.parentOffset < b.node.content.size) {
    // The first line vanished entirely, so what remains keeps its own type.
    tr.delete(a.pos, b.pos)
    if ($to.parentOffset) tr.delete(a.pos + 1, a.pos + 1 + $to.parentOffset)
    caret(tr, a.pos + 1)
  } else if (a && b && apart(a, b)) {
    tr.delete(a.pos + 1 + a.node.content.size, b.pos)
    const second = tr.mapping.map(b.pos + 1)
    if (to > b.pos + 1) tr.delete(second, second + to - b.pos - 1)
    if (from < a.pos + 1 + a.node.content.size) tr.delete(from, a.pos + 1 + a.node.content.size)
    caret(tr, from)
  } else tr.deleteSelection()
  dispatch(tr.scrollIntoView())
  return true
}
function dropEmptyDuals(tr: Transaction) {
  const at: number[] = []
  tr.doc.forEach((n, off) => { if (n.type === N.dual && !n.textContent.trim()) at.push(off) })
  for (const off of at.reverse()) if (tr.doc.childCount > 1) tr.delete(off, off + tr.doc.nodeAt(off)!.nodeSize)
}

/* ── Element commands ──────────────────────────────────────────────────── */

export function selectedLines(state: EditorState): Line[] {
  const { from, to, empty } = state.selection
  const lines = indexDoc(state.doc).lines.filter(l => l.pos + l.node.nodeSize > from && l.pos < to)
  return empty || lines.length < 2 ? lines.slice(0, 1) : lines.filter(l => l.pos + 1 < to || l.node.content.size === 0)
}

export const setType = (type: ElementType, kind: Partial<Pick<LineAttrs, 'outline' | 'custom'>> = {}): Command => (state, dispatch) => {
  // Side by side speeches hold only what is spoken.
  const lines = selectedLines(state).filter(l => type !== 'outline' || !l.dual)
  if (!lines.length) return false
  const tr = state.tr.setMeta(META.noTrack, true)
  const ids = lines.map(l => lineAttrs(l.node).id)
  for (const id of ids) retype(tr, indexDoc(tr.doc).byId.get(id)!.pos, type, kind)
  if (type === 'parenthetical' && lines.length === 1 && isEmptyLine(tr.doc.nodeAt(lines[0].pos)!)) caret(tr, lines[0].pos + 2)
  return go(dispatch, ownStep(tr))
}

export const setAlign = (env: EditorEnv, align: 'left' | 'center' | 'right'): Command => (state, dispatch) => {
  const lines = selectedLines(state)
  if (!lines.length) return false
  const tr = state.tr
  for (const l of lines) tr.setNodeAttribute(l.pos, 'align', styleOf(env.doc(), lineAttrs(l.node)).align === align ? null : align)
  return go(dispatch, tr)
}

export const togglePageBreak: Command = (state, dispatch) => {
  const l = here(state)
  if (!l) return false
  const { lines } = indexDoc(state.doc)
  // A break above outline text belongs to the next line that prints.
  const top: Line | undefined = l.dual ? lines.find(x => x.pos === dualAround(state.selection.$from) + 2) : lines.slice(l.index).find(x => lineAttrs(x.node).type !== 'outline')
  if (!top) return false
  return go(dispatch, state.tr.setNodeAttribute(top.pos, 'pageBreak', !lineAttrs(top.node).pageBreak))
}

export const toggleBookmark = (name?: string): Command => (state, dispatch) => {
  const l = here(state)
  if (!l) return false
  const value = typeof name === 'string' && name ? name : l.attrs.bookmark != null ? null : l.text.trim().slice(0, 48) || 'Bookmark'
  return go(dispatch, state.tr.setNodeAttribute(l.pos, 'bookmark', value))
}

export const newScene: Command = (state, dispatch) => {
  const l = here(state)
  if (!l) return false
  const tr = state.tr
  if (!l.dual && isEmptyLine(l.node)) return go(dispatch, l.type === 'scene' ? tr : retype(tr, l.pos, 'scene'))
  const dual = dualAround(state.selection.$from)
  const pos = dual >= 0 ? dual + state.doc.nodeAt(dual)!.nodeSize : l.pos + l.node.nodeSize
  return go(dispatch, insertLineAt(tr, pos, makeLine('scene')))
}

export const selectScene: Command = (state, dispatch) => {
  const l = here(state)
  if (!l) return false
  const { lines } = indexDoc(state.doc)
  let a = l.index, b = l.index + 1
  while (a > 0 && lineAttrs(lines[a].node).type !== 'scene') a--
  while (b < lines.length && lineAttrs(lines[b].node).type !== 'scene') b++
  const last = lines[b - 1]
  dispatch?.(state.tr.setSelection(TextSelection.create(state.doc, lines[a].pos + 1, last.pos + 1 + last.node.content.size)))
  return true
}

/* ── Dual dialogue ─────────────────────────────────────────────────────── */

interface Speech { from: number; to: number; lines: Line[] }
function speechAt(lines: Line[], index: number): Speech | null {
  const type = (i: number) => lineAttrs(lines[i].node).type
  if (!lines[index] || lines[index].dual || !SPEECH.includes(type(index))) return null
  let a = index
  while (type(a) !== 'character') { a--; if (a < 0 || lines[a].dual || !SPEECH.includes(type(a))) return null }
  let b = a + 1
  while (b < lines.length && !lines[b].dual && type(b) !== 'character' && SPEECH.includes(type(b))) b++
  const part = lines.slice(a, b)
  return { from: part[0].pos, to: part[part.length - 1].pos + part[part.length - 1].node.nodeSize, lines: part }
}

export const toggleDual: Command = (state, dispatch) => {
  const l = here(state)
  if (!l) return false
  const dual = dualAround(state.selection.$from)
  if (dual >= 0) return go(dispatch, unwrapDual(state.tr.setMeta(META.noTrack, true), dual))
  const { lines } = indexDoc(state.doc)
  const cur = speechAt(lines, l.index)
  if (!cur) return false
  const prev = speechAt(lines, cur.lines[0].index - 1)
  const next = prev ? null : speechAt(lines, cur.lines[cur.lines.length - 1].index + 1)
  const left = prev ?? cur
  const right = prev ? cur : next
  const tr = state.tr.setMeta(META.noTrack, true)
  const extra = right ? right.lines.map(x => x.node) : [makeLine('character'), makeLine('dialogue')]
  tr.replaceWith(left.from, (right ?? left).to, N.dual.create(null, [
    N.dualColumn.create(null, left.lines.map(x => x.node)), N.dualColumn.create(null, extra),
  ]))
  restoreCaret(tr, right ? l.attrs.id : lineAttrs(extra[0]).id, right ? l.offset : 0)
  return go(dispatch, tr)
}

/* ── Alternates ────────────────────────────────────────────────────────── */

function applyAlts(tr: Transaction, l: Line, alts: Run[][], index: number) {
  const runs = alts[index] ?? []
  const keep = alts.length > 1
  tr.replaceWith(l.pos + 1, l.pos + 1 + l.node.content.size, runsToFragment(runs))
  tr.setNodeAttribute(l.pos, 'alts', keep ? alts : null)
  tr.setNodeAttribute(l.pos, 'altIndex', keep ? index : 0)
  const inner = lineAttrs(l.node).type === 'parenthetical' ? parenInner(tr.doc.nodeAt(l.pos)!)[1] : tr.doc.nodeAt(l.pos)!.content.size
  caret(tr, l.pos + 1 + inner)
  return ownStep(tr.setMeta(META.noTrack, true).setMeta(META.noRev, true))
}
const altsOf = (l: Line): Run[][] => {
  const a = lineAttrs(l.node)
  const now = fragmentToRuns(l.node.content)
  return a.alts?.length ? a.alts.map((x, i) => (i === a.altIndex ? now : x)) : [now]
}
export const addAlt: Command = (state, dispatch) => {
  const l = here(state)
  if (!l || isEmptyLine(l.node)) return false
  const alts = altsOf(l)
  alts.push(l.type === 'parenthetical' ? [{ text: '()' }] : [])
  return go(dispatch, applyAlts(state.tr, l, alts, alts.length - 1))
}
export const stepAlt = (id: string, delta: number): Command => (state, dispatch) => {
  const l = indexDoc(state.doc).byId.get(id)
  if (!l || !lineAttrs(l.node).alts) return false
  const alts = altsOf(l)
  dispatch?.(applyAlts(state.tr, l, alts, (lineAttrs(l.node).altIndex + delta + alts.length) % alts.length))
  return true
}
export const deleteAlt = (id: string): Command => (state, dispatch) => {
  const l = indexDoc(state.doc).byId.get(id)
  if (!l || !lineAttrs(l.node).alts) return false
  const alts = altsOf(l)
  const at = lineAttrs(l.node).altIndex
  alts.splice(at, 1)
  dispatch?.(applyAlts(state.tr, l, alts, Math.min(at, alts.length - 1)))
  return true
}

/* ── Character formatting ──────────────────────────────────────────────── */

export const toggleSimple = (mark: MarkType): Command => toggleMark(mark, null, { removeWhenPresent: false, includeWhitespace: true })
export const setColorMark = (mark: MarkType, color: string | null): Command => (state, dispatch) => {
  const { from, to, empty } = state.selection
  if (empty) {
    const has = mark.isInSet(state.storedMarks ?? state.selection.$from.marks())
    dispatch?.(!color || has?.attrs.color === color ? state.tr.removeStoredMark(mark) : state.tr.addStoredMark(mark.create({ color })))
    return true
  }
  let all = !!color
  state.doc.nodesBetween(from, to, n => { if (n.isText && mark.isInSet(n.marks)?.attrs.color !== color) all = false })
  const tr = state.tr
  if (!color || all) tr.removeMark(from, to, mark); else tr.addMark(from, to, mark.create({ color }))
  dispatch?.(tr)
  return true
}
const LOOKS = [M.bold, M.italic, M.underline, M.strike, M.color, M.highlight]
export const clearFormatting: Command = (state, dispatch) => {
  const { from, to, empty } = state.selection
  const l = here(state)
  if (!l) return false
  const tr = state.tr
  const [a, b] = empty ? [l.start, l.end] : [from, to]
  for (const m of LOOKS) tr.removeMark(a, b, m)
  for (const line of selectedLines(state)) if (lineAttrs(line.node).align) tr.setNodeAttribute(line.pos, 'align', null)
  tr.setStoredMarks([])
  dispatch?.(tr)
  return true
}

/** UPPER → lower → Title → UPPER, on the selection or the word at the caret. */
export const toggleCase: Command = (state, dispatch) => {
  let { from, to } = state.selection
  if (from === to) {
    const l = here(state)
    if (!l) return false
    const a = l.text.slice(0, l.offset).match(/[\p{L}\p{N}'’]*$/u)![0].length
    const b = l.text.slice(l.offset).match(/^[\p{L}\p{N}'’]*/u)![0].length
    from -= a; to += b
    if (from === to) return false
  }
  const text = state.doc.textBetween(from, to, ' ')
  const mode = text === text.toUpperCase() && text !== text.toLowerCase() ? 'lower' : text === text.toLowerCase() ? 'title' : 'upper'
  const parts: { at: number; end: number; node: Node; next: string }[] = []
  let wordOpen = false
  state.doc.nodesBetween(from, to, (n, pos) => {
    if (!n.isText) { wordOpen = false; return }
    const at = Math.max(from, pos), end = Math.min(to, pos + n.nodeSize)
    let next = n.text!.slice(at - pos, end - pos)
    if (mode === 'upper') next = next.toUpperCase()
    else {
      next = next.toLowerCase()
      if (mode === 'title') next = next.replace(/[\p{L}\p{N}'’]+/gu, (w, i: number) => (i === 0 && wordOpen ? w : w[0].toUpperCase() + w.slice(1)))
      wordOpen = /[\p{L}\p{N}'’]$/u.test(next)
    }
    parts.push({ at, end, node: n, next })
  })
  const tr = state.tr
  for (const p of parts.reverse()) tr.replaceWith(p.at, p.end, Fragment.from(schema.text(p.next, p.node.marks)))
  tr.setSelection(TextSelection.between(tr.doc.resolve(tr.mapping.map(state.selection.from, -1)), tr.doc.resolve(tr.mapping.map(state.selection.to, 1))))
  dispatch?.(tr.setMeta(META.noTrack, true))
  return true
}
