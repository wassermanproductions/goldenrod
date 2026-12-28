/** The paper behind the text: sheets, running heads, (MORE)/(CONT'D), revision marks. Plain DOM, one node per page. */
import type { ScriptDocument } from '@core/model'
import type { LaidPage, Layout } from '@core/layout'
import { revisionLabel, shortDate } from '@core/revisions'
import type { Inset } from './outline'
import { PX, COL, type Metrics } from './metrics'

const h = (cls: string, text = '', style = '') => {
  const d = document.createElement('div')
  d.className = cls
  if (text) d.textContent = text
  if (style) d.setAttribute('style', style)
  return d
}

export function headTokens(doc: ScriptDocument, page: LaidPage, scene: string): Record<string, string> {
  return {
    page: page.label, title: doc.titlePage.title || doc.title, revision: revisionLabel(doc, page.rev),
    date: doc.titlePage.date || shortDate(new Date().toISOString()), scene, draft: doc.titlePage.draft,
  }
}
/** Clear of the scene number in the right margin, where the printed page has it too. */
const starAt = (doc: ScriptDocument) => Math.min(doc.page.width - 0.35, doc.styles.action.right + 0.65) * PX
const fill = (t: string, tokens: Record<string, string>) => t.replace(/\{(\w+)\}/g, (all, k: string) => tokens[k.toLowerCase()] ?? all).trim()

interface PageModel { sig: string; build(): HTMLElement[] }

function pageModel(doc: ScriptDocument, layout: Layout, page: LaidPage, m: Metrics, scene: string, insets: Inset[]): PageModel {
  const lines: { cls: string; text: string; style: string }[] = []
  const heads = (band: ScriptDocument['header'], cls: string, y: string) => {
    if (!band.visible || (page.index === 0 && !band.onFirstPage)) return
    const tokens = headTokens(doc, page, scene)
    const right = (doc.page.width - doc.styles.action.right) * PX
    const left = doc.styles.action.left * PX
    if (band.left) lines.push({ cls, text: fill(band.left, tokens), style: `${y};left:${left}px` })
    if (band.center) lines.push({ cls, text: fill(band.center, tokens), style: `${y};left:${left}px;right:${right}px;text-align:center` })
    if (band.right) lines.push({ cls, text: fill(band.right, tokens), style: `${y};right:${right}px` })
  }
  heads(doc.header, 'gr-head', `top:${doc.page.header * PX - m.line * 0.75}px`)
  heads(doc.footer, 'gr-foot', `bottom:${doc.page.footer * PX - m.line * 0.25}px`)
  const y = (row: number) => m.top + insets.reduce((n, i) => (i.at <= row ? n + i.rows : n), row) * m.line
  const marks = new Map<number, Set<number>>()
  for (const l of page.lines) {
    if (l.kind !== 'text' && l.kind !== 'blank') lines.push({ cls: 'gr-cont', text: l.runs.map(r => r.text).join(''), style: `top:${y(l.row)}px;left:${l.col * COL}px` })
    if (l.rev && doc.revisions.showMarks) { if (!marks.has(l.rev)) marks.set(l.rev, new Set()); marks.get(l.rev)!.add(l.row) }
  }
  for (const [rev, rows] of marks) {
    const set = doc.revisions.sets.find(s => s.id === rev)
    for (const row of rows) lines.push({ cls: 'gr-star', text: set?.mark || '*', style: `top:${y(row)}px;left:${starAt(doc)}px${set ? `;--rev:${set.color}` : ''}` })
  }
  const paper = page.rev && doc.revisions.showPageColor ? doc.revisions.sets.find(s => s.id === page.rev)?.page ?? '' : ''
  const mark = doc.watermark.enabled && doc.watermark.text ? doc.watermark : null
  return {
    sig: JSON.stringify([lines, paper, mark, m, layout.linesPerPage]),
    build() {
      const out = lines.map(l => h(l.cls, l.text, l.style))
      if (mark) out.unshift(h('gr-water', mark.text, `opacity:${mark.opacity};font-size:${Math.min(120, 900 / Math.max(6, mark.text.length))}px`))
      if (paper) { const tint = h('gr-tint'); tint.style.setProperty('--tint', paper); out.unshift(tint) }
      return out
    },
  }
}

