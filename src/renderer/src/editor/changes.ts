/** Track changes and revision marking, computed from what a transaction actually changed. */
import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state'
import { Fragment, Slice, type Mark, type Node } from 'prosemirror-model'
import { Mapping } from 'prosemirror-transform'
import { M, N, isDeleted, lineAttrs } from './schema'
import { indexDoc } from './convert'
import { META, isHistory, removeLine } from './lines'

export interface ChangedRange { from: number; to: number; newFrom: number; newTo: number }

/** Merged ranges replaced between the first and last document of `trs`, in both coordinate systems. */
export function changedRanges(trs: readonly { mapping: Mapping }[]): ChangedRange[] {
  const maps = trs.flatMap(t => t.mapping.maps)
  const out: ChangedRange[] = []
  maps.forEach((map, i) => {
    const back = new Mapping(maps.slice(0, i)).invert()
    const on = new Mapping(maps.slice(i + 1))
    map.forEach((a, b, c, d) => out.push({ from: back.map(a, -1), to: back.map(b, 1), newFrom: on.map(c, -1), newTo: on.map(d, 1) }))
  })
  out.sort((x, y) => x.newFrom - y.newFrom || x.from - y.from)
  const merged: ChangedRange[] = []
  for (const r of out) {
    const last = merged[merged.length - 1]
    if (last && (r.newFrom <= last.newTo || r.from <= last.to)) {
      last.from = Math.min(last.from, r.from); last.to = Math.max(last.to, r.to)
      last.newFrom = Math.min(last.newFrom, r.newFrom); last.newTo = Math.max(last.newTo, r.newTo)
    } else merged.push({ ...r })
  }
  return merged
}

const changeOf = (n: Node | null | undefined): Mark | undefined => n?.marks.find(m => m.type === M.change)
const mine = (m: Mark | undefined, kind: string, author: string) => !!m && m.attrs.kind === kind && m.attrs.author === author
const SESSION = 5 * 60_000

/** Stamp neighbouring edits by one author alike, so they read as one change. */
function stamp(doc: Node, from: number, to: number, kind: 'ins' | 'del', author: string, now: string): Mark {
  for (const n of [doc.resolve(from).nodeBefore, doc.resolve(to).nodeAfter]) {
    const m = changeOf(n)
    if (mine(m, kind, author) && Date.parse(now) - Date.parse(m!.attrs.at) < SESSION) return m!
  }
  return M.change.create({ kind, author, at: now })
}

/** Drop the author's own insertions from deleted content and strike the rest. Null when nothing is worth keeping. */
function struck(slice: Slice, author: string, del: Mark): Slice | null {
  let kept = false
  const walk = (f: Fragment, openStart: number, openEnd: number): Fragment => {
    const out: Node[] = []
    f.forEach((n, _o, i) => {
      if (n.isText) {
        const m = changeOf(n)
        if (mine(m, 'ins', author)) return
        kept = true
        out.push(m?.attrs.kind === 'del' ? n : n.mark(del.addToSet(n.marks)))
        return
      }
      const first = i === 0 && openStart > 0, last = i === f.childCount - 1 && openEnd > 0
      const inner = walk(n.content, first ? openStart - 1 : 0, last ? openEnd - 1 : 0)
      if (n.type === N.line && !inner.size && n.content.size && !first && !last) return
      if (n.type !== N.line && !inner.size && n.content.size) {
        // A column cannot be empty, so it keeps one blank line beside the other column's struck text.
        const blank = n.firstChild?.type === N.line ? n.firstChild.copy(Fragment.empty) : null
        if (blank) out.push(n.copy(Fragment.from(blank)))
        return
      }
      out.push(n.copy(inner))
    })
    return Fragment.fromArray(out)
  }
  const content = walk(slice.content, slice.openStart, slice.openEnd)
  return kept ? new Slice(content, slice.openStart, slice.openEnd) : null
}

/**
 * Turn an ordinary edit into a tracked one: insertions are marked and deleted
 * text is put back struck through, except for the author's own insertions.
 */
