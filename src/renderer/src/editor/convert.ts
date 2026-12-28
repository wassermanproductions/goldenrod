/**
 * Script elements ↔ ProseMirror document. Nodes are immutable, so both
 * directions are cached per node/element: an untouched paragraph always yields
 * the very same ScriptElement object, which keeps layout caching effective.
 */
import { Fragment, type Mark, type Node } from 'prosemirror-model'
import { mergeRuns, type Run, type ScriptElement } from '@core/model'
import { N, M, schema, lineAttrs, type LineAttrs } from './schema'

type Side = 'left' | 'right' | undefined

export function marksOf(r: Run): Mark[] {
  const out: Mark[] = []
  if (r.note) out.push(M.note.create({ id: r.note }))
  if (r.tags) for (const id of r.tags) out.push(M.tag.create({ id }))
  if (r.rev) out.push(M.rev.create({ id: r.rev }))
  if (r.highlight) out.push(M.highlight.create({ color: r.highlight }))
  if (r.color) out.push(M.color.create({ color: r.color }))
  if (r.b) out.push(M.bold.create())
  if (r.i) out.push(M.italic.create())
  if (r.u) out.push(M.underline.create())
  if (r.s) out.push(M.strike.create())
  if (r.change) out.push(M.change.create({ kind: r.change.kind, author: r.change.author, at: r.change.at }))
  return out
}

export function runsToFragment(runs: Run[]): Fragment {
  return Fragment.fromArray(runs.filter(r => r.text).map(r => schema.text(r.text, marksOf(r))))
}

function runOf(n: Node): Run {
  const r: Run = { text: n.text! }
  for (const m of n.marks) {
    switch (m.type.name) {
      case 'bold': r.b = true; break
      case 'italic': r.i = true; break
      case 'underline': r.u = true; break
      case 'strike': r.s = true; break
      case 'color': r.color = m.attrs.color; break
      case 'highlight': r.highlight = m.attrs.color; break
      case 'rev': r.rev = m.attrs.id; break
      case 'note': r.note = m.attrs.id; break
      case 'tag': (r.tags ??= []).push(m.attrs.id); break
      case 'change': r.change = { kind: m.attrs.kind, author: m.attrs.author, at: m.attrs.at }; break
    }
  }
  return r
}

export function fragmentToRuns(f: Fragment): Run[] {
  const out: Run[] = []
  f.forEach(n => { if (n.isText) out.push(runOf(n)) })
  return mergeRuns(out)
}

const toElement: Record<'none' | 'left' | 'right', WeakMap<Node, ScriptElement>> = { none: new WeakMap(), left: new WeakMap(), right: new WeakMap() }
const toNode = new WeakMap<ScriptElement, Node>()

export function elementToLine(e: ScriptElement): Node {
  const hit = toNode.get(e)
  if (hit) return hit
  const attrs: LineAttrs = {
    id: e.id, type: e.type, align: e.align ?? null, scene: e.scene ?? null, alts: e.alts ?? null, altIndex: e.altIndex ?? 0,
    pageBreak: !!e.pageBreak, bookmark: e.bookmark ?? null, revDeleted: e.revDeleted ?? 0,
    outline: e.outline ?? null, custom: e.custom ?? null,
  }
  const node = N.line.create(attrs, runsToFragment(e.runs))
  toNode.set(e, node)
  toElement[e.dual ?? 'none'].set(node, e)
  return node
}

export function lineToElement(n: Node, dual?: Side): ScriptElement {
  const cache = toElement[dual ?? 'none']
  const hit = cache.get(n)
  if (hit) return hit
  const a = lineAttrs(n)
  const e: ScriptElement = { id: a.id, type: a.type, runs: fragmentToRuns(n.content) }
  if (a.align) e.align = a.align
  if (dual) e.dual = dual
  if (a.scene) e.scene = a.scene
  if (a.alts?.length) {
    e.altIndex = Math.min(a.altIndex, a.alts.length - 1)
    e.alts = a.alts.map((alt, i) => (i === e.altIndex ? e.runs : alt))
  }
  if (a.pageBreak) e.pageBreak = true
  if (a.bookmark != null) e.bookmark = a.bookmark
  if (a.revDeleted) e.revDeleted = a.revDeleted
  if (a.outline) e.outline = a.outline
  if (a.custom) e.custom = a.custom
  cache.set(n, e)
  toNode.set(e, n)
  return e
}