export class Sheets {
  readonly dom = h('gr-sheets')
  private nodes: { el: HTMLElement; sig: string; top: number; height: number }[] = []
  total = 0

  constructor() { this.dom.setAttribute('aria-hidden', 'true') }

  /** Page view: `tops[i]` is where each sheet starts. */
  pages(doc: ScriptDocument, layout: Layout, m: Metrics, adjust: number[], insets: Inset[][] = []) {
    this.trim(layout.pages.length, 'gr-sheet')
    let top = 0, scene = ''
    layout.pages.forEach((p, i) => {
      const room = insets[i] ?? []
      const extra = Math.max(0, adjust[i + 1] ?? 0) + room.reduce((n, x) => n + x.rows, 0) * m.line
      const height = m.height + extra
      const first = p.lines.find(l => l.kind === 'text')
      if (first?.elementType === 'scene') scene = first.sceneNumber ?? ''
      const model = pageModel(doc, layout, p, m, scene, room)
      const n = this.nodes[i]
      if (n.sig !== model.sig) { n.el.replaceChildren(...model.build()); n.sig = model.sig; n.el.dataset.label = p.label }
      if (n.top !== top || n.height !== height) { n.el.style.top = top + 'px'; n.el.style.height = height + 'px'; n.top = top; n.height = height }
      for (const l of p.lines) if (l.kind === 'text' && l.elementType === 'scene' && l.sceneNumber) scene = l.sceneNumber
      top += height + m.gap
    })
    this.total = top - m.gap
  }

  /** Draft view: hairlines where pages turn, revision marks beside the text. */
  draft(doc: ScriptDocument, layout: Layout, m: Metrics, topOf: (id: string) => number | null) {
    const parts: HTMLElement[] = []
    const seen = new Map<string, number>()
    let sig = 'draft'
    layout.pages.forEach((p, i) => {
      let started = i === 0
      for (const l of p.lines) {
        if (l.kind !== 'text' || !l.elementId) continue
        const n = seen.get(l.elementId) ?? 0
        seen.set(l.elementId, n + 1)
        const rev = l.rev && doc.revisions.showMarks ? l.rev : 0
        if (started && !rev) continue
        const base = topOf(l.elementId)
        if (base === null) continue
        const y = base + n * m.line * (l.type?.lineSpacing || 1)
        if (!started) { const e = h('gr-turn', p.label, `top:${y.toFixed(2)}px`); parts.push(e); sig += `|${p.label}:${y.toFixed(1)}`; started = true }
        if (rev) {
          const set = doc.revisions.sets.find(s => s.id === rev)
          parts.push(h('gr-star', set?.mark || '*', `top:${y.toFixed(2)}px;left:${starAt(doc)}px${set ? `;--rev:${set.color}` : ''}`))
          sig += `*${rev}:${y.toFixed(1)}`
        }
      }
    })
    this.trim(1, 'gr-draftmarks')
    const n = this.nodes[0]
    if (n.sig !== sig) { n.el.replaceChildren(...parts); n.sig = sig }
    n.el.removeAttribute('style')
    n.top = n.height = -1
    this.total = 0
  }

  private trim(count: number, cls: string) {
    if (this.nodes[0] && this.nodes[0].el.className !== cls) { this.nodes = []; this.dom.replaceChildren() }
    while (this.nodes.length > count) this.nodes.pop()!.el.remove()
    while (this.nodes.length < count) { const el = h(cls); this.dom.append(el); this.nodes.push({ el, sig: '', top: -1, height: -1 }) }
  }
  /** Scene heads and labels for tests and assistive summaries. */
  tops(): number[] { return this.nodes.map(n => n.top) }
}
