/**
 * Decorations derived from the layout: page breaks, automatic (CONT'D), margin
 * chips, dialogue colors. They are rebuilt after layout and merely mapped
 * while typing.
 */
import { Plugin, PluginKey, type EditorState } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'
import { styleOf, type ScriptDocument } from '@core/model'
import { hyphenRuns, type Layout } from '@core/layout'
import type { Node } from 'prosemirror-model'
import { characterName } from '@core/smart'
import { quietWords, type Skips } from '@core/spelling'
import { N, M, lineAttrs } from './schema'
import { indexDoc, liveToNode, type Line } from './convert'
import { bottomRow } from './outline'
import type { Metrics } from './metrics'

export interface ChipActions {
  alt(id: string, delta: number): void
  deleteAlt(id: string): void
  note(id: string): void
  bookmark(id: string): void
}

export const layoutKey = new PluginKey<DecorationSet>('gr-layout')
export const layoutPlugin = () => new Plugin<DecorationSet>({
  key: layoutKey,
  state: {
    init: () => DecorationSet.empty,
    apply: (tr, set) => tr.getMeta(layoutKey) ?? (tr.docChanged ? set.map(tr.mapping, tr.doc) : set),
  },
  props: { decorations: s => layoutKey.getState(s) },
})

const button = (cls: string, label: string, text: string, run: () => void) => {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = cls
  b.tabIndex = -1
  b.title = label
  b.setAttribute('aria-label', label)
  b.textContent = text
  b.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation() })
  b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); run() })
  return b
}

function gutter(line: Line, notes: string[], doc: ScriptDocument, act: ChipActions): Decoration {
  const a = lineAttrs(line.node)
  const alts = a.alts?.length ?? 0
  const space = styleOf(doc, a).spaceBefore
  const noteInfo = notes.map(id => doc.notes.find(n => n.id === id)?.title || 'Note')
  const key = ['g', a.id, a.type, alts && `${a.altIndex}/${alts}`, a.bookmark ?? '', notes.join(), noteInfo.join(), space].join('|')
  return Decoration.widget(line.pos, () => {
    const box = document.createElement('div')
    box.className = 'gr-gutter'
    box.style.setProperty('--space', String(space))
    if (alts) {
      const chip = document.createElement('div')
      chip.className = 'gr-alt'
      chip.setAttribute('role', 'group')
      chip.setAttribute('aria-label', `Alternate ${a.altIndex + 1} of ${alts}`)
      const label = document.createElement('span')
      label.textContent = `${a.altIndex + 1}/${alts}`
      chip.append(button('gr-alt-b', 'Previous alternate', '‹', () => act.alt(a.id, -1)), label,
        button('gr-alt-b', 'Next alternate', '›', () => act.alt(a.id, 1)), button('gr-alt-b gr-alt-x', 'Delete this alternate', '×', () => act.deleteAlt(a.id)))
      box.append(chip)
    }
    const marks = document.createElement('div')
    marks.className = 'gr-marks'
    if (a.bookmark != null) marks.append(button('gr-bm', `Bookmark: ${a.bookmark}`, '', () => act.bookmark(a.id)))
    notes.slice(0, 2).forEach((id, i) => { const b = button('gr-nm', noteInfo[i], '', () => act.note(id)); b.dataset.note = id; marks.append(b) })
    if (marks.childElementCount) box.append(marks)
    return box
  }, { key, side: -1, ignoreSelection: true, stopEvent: () => true })
}

/**
 * Runs of hyphens never break in the layout, so they must not break on screen.
 * `split` runs are crossed by a formatting boundary, where nowrap alone still
 * allows a break; a word joiner after each piece but the last closes that gap.
 */
interface Hyphens { from: number; to: number; split: boolean }
const NO_RUNS: Hyphens[] = []
const hyphenCache = new WeakMap<Node, Hyphens[]>()
function hyphensIn(line: Node): Hyphens[] {
  let hit = hyphenCache.get(line)
  if (hit) return hit
  const text = line.textContent
  hit = NO_RUNS
  if (text.includes('--')) {
    const seams = new Set<number>()
    line.forEach((_n, off) => { seams.add(off) })
    hit = hyphenRuns(text).map(r => {
      let split = false
      for (let i = r.from + 1; i < r.to; i++) if (seams.has(i)) split = true
      return { ...r, split }
    })
  }
  hyphenCache.set(line, hit)
  return hit
}

/** East Asian full-width text is laid out at two columns; fallback fonts draw it narrower. */
const WIDE = /[\u1100-\u115f\u2e80-\u303e\u3041-\u4dbf\u4e00-\u9fff\ua000-\ua4cf\ua960-\ua97f\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]+/g
const wideCache = new WeakMap<Node, [number, number][]>()
function wideIn(line: Node): [number, number][] {
  let hit = wideCache.get(line)
  if (!hit) wideCache.set(line, hit = [...line.textContent.matchAll(WIDE)].map(m => [m.index, m.index + m[0].length]))
  return hit
}

const quietCache = new WeakMap<Node, { quiet: Skips; hits: { from: number; to: number }[] }>()
function quietIn(line: Node, quiet: Skips): { from: number; to: number }[] {
  let hit = quietCache.get(line)
  if (hit?.quiet !== quiet) quietCache.set(line, hit = { quiet, hits: quietWords(line.textContent, quiet) })
  return hit.hits
}

/** Height of the gap drawn between the text of two pages. */
function breakHeight(layout: Layout, m: Metrics, page: number, id: string, space: number, side?: 'left' | 'right'): number {
  const first = layout.pages[page].lines.find(l => l.kind === 'text' && l.elementId === id)
  if (!first) return 0
  return Math.max(0, m.height + m.gap + (first.row - bottomRow(layout.pages[page - 1].lines, side) - space) * m.line)
}

