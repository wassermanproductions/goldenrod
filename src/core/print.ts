/** Paged HTML for PDF export and printing. Every page is laid out by `layout.ts`; the browser never reflows it. */
import { titleOf, printing, liveTextOf, type HeaderFooter, type Run, type ScriptDocument, type ScriptNote } from './model'
import { layoutScript, type LaidLine, type LaidPage, type Layout } from './layout'
import { revisionLabel, shortDate, today } from './revisions'

/** Base64 font files. */
export interface PrintFonts { regular: string; bold: string; italic: string; boldItalic: string }
export interface PrintOptions {
  fonts?: Partial<PrintFonts>
  /** Defaults come from the document wherever an option is left out. */
  titlePage?: boolean
  sceneNumbers?: boolean
  revisionMarks?: boolean
  pageColors?: boolean
  /** Script notes as numbered endnotes. Resolved notes are left out. */
  notes?: boolean
  watermark?: string | { text: string; opacity: number } | null
  /** From / to are printed page numbers; 12 to 13 includes 12A. */
  pages?: 'all' | 'revised' | { from: number; to: number }
  /** Print only these scenes, by heading id. */
  sceneIds?: string[]
  theme?: 'white' | 'dark' | 'midnight'
  characterHighlights?: boolean
  /** Tint scene headings with their scene color. */
  structureColors?: boolean
  /** Wrap scene headings in <h2> so the PDF gets an outline. */
  headings?: boolean
  /** Reuse a layout already computed for this document. */
  layout?: Layout
}

export const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
// eslint-disable-next-line no-control-regex
export const clean = (s: string) => escapeHtml(s.replace(/\t/g, ' ').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ''))
export const color = (c: string | undefined): string | null => c && /^(#[0-9a-f]{3,8}|[a-z]{3,20})$/i.test(c) ? c : null
export const n = (x: number) => String(Math.round(x * 10000) / 10000)

const THEMES = {
  white: { paper: '#ffffff', ink: '#000000', soft: '#666666' },
  dark: { paper: '#1d1d1f', ink: '#ececec', soft: '#9a9a9e' },
  midnight: { paper: '#0d1526', ink: '#dbe4f7', soft: '#8191b5' },
}
const MONO = "'Script Mono','Courier Prime','Courier New',Courier,monospace"
export const SANS = "'Helvetica Neue',Helvetica,'Segoe UI',Arial,sans-serif"

function fontFaces(fonts: Partial<PrintFonts> = {}): string {
  const face = (data: string | undefined, weight: number, style: string) => data && /^[A-Za-z0-9+/=\s]+$/.test(data)
    ? `@font-face{font-family:'Script Mono';font-weight:${weight};font-style:${style};src:url(data:font/ttf;base64,${data})}` : ''
  return face(fonts.regular, 400, 'normal') + face(fonts.bold, 700, 'normal') + face(fonts.italic, 400, 'italic') + face(fonts.boldItalic, 700, 'italic')
}
export const documentHtml = (title: string, css: string, body: string) =>
  `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${clean(title)}</title><style>${css}</style></head><body>${body}</body></html>`

/* ------------------------------------------------------------------ page choice */

function labelRange(label: string): [number, number] {
  const parts = label.split('-')
  const num = (s: string) => parseInt(/\d+/.exec(s)?.[0] ?? '0', 10)
  return [num(parts[0]), num(parts[parts.length - 1])]
}
function choosePages(layout: Layout, pages: PrintOptions['pages'], ids: Set<string> | null): LaidPage[] {
  let list = layout.pages
  if (pages === 'revised') list = list.filter(p => p.rev > 0)
  else if (pages && pages !== 'all') {
    const lo = Math.min(pages.from, pages.to), hi = Math.max(pages.from, pages.to)
    list = list.filter(p => { const [a, b] = labelRange(p.label); return b >= lo && a <= hi })
  }
  if (!ids) return list
  return list.map(p => ({ ...p, lines: p.lines.filter(l => l.elementId !== null && ids.has(l.elementId)) }))
    .filter(p => p.lines.some(l => l.kind === 'text'))
}
function elementsOfScenes(doc: ScriptDocument, sceneIds: string[]): Set<string> {
  const want = new Set(sceneIds), out = new Set<string>()
  let on = false
  for (const e of doc.elements) {
    if (e.type === 'scene') on = want.has(e.id)
    else if (e.type === 'act') on = false
    if (on) out.add(e.id)
  }
  return out
}

/* ------------------------------------------------------------------ script */

/** Highlight color of every speech element, by element id. */
function speechColors(doc: ScriptDocument): Map<string, string> {
  const by = new Map(doc.characters.filter(c => c.highlight).map(c => [c.name.trim().toUpperCase(), color(c.color) ?? '#f6d77f']))
  const out = new Map<string, string>()
  let now: string | undefined
  if (by.size) for (const e of printing(doc.elements)) {
    if (e.type === 'character') now = by.get(liveTextOf(e).replace(/\([^)]*\)?/g, '').replace(/\s+/g, ' ').trim().toUpperCase())
    else if (e.type !== 'dialogue' && e.type !== 'parenthetical' && e.type !== 'lyrics') now = undefined
    if (now) out.set(e.id, now)
  }
  return out
}

