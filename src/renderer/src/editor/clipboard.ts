/** Copying and pasting script content. Inside the app nothing is lost; outside it, text arrives laid out like a page. */
import { Fragment, Slice, type Node } from 'prosemirror-model'
import type { EditorState, Transaction } from 'prosemirror-state'
import { liveTextOf, uid, type ElementType, type Run, type ScriptDocument, type ScriptElement } from '@core/model'
import { columnsFor, wrapRuns } from '@core/layout'
import { detectType } from '@core/smart'
import { M, N, lineAttrs, schema } from './schema'
import { elementsToNodes, indexDoc, lineToElement, runsToFragment } from './convert'
import { CAPS_STORED, caret, dualAround, isEmptyLine, lineAt, type EditorEnv } from './lines'

export const MIME = 'application/x-goldenrod+json'

/** Text the way it prints: indents, wrapping, blank lines, capitals. A piece of one line is just its text. */
export function plainText(doc: ScriptDocument, slice: Slice): string {
  const els: ScriptElement[] = []
  slice.content.descendants(n => { if (n.type === N.line) { els.push(lineToElement(n)); return false } return true })
  if (!els.length) return slice.content.textBetween(0, slice.content.size, '\n')
  const style = (e: ScriptElement) => doc.styles[e.type]
  if (els.length === 1) return style(els[0]).caps ? liveTextOf(els[0]).toUpperCase() : liveTextOf(els[0])
  const base = Math.min(...els.map(e => style(e).left))
  const out: string[] = []
  els.forEach((e, i) => {
    const s = style(e), cols = columnsFor(s)
    if (i) for (let k = 0; k < Math.round(s.spaceBefore); k++) out.push('')
    for (const l of wrapRuns(e.runs, cols, s.caps)) {
      const text = l.runs.map(r => r.text).join('').trimEnd()
      const align = e.align ?? s.align
      const pad = Math.round((s.left - base) * 10) + (align === 'right' ? cols - text.length : align === 'center' ? Math.floor((cols - text.length) / 2) : 0)
      out.push(text ? ' '.repeat(Math.max(0, pad)) + text : '')
    }
  })
  return out.join('\n')
}

/** Ids already in the script are replaced; ids that were just cut keep their identity, so links to scenes survive a move. */
export function freshIds(slice: Slice, doc: Node): Slice {
  const taken = new Set(indexDoc(doc).byId.keys())
  const walk = (f: Fragment): Fragment => {
    const out: Node[] = []
    f.forEach(n => {
      if (n.type !== N.line) { out.push(n.isText ? n : n.copy(walk(n.content))); return }
      const id = lineAttrs(n).id
      const ok = !!id && !taken.has(id)
      const next = ok ? id : uid('e')
      taken.add(next)
      out.push(ok ? n : N.line.create({ ...n.attrs, id: next }, n.content))
    })
    return Fragment.fromArray(out)
  }
  return new Slice(walk(slice.content), slice.openStart, slice.openEnd)
}

export const readSlice = (json: string): Slice | null => {
  try { const s = Slice.fromJSON(schema, JSON.parse(json)); s.content.forEach(n => n.check()); return s } catch { return null }
}

/** Put whole lines in at the selection. */
export function insertLines(state: EditorState, lines: Node[]): Transaction {
  const tr = state.tr
  if (!state.selection.empty) tr.deleteSelection()
  const l = lineAt(tr.selection.$from)
  if (!l) return tr
  const inDual = dualAround(tr.selection.$from) >= 0
  const flat: Node[] = []
  for (const n of lines) if (inDual && n.type === N.dual) n.forEach(c => c.forEach(x => { flat.push(x) })); else flat.push(n)
  let pos: number
  if (isEmptyLine(l.node)) { tr.replaceWith(l.pos, l.pos + l.node.nodeSize, flat); pos = l.pos }
  else if (l.offset === 0) { tr.insert(l.pos, flat); pos = l.pos }
  else if (l.offset >= l.node.content.size) { pos = l.pos + l.node.nodeSize; tr.insert(pos, flat) }
  else { tr.split(l.start + l.offset); pos = l.start + l.offset + 1; tr.insert(pos, flat) }
  const end = flat.reduce((n, x) => n + x.nodeSize, pos)
  const last = tr.doc.resolve(end - 1)
  caret(tr, last.parent.type === N.line ? end - 1 : end - 3)
  return tr.scrollIntoView()
}

/** Paste a slice of our own: a single line merges into the text, anything bigger lands as whole lines. */
export function pasteSlice(state: EditorState, raw: Slice): Transaction {
  const slice = freshIds(raw, state.doc)
  const lines: Node[] = []
  slice.content.forEach(n => { lines.push(n) })
  const here = lineAt(state.selection.$from)
  if (lines.length === 1 && lines[0].type === N.line && slice.openStart > 0 && here && !(isEmptyLine(here.node) && here.type === 'action' && lineAttrs(lines[0]).type !== 'action')) {
    return state.tr.replaceSelection(new Slice(lines[0].content, 0, 0)).scrollIntoView()
  }
  if (lines.some(n => n.type === N.dualColumn)) return insertLines(state, lines.flatMap(c => { const o: Node[] = []; if (c.type === N.dualColumn) c.forEach(x => { o.push(x) }); else o.push(c); return o }))
  return insertLines(state, lines)
}

