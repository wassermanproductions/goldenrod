/** Paper geometry in CSS pixels, and the stylesheet generated from the document's own styles. */
import { ELEMENT_TYPES, type ElementStyle, type ScriptDocument } from '@core/model'
import { columnsFor, dualColumns } from '@core/layout'

export const PX = 96
export const COL = PX / 10
export const GAP = 28

export interface Metrics {
  zoom: number
  /** One text row. Snapped to the browser's layout grid so thousands of rows add up exactly. */
  line: number
  width: number
  height: number
  top: number
  gap: number
}
/** Zoom steps on which every row is a whole number of layout units (1/64 px). */
export const snapZoom = (z: number) => Math.round(Math.max(0.4, Math.min(4, z || 1)) * 1024) / 1024

export function metricsFor(doc: ScriptDocument, zoom: number): Metrics {
  const z = snapZoom(zoom)
  const line = Math.floor((PX / (doc.page.linesPerInch || 6)) * z * 64 + 1e-6) / 64 / z
  return { zoom: z, line, width: doc.page.width * PX, height: doc.page.height * PX, top: doc.page.top * PX, gap: GAP }
}

const n = (v: number) => +v.toFixed(4)
const hex = (c: string | undefined, fallback: string) => (c && /^#[0-9a-f]{3,8}$/i.test(c) ? c : fallback)
const esc = (s: string) => CSS.escape(s)

export function editorCss(doc: ScriptDocument, m: Metrics): string {
  const out: string[] = []
  const shiftOf = (s: ElementStyle) => s.align === 'right' ? 0.5 : s.align === 'center' ? 0.25 : 0
  const look = (sel: string, s: ElementStyle, all = false) => {
    const shift = shiftOf(s)
    out.push(`${sel}{margin-left:calc(${n(s.left * PX)}px - ${shift}ch);width:${columnsFor(s) + 0.5}ch;--space:${s.spaceBefore};` +
      `line-height:${n(m.line * (s.lineSpacing || 1))}px;text-align:${s.align};` +
      (s.caps || all ? `text-transform:${s.caps ? 'uppercase' : 'none'};` : '') + (s.bold || all ? `font-weight:${s.bold ? 700 : 400};` : '') + (s.italic || all ? `font-style:${s.italic ? 'italic' : 'normal'};` : '') +
      (s.underline || all ? `text-decoration-line:${s.underline ? 'underline' : 'none'};` : '') + '}')
  }
  for (const t of ELEMENT_TYPES) {
    const s = doc.styles[t], shift = shiftOf(s)
    look(`.gr-paper .gr-line[data-type="${t}"]`, s)
    for (const side of ['left', 'right'] as const) {
      const box = dualColumns(doc, t, side)
      const base = dualColumns(doc, 'dialogue', side).col
      out.push(`.gr-paper .gr-col:nth-child(${side === 'left' ? 1 : 2}) .gr-line[data-type="${t}"]{margin-left:calc(${n((box.col - base) * COL)}px - ${shift}ch);width:${box.cols + 0.5}ch}`)
    }
  }
  for (const c of doc.customElements) look(`.gr-paper .gr-line[data-type="${c.type}"][data-custom="${esc(c.name)}"]`, c.style, true)
  const left = dualColumns(doc, 'dialogue', 'left'), right = dualColumns(doc, 'dialogue', 'right')
  out.push(`.gr-paper .gr-dual{margin-left:${n(left.col * COL)}px;--space:${doc.styles.character.spaceBefore}}`)
  out.push(`.gr-paper .gr-col{width:${n((right.col - left.col) * COL)}px}`)
  for (const c of doc.notes) out.push(`.gr-paper [data-note="${esc(c.id)}"]{--c:${hex(c.color, 'var(--accent)')}${c.resolved ? ';--fade:.4' : ''}}`)
  const cat = new Map(doc.tagCategories.map(c => [c.id, c.color]))
  for (const t of doc.tags) out.push(`.gr-paper [data-tag="${esc(t.id)}"]{--c:${hex(cat.get(t.categoryId), '#8a8a8a')}}`)
  for (const r of doc.revisions.sets) out.push(`.gr-paper [data-rev="${+r.id}"]{--rev:${hex(r.color, 'inherit')}}`)
  return out.join('\n')
}

/** Inputs whose change requires regenerating the stylesheet. */
export const cssInputs = (d: ScriptDocument) => [d.styles, d.customElements, d.page, d.notes, d.tagCategories, d.tags, d.revisions]