export function renderPrintHtml(doc: ScriptDocument, opts: PrintOptions = {}): string {
  const layout = opts.layout ?? layoutScript(doc)
  const { page } = doc
  const theme = THEMES[opts.theme ?? 'white'] ?? THEMES.white
  const plain = theme === THEMES.white
  const pitch = 1 / (page.linesPerInch || 6)
  const show = {
    title: opts.titlePage ?? doc.titlePage.visible,
    numbers: opts.sceneNumbers ?? doc.numbering.enabled,
    marks: opts.revisionMarks ?? doc.revisions.showMarks,
    paper: (opts.pageColors ?? doc.revisions.showPageColor) && plain,
    outline: opts.headings ?? true,
  }
  const ids = opts.sceneIds ? elementsOfScenes(doc, opts.sceneIds) : null
  const pages = choosePages(layout, opts.pages, ids)
  const sets = new Map(doc.revisions.sets.map(s => [s.id, s]))
  const speech = opts.characterHighlights ? speechColors(doc) : new Map<string, string>()
  const scenes = new Map(doc.elements.filter(e => e.type === 'scene').map(e => [e.id, e]))
  const mark = opts.watermark === undefined ? (doc.watermark.enabled ? doc.watermark : null)
    : typeof opts.watermark === 'string' ? { text: opts.watermark, opacity: doc.watermark.opacity || 0.12 } : opts.watermark

  const bodyLeft = doc.styles.action.left, bodyRight = doc.styles.action.right
  const markAt = Math.min(page.width - 0.35, bodyRight + 0.65)

  const notes = new Map(opts.notes ? doc.notes.filter(x => !x.resolved).map(x => [x.id, x]) : [])
  const noteNumber = new Map<string, number>()
  const notePage = new Map<string, string>()
  const lastRunOfNote = new Map<string, Run>()
  if (notes.size) for (const p of pages) for (const l of p.lines) for (const r of l.runs) if (r.note && notes.has(r.note)) {
    lastRunOfNote.set(r.note, r)
    if (!noteNumber.has(r.note)) { noteNumber.set(r.note, noteNumber.size + 1); notePage.set(r.note, p.label) }
  }

  const spans = (l: LaidLine): string => {
    const base = l.type
    const tint = l.kind === 'text' && l.elementId ? speech.get(l.elementId) : undefined
    const heading = opts.structureColors && l.kind === 'text' && l.elementType === 'scene' && l.elementId ? color(scenes.get(l.elementId)?.scene?.color) : null
    let html = ''
    l.runs.forEach((r, k) => {
      // Trailing spaces hang in the margin: keep one for copy and paste, without decoration.
      const text = k === l.runs.length - 1 ? r.text.replace(/\s+$/, '') : r.text
      const css: string[] = []
      if (r.b || base?.bold) css.push('font-weight:700')
      if (r.i || (l.kind === 'text' && base?.italic)) css.push('font-style:italic')
      const line = [(r.u || (l.kind === 'text' && base?.underline)) && 'underline', r.s && 'line-through'].filter(Boolean).join(' ')
      if (line) css.push('text-decoration:' + line)
      const ink = color(r.color), bg = color(r.highlight)
      if (ink) css.push('color:' + ink)
      if (bg) css.push('display:inline-block;background:' + bg, ink ? '' : 'color:#000')
      else if (tint || heading) css.push(`display:inline-block;background:color-mix(in srgb,${tint || heading} 32%,transparent)`)
      if (text) html += css.length ? `<span style="${css.filter(Boolean).join(';')}">${clean(text)}</span>` : `<span>${clean(text)}</span>`
      if (r.note && lastRunOfNote.get(r.note) === r) html += `<sup>${noteNumber.get(r.note)}</sup>`
    })
    if (l.runs.length && /\s$/.test(l.runs[l.runs.length - 1].text)) html += ' '
    return html
  }
  const top = (row: number) => page.top + row * pitch
  const at = (x: number, y: number, cls: string, inner: string) => `<div class="${cls}" style="left:${n(x)}in;top:${n(y)}in">${inner}</div>`

  const renderLines = (p: LaidPage): string => {
    let html = ''
    for (let i = 0; i < p.lines.length; i++) {
      const l = p.lines[i]
      if (l.kind === 'blank') continue
      const y = top(l.row)
      const num = show.numbers && l.sceneNumber ? clean(l.sceneNumber) : ''
      if (num && doc.numbering.left) html += at(Math.max(0.3, bodyLeft - 0.75), y, 'l', num)
      if (show.outline && l.kind === 'text' && l.elementType === 'scene' && l.from === 0) {
        // The whole heading in one <h2>, so a two-line heading is one bookmark.
        let inner = ''
        let k = i
        for (; k < p.lines.length && p.lines[k].kind === 'text' && p.lines[k].elementId === l.elementId; k++)
          inner += at(p.lines[k].col / 10, (p.lines[k].row - l.row) * pitch, 'l', spans(p.lines[k])) + marks(p.lines[k], (p.lines[k].row - l.row) * pitch)
        html += `<h2 style="top:${n(y)}in">${inner}</h2>`
        i = k - 1
      } else html += at(l.col / 10, y, 'l', spans(l)) + marks(l, y)
      if (num && doc.numbering.right) html += at(bodyRight + 0.15, y, 'l', num)
    }
    return html
  }
  const marks = (l: LaidLine, y: number) => show.marks && l.rev ? at(markAt, y, 'l', clean(sets.get(l.rev)?.mark || '*')) : ''

  const sceneAtTop = new Map<number, string>()
  let current = ''
  for (const p of layout.pages) {
    const first = p.lines.find(l => l.kind === 'text')
    if (first?.elementType === 'scene') current = scenes.get(first.elementId!)?.scene?.number ?? ''
    sceneAtTop.set(p.index, current)
    for (const l of p.lines) if (l.kind === 'text' && l.elementType === 'scene') current = scenes.get(l.elementId!)?.scene?.number ?? ''
  }
  const running = (h: HeaderFooter, p: LaidPage, y: number): string => {
    if (!h.visible || (p.index === 0 && !h.onFirstPage)) return ''
    const token: Record<string, string> = {
      page: p.label, title: titleOf(doc), revision: revisionLabel(doc, p.rev),
      date: doc.titlePage.date || shortDate(today()), scene: sceneAtTop.get(p.index) ?? '', draft: doc.titlePage.draft,
    }
    const fill = (s: string) => clean(s.replace(/\{(\w+)\}/g, (m, k: string) => token[k.toLowerCase()] ?? m).replace(/\s+/g, ' ').trim())
    // The setting is a baseline; the text box starts about an eighth of an inch above it.
    return `<div class="run" style="left:${n(bodyLeft)}in;width:${n(Math.max(1, bodyRight - bodyLeft))}in;top:${n(y - 0.125)}in">` +
      `<span>${fill(h.left)}</span><span>${fill(h.center)}</span><span>${fill(h.right)}</span></div>`
  }
  const stamp = mark?.text.trim()
    ? `<div class="wm" aria-hidden="true" style="opacity:${n(Math.min(1, Math.max(0.02, mark.opacity || 0.12)))};font-size:${n(Math.min(1.6, page.height * 0.85 / Math.max(4, mark.text.trim().length * 0.6)))}in"><b>${clean(mark.text.trim())}</b></div>` : ''

  const sheets: string[] = []
  if (show.title) sheets.push(`<section class="p">${stamp}${titlePage(doc)}</section>`)
  for (const p of pages) {
    const paper = show.paper && p.rev ? color(sets.get(p.rev)?.page) : null
    sheets.push(`<section class="p"${paper ? ` style="background:${paper}"` : ''}>${stamp}${running(doc.header, p, page.header)}${renderLines(p)}${running(doc.footer, p, page.height - page.footer)}</section>`)
  }
  let end = ''
  if (notes.size) {
    const row = (x: ScriptNote, k: string, where: string) =>
      `<li><b class="k">${k}</b><div><div class="h">${clean(x.title || x.category || 'Note')}<i>${clean([where, x.author].filter(Boolean).join('  \u00b7  '))}</i></div>${clean(x.text)}</div></li>`
    const anchored = [...noteNumber].map(([id, k]) => row(notes.get(id)!, String(k), 'Page ' + notePage.get(id)))
    const general = [...notes.values()].filter(x => x.general && !noteNumber.has(x.id)).map(x => row(x, '\u2022', 'General'))
    if (anchored.length + general.length) end = `<section class="notes"><h1>Notes</h1><ol>${anchored.join('')}${general.join('')}</ol></section>`
  }
  if (!sheets.length && !end) sheets.push('<section class="p"></section>')

  const css = `${fontFaces(opts.fonts)}
@page{size:${n(page.width)}in ${n(page.height)}in;margin:0}
@page notes{margin:1in}
*{box-sizing:border-box}
html,body{margin:0;padding:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}
html{background:${theme.paper}}
body{color:${theme.ink};font:12pt/${n(pitch)}in ${MONO};font-variant-ligatures:none;font-kerning:none;text-spacing-trim:space-all}
.p{position:relative;width:${n(page.width)}in;height:${n(page.height)}in;overflow:hidden;contain:size layout paint;background:${theme.paper};break-inside:avoid}
.p:not(:last-child){break-after:page}
.l{position:absolute;white-space:pre;height:${n(pitch)}in}
h2{position:absolute;left:0;margin:0;font:inherit;width:100%;height:${n(pitch)}in}
sup{position:absolute;font:700 6.5pt/1 ${SANS};color:#b87a06;margin:-1pt 0 0 1pt}
.run{position:absolute;display:grid;grid-template-columns:1fr auto 1fr;gap:.2in;white-space:pre}
.run span:nth-child(3){text-align:right}
.wm{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-family:${SANS};line-height:1;white-space:nowrap;color:${plain ? '#000' : '#fff'}}
.wm b{transform:rotate(-52deg)}
.t{position:absolute;white-space:pre-wrap;overflow-wrap:break-word}
.notes{page:notes;font:10pt/1.45 ${SANS};${plain ? 'color:#111' : 'color:#111;background:#fff'}}
.notes h1{font-size:16pt;margin:0 0 .25in}
.notes ol{list-style:none;margin:0;padding:0}
.notes li{display:flex;gap:.15in;padding:.1in 0;border-top:.5pt solid #ccc;break-inside:avoid;white-space:pre-wrap;overflow-wrap:anywhere}
.notes .k{flex:0 0 .3in;color:#b87a06}
.notes .h{font-weight:700}
.notes i{font-weight:400;font-style:normal;color:#777;margin-left:.12in}`
  return documentHtml(titleOf(doc), css, sheets.join('') + end)
}