/* ── Text from elsewhere ───────────────────────────────────────────────── */

const isCue = (t: string) => t.length <= 45 && /\p{Lu}/u.test(t) && t.replace(/\([^)]*\)/g, '') === t.replace(/\([^)]*\)/g, '').toUpperCase() && !/[.!?:]$/.test(t.replace(/\([^)]*\)\s*$/, ''))

/** Give each pasted line an element type from its shape and its neighbours. */
export function classify(lines: { runs: Run[]; blankBefore: boolean }[], start: ElementType = 'action'): ScriptElement[] {
  const out: ScriptElement[] = []
  let speaking = false
  lines.forEach((l, i) => {
    const text = l.runs.map(r => r.text).join('')
    const t = text.trim()
    let type: ElementType = detectType(t + ' ') ?? 'action'
    if (type === 'action') {
      const next = lines[i + 1]
      if (speaking && !l.blankBefore) type = /^\(.*\)$/.test(t) ? 'parenthetical' : 'dialogue'
      else if (isCue(t) && next && !next.blankBefore) type = 'character'
      else if (i === 0 && !lines.some((x, k) => k && x.blankBefore)) type = start
    }
    speaking = type === 'character' || type === 'dialogue' || type === 'parenthetical'
    const last = out[out.length - 1]
    if (last && !l.blankBefore && type === 'dialogue' && last.type === 'dialogue') { last.runs = [...last.runs, { text: ' ' }, ...l.runs]; return }
    out.push({ id: uid('e'), type, runs: l.runs, ...(type === 'scene' ? { scene: {} } : {}) })
  })
  return out
}

/** Marks with no width that web pages leave in copied text. The joiners emoji and some scripts need are kept. */
const INVISIBLE = /[\u200b\u2060\ufeff]/g

/** Mail programs and page layouts end every line early. Undo that, but only where each break falls exactly where a wrap would. */
function unwrap(groups: string[][]): string[] {
  const width = Math.max(0, ...groups.flat().map(l => l.length))
  const wrapped = (g: string[]) => width >= 25 && width <= 90 && g.every((l, i) => i === g.length - 1 || l.length + 1 + g[i + 1].split(' ')[0].length > width)
  return groups.map(g => g.join(wrapped(g) ? ' ' : '\n'))
}

/** Plain text → elements. Screenplay-shaped text goes through the importers; prose becomes paragraphs. */
export async function textToElements(text: string, type: ElementType): Promise<ScriptElement[]> {
  const rows = text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(INVISIBLE, '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').split('\n')
  const shaped = rows.some(r => detectType(r.trim() + ' ')) || rows.some((r, i) => isCue(r.trim()) && !!rows[i + 1]?.trim())
  if (shaped) {
    try {
      const { parseFountain } = await import('@core/formats/fountain')
      const els = parseFountain(rows.map(r => r.trim()).join('\n')).elements.filter(e => e.runs.length)
      const filled = rows.filter(r => r.trim()), indent = (r: string) => r.length - r.trimStart().length
      const margin = Math.min(...filled.map(indent)), cues = (list: ScriptElement[]) => list.filter(e => e.type === 'character').length
      if (filled.some(r => indent(r) - margin >= 8)) {
        // Laid out like a page: the columns say what each line is and where it was wrapped. A lone speech has no margin to measure from.
        const { parseText } = await import('@core/formats/text')
        const doc = parseText(rows.join('\n'))
        const page = doc.elements.filter(e => e.runs.length)
        if (page.length && !doc.titlePage.visible && cues(page) >= cues(els)) return page.map(e => ({ ...e, id: uid('e') }))
      }
      for (const t of new Set(els.map(e => e.type))) {
        // Styled lines arrive in several runs; those keep their breaks.
        const plain = els.filter(e => e.type === t && e.runs.length === 1)
        unwrap(plain.map(e => e.runs[0].text.split('\n'))).forEach((s, i) => { plain[i].runs = [{ ...plain[i].runs[0], text: s }] })
      }
      if (els.length) return els.map(e => ({ ...e, id: uid('e') }))
    } catch { /* fall back to our own reading below */ }
  }
  const blocks: string[][] = []
  let blank = true
  for (const r of rows) {
    if (!r.trim()) { blank = true; continue }
    if (blank) blocks.push([]); blank = false
    blocks[blocks.length - 1].push(r.trim())
  }
  return classify(unwrap(blocks).flatMap((b, i) => b.split('\n').map((t, k) => ({ runs: [{ text: t }], blankBefore: i > 0 && !k }))), type)
}