export function trackTransaction(tr: Transaction, author: string, now = new Date().toISOString()): Transaction {
  if (!tr.docChanged || isHistory(tr) || tr.getMeta(META.external) || tr.getMeta(META.noTrack)) return tr
  const before = tr.docs[0]
  const ranges = changedRanges([tr]).reverse()
  const caretAt = tr.selection.empty ? tr.selection.from : -1
  let place = -1
  for (const r of ranges) {
    if (r.newTo > r.newFrom) {
      const mark = stamp(tr.doc, r.newFrom, r.newTo, 'ins', author, now)
      tr.removeMark(r.newFrom, r.newTo, M.change)
      tr.addMark(r.newFrom, r.newTo, mark)
    }
    if (r.to > r.from) {
      const slice = struck(before.slice(r.from, r.to), author, stamp(before, r.from, r.to, 'del', author, now))
      if (!slice) continue
      const size = tr.doc.content.size
      const step = tr.steps.length
      try { tr.replace(r.newFrom, r.newFrom, slice) } catch { continue }
      if (tr.steps.length === step) continue
      const added = tr.doc.content.size - size
      if (caretAt === r.newFrom && r.newTo === r.newFrom) place = tr.getMeta(META.forward) ? r.newFrom + added : r.newFrom
      else if (place > r.newFrom) place += added
    }
  }
  if (place >= 0) tr.setSelection(TextSelection.near(tr.doc.resolve(place), 1))
  return tr
}

/** In tracked text, Backspace/Delete skip what is already struck and act on the next live character. */
export function trackedDelete(state: EditorState, dir: 1 | -1, unit: 'char' | 'word' = 'char'): Transaction | null {
  const { $from, empty } = state.selection
  if (!empty || $from.parent.type !== N.line) return null
  const line = $from.parent, start = $from.start()
  const chars: { ch: string; at: number }[] = []
  line.forEach((n, off) => { if (!isDeleted(n)) for (let i = 0; i < n.text!.length; i++) chars.push({ ch: n.text![i], at: off + i }) })
  const pool = dir < 0 ? chars.filter(c => c.at < $from.parentOffset) : chars.filter(c => c.at >= $from.parentOffset)
  if (!pool.length) return null
  const text = pool.map(c => c.ch).join('')
  let take: number
  if (unit === 'word') take = (dir < 0 ? text.match(/[\p{L}\p{N}'’]+\s*$|[^\p{L}\p{N}\s]+\s*$|\s+$/u) : text.match(/^\s*[\p{L}\p{N}'’]+|^\s*[^\p{L}\p{N}\s]+|^\s+/u))?.[0].length ?? 1
  else {
    const seg = [...new Intl.Segmenter().segment(dir < 0 ? text.slice(-24) : text.slice(0, 24))]
    take = seg[dir < 0 ? seg.length - 1 : 0].segment.length
  }
  const hit = dir < 0 ? pool.slice(-take) : pool.slice(0, take)
  const tr = state.tr
  // Each contiguous stretch is its own deletion, so struck text in between is untouched.
  let i = hit.length - 1
  while (i >= 0) {
    let j = i
    while (j > 0 && hit[j - 1].at === hit[j].at - 1) j--
    tr.delete(start + hit[j].at, start + hit[i].at + 1)
    i = j - 1
  }
  if (dir > 0) tr.setMeta(META.forward, true)
  return tr.scrollIntoView()
}

/* ── Reviewing ─────────────────────────────────────────────────────────── */

export interface Change { id: string; kind: 'ins' | 'del'; author: string; at: string; text: string; elementId: string; from: number; to: number }

export function listChanges(doc: Node): Change[] {
  const out: Change[] = []
  for (const l of indexDoc(doc).lines) {
    let last: Change | null = null
    const seen: Record<string, number> = {}
    l.node.forEach((n, off) => {
      const m = changeOf(n)
      const from = l.pos + 1 + off, to = from + n.nodeSize
      if (!m) { last = null; return }
      const { kind, author, at } = m.attrs
      if (last && last.kind === kind && last.author === author && last.at === at && last.to === from) { last.to = to; last.text += n.text; return }
      const key = `${lineAttrs(l.node).id}|${kind}|${author}|${at}`
      seen[key] = (seen[key] ?? 0) + 1
      out.push(last = { id: `${key}|${seen[key]}`, kind, author, at, text: n.text!, elementId: lineAttrs(l.node).id, from, to })
    })
  }
  return out
}

