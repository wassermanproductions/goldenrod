/** Screenplay PDFs back to editable elements. Works from glyph positions, so any producer's layout will do. */
import type { Run, ScriptDocument, TitlePageField } from '../model'
import { classifyLines, mode, type SourceLine } from './classify'
import { SCENE_NUMBER_RE, SCENE_RE, TRANSITION_RE, importedDocument, isCue, joinText, titleFromLines, trimRuns, type TitleLine } from './shared'

let workerSrc = ''
/** Point the reader at its worker script. Without one, pages are read on the current thread. */
export function setPdfWorker(src: string): void { workerSrc = src }

interface Glyphs { text: string; x: number; right: number; y: number; size: number; b: boolean; i: boolean }
interface Segment { x: number; right: number; runs: Run[]; text: string }
interface Row { y: number; items: Glyphs[]; segments: Segment[]; page: number }

async function load() {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  if (workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = workerSrc
  else if (!(globalThis as any).pdfjsWorker) {
    // @ts-ignore the worker build ships without type declarations
    (globalThis as any).pdfjsWorker = await import('pdfjs-dist/legacy/build/pdf.worker.mjs')
  }
  return pdfjs
}

export async function importPdf(bytes: Uint8Array): Promise<ScriptDocument> {
  const pdfjs = await load()
  // The reader takes ownership of its buffer, so hand it a copy.
  const task = pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, useSystemFonts: false, disableFontFace: true, stopAtErrors: false, verbosity: 0 } as any)
  let pdf: Awaited<typeof task.promise>
  try { pdf = await task.promise } catch (e: any) {
    void task.destroy().catch(() => {})
    if (e?.name === 'PasswordException') throw new Error('This PDF is password protected. Remove the password and try again.')
    throw new Error('This PDF is damaged and could not be opened.')
  }
  try {
    const fonts = new Map<string, { b: boolean; i: boolean }>()
    const pages: { rows: Row[]; width: number; height: number }[] = []
    let count = 0
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n)
      const view = page.getViewport({ scale: 1 })
      const content = await page.getTextContent()
      const items = content.items.filter((t: any) => typeof t.str === 'string' && t.str) as any[]
      if (items.some(t => !fonts.has(t.fontName))) {
        // Weight and slant only arrive with the drawing instructions.
        try { await page.getOperatorList() } catch { /* styling is optional */ }
        for (const t of items) if (!fonts.has(t.fontName)) {
          let font: { bold?: boolean; black?: boolean; italic?: boolean } | null = null
          try { if (page.commonObjs.has(t.fontName)) font = page.commonObjs.get(t.fontName) as any } catch { /* unnamed font */ }
          fonts.set(t.fontName, { b: !!(font?.bold || font?.black), i: !!font?.italic })
        }
      }
      const glyphs: Glyphs[] = []
      for (const t of items) {
        const [a, b, , , e, f] = pdfjs.Util.transform(view.transform, t.transform)
        const size = Math.hypot(a, b) || t.height || 12
        // Ignore text set at an angle: watermarks, not script.
        if (Math.abs(b) > Math.abs(a) * 0.1) continue
        const text = t.str.replace(/[\u0000-\u001f]/g, ' ').normalize('NFC').replace(/[\ufb00-\ufb06]/g, (c: string) => c.normalize('NFKC'))
        glyphs.push({ text, x: e / 72, right: (e + t.width) / 72, y: f / 72, size: size / 72, ...fonts.get(t.fontName)! })
        count += text.trim().length
      }
      pages.push({ rows: rowsOf(glyphs, n - 1), width: view.width / 72, height: view.height / 72 })
      page.cleanup()
    }
    if (!count && !await hasPicture(pdf, pdfjs.OPS)) throw new Error('This PDF has no text in it.')
    if ((count < 3 || count < pdf.numPages * 4) && await hasPicture(pdf, pdfjs.OPS))
      throw new Error('This PDF contains pictures of pages rather than text, so there is nothing to import. Run it through text recognition (OCR) first.')
    return assemble(pages)
  } catch (e: any) {
    if (/^This PDF /.test(e?.message ?? '')) throw e
    throw new Error('This PDF is damaged and could not be opened.')
  } finally { void task.destroy().catch(() => {}) }
}

/** Whether the first pages hold a picture, as scanned pages do. */
async function hasPicture(pdf: any, { paintImageXObject, paintInlineImageXObject, paintImageMaskXObject }: any): Promise<boolean> {
  for (let n = 1; n <= Math.min(3, pdf.numPages); n++) {
    const { fnArray } = await (await pdf.getPage(n)).getOperatorList()
    if (fnArray.some((f: number) => f === paintImageXObject || f === paintInlineImageXObject || f === paintImageMaskXObject)) return true
  }
  return false
}