const BLOCK = /^(P|DIV|H[1-6]|LI|BLOCKQUOTE|PRE|TR|TD|TH|SECTION|ARTICLE|UL|OL|TABLE|TBODY|HEADER|FOOTER|MAIN)$/
const DROP = /^(SCRIPT|STYLE|HEAD|TITLE|META|LINK|NOSCRIPT|TEMPLATE|IFRAME|OBJECT|SVG|IMG|VIDEO|AUDIO|BUTTON|INPUT|SELECT|TEXTAREA)$/
/** Web page or word processor HTML → lines keeping only bold, italic, underline and strike. The markup never reaches the page. */
export function htmlToLines(html: string): { runs: Run[]; blankBefore: boolean }[] {
  const dom = new DOMParser().parseFromString(html, 'text/html')
  const out: { runs: Run[]; blankBefore: boolean }[] = []
  let runs: Run[] = []
  const flush = () => {
    const text = runs.map(r => r.text).join('')
    if (text.trim()) {
      runs[0].text = runs[0].text.trimStart()
      runs[runs.length - 1].text = runs[runs.length - 1].text.trimEnd()
      out.push({ runs: runs.filter(r => r.text), blankBefore: out.length > 0 })
    }
    runs = []
  }
  const walk = (n: globalThis.Node, look: Omit<Run, 'text'>) => {
    if (n.nodeType === 3) {
      const text = n.textContent!.replace(/\s+/g, ' ')
      const end = runs[runs.length - 1]?.text ?? ' '
      const t = end.endsWith(' ') || end.endsWith('\n') ? text.trimStart() : text
      if (t) runs.push({ text: t, ...look })
      return
    }
    if (n.nodeType !== 1 || DROP.test(n.nodeName.toUpperCase())) return
    const el = n as HTMLElement, name = el.nodeName
    if (name === 'BR') { flush(); return }
    const css = el.style, next = { ...look }
    if (/^(B|STRONG)$/.test(name) && css.fontWeight !== 'normal' || css.fontWeight === 'bold' || +css.fontWeight >= 600) next.b = true
    if (/^(I|EM)$/.test(name) || css.fontStyle === 'italic') next.i = true
    if (name === 'U' || /underline/.test(css.textDecoration)) next.u = true
    if (/^(S|STRIKE|DEL)$/.test(name) || /line-through/.test(css.textDecoration)) next.s = true
    const block = BLOCK.test(name)
    if (block) flush()
    el.childNodes.forEach(c => walk(c, next))
    if (block) flush()
  }
  walk(dom.body, {})
  flush()
  return out
}

/** Insert elements parsed from outside text; one unremarkable line just joins the current one. */
export function pasteElements(env: EditorEnv, state: EditorState, els: ScriptElement[]): Transaction {
  const l = lineAt(state.selection.$from)
  if (els.length === 1 && l && !(isEmptyLine(l.node) && els[0].type !== 'action' && l.type === 'action')) {
    let runs = els[0].runs
    if (CAPS_STORED.includes(l.type) && env.doc().styles[l.type].caps) runs = runs.map(r => ({ ...r, text: r.text.toUpperCase() }))
    return state.tr.replaceSelection(new Slice(runsToFragment(runs), 0, 0)).scrollIntoView()
  }
  return insertLines(state, elementsToNodes(els))
}
/** Notes, tags and revision colors belong to one script. Text from another window leaves behind the ones this script does not have. */
export function adopt(slice: Slice, doc: ScriptDocument): Slice {
  const has = { note: new Set<unknown>(doc.notes.map(n => n.id)), tag: new Set<unknown>(doc.tags.map(t => t.id)), rev: new Set<unknown>(doc.revisions.sets.map(s => s.id)) }
  const walk = (f: Fragment): Fragment => {
    const out: Node[] = []
    f.forEach(n => {
      if (n.isText) out.push(n.mark(n.marks.filter(m => !(m.type.name in has) || has[m.type.name as keyof typeof has].has(m.attrs.id))))
      else {
        const next = n.type === N.line && n.attrs.revDeleted && !has.rev.has(n.attrs.revDeleted) ? { ...n.attrs, revDeleted: 0 } : n.attrs
        out.push(n.type.create(next, walk(n.content), n.marks))
      }
    })
    return Fragment.fromArray(out)
  }
  return new Slice(walk(slice.content), slice.openStart, slice.openEnd)
}
/** Tracked text pastes as clean new text: deletions stay behind and insertions lose their attribution. */
export function cleanMarks(slice: Slice): Slice {
  const walk = (f: Fragment): Fragment => {
    const out: Node[] = []
    f.forEach(n => {
      if (n.isText) { if (!n.marks.some(m => m.type === M.change && m.attrs.kind === 'del')) out.push(n.mark(n.marks.filter(m => m.type !== M.change))) }
      else out.push(n.copy(walk(n.content)))
    })
    return Fragment.fromArray(out)
  }
  return new Slice(walk(slice.content), slice.openStart, slice.openEnd)
}