/** Title a third of the way down, contact bottom left, draft bottom right. */
function titlePage(doc: ScriptDocument): string {
  const t = doc.titlePage, { width, height } = doc.page
  const left = doc.styles.action.left, right = width - doc.styles.action.right
  const center: string[] = []
  const gap = (lines: number) => '\n'.repeat(lines)
  center.push(`<b style="text-decoration:underline">${clean((t.title || doc.title).trim())}</b>`)
  if (t.episode.trim()) center.push(gap(2) + clean(t.episode.trim()))
  if (t.author.trim()) center.push(gap(3) + (t.credit.trim() ? clean(t.credit.trim()) + gap(2) : '') + clean(t.author.trim()))
  if (t.basedOn.trim()) center.push(gap(3) + clean(t.basedOn.trim()))
  if (t.extra.trim()) center.push(gap(3) + clean(t.extra.trim()))
  if (t.notes.trim()) center.push(gap(4) + clean(t.notes.trim()))
  const lower = [t.contact, t.copyright].map(s => s.trim()).filter(Boolean).join('\n\n')
  const dated = [t.draft.trim(), t.date.trim(), ...doc.revisions.sets.map(s => revisionLabel(doc, s.id))].filter(Boolean).join('\n')
  const half = (width - left - right) / 2 - 0.1
  return `<div class="t" style="left:${n(left)}in;right:${n(right)}in;top:${n(height * 0.31)}in;text-align:center">${center.join('')}</div>` +
    (lower ? `<div class="t" style="left:${n(left)}in;width:${n(half)}in;bottom:${n(doc.page.bottom)}in">${clean(lower)}</div>` : '') +
    (dated ? `<div class="t" style="right:${n(right)}in;width:${n(half)}in;bottom:${n(doc.page.bottom)}in;text-align:right">${clean(dated)}</div>` : '')
}