/** Collect glyph runs sharing a baseline, then split at wide gaps. */
function rowsOf(glyphs: Glyphs[], page: number): Row[] {
  const rows: Row[] = []
  for (const g of [...glyphs].sort((a, b) => a.y - b.y || a.x - b.x)) {
    if (!g.text.trim()) continue
    const row = rows[rows.length - 1]
    if (row && Math.abs(row.y - g.y) < g.size * 0.35) row.items.push(g)
    else rows.push({ y: g.y, items: [g], segments: [], page })
  }
  for (const r of rows) {
    r.items.sort((a, b) => a.x - b.x)
    // Some producers fake bold by drawing the same words twice, a hair apart.
    r.items = r.items.filter((g, i) => { const p = r.items[i - 1]; const twice = p && p.text === g.text && Math.abs(p.x - g.x) < 0.03; if (twice) g.b = p.b = true; return !twice })
    r.segments = segmentsOf(r.items)
  }
  return rows
}

function segmentsOf(items: Glyphs[]): Segment[] {
  const out: Segment[] = []
  for (const g of items) {
    const lead = g.text.length - g.text.trimStart().length
    const unit = (g.right - g.x) / Math.max(1, g.text.length)
    const x = g.x + lead * unit
    const trailing = g.text.length - g.text.trimEnd().length
    const right = g.right - trailing * unit
    const run: Run = { text: g.text.trim().replace(/\s+/g, ' '), ...(g.b ? { b: true } : {}), ...(g.i ? { i: true } : {}) }
    const last = out[out.length - 1]
    const gap = last ? x - last.right : 0
    if (last && gap < Math.max(0.32, g.size * 2.2)) {
      if (gap > g.size * 0.18 && !/\s$/.test(last.text)) {
        const before = last.runs[last.runs.length - 1]
        if (before.b === run.b && before.i === run.i) before.text += ' '
        else last.runs.push({ text: ' ' })
        last.text += ' '
      }
      last.runs.push(run); last.text += run.text; last.right = Math.max(last.right, right)
    } else out.push({ x, right, runs: [run], text: run.text })
  }
  return out
}

const PAGE_NUMBER = /^[-\u2013\u2014\s]*(?:page\s+)?[A-Z]{0,2}\d{1,3}[A-Z]{0,2}(?:\s+of\s+\d+)?\s*[-\u2013\u2014.]*$/i
const CONTINUED = /^(?:[A-Z]{0,2}\d+[A-Z]{0,2}\s+)?\(?CONTINUED:?\)?(?:\s*\(\d+\))?:?(?:\s+[A-Z]{0,2}\d+[A-Z]{0,2})?$/i
const wordsOf = (r: Row) => r.segments.map(s => s.text).join(' ').trim()
const shape = (s: string) => s.replace(/\d+[A-Z]?/g, '#').replace(/\s+/g, ' ').trim().toUpperCase()

