/** Find and replace over line text, drawn with decorations. */
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'
import type { MarkType, Node } from 'prosemirror-model'
import type { FindFormat, FindQuery } from '../state/store'
import { M, schema, lineAttrs } from './schema'
import { indexDoc } from './convert'
import { ownStep } from './lines'

export interface Match { from: number; to: number; groups: RegExpExecArray }
export interface FindState { query: FindQuery | null; matches: Match[]; index: number; set: DecorationSet }
export const findKey = new PluginKey<FindState>('gr-find')
const NONE: FindState = { query: null, matches: [], index: -1, set: DecorationSet.empty }
const DRAWN = 3000

export function compile(q: FindQuery): RegExp {
  let src = q.regex ? q.text : q.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (!q.regex) src = src.replace(/['\u2018\u2019]/g, "['\u2018\u2019]").replace(/["\u201c\u201d]/g, '["\u201c\u201d]')
  if (q.wholeWord) src = `(?<![\\p{L}\\p{N}_])(?:${src})(?![\\p{L}\\p{N}_])`
  const flags = q.matchCase ? 'g' : 'gi'
  try { return new RegExp(src, flags + 'u') } catch (e) {
    // Loose escapes such as "\-" are fine without the unicode flag.
    if (q.regex && !q.wholeWord) return new RegExp(src, flags)
    throw e
  }
}

const MARKS: Record<FindFormat, MarkType> = { bold: M.bold, italic: M.italic, underline: M.underline, highlight: M.highlight, revised: M.rev, note: M.note }
/** Stretches of a line that have every one of `formats`, as offsets into its text. */
function formatted(line: Node, formats: FindFormat[]): [number, number][] {
  const out: [number, number][] = []
  line.forEach((n, at) => {
    if (!formats.every(f => MARKS[f].isInSet(n.marks))) return
    const last = out[out.length - 1]
    if (last?.[1] === at) last[1] = at + n.nodeSize; else out.push([at, at + n.nodeSize])
  })
  return out
}

export const isEmptyQuery = (q: FindQuery) => !q.text && !q.formats?.length
export function findMatches(doc: Node, q: FindQuery): Match[] {
  if (isEmptyQuery(q)) return []
  const re = q.text ? compile(q) : null
  const out: Match[] = []
  for (const l of indexDoc(doc).lines) {
    if (q.types && !q.types.includes(lineAttrs(l.node).type)) continue
    const text = l.node.textContent
    const spans = q.formats?.length ? formatted(l.node, q.formats) : null
    if (!re) {
      for (const [a, b] of spans!) if (text.slice(a, b).trim()) out.push({ from: l.pos + 1 + a, to: l.pos + 1 + b, groups: Object.assign([text.slice(a, b)], { index: a, input: text }) as unknown as RegExpExecArray })
      continue
    }
    re.lastIndex = 0
    for (let m; (m = re.exec(text));) {
      if (!m[0]) { re.lastIndex++; continue }
      const from = m.index, to = from + m[0].length
      if (spans && !spans.some(([a, b]) => a <= from && b >= to)) continue
      out.push({ from: l.pos + 1 + m.index, to: l.pos + 1 + m.index + m[0].length, groups: m })
    }
  }
  return out
}

function draw(doc: Node, matches: Match[], index: number): DecorationSet {
  const at = Math.max(0, index - DRAWN / 2)
  return DecorationSet.create(doc, matches.slice(at, at + DRAWN).map((m, i) => Decoration.inline(m.from, m.to, { class: i + at === index ? 'gr-hit gr-hit-now' : 'gr-hit' })))
}
export const findPlugin = () => new Plugin<FindState>({
  key: findKey,
  state: {
    init: () => NONE,
    apply(tr, s) {
      const next = tr.getMeta(findKey) as FindState | undefined
      if (next) return next
      if (!s.query || !tr.docChanged) return s
      return { ...s, set: s.set.map(tr.mapping, tr.doc) }
    },
  },
  props: { decorations: s => findKey.getState(s)!.set },
})

export const clearFindTr = (state: EditorState) => state.tr.setMeta(findKey, NONE)
export function findTr(state: EditorState, query: FindQuery, index?: number): Transaction {
  const matches = findMatches(state.doc, query)
  if (index === undefined) {
    const { from } = state.selection
    index = matches.findIndex(m => m.from >= from)
    if (index < 0) index = matches.length ? 0 : -1
  }
  return state.tr.setMeta(findKey, { query, matches, index, set: draw(state.doc, matches, index) })
}
/** Select the current match. */
export function revealMatch(state: EditorState): Transaction | null {
  const f = findKey.getState(state)!
  const m = f.matches[f.index]
  return m && m.to <= state.doc.content.size ? state.tr.setSelection(TextSelection.create(state.doc, m.from, m.to)).scrollIntoView() : null
}

const expand = (text: string, m: RegExpExecArray, regex: boolean) => !regex ? text : text
  .replace(/\\n/g, '\n').replace(/\$(\$|&|\d{1,2})/g, (_a, k) => (k === '$' ? '$' : k === '&' ? m[0] : m[+k] ?? ''))

/** Replacement keeps the formatting the match had where it began. */
export function replaceTr(state: EditorState, query: FindQuery, matches: Match[], text: string): Transaction {
  const tr = state.tr
  for (const m of [...matches].reverse()) {
    const value = expand(text, m.groups, query.regex)
    const marks = state.doc.resolve(m.from + 1).marks()
    if (value) tr.replaceWith(m.from, m.to, schema.text(value, marks)); else tr.delete(m.from, m.to)
  }
  return ownStep(tr)
}