export interface DecorationInput { doc: ScriptDocument; layout: Layout; metrics: Metrics; pages: boolean; adjust: number[]; act: ChipActions; /** Words that carry no spelling underline; null when nothing is underlined. */ quiet: Skips | null; outline: { hidden: boolean; lead: string | null } }

export function buildDecorations(state: EditorState, x: DecorationInput): DecorationSet {
  const { doc, layout, metrics } = x
  const { lines, byId } = indexDoc(state.doc)
  const out: Decoration[] = []

  if (x.pages) for (const b of layout.breaks) {
    const put = (id: string, offset: number) => {
      const l = byId.get(id)
      if (!l) return
      let pos = l.pos, block = true, space = styleOf(doc, lineAttrs(l.node)).spaceBefore, side = l.dual
      if (offset > 0) { block = false; space = 0; pos = l.pos + 1 + liveToNode(l.node, offset) }
      else if (l.dual) {
        const $p = state.doc.resolve(l.pos)
        const whole = l.dual === 'left' && $p.index() === 0
        if (whole) { pos = $p.before($p.depth - 1); side = undefined; space = doc.styles.character.spaceBefore } else if ($p.index() === 0) space = 0
      }
      const h = Math.max(0, breakHeight(layout, metrics, b.pageIndex, id, space, side) + (x.adjust[b.pageIndex] ?? 0))
      const style = `height:${h.toFixed(4)}px`
      out.push(Decoration.widget(pos, () => {
        const d = document.createElement(block ? 'div' : 'span')
        d.className = 'gr-pb'
        d.dataset.page = String(b.pageIndex)
        d.setAttribute('style', style)
        d.setAttribute('aria-hidden', 'true')
        return d
      }, { key: `pb${b.pageIndex}|${style}|${block}`, side: -2, marks: [], ignoreSelection: true }))
    }
    put(b.elementId, b.offset)
    if (b.dualRight) put(b.dualRight.elementId, b.dualRight.offset)
  }

  const lead = x.outline.hidden && x.outline.lead ? byId.get(x.outline.lead) : undefined
  if (lead) {
    // With the outline text above it hidden, this is the top of the script.
    const $p = state.doc.resolve(lead.pos), pos = lead.dual ? $p.before(1) : lead.pos
    out.push(Decoration.node(pos, pos + state.doc.nodeAt(pos)!.nodeSize, { class: 'gr-top' }))
  }

  const colors = new Map<string, string>()
  for (const c of doc.characters) if (c.highlight && c.color && /^#[0-9a-f]{3,8}$/i.test(c.color)) colors.set(c.name.toUpperCase(), c.color)
  let voice: string | undefined
  for (const l of lines) {
    const a = lineAttrs(l.node)
    if (x.outline.hidden && a.type === 'outline') continue
    const attrs: Record<string, string> = {}
    if (layout.autoContd.has(a.id) && l.node.content.size) attrs['data-contd'] = ' ' + doc.mores.contdText
    if (colors.size) {
      if (a.type === 'character') voice = colors.get(characterName(l.node.textContent))
      else if (a.type !== 'dialogue' && a.type !== 'parenthetical' && a.type !== 'lyrics' && a.type !== 'outline') voice = undefined
      if (voice && a.type !== 'outline' && l.node.content.size) out.push(Decoration.inline(l.pos + 1, l.pos + 1 + l.node.content.size, { class: 'gr-voice', style: `--voice:${voice}` }, { inclusiveEnd: true }))
    }
    for (const r of hyphensIn(l.node)) {
      out.push(Decoration.inline(l.pos + 1 + r.from, l.pos + 1 + r.to, { class: 'gr-nb' }))
      if (r.split) out.push(Decoration.inline(l.pos + 1 + r.from, l.pos + r.to, { class: 'gr-wj' }))
    }
    for (const [a, b] of wideIn(l.node)) out.push(Decoration.inline(l.pos + 1 + a, l.pos + 1 + b, { class: 'gr-wide' }))
    if (x.quiet && a.type !== 'character') {
      for (const w of quietIn(l.node, x.quiet)) out.push(Decoration.inline(l.pos + 1 + w.from, l.pos + 1 + w.to, { spellcheck: 'false' }))
    }
    // Marks on whole lines are searched one by one for each line drawn, so keep them few.
    if (attrs['data-contd']) out.push(Decoration.node(l.pos, l.pos + l.node.nodeSize, attrs))
    if (a.scene?.omitted) {
      out.push(Decoration.node(l.pos, l.pos + l.node.nodeSize, { contenteditable: 'false' }), Decoration.widget(l.pos + 1, () => {
        const s = document.createElement('span')
        s.className = 'gr-omit'
        s.textContent = 'OMITTED'
        return s
      }, { key: 'omit', side: -1, marks: [] }))
      if (l.node.content.size) out.push(Decoration.inline(l.pos + 1, l.pos + 1 + l.node.content.size, { class: 'gr-gone' }))
    }
    let notes: string[] | null = null
    l.node.forEach(n => { for (const m of n.marks) if (m.type === M.note && !(notes ??= []).includes(m.attrs.id)) notes.push(m.attrs.id) })
    if (notes || a.alts?.length || a.bookmark != null) out.push(gutter(l, notes ?? [], doc, x.act))
  }
  return DecorationSet.create(state.doc, out)
}

/** Dims all but the paragraph being written. */
export const focusPlugin = (on: () => boolean) => new Plugin({
  props: {
    decorations(s) {
      if (!on()) return null
      const { $head } = s.selection
      return $head.parent.type === N.line ? DecorationSet.create(s.doc, [Decoration.node($head.before(), $head.after(), { class: 'gr-now' })]) : null
    },
  },
})
