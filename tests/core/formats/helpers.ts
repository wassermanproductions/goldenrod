import { el, mergeRuns, newDocument, textOf, type ElementType, type Run, type ScriptDocument, type ScriptElement } from '@core/model'
import { blocksOf, wrap } from '@core/formats/shared'

export function rng(seed: number) {
  let a = seed >>> 0
  const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  const int = (n: number) => Math.floor(next() * n)
  return { next, int, pick: <T,>(a: readonly T[]): T => a[int(a.length)], chance: (p: number) => next() < p }
}
type Rng = ReturnType<typeof rng>

const WORDS = ['lantern', 'the', 'Orla', 'ferry', 'drifts', 'under', 'copper', 'rain,', 'and', 'nobody', 'answers.', 'Quietly', '\u2014', 'caf\u00e9', '\u65e5\u672c\u8a9e', '\ud83d\ude80', 'it\u2019s',
  '\u201cfine\u201d', 'a*b', '5', '*', 'snake_case', '_', 'C:\\new', '\\*', '#7', 'A&B', '<b>', '&amp;', '[note]', '[[x', ']]', '/*', '*/', '~', '^', '=', '(softly)', '\u0645\u0631\u062d\u0628\u0627', 'na\u0308ive', '{x}', '\\']
const NAMES = ['ORLA', 'BECK', 'DR. IMAN', '1ST DIVER', 'O\u2019NEILL', '\u00c9LODIE', 'Mc Fee', 'THE VOICE']

export function words(r: Rng, n = 1 + r.int(12)): string {
  return Array.from({ length: n }, () => r.pick(WORDS)).join(' ')
}
function runsOf(r: Rng, text: string): Run[] {
  const out: Run[] = []
  for (let i = 0; i < text.length;) {
    let n = 1 + r.int(14)
    if (/[\ud800-\udbff]/.test(text[i + n - 1] ?? '')) n++
    out.push({ text: text.slice(i, i + n), ...(r.chance(0.25) ? { b: true } : {}), ...(r.chance(0.25) ? { i: true } : {}), ...(r.chance(0.2) ? { u: true } : {}) })
    i += n
  }
  return mergeRuns(out)
}

/** A structurally valid random script: headings, action, speeches, side-by-side dialogue, transitions. */
export function randomScript(seed: number, size = 30): ScriptDocument {
  const r = rng(seed)
  const elements: ScriptElement[] = []
  const make = (type: ElementType, text: string, extra: Partial<ScriptElement> = {}) => elements.push(el(type, '', { runs: runsOf(r, text), ...extra }))
  const speech = (dual?: 'left' | 'right') => {
    const d = dual ? { dual } : {}
    make('character', r.pick(NAMES) + r.pick(['', '', ' (V.O.)', ' (o.s.)']), d)
    for (let i = 0, n = 1 + r.int(3); i < n; i++) {
      if (r.chance(0.3)) make('parenthetical', `(${r.pick(['beat', 'to Beck', 'quietly, then not'])})`, d)
      if (r.chance(0.1)) make('lyrics', words(r, 4), d)
      make('dialogue', words(r) + (r.chance(0.15) ? '\n' + words(r, 3) : '') + (r.chance(0.08) ? '\n\n' + words(r, 3) : ''), d)
    }
  }
  for (let i = 0; i < size; i++) {
    const k = r.next()
    if (k < 0.2) make('scene', r.pick(['INT. ', 'EXT. ', 'int./ext. ', '', 'I/E. ']) + words(r, 3) + r.pick([' - DAY', ' - NIGHT', '']), { scene: r.chance(0.5) ? { number: `${1 + r.int(90)}${r.pick(['', 'A', 'BB'])}` } : {} })
    else if (k < 0.5) make('action', r.pick(['', '', 'BANG! ', 'FADE IN: ', 'Title: ', 'INT. ', '. ', '!', '@', '> ', '= ', '# ']) + words(r) + (r.chance(0.2) ? '\n' + r.pick(['', '~', '> ', '.X ', 'CUT TO:', '# ']) + words(r, 4) : ''))
    else if (k < 0.75) speech()
    else if (k < 0.82) { speech('left'); speech('right') }
    else if (k < 0.9) make('transition', r.pick(['CUT TO:', 'FADE OUT.', 'Slow dissolve', 'DISSOLVE TO:', 'end <']))
    else if (k < 0.95) make('action', words(r, 4), { align: 'center' })
    else make('act', r.pick(['ACT ONE', 'Part Two', 'TEASER']))
    if (r.chance(0.04)) elements[elements.length - 1].pageBreak = !elements[elements.length - 1].dual
  }
  for (const e of elements) if (!e.pageBreak) delete e.pageBreak
  return newDocument({ elements })
}