const dualCache = new WeakMap<Node, ScriptElement[]>()
export function dualToElements(n: Node): ScriptElement[] {
  let hit = dualCache.get(n)
  if (!hit) {
    hit = []
    for (let c = 0; c < 2; c++) n.child(c).forEach(l => hit!.push(lineToElement(l, c ? 'right' : 'left')))
    dualCache.set(n, hit)
  }
  return hit
}

export function docToElements(doc: Node): ScriptElement[] {
  const out: ScriptElement[] = []
  doc.forEach(n => { if (n.type === N.line) out.push(lineToElement(n)); else out.push(...dualToElements(n)) })
  return out
}

/** Consecutive left then right elements form a block; an unpaired side is not dual dialogue, so it is shown as plain lines. */
export function elementsToNodes(elements: ScriptElement[]): Node[] {
  const out: Node[] = []
  for (let i = 0; i < elements.length;) {
    if (elements[i].dual === 'left') {
      let mid = i
      while (mid < elements.length && elements[mid].dual === 'left') mid++
      let end = mid
      while (end < elements.length && elements[end].dual === 'right') end++
      if (end > mid) {
        out.push(N.dual.create(null, [
          N.dualColumn.create(null, elements.slice(i, mid).map(elementToLine)),
          N.dualColumn.create(null, elements.slice(mid, end).map(elementToLine)),
        ]))
        i = end
        continue
      }
    }
    out.push(elementToLine(elements[i]))
    i++
  }
  return out
}
export const elementsToDoc = (elements: ScriptElement[]): Node =>
  N.doc.create(null, elements.length ? elementsToNodes(elements) : [N.line.create({ id: 'empty', type: 'action' })])

/* ── Positions ─────────────────────────────────────────────────────────── */

export interface Line {
  node: Node
  /** Position before the line. Its text starts at pos + 1. */
  pos: number
  index: number
  dual?: 'left' | 'right'
}
interface DocIndex { lines: Line[]; byId: Map<string, Line> }
const indexCache = new WeakMap<Node, DocIndex>()

export function indexDoc(doc: Node): DocIndex {
  let hit = indexCache.get(doc)
  if (hit) return hit
  const lines: Line[] = []
  const byId = new Map<string, Line>()
  const add = (node: Node, pos: number, dual?: 'left' | 'right') => {
    const l = { node, pos, index: lines.length, dual }
    lines.push(l)
    if (!byId.has(node.attrs.id)) byId.set(node.attrs.id, l)
  }
  doc.forEach((n, off) => {
    if (n.type === N.line) add(n, off)
    else {
      let p = off + 1
      for (let c = 0; c < 2; c++) {
        const col = n.child(c)
        const start = p + 1
        col.forEach((l, o) => add(l, start + o, c ? 'right' : 'left'))
        p += col.nodeSize
      }
    }
  })
  hit = { lines, byId }
  indexCache.set(doc, hit)
  return hit
}

/** Offset in live text (tracked deletions skipped) → offset in the node. */
export function liveToNode(line: Node, live: number): number {
  let left = live, at = 0, result = -1
  line.forEach(n => {
    if (result >= 0) return
    const size = n.nodeSize
    if (!n.marks.some(m => m.type === M.change && m.attrs.kind === 'del')) {
      if (left < size) { result = at + left; return }
      left -= size
    }
    at += size
  })
  return result < 0 ? line.content.size : result
}
export function nodeToLive(line: Node, offset: number): number {
  let at = 0, live = 0
  line.forEach(n => {
    const take = Math.max(0, Math.min(n.nodeSize, offset - at))
    if (!n.marks.some(m => m.type === M.change && m.attrs.kind === 'del')) live += take
    at += n.nodeSize
  })
  return live
}