/* ------------------------------------------------------------------ reports and cards */

export interface SheetOptions {
  /** Paper in inches, portrait. Default US Letter. */
  width?: number
  height?: number
  landscape?: boolean
  fonts?: Partial<PrintFonts>
}
const paper = (o: SheetOptions): [number, number] => {
  const w = o.width ?? 8.5, h = o.height ?? 11
  return o.landscape ? [Math.max(w, h), Math.min(w, h)] : [w, h]
}

/** A report table whose column heads repeat on every page. */
export function renderTableHtml(title: string, subtitle: string, columns: string[], rows: (string | number | null | undefined)[][], opts: SheetOptions = {}): string {
  const [w, h] = paper(opts)
  const numeric = columns.map((_, c) => rows.length > 0 && rows.every(r => r[c] === null || r[c] === undefined || r[c] === '' || /^[\d\s.,/%:-]+$/.test(String(r[c]))))
  const cls = (c: number) => numeric[c] ? ' class="n"' : ''
  const css = `@page{size:${n(w)}in ${n(h)}in;margin:.65in .6in .7in;@bottom-left{content:"${cssText(title)}";font:8pt ${SANS};color:#777}@bottom-right{content:counter(page) " / " counter(pages);font:8pt ${SANS};color:#777}}
html,body{margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font:9pt/1.35 ${SANS};color:#161616}
h1{font-size:17pt;line-height:1.15;margin:0 0 3pt}
p{margin:0 0 14pt;color:#666;white-space:pre-line}
table{width:100%;border-collapse:collapse}
thead{display:table-header-group}
th{text-align:left;font-size:7.5pt;letter-spacing:.04em;text-transform:uppercase;color:#555;border-bottom:1.25pt solid #b87a06;padding:4pt 6pt;vertical-align:bottom}
td{padding:4pt 6pt;border-bottom:.5pt solid #ddd;vertical-align:top;white-space:pre-line;overflow-wrap:anywhere}
tr{break-inside:avoid}
.n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}`
  const body = `<h1>${clean(title)}</h1>${subtitle ? `<p>${clean(subtitle)}</p>` : ''}<table><thead><tr>${columns.map((c, i) => `<th${cls(i)}>${clean(c)}</th>`).join('')}</tr></thead><tbody>${
    rows.map(r => `<tr>${columns.map((_, i) => `<td${cls(i)}>${clean(String(r[i] ?? ''))}</td>`).join('')}</tr>`).join('')}</tbody></table>`
  return documentHtml(title, css, body)
}
const cssText = (s: string) => s.replace(/[\u0000-\u001f<>]/g, ' ').replace(/["\\]/g, '\\$&')

export interface PrintCard { title: string; text: string; number?: string; color?: string; footer?: string }
const GRID: Record<number, [number, number]> = { 1: [1, 1], 2: [1, 2], 3: [1, 3], 4: [2, 2], 6: [2, 3], 8: [2, 4], 9: [3, 3] }

/** Index cards with cut lines, 1, 2, 3, 4, 6, 8 or 9 to a sheet. */
export function renderCardsHtml(cards: PrintCard[], perPage = 4, opts: SheetOptions = {}): string {
  const [w, h] = paper(opts)
  const [cols, rows] = GRID[perPage] ?? GRID[4]
  const size = cols * rows
  const pad = 0.4
  const sheets: string[] = []
  for (let i = 0; i < Math.max(1, cards.length); i += size) {
    sheets.push(`<section>${cards.slice(i, i + size).map(c => `<article style="border-top-color:${color(c.color) ?? '#d9d9d9'}"><header>${
      c.number ? `<b>${clean(c.number)}</b>` : ''}<h2>${clean(c.title)}</h2></header><div>${clean(c.text)}</div>${c.footer ? `<footer>${clean(c.footer)}</footer>` : ''}</article>`).join('')}</section>`)
  }
  const css = `${fontFaces(opts.fonts)}
@page{size:${n(w)}in ${n(h)}in;margin:0}
*{box-sizing:border-box}
html,body{margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font:${size > 4 ? 8.5 : 10}pt/1.4 ${SANS};color:#161616}
section{width:${n(w)}in;height:${n(h)}in;padding:${pad}in;overflow:hidden;contain:size layout paint;display:grid;grid-template:repeat(${rows},${n((h - 2 * pad) / rows)}in)/repeat(${cols},${n((w - 2 * pad) / cols)}in)}
section:not(:last-child){break-after:page}
article{display:flex;flex-direction:column;overflow:hidden;padding:.18in .2in;border:.5pt dashed #bbb;border-top:.09in solid}
header{display:flex;gap:.1in;align-items:baseline;border-bottom:.5pt solid #ccc;padding-bottom:.06in;margin-bottom:.08in}
header b{color:#b87a06}
h2{font-size:1.1em;line-height:1.25;margin:0;overflow-wrap:anywhere}
article div{flex:1;min-height:0;overflow:hidden;white-space:pre-wrap;overflow-wrap:anywhere}
footer{color:#777;font-size:.85em;padding-top:.05in}`
  return documentHtml('Cards', css, sheets.join(''))
}