function assemble(pages: { rows: Row[]; width: number; height: number }[]): ScriptDocument {
  const width = pages[0].width
  let titlePage: TitlePageField | undefined
  let body = pages
  const cover = coverOf(pages)
  if (cover) { titlePage = cover; body = pages.slice(1) }

  // Running heads repeat, give or take their numbers, in the same place on many pages.
  const seen = new Map<string, number>()
  for (const p of body) for (const r of p.rows) if (r.y < 1.05 || r.y > p.height - 1.0) {
    const k = `${r.y < 2 ? 'top' : 'foot'}|${shape(wordsOf(r))}`
    seen.set(k, (seen.get(k) ?? 0) + 1)
  }
  const running = (r: Row, p: { height: number }) => {
    const top = r.y < 1.05, foot = r.y > p.height - 1.0
    if (!top && !foot) return false
    const w = wordsOf(r)
    if (PAGE_NUMBER.test(w)) return true
    if (SCENE_RE.test(w)) return false
    return (seen.get(`${top ? 'top' : 'foot'}|${shape(w)}`) ?? 0) >= Math.max(3, body.length * 0.3) || (r.y < 0.8 && /\s\d{1,3}[A-Z]?\.?$/.test(w) && r.segments.length > 1)
  }

  const kept = body.map(p => p.rows.filter(r => !running(r, p)))
  const pitches: number[] = []
  for (const rows of kept) for (let i = 1; i < rows.length; i++) { const d = rows[i].y - rows[i - 1].y; if (d > 0.08 && d < 0.3) pitches.push(Math.round(d * 100) / 10) }
  const pitch = (mode(pitches) ?? 1.67) / 10
  const margin = marginOf(kept)

  const lines: SourceLine[] = []
  const tops = mode(kept.filter(r => r.length).map(r => r[0].y)) ?? 1
  kept.forEach((rows, pi) => {
    let previous: number | null = null
    let first = true
    for (let ri = 0; ri < rows.length; ri++) {
      const row = rows[ri]
      let segments = row.segments
      const all = wordsOf(row)
      const gap: number = previous === null ? Math.max(0, Math.round((row.y - tops) / pitch)) : Math.max(0, Math.round((row.y - previous) / pitch) - 1)
      if (CONTINUED.test(all) && !/^\(?MORE/i.test(all)) { previous = previous ?? row.y; continue }
      previous = row.y
      let number: string | undefined
      // Change marks and scene numbers live outside the text block.
      segments = segments.filter((s, i) => !(/^\*+$/.test(s.text) && s.x > width - 1.4 && (i > 0 || segments.length === 1)))
      if (segments.length > 1 && segments[0].x < margin - 0.2 && SCENE_NUMBER_RE.test(segments[0].text)) { number = segments[0].text; segments = segments.slice(1) }
      const tail = segments[segments.length - 1]
      if (segments.length > 1 && tail && tail.x > width - 1.9 && SCENE_NUMBER_RE.test(tail.text) && (tail.text === number || SCENE_RE.test(segments[0].text))) { number ??= tail.text; segments = segments.slice(0, -1) }
      if (!segments.length) continue

      const pageTop = first && pi > 0
      first = false
      // Side-by-side dialogue: two cues on one line, with speech directly beneath.
      const nextRow = rows[ri + 1]
      if (segments.length === 2 && isCue(segments[0].text) && isCue(segments[1].text) && !SCENE_RE.test(all) && nextRow && nextRow.y - row.y < pitch * 1.5) {
        let end = ri + 1
        while (end < rows.length && rows[end].y - rows[end - 1].y < pitch * 1.6) end++
        const block = rows.slice(ri, end)
        const cue = segments[1].x
        const starts = block.slice(1).flatMap(r => r.segments.slice(1).map(s => s.x).concat(r.segments.length === 1 && r.segments[0].x > segments[0].x + 1 ? [r.segments[0].x] : []))
        const gutter = Math.min(cue, ...starts.filter(x => x > segments[0].x + 0.4)) - 0.05
        for (const side of ['left', 'right'] as const) block.forEach((r, k) => {
          const own = segmentsOf(r.items.filter(g => side === 'left' ? g.x < gutter : g.x >= gutter)).filter(s => !/^\*+$/.test(s.text))
          if (own.length) lines.push({ ...merge(own), gap: k ? 0 : Math.max(1, gap), dual: side, ...(pageTop && !k ? { pageTop: true } : {}) })
        })
        previous = block[block.length - 1].y
        ri = end - 1
        continue
      }
      lines.push({ ...merge(segments), gap, ...(pageTop ? { pageTop: true } : {}), ...(number ? { number } : {}) })
    }
  })
  const elements = classifyLines(lines, { width })
  // A producer that sets whole headings in bold means a style, not emphasis.
  const scenes = elements.filter(e => e.type === 'scene')
  const doc = importedDocument({ elements, ...(titlePage ? { titlePage } : {}) })
  for (const [flag, key] of [['b', 'bold'], ['i', 'italic']] as const) {
    if (scenes.length > 1 && scenes.every(e => e.runs.length && e.runs.every(r => r[flag]))) {
      doc.styles.scene = { ...doc.styles.scene, [key]: true }
      for (const e of scenes) e.runs = e.runs.map(({ [flag]: _drop, ...r }) => r as Run)
    }
  }
  return doc
}

function merge(segments: Segment[]): { runs: Run[]; x: number; right: number } {
  const runs = segments.flatMap((s, i) => [...(i ? [{ text: ' ' }] : []), ...s.runs])
  return { runs, x: segments[0].x, right: segments[segments.length - 1].right }
}

function marginOf(pages: Row[][]): number {
  const heads: number[] = [], all: number[] = []
  for (const rows of pages) for (const r of rows) for (const s of r.segments) {
    if (SCENE_RE.test(s.text)) { heads.push(s.x); break }
    if (s === r.segments[0] && !SCENE_NUMBER_RE.test(s.text)) all.push(s.x)
  }
  return mode(heads) ?? (all.length ? Math.min(...all) : 1.5)
}

function coverOf(pages: { rows: Row[]; width: number; height: number }[]): TitlePageField | null {
  const p = pages[0]
  if (pages.length < 2 || !p.rows.length || p.rows.length > 40) return null
  const words = p.rows.map(wordsOf)
  if (p.rows.some(r => [wordsOf(r), ...r.segments.map(s => s.text)].some(w => SCENE_RE.test(w) || TRANSITION_RE.test(w)))) return null
  const by = words.some(w => /\bby\b/i.test(w))
  const centered = p.rows.filter(r => { const s = r.segments; return Math.abs((s[0].x + s[s.length - 1].right) / 2 - p.width / 2) < 0.6 }).length
  if (!by && (p.rows[0].y < 2 || centered < p.rows.length / 3)) return null
  const lines: TitleLine[] = []
  p.rows.forEach((r, i) => {
    const gap = i ? Math.round((r.y - p.rows[i - 1].y) / 0.1667) - 1 : 0
    for (let k = 0; k < Math.min(4, gap); k++) lines.push({ text: '', align: 'center' })
    // Contact details often share a row with a date on the far side.
    for (const s of r.segments) {
      const mid = (s.x + s.right) / 2
      lines.push({ text: joinText(trimRuns(s.runs)), align: Math.abs(mid - p.width / 2) < 0.6 ? 'center' : mid < p.width / 2 ? 'left' : 'right' })
    }
  })
  const tp = titleFromLines(lines)
  return tp.visible ? tp : null
}