/** Emphasis per visible character; spacing carries none anyone can see. */
export const emphasis = (e: ScriptElement): string =>
  e.runs.flatMap(r => [...r.text].map(c => /\s/.test(c) ? c : c + (r.b ? 'b' : '') + (r.i ? 'i' : '') + (r.u ? 'u' : ''))).join('|')

export const outlineOf = (d: ScriptDocument) => d.elements.map(e => `${e.type}${e.dual ? ':' + e.dual : ''}: ${textOf(e)}`)

// ---- A tiny PDF writer: standard Courier faces, one text operator per run ----

export interface PdfText { x: number; y: number; text: string; bold?: boolean; italic?: boolean }
export function makePdf(pages: PdfText[][], opts: { font?: string } = {}): Uint8Array {
  const objects: string[] = []
  const face = opts.font ?? 'Courier'
  const fonts = [face, `${face}-Bold`, `${face}-Oblique`, `${face}-BoldOblique`]
  const kids = pages.map((_, i) => `${7 + i * 2} 0 R`).join(' ')
  objects.push('<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Kids[${kids}]/Count ${pages.length}>>`)
  fonts.forEach(f => objects.push(`<</Type/Font/Subtype/Type1/BaseFont/${f}/Encoding/WinAnsiEncoding>>`))
  const special: Record<string, string> = { '\u2019': '\\222', '\u201c': '\\223', '\u201d': '\\224', '\u2014': '\\227', '\u00e9': '\\351', '\u00c9': '\\311' }
  pages.forEach((items, i) => {
    const body = items.map(t => `BT /F${(t.bold ? 1 : 0) + (t.italic ? 2 : 0)} 12 Tf ${(t.x * 72).toFixed(2)} ${(792 - t.y * 72).toFixed(2)} Td (${t.text.replace(/[\\()]/g, '\\$&').replace(/[^\x20-\x7e]/g, c => special[c] ?? '?')}) Tj ET`).join('\n')
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F0 3 0 R/F1 4 0 R/F2 5 0 R/F3 6 0 R>>>>/Contents ${8 + i * 2} 0 R>>`, `<</Length ${body.length}>>\nstream\n${body}\nendstream`)
  })
  let out = '%PDF-1.4\n'
  const at = objects.map((o, i) => { const p = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return p })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`
  return Uint8Array.from(out, c => c.charCodeAt(0))
}

/** Set a script on pages the way a typical screenwriting program prints it. */
export function printPdf(doc: ScriptDocument, o: { shift?: number; numbers?: boolean; header?: string } = {}): Uint8Array {
  const shift = o.shift ?? 0
  const pages: PdfText[][] = [[]]
  let row = 0
  const PER = 54
  const put = (row: number, x: number, text: string, r: Partial<PdfText> = {}) => pages[pages.length - 1].push({ x: x + shift, y: 1.15 + row / 6, text, ...r })
  const turn = () => {
    pages.push([]); row = 0
    pages[pages.length - 1].push({ x: 7.2, y: 0.55, text: `${pages.length}.` })
    if (o.header) pages[pages.length - 1].push({ x: 1.5, y: 0.55, text: o.header })
  }
  const line = (runs: Run[], x: number) => { let c = 0; for (const r of runs) { if (r.text) put(row, x + c * 0.1, r.text, { bold: r.b, italic: r.i }); c += r.text.length } }
  for (const b of blocksOf(doc.elements)) {
    if (b.kind === 'dual') {
      const col = (list: ScriptElement[]) => list.flatMap(e => wrap(e.runs, e.type === 'character' ? 18 : 27).map(rs => ({ rs, inset: e.type === 'character' ? 0.9 : e.type === 'parenthetical' ? 0.4 : 0 })))
      const L = col(b.left), R = col(b.right)
      if (row) row++
      if (row + Math.max(L.length, R.length) > PER) turn()
      for (let i = 0; i < Math.max(L.length, R.length); i++) { if (L[i]) line(L[i].rs, 1.5 + L[i].inset); if (R[i]) line(R[i].rs, 4.6 + R[i].inset); row++ }
      continue
    }
    const e = b.left[0], s = doc.styles[e.type]
    const cols = Math.round((s.right - s.left) * 10)
    const rows = wrap(e.runs.map(r => ({ ...r, text: s.caps ? r.text.toUpperCase() : r.text })), cols)
    if (row) row += s.spaceBefore
    const speech = e.type === 'dialogue'
    if (row + Math.min(rows.length, speech ? 3 : 2) + (e.type === 'character' ? 3 : 0) > PER) turn()
    rows.forEach((rs, i) => {
      if (row >= PER - (speech && i < rows.length - 1 ? 1 : 0)) {
        if (speech) {
          put(row, 3.5, '(MORE)')
          const cue = [...doc.elements.slice(0, doc.elements.indexOf(e))].reverse().find(x => x.type === 'character')!
          turn(); put(row++, 3.5, textOf(cue).toUpperCase() + " (CONT'D)")
        } else turn()
      }
      const len = rs.reduce((n, r) => n + r.text.length, 0)
      const align = e.align ?? s.align
      const x = align === 'right' ? s.right - len / 10 : align === 'center' ? (s.left + s.right - len / 10) / 2 : s.left
      if (e.type === 'scene' && e.scene?.number && o.numbers && !i) { put(row, 0.8, e.scene.number); put(row, 7.4, e.scene.number) }
      line(rs, x)
      row++
    })
  }
  return makePdf(pages)
}

/** A long, plain, believable script for layout-dependent importers. */
export function storyScript(seed: number, scenes = 12): ScriptDocument {
  const r = rng(seed)
  const S = ['The harbor lights stutter and go out one at a time.', 'Orla counts them under her breath.', 'A gull lands on the winch and refuses to leave.', 'Nobody has touched the logbook since the storm.',
    'Beck wipes rain from the compass with his sleeve.', 'Somewhere below, a pump coughs and starts again.', 'She folds the map along the wrong crease, deliberately.', 'The radio answers with a long, patient hiss.']
  const L = ['You said the tide would wait for us.', 'It never waits. It only looks like waiting.', 'Then why is the anchor still dry?', 'Ask your brother. He is the one who painted the numbers on.', 'I am asking you.', 'Fine. Because I never dropped it.']
  const text = (from: string[], n: number) => Array.from({ length: n }, () => r.pick(from)).join(' ')
  const elements: ScriptElement[] = [el('transition', 'FADE IN:')]
  for (let i = 0; i < scenes; i++) {
    elements.push(el('scene', `${r.pick(['INT.', 'EXT.'])} ${r.pick(['PILOT HOUSE', 'DRY DOCK', 'FERRY - CAR DECK', 'NET LOFT'])} - ${r.pick(['DAY', 'NIGHT'])}`, { scene: { number: String(i + 1) } }))
    elements.push(el('action', text(S, 1 + r.int(4))))
    let previous = ''
    for (let k = 0, n = 2 + r.int(4); k < n; k++) {
      let who = r.pick(['ORLA', 'BECK', 'HARBOR MASTER', 'IMAN'])
      if (who === previous) who = who === 'ORLA' ? 'BECK' : 'ORLA'
      previous = who
      elements.push(el('character', who + (r.chance(0.2) ? ' (O.S.)' : '')))
      if (r.chance(0.3)) elements.push(el('parenthetical', '(' + r.pick(['beat', 'not looking up', 'to the gull']) + ')'))
      elements.push(el('dialogue', text(L, 1 + r.int(4))))
      if (r.chance(0.35)) elements.push(el('action', text(S, 1 + r.int(2))))
    }
    if (r.chance(0.25)) elements.push(el('transition', 'CUT TO:'))
  }
  return newDocument({ elements })
}