export function resolveChanges(state: EditorState, id: string | 'all', accept: boolean): Transaction | null {
  const all = listChanges(state.doc)
  const hit = id === 'all' ? all : all.filter(c => c.id === id)
  if (!hit.length) return null
  const tr = state.tr.setMeta(META.noTrack, true)
  tr.setMeta(accept ? META.accept : META.noRev, true)
  for (const c of hit.reverse()) {
    if ((c.kind === 'ins') === accept) { tr.removeMark(c.from, c.to, M.change); continue }
    const $p = tr.doc.resolve(c.from)
    const line = $p.parent
    if (c.to - c.from === line.content.size) removeLine(tr, $p.before())
    else tr.delete(c.from, c.to)
  }
  return tr
}

/* ── Revision marks ────────────────────────────────────────────────────── */

/** Outline text prints nowhere, so there is nothing to mark. */
const silent = (n: Node | null) => n?.type === N.line && lineAttrs(n).type === 'outline'
/** Mark what `trs` touched with revision set `id`. Returns null when nothing needs marking. */
export function revisionMarks(trs: readonly Transaction[], old: Node, state: EditorState, id: number): Transaction | null {
  const ranges = changedRanges(trs as any)
  if (!ranges.length) return null
  const tr = state.tr
  const mark = M.rev.create({ id })
  const { byId } = indexDoc(state.doc)
  const accepting = trs.some(t => t.getMeta(META.accept))
  for (const r of ranges) {
    if (r.newTo > r.newFrom) {
      state.doc.nodesBetween(r.newFrom, r.newTo, (n, pos, parent) => {
        if (n.isText && !silent(parent) && !isDeleted(n) && !mark.isInSet(n.marks)) tr.addMark(Math.max(pos, r.newFrom), Math.min(pos + n.nodeSize, r.newTo), mark)
      })
    }
    if (r.to <= r.from) continue
    // Erasing text that was itself typed in this revision leaves nothing to report.
    let real = false
    old.nodesBetween(r.from, r.to, (n, _p, parent) => { if (n.isText && !silent(parent) && !mark.isInSet(n.marks) && isDeleted(n) === accepting) real = true })
    if (!real) continue
    let whole = false
    old.nodesBetween(r.from, r.to, n => {
      if (n.type === N.line && !silent(n) && n.content.size && !byId.has(lineAttrs(n).id)) whole = true
      return n.type !== N.line
    })
    const $p = state.doc.resolve(Math.min(r.newTo, state.doc.content.size))
    if ($p.parent.type === N.line && !silent($p.parent) && $p.parent.content.size) {
      if (r.newTo === r.newFrom) {
        const near = $p.parentOffset > 0 ? $p.pos - 1 : $p.pos
        tr.addMark(near, near + 1, mark)
      }
      if (!whole) continue
    }
    const lines = indexDoc(state.doc).lines.filter(l => !silent(l.node))
    const next = lines.find(l => l.pos + l.node.nodeSize > $p.pos) ?? lines[lines.length - 1]
    if (next && lineAttrs(next.node).revDeleted !== id) tr.setNodeAttribute(next.pos, 'revDeleted', id)
  }
  return tr.docChanged ? tr : null
}

export function markRevised(state: EditorState, id: number): Transaction | null {
  const { from, to, $from, empty } = state.selection
  const [a, b] = empty ? [$from.start(), $from.end()] : [from, to]
  return b > a ? state.tr.addMark(a, b, M.rev.create({ id })) : null
}
export function clearRevised(state: EditorState): Transaction {
  const { from, to, $from, empty } = state.selection
  const [a, b] = empty ? [$from.start(), $from.end()] : [from, to]
  const tr = state.tr.setMeta(META.noRev, true).removeMark(a, b, M.rev)
  for (const l of indexDoc(state.doc).lines) if (l.pos + l.node.nodeSize > a && l.pos < b && lineAttrs(l.node).revDeleted) tr.setNodeAttribute(l.pos, 'revDeleted', 0)
  return tr
}
