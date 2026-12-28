/**
 * Pagination.
 *
 * Grid: 10 characters per inch, `page.linesPerInch` (6) lines per inch, Courier 12pt.
 * Page standard: every full line that fits between the margins. US Letter with 1in margins
 * is exactly 54 lines; A4 is 58. Running heads print in the top margin and are not counted.
 *
 * Nothing here touches the DOM. Line breaks reproduce Chromium's for `white-space: pre-wrap;
 * overflow-wrap: break-word`, so the editor, the page count and the PDF always agree.
 */
import { printing, styleOf } from './model'
import type { ScriptDocument, ScriptElement, ElementStyle, LockedPage, Run } from './model'

/** One printed line. `from`/`to` are character offsets into the element's live text. */
export interface LaidLine {
  kind: 'text' | 'blank' | 'more' | 'contd' | 'sceneBottom' | 'sceneTop'
  elementId: string | null
  type: ElementStyle | null
  elementType: ScriptElement['type'] | null
  /** Text as printed: capitals applied, automatic (CONT'D) included, tracked deletions left out. */
  runs: Run[]
  from: number
  to: number
  /** Column from the left edge of the paper, in characters (10 per inch). */
  col: number
  /** Line index from the top margin. Fractional when an element uses 1.5 line spacing. */
  row: number
  dual?: 'left' | 'right'
  sceneNumber?: string
  /** Revision set to mark in the margin, 0 = none. */
  rev: number
}
export interface LaidPage {
  index: number
  /** Printed label: "12", "12A". */
  label: string
  lines: LaidLine[]
  /** Highest revision set on the page, 0 = unrevised. Picks the paper color. */
  rev: number
  /** On a page added after locking: the revision sets whose changes pushed text onto it. It is new to the crew even if no line on it changed. */
  pushedBy?: number[]
  /** Lines left empty at the bottom. */
  spare: number
}
/** Where a page starts inside the document, for drawing breaks in the editor. */
export interface PageBreak {
  /** Label of the page that starts here. */
  label: string
  pageIndex: number
  elementId: string
  /** Character offset (live text) inside the element; 0 = before it. */
  offset: number
  /** Unused lines on the page that just ended, before its bottom margin. */
  spare: number
  /** Text printed around the break. */
  more?: string
  contd?: string
  sceneBottom?: string
  sceneTop?: string
  /** A dual dialogue block taller than a page also breaks here in its right column. */
  dualRight?: { elementId: string; offset: number }
}
export interface Layout {
  pages: LaidPage[]
  breaks: PageBreak[]
  /** Page label by element id (page the element starts on). */
  pageOf: Map<string, string>
  pageIndexOf: Map<string, number>
  linesPerPage: number
  /** Total length in eighths of a page. */
  eighths: number
  /** (CONT'D) shown automatically after these character cues. */
  autoContd: Set<string>
  lineCount: Map<string, number>
}

/* ------------------------------------------------------------------ line breaking */

/**
 * Break classes measured in Chromium: characters in one row behave identically on both sides
 * of a line-break decision. BREAK[a][b] === '1' means a line may end between a and b.
 */
const CLASSES = [
  '!}', '"', '#&*=>~', '$', '%', "'", '([{', '),.:;]', '+\\', '-', '/',
  '0', '<', '?', '|',
  '\u00e9', '\u05d0', '\u2013\u00ad\u2010\u2012', '\u2014', '\u2026\u3001\u3002\u300d\u30fb\uff01\uff1a\uff09\uff1f\uff0c\uff0e\u300b\u300f\u3011\u3009',
  '\u2018\u2019\u201c\u201d\u2039\u203a\u00ab\u00bb', '\u201a\u201e\u00bf\u00a1', '\u00a0\u2011\u202f\u2060\ufeff',
  '\u4e2d', '\u300c\uff08\u00b4\u300a\u300e\u3010\u3008', '\uff05\u00b0\u2032\u2033\u2030\u00a2', '\u20ac\u00a3\u00a5\u2212\u2116\u00b1',
  '\u200b', '\u3000',
]
const BREAK = [
  '00000010000010011010010111100', '00000010000010000000000000000', '00000010000010000010000110000',
  '00000000000000000010010011100', '00000010000010000010010111100', '00000000000000000000000000000',
  '00000000000000000000000000000', '00000010000010000010010111100', '00000010000010000010010011100',
  '01101110110110111010011111100', '00000000000000010010010111100', '00000000000000000010000110000',
  '00000000000000000010000110000', '00111010110110111010010111100', '00000010000010011010011111100',
  '00000000000000000010000110000', '00000000000000000010000110000', '00111010100110011010011111100',
  '00111010100110011000010111100', '00111010100110011010010111100', '00000000000000000000000000000',
  '00000000000000000000000000000', '00000000000000000000000000000', '00110010100110011010010110100',
  '00000000000000000000000000000', '00011010100000000010010111100', '00011010100000000010010011100',
  '11111111111111111111111111100', '00111010100110011010011111100',
].map(r => Uint8Array.from(r, c => +c))
const C_ALNUM = 11, C_LETTER = 15, C_HYPHEN = 9, C_HEBREW = 16, C_IDEO = 23, C_DASH = 17, C_GLUE = 22, C_ZWSP = 27
const C_SPACE = 100, C_NEWLINE = 101
const ASCII_CLASS = new Uint8Array(128).fill(C_ALNUM)
const OTHER_CLASS = new Map<number, number>()
CLASSES.forEach((chars, k) => {
  for (const ch of chars) {
    const c = ch.codePointAt(0)!
    if (c < 128) ASCII_CLASS[c] = k
    else OTHER_CLASS.set(c, k)
  }
})
ASCII_CLASS[32] = C_SPACE
ASCII_CLASS[9] = C_SPACE
ASCII_CLASS[10] = C_NEWLINE

const isWide = (c: number): boolean => c >= 0x1100 && (
  c <= 0x115f || (c >= 0x2e80 && c <= 0x303e) || (c >= 0x3041 && c <= 0x33ff) || (c >= 0x3400 && c <= 0x4dbf) ||
  (c >= 0x4e00 && c <= 0x9fff) || (c >= 0xa000 && c <= 0xa4cf) || (c >= 0xa960 && c <= 0xa97f) || (c >= 0xac00 && c <= 0xd7a3) ||
  (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe6f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6) ||
  (c >= 0x1f000 && c <= 0x1faff) || (c >= 0x20000 && c <= 0x3fffd))
const MARK = /^[\p{M}\p{Emoji_Modifier}\u200c\u200d\ufe00-\ufe0f]$/u
const EMOJI = /^\p{Emoji_Presentation}$/u
const isFlag = (c: number) => c >= 0x1f1e6 && c <= 0x1f1ff

function classOf(c: number, ch: string): number {
  if (c < 128) return ASCII_CLASS[c]
  const k = OTHER_CLASS.get(c)
  if (k !== undefined) return k
  if (c < 0x250) return C_LETTER
  if (c >= 0x590 && c <= 0x5ff) return C_HEBREW
  if (isWide(c) || EMOJI.test(ch)) return C_IDEO
  return C_LETTER
}

/** Longest hyphen run kept in one piece; anything longer is a drawn rule and wraps like a word. */
const MAX_HYPHENS = 20
/**
 * Runs of two or more hyphens, as [from, to) offsets. They never split across lines. An editor gets
 * the same line breaks by wrapping each range in an inline element with `white-space: nowrap`.
 * Where formatting changes inside a run, its [from, to - 1) part also needs `::after { content: "\\2060" }`
 * (a word joiner), because Chromium may break between two neighbouring nowrap elements.
 */
export function hyphenRuns(text: string): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = []
  if (!text.includes('--')) return out
  for (const m of text.matchAll(/-{2,}/g)) if (m[0].length <= MAX_HYPHENS) out.push({ from: m.index, to: m.index + m[0].length })
  return out
}

/** Text split into units that never separate: one per character, or per emoji / base plus marks. */
interface Units { n: number; start: Int32Array; width: Uint8Array; cls: Uint8Array; digit: Uint8Array; sym: Uint8Array; dashes: Uint8Array }
function unitsOf(text: string): Units {
  const len = text.length
  const start = new Int32Array(len + 1), width = new Uint8Array(len), cls = new Uint8Array(len), digit = new Uint8Array(len), sym = new Uint8Array(len), dashes = new Uint8Array(len)
  const runs = hyphenRuns(text)
  let nextRun = 0
  let n = 0, joined = false, flags = 0
  for (let i = 0; i < len;) {
    const c = text.charCodeAt(i)
    if (nextRun < runs.length && runs[nextRun].from === i) {
      const { to } = runs[nextRun++]
      start[n] = i; width[n] = to - i; cls[n] = C_HYPHEN; dashes[n] = 1
      n++; i = to; joined = false; flags = 0
      continue
    }
    if (c < 128) {
      start[n] = i; width[n] = c === 10 ? 0 : 1; cls[n] = ASCII_CLASS[c]
      if (c >= 48 && c <= 57) digit[n] = 1
      else if (c === 64 || (c >= 94 && c <= 96)) sym[n] = 1
      n++; i++; joined = false; flags = 0
      continue
    }
    const cp = text.codePointAt(i)!, ch = String.fromCodePoint(cp), size = ch.length
    const flag = isFlag(cp)
    if (n && cls[n - 1] < C_SPACE && (joined || MARK.test(ch) || (flag && flags % 2 === 1))) {
      if (cp === 0xfe0f) width[n - 1] = 2
      joined = cp === 0x200d
      flags = flag ? flags + 1 : flags
    } else {
      start[n] = i
      cls[n] = classOf(cp, ch)
      width[n] = cp === 0xad || cp === 0x200b || cp === 0x2060 || cp === 0xfeff || MARK.test(ch) ? 0 : isWide(cp) || EMOJI.test(ch) ? 2 : 1
      n++; joined = false; flags = flag ? 1 : 0
    }
    i += size
  }
  start[n] = len
  return { n, start, width, cls, digit, sym, dashes }
}

/** Classes that read as a letter after a leading dash: " \u2013word" stays together. */
const WORDLIKE = new Set([2, C_ALNUM, 12, C_LETTER, C_HEBREW])

/** May a line that began at unit ls end just before unit i (i > ls)? */
function canBreak(u: Units, i: number, ls = 0): boolean {
  const a = u.cls[i - 1], b = u.cls[i]
  if (b === C_SPACE || b === C_NEWLINE) return false
  if (a === C_SPACE) return true
  if (a === C_HYPHEN && u.digit[i]) return !u.dashes[i - 1] && i - 2 >= ls && u.cls[i - 2] === C_ALNUM && !u.sym[i - 2]
  if ((a === C_DASH && u.width[i - 1] && !u.digit[i] && WORDLIKE.has(b)) || (a === C_HYPHEN && !u.dashes[i - 1] && (b === C_LETTER || b === C_HEBREW))) {
    const before = i - 1 > ls ? u.cls[i - 2] : C_SPACE
    if (before >= C_SPACE || before === C_GLUE || before === C_ZWSP) return false
  }
  return BREAK[a][b] === 1
}

/** A wrapped line. Offsets are into the live text handed to `wrapRuns`. */
export interface WrappedLine {
  runs: Run[]
  from: number
  to: number
  /** Columns used, trailing spaces not counted. */
  width: number
  /** Highest revision set on the line. */
  rev: number
}

const isDeleted = (r: Run) => r.change?.kind === 'del'

/**
 * Wrap formatted text to a column exactly `cols` characters wide. Tracked deletions are skipped.
 * Trailing spaces stay on their line; a newline belongs to neither line.
 */
export function wrapRuns(input: Run[], cols: number, caps = false): WrappedLine[] {
  cols = Math.max(1, Math.floor(cols + 1e-6))
  const runs: Run[] = []
  let text = ''
  let map: number[] | null = null
  let live = 0
  for (const r of input) {
    if (isDeleted(r) || !r.text) continue
    let t = r.text
    if (caps) {
      const up = t.toUpperCase()
      if (up.length !== t.length || map) {
        // Capitals can be longer than the letter typed; remember where each one came from.
        if (!map) { map = []; for (let i = 0; i < text.length; i++) map.push(i) }
        let out = '', at = live
        for (const ch of t) {
          const U = ch.toUpperCase()
          for (let k = 0; k < U.length; k++) map.push(U.length === ch.length ? at + k : at)
          out += U; at += ch.length
        }
        live += t.length
        t = out
      } else { live += t.length; t = up }
    } else live += t.length
    runs.push(t === r.text ? r : { ...r, text: t })
    text += t
  }
  if (map) map.push(live)
  const lines: WrappedLine[] = []
  let ri = 0, rs = 0
  const push = (a: number, b: number, width: number) => {
    const out: Run[] = []
    let rev = 0
    while (ri < runs.length && rs + runs[ri].text.length <= a) rs += runs[ri++].text.length
    for (let k = ri, s = rs; k < runs.length && s < b; s += runs[k++].text.length) {
      const r = runs[k], x = Math.max(a, s) - s, y = Math.min(b, s + r.text.length) - s
      if (y <= x) continue
      out.push(x === 0 && y === r.text.length ? r : { ...r, text: r.text.slice(x, y) })
      if (r.rev && r.rev > rev) rev = r.rev
    }
    lines.push({ runs: out, from: map ? map[a] : a, to: map ? map[b] : b, width, rev })
  }
  if (!text) return [{ runs: [], from: 0, to: 0, width: 0, rev: 0 }]
  const u = unitsOf(text)
  let ls = 0, lastBreak = -1, width = 0, solid = 0
  for (let i = 0; i < u.n;) {
    const c = u.cls[i]
    if (c === C_NEWLINE) {
      push(u.start[ls], u.start[i], solid)
      i++; ls = i; lastBreak = -1; width = solid = 0
      if (i === u.n) push(text.length, text.length, 0)
      continue
    }
    if (c === C_SPACE) { width++; i++; continue }
    if (i > ls && canBreak(u, i, ls)) lastBreak = i
    if (width + u.width[i] > cols && i > ls) {
      const at = lastBreak > ls ? lastBreak : i
      push(u.start[ls], u.start[at], measure(u, ls, at))
      i = ls = at; lastBreak = -1; width = solid = 0
      continue
    }
    width += u.width[i]; solid = width; i++
  }
  if (ls < u.n) push(u.start[ls], text.length, solid)
  return lines
}
function measure(u: Units, a: number, b: number): number {
  while (b > a && u.cls[b - 1] === C_SPACE) b--
  let w = 0
  for (let i = a; i < b; i++) w += u.width[i]
  return w
}

/** Printed width of a string in columns. */
export function textWidth(text: string): number {
  const u = unitsOf(text)
  let w = 0
  for (let i = 0; i < u.n; i++) w += u.width[i]
  return w
}

/** Characters that fit on one line of an element style. */
export const columnsFor = (style: ElementStyle): number => Math.max(1, Math.floor((style.right - style.left) * 10 + 1e-6))

/** Column box of an element inside a dual dialogue block, in characters from the paper's left edge. */
export function dualColumns(doc: Pick<ScriptDocument, 'styles'>, type: ScriptElement['type'], side: 'left' | 'right'): { col: number; cols: number } {
  const body = doc.styles.action
  const half = Math.max(8, Math.floor((columnsFor(body) - 2) / 2))
  const base = body.left * 10 + (side === 'right' ? half + 2 : 0)
  const inset = type === 'character' ? Math.floor(half * 0.28) : type === 'parenthetical' ? Math.floor(half * 0.12) : 0
  const outset = type === 'parenthetical' ? inset : 0
  return { col: tidy(base + inset), cols: half - inset - outset }
}
const tidy = (n: number) => Math.round(n * 1000) / 1000

/* ------------------------------------------------------------------ cached wrapping */

const cache = new WeakMap<ScriptElement, Map<string, WrappedLine[]>>()
const liveCache = new WeakMap<ScriptElement, { runs: Run[]; text: string }>()
function liveOf(e: ScriptElement): { runs: Run[]; text: string } {
  let v = liveCache.get(e)
  if (!v) {
    const runs = e.runs.some(isDeleted) ? e.runs.filter(r => !isDeleted(r)) : e.runs
    liveCache.set(e, v = { runs, text: runs.length === 1 ? runs[0].text : runs.map(r => r.text).join('') })
  }
  return v
}
function sliceRuns(runs: Run[], from: number, to: number): Run[] {
  const out: Run[] = []
  let s = 0
  for (const r of runs) {
    const a = Math.max(from, s) - s, b = Math.min(to, s + r.text.length) - s
    if (b > a) out.push({ ...r, text: r.text.slice(a, b) })
    s += r.text.length
  }
  return out
}
/** Wrap live text [from, to) of an element, plus printed-only text after it. Offsets stay absolute. */
function wrapped(e: ScriptElement, cols: number, caps: boolean, from: number, to: number, suffix: string): WrappedLine[] {
  let m = cache.get(e)
  if (!m) cache.set(e, m = new Map())
  const key = cols + (caps ? 'C' : 'c') + from + ':' + to + suffix
  let v = m.get(key)
  if (v) return v
  const live = liveOf(e)
  const whole = from === 0 && to === live.text.length
  let runs = whole ? live.runs : sliceRuns(live.runs, from, to)
  if (suffix) runs = [...runs, { text: suffix }]
  v = wrapRuns(runs, cols, caps)
  if (from || suffix) v = v.map(l => ({ ...l, from: Math.min(to, l.from + from), to: Math.min(to, l.to + from) }))
  if (m.size > 24) m.clear()
  m.set(key, v)
  return v
}

/* ------------------------------------------------------------------ cues */

/** Character name without extensions: "JOE (V.O.) (CONT'D)" gives "JOE". */
const cueName = (text: string) => text.replace(/\([^)]*\)?/g, '').replace(/\s+/g, ' ').trim().toUpperCase()
const CONTD = /\(\s*cont(?:['\u2018\u2019]?d|inued|inuing)?\s*\.?\s*\)/i

/* ------------------------------------------------------------------ blocks */

type Kind = ScriptElement['type']
interface Piece {
  e: ScriptElement
  i: number
  style: ElementStyle
  col: number
  cols: number
  caps: boolean
  suffix: string
  from: number
  to: number
  lines: WrappedLine[]
  /** Rows per line. */
  h: number
  space: number
  /** Character cue this speech belongs to. */
  cue: ScriptElement | null
  /** Heading of the scene this belongs to. */
  scene: ScriptElement | null
}
interface Column { side: 'left' | 'right'; pieces: Piece[]; rows: number; contd: ScriptElement | null; more: boolean }
interface Item {
  first: Piece
  columns: [Column, Column] | null
  rows: number
  space: number
  forced: boolean
  /** Index into the locked page groups when a frozen page opens here. */
  group: number
}

const KEEP_NEXT = new Set<Kind>(['scene', 'shot', 'character', 'act'])
const SPEECH = new Set<Kind>(['parenthetical', 'dialogue', 'lyrics'])
const FLOWS = new Set<Kind>(['action', 'dialogue', 'general', 'lyrics', 'castlist'])
const SENTENCE = new Set<Kind>(['action', 'dialogue', 'general'])
const isOmitted = (e: ScriptElement) => e.type === 'scene' && !!e.scene?.omitted

/** How bad it is to end a page between two pieces; 0 is fine. */
function seam(a: Piece, b: Piece, beforeA: Piece | null): number {
  if (a.e.type === 'character') return 30
  if (a.e.type === 'parenthetical' && SPEECH.has(b.e.type)) return 30
  if (a.e === b.e) return 0
  if (KEEP_NEXT.has(a.e.type) && !isOmitted(a.e)) return 20
  if (b.e.type === 'transition') return 20
  if (SPEECH.has(a.e.type) && SPEECH.has(b.e.type) && a.lines.length < 2 && beforeA?.e.type === 'character') return 10
  return 0
}
const splitCost = (p: Piece, headLines: number): number =>
  !FLOWS.has(p.e.type) ? 20 : headLines < 2 || p.lines.length - headLines < 2 ? 10 : 0

function cut(p: Piece, offset: number): [Piece, Piece] {
  const end = liveOf(p.e).text[offset - 1] === '\n' ? offset - 1 : offset
  return [
    { ...p, to: end, suffix: '', lines: wrapped(p.e, p.cols, p.caps, p.from, end, '') },
    { ...p, from: offset, space: 0, lines: wrapped(p.e, p.cols, p.caps, offset, p.to, p.suffix) },
  ]
}

const ABBREV = /(?:^|[\s("'\u201c\u2018])(?:mr|mrs|ms|dr|st|sr|jr|prof|gen|col|sgt|lt|capt|rev|hon|no|vs|etc|int|ext|e\.g|i\.e|a\.m|p\.m|[a-z])\.$/i
/** Offsets where a new sentence begins. */
function sentenceStarts(text: string): number[] {
  const out: number[] = []
  const re = /(?<![.!?\u2026])[.!?\u2026]+["'\u201d\u2019)\]]*[ \t\n]+/g
  for (let m; (m = re.exec(text));) {
    const at = m.index + m[0].length
    if (at >= text.length || /\p{Ll}/u.test(text[at])) continue
    if (m[0].startsWith('.') && ABBREV.test(text.slice(Math.max(0, m.index - 12), m.index + 1))) continue
    out.push(at)
  }
  return out
}
/** Lines a page may give up to end on a whole sentence. */
const SENTENCE_REACH = 4
function sentenceCut(p: Piece, headLines: number): number {
  const limit = p.lines[headLines - 1].to
  const starts = sentenceStarts(liveOf(p.e).text)
  for (let k = starts.length - 1; k >= 0; k--) {
    const s = starts[k]
    if (s > limit) continue
    let used = 0
    while (used < headLines && p.lines[used].from < s) used++
    if (used < 2 || headLines - used > SENTENCE_REACH) break
    if (wrapped(p.e, p.cols, p.caps, s, p.to, p.suffix).length >= 2) return s
  }
  return limit
}

/* ------------------------------------------------------------------ locked pages */

interface Group { labels: string[] }
const suffixUp = (s: string): string => {
  if (!s) return 'A'
  const last = s.charCodeAt(s.length - 1)
  return last < 90 ? s.slice(0, -1) + String.fromCharCode(last + 1) : suffixUp(s.slice(0, -1)) + 'A'
}
/**
 * The next free label after `prev`: 12 gives 12A, 12A gives 12B, 12Z gives 12AA.
 * When that is taken (inserting between 12 and 12A) letters are doubled: 12AA, 12AB.
 */
export function insertLabel(prev: string, used: Set<string>): string {
  const m = /^(.*?\d)([A-Za-z]*)$/.exec(prev)
  const base = m ? m[1] : prev, suffix = m ? m[2].toUpperCase() : ''
  const next = base + suffixUp(suffix)
  if (!used.has(next)) return next
  const root = suffix || 'A'
  for (let s = 'A'; ; s = suffixUp(s)) if (!used.has(base + root + s)) return base + root + s
}
function rangeLabel(a: string, b: string): string {
  const from = a.split('-')[0], to = b.split('-').pop()!
  return from === to ? from : from + '-' + to
}
/** Find where each frozen page now starts. Pages whose anchor is gone fold into the page before. */
function resolveLocks(doc: ScriptDocument, elements: ScriptElement[]): { groups: Group[]; at: Map<number, { offset: number; group: number }[]> } {
  const index = new Map(elements.map((e, i) => [e.id, i]))
  // Outline text prints nowhere, so a page anchored to it opens with the next printed line.
  const beside = new Map<string, number>()
  if (elements !== doc.elements) for (let n = 0, k = 0; k < doc.elements.length; k++) if (doc.elements[k].type === 'outline') beside.set(doc.elements[k].id, n); else n++
  const inside = (i: number) => {
    const e = elements[i], p = elements[i - 1]
    return !!e.dual && !!p?.dual && !(p.dual === 'right' && e.dual === 'left')
  }
  let last = { i: -1, offset: 0 }
  const pos = doc.lockedPages.map(l => {
    let i = index.get(l.elementId) ?? beside.get(l.elementId) ?? -1
    if (i < 0 || i >= elements.length) return null
    let offset = beside.has(l.elementId) ? 0 : Math.max(0, l.offset || 0)
    const text = liveOf(elements[i]).text
    // A page may open with the empty line after a final newline; that is still inside the element.
    if (offset > text.length || (offset > 0 && offset === text.length && !text.endsWith('\n'))) { i++; offset = 0 }
    if (i >= elements.length || (i === 0 && offset === 0) || inside(i) || (offset > 0 && elements[i].dual)) return null
    if (offset) {
      // Untouched text keeps its exact break, even inside a word too long for the line.
      const e = elements[i], style = styleOf(doc, e)
      const from = last.i === i ? last.offset : 0
      const lines = wrapped(e, columnsFor(style), !!style.caps, from, text.length, '')
      if (!lines.some(x => x.from === offset)) offset = wordStart(text, offset)
    }
    return last = { i, offset }
  })
  // Longest increasing run, so moving one page's text does not disturb every other page.
  const cmp = (a: { i: number; offset: number }, b: { i: number; offset: number }) => a.i - b.i || a.offset - b.offset
  const tails: number[] = [], prev: number[] = []
  pos.forEach((p, k) => {
    if (!p || k === 0) return
    let lo = 0, hi = tails.length
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cmp(pos[tails[mid]]!, p) < 0) lo = mid + 1; else hi = mid }
    prev[k] = lo ? tails[lo - 1] : -1
    tails[lo] = k
  })
  const keep = new Set<number>()
  for (let k = tails.length ? tails[tails.length - 1] : -1; k >= 0; k = prev[k]) keep.add(k)
  const groups: Group[] = []
  const at = new Map<number, { offset: number; group: number }[]>()
  doc.lockedPages.forEach((l, k) => {
    if (k && !keep.has(k)) { groups[groups.length - 1].labels.push(l.label); return }
    groups.push({ labels: [l.label] })
    if (!k) return
    const p = pos[k]!
    at.set(p.i, [...(at.get(p.i) ?? []), { offset: p.offset, group: groups.length - 1 }])
  })
  return { groups, at }
}
function wordStart(text: string, offset: number): number {
  const u = unitsOf(text)
  let i = 0
  while (i < u.n && u.start[i] < offset) i++
  for (let k = i; k > 0; k--) if (k < u.n && (u.cls[k - 1] === C_NEWLINE || canBreak(u, k))) return u.start[k]
  return offset
}

/* ------------------------------------------------------------------ pagination */

export interface LayoutOptions {
  /** Paginate freely even when pages are locked. */
  ignoreLocks?: boolean
}
const EPS = 1e-6

export function layoutScript(doc: ScriptDocument, opts: LayoutOptions = {}): Layout {
  const { page, styles, mores } = doc
  const elements = printing(doc.elements)
  const cap = Math.max(1, Math.floor((page.height - page.top - page.bottom) * (page.linesPerInch || 6) + EPS))
  const locks = !opts.ignoreLocks && doc.lockedPages.length ? resolveLocks(doc, elements) : null
  const autoContd = new Set<string>()

  /* Speakers and scenes. */
  const items: Item[] = []
  const rowsOf = (p: Piece) => p.lines.length * p.h
  let scene: ScriptElement | null = null
  let cue: ScriptElement | null = null
  let lastSpeaker = ''
  const pieceOf = (e: ScriptElement, i: number, side?: 'left' | 'right', speaker = lastSpeaker): Piece => {
    const style = styleOf(doc, e)
    const box = side ? dualColumns(doc, e.type, side) : null
    let suffix = ''
    let text = liveOf(e).text
    if (e.type === 'character') {
      const name = cueName(text)
      if (mores.autoCharacterContd && name && name === speaker && !CONTD.test(text)) {
        autoContd.add(e.id)
        suffix = ' ' + mores.contdText
      }
    }
    const cols = box ? box.cols : columnsFor(style), caps = !!style.caps
    const lines = isOmitted(e) ? [{ runs: [{ text: 'OMITTED' }], from: 0, to: 0, width: 7, rev: maxRev(e) }]
      : wrapped(e, cols, caps, 0, text.length, suffix)
    return { e, i, style, col: box ? box.col : tidy(style.left * 10), cols, caps, suffix, from: 0, to: isOmitted(e) ? 0 : text.length,
      lines, h: style.lineSpacing || 1, space: Math.max(0, style.spaceBefore || 0), cue: null, scene }
  }
  const single = (p: Piece, forced: boolean, group: number): Item =>
    ({ first: p, columns: null, rows: rowsOf(p), space: p.space, forced, group })

  for (let i = 0; i < elements.length;) {
    const e = elements[i]
    const anchors = locks?.at.get(i) ?? []
    const forced = i > 0 && !!(e.pageBreak || styleOf(doc, e).startsPage)
    if (e.dual) {
      const sides: [Piece[], Piece[]] = [[], []]
      const start = i, speaker = lastSpeaker
      let seenRight = false
      for (; i < elements.length && elements[i].dual; i++) {
        const side = elements[i].dual!
        if (side === 'right') seenRight = true
        else if (seenRight) break
        const p = pieceOf(elements[i], i, side, speaker)
        const col = sides[side === 'left' ? 0 : 1]
        const before = col[col.length - 1]
        if (elements[i].type === 'character') p.cue = elements[i]
        else if (SPEECH.has(elements[i].type)) p.cue = before?.cue ?? null
        col.push(p)
      }
      const column = (pieces: Piece[], side: 'left' | 'right'): Column =>
        ({ side, pieces, rows: columnRows(pieces), contd: null, more: false })
      const columns: [Column, Column] = [column(sides[0], 'left'), column(sides[1], 'right')]
      const first = sides[0][0] ?? sides[1][0]
      items.push({ first, columns, rows: Math.max(columns[0].rows, columns[1].rows), space: first.space, forced,
        group: anchors.find(a => a.offset === 0)?.group ?? -1 })
      cue = null
      lastSpeaker = ''
      if (i === start) i++
      continue
    }
    if (e.type === 'scene') { scene = e; lastSpeaker = '' }
    const p = pieceOf(e, i)
    if (e.type === 'character') { cue = e; lastSpeaker = cueName(liveOf(e).text) }
    else if (!SPEECH.has(e.type)) {
      cue = null
      if (e.type !== 'action' && e.type !== 'shot') lastSpeaker = ''
    }
    p.cue = cue
    let rest = p, group = -1, f = forced
    for (const a of anchors) {
      if (a.offset === 0) { group = a.group; continue }
      const [head, tail] = cut(rest, a.offset)
      items.push(single(head, f, group))
      rest = tail; group = a.group; f = false
    }
    items.push(single(rest, f, group))
    i++
  }

  /* Fill pages. */
  const pages: LaidPage[] = []
  const breaks: PageBreak[] = []
  const pageIndexOf = new Map<string, number>()
  const lineCount = new Map<string, number>()
  const groupStart: number[] = [0]
  interface Break {
    /** Next page opens with items[k], or with `tail` in its place. */
    k: number
    head: Item | null
    tail: Item | null
    row: number
    cost: number
    more: ScriptElement | null
    scene: ScriptElement | null
    split: number
  }
  let at = 0
  let carry: Item | null = null
  let topCue: ScriptElement | null = null
  let topScene: ScriptElement | null = null
  let sceneRuns = 0
  const moreRows = mores.dialogueMore ? 1 : 0

  do {
    // What the page opens with, before any script text.
    const page: LaidPage = { index: pages.length, label: '', lines: [], rev: 0, spare: 0 }
    let top = 0
    const roomy = cap >= 8
    const br: PageBreak | null = breaks.length === pages.length && pages.length ? breaks[breaks.length - 1] : null
    if (topScene && roomy) {
      const text = mores.sceneTopText + (sceneRuns > 1 ? ` (${sceneRuns})` : '')
      page.lines.push(furniture('sceneTop', text, topScene, tidy(styles.scene.left * 10), 0, styles.scene))
      if (br) br.sceneTop = text
      top = 2
    }
    if (topCue && mores.dialogueContd && roomy) {
      const text = contdLine(topCue)
      page.lines.push(furniture('contd', text, topCue, tidy(styles.character.left * 10), top, styles.character))
      if (br) br.contd = text
      top += 1
    }

    // Walk forward, noting every place the page could end.
    const fits: Break[] = [], tight: Break[] = []
    let row = top
    let chosen: Break | null = null
    let done = true
    const offer = (b: Break) => {
      const need = (b.more ? moreRows : 0) + (b.scene ? 2 : 0)
      ;(b.row + need <= cap + EPS ? fits : tight).push(b)
    }
    let prev: Item | null = null, prevPrev: Item | null = null
    for (let k = at; k < items.length; k++) {
      const it: Item = k === at && carry ? carry : items[k]
      if (prev) {
        const a = prev.first, b = it.first
        const b0: Break = { k, head: null, tail: null, row, split: 0,
          cost: prev.columns ? (b.e.type === 'transition' ? 20 : 0) : seam(a, b, prevPrev && !prevPrev.columns ? prevPrev.first : null),
          more: !it.columns && !prev.columns && b.cue && b.cue === a.cue && SPEECH.has(b.e.type) ? b.cue : null,
          scene: continues(a, b) }
        const before = fits.length
        offer(b0)
        if (it.forced || it.group >= 0) {
          if (fits.length > before) chosen = b0
          else if (row <= cap + EPS && !fits.length) chosen = { ...b0, more: null, scene: null }
          done = false
          break
        }
      }
      const y = row + (prev ? it.space : 0)
      if (y + it.rows <= cap + EPS && !it.columns) {
        // Whole element fits; its inner lines are still possible page ends.
        innerBreaks(it.first, k, y, it.first.lines.length - 1)
        row = y + it.rows
      } else if (y + it.rows <= cap + EPS) {
        // The block fits, but a (CONTINUED) after it might not: then it may have to split as well.
        const inScene = continues(it.first, it.first)
        if (inScene && y + it.rows + 2 > cap + EPS && cap - y > 2) offerSplit(it, k, y, cap - y - 2, 15, inScene, false)
        row = y + it.rows
      } else if (it.columns) {
        done = false
        // Moving the block whole comes first; splitting it still beats leaving its heading or cue behind.
        const inScene = continues(it.first, it.first)
        const room = cap - y - (inScene ? 2 : 0)
        const tall = it.rows > cap && room >= 8
        if (room >= 1 || !prev) offerSplit(it, k, y, Math.max(1, room), !prev || tall ? 0 : 15, inScene, !prev)
        break
      } else {
        done = false
        innerBreaks(it.first, k, y, Math.min(it.first.lines.length - 1, Math.floor((cap - y + EPS) / it.first.h)))
        break
      }
      prevPrev = prev
      prev = it
    }
    function offerSplit(it: Item, k: number, y: number, room: number, cost: number, scene: ScriptElement | null, must: boolean) {
      const s = splitDual(it, room, must)
      if (s) offer({ k, head: s[0], tail: s[1], row: y + s[0].rows, cost, more: null, scene, split: 0 })
    }
    function innerBreaks(p: Piece, k: number, y: number, max: number) {
      for (let n = 1; n <= max; n++)
        offer({ k, head: null, tail: null, row: y + n * p.h, cost: splitCost(p, n), split: n,
          more: SPEECH.has(p.e.type) ? p.cue : null, scene: continues(p, p) })
    }

    if (!done && !chosen) {
      const best = (list: Break[]) => list.reduce<Break | null>((b, c) => (!b || c.cost < b.cost || (c.cost === b.cost && c.row >= b.row) ? c : b), null)
      chosen = best(fits)
      if (!chosen) {
        chosen = best(tight)
        if (chosen) chosen = { ...chosen, more: null, scene: null }
      }
      if (!chosen) {
        // Not even one line fits: print one anyway so the script always moves forward.
        const p: Piece = (carry ?? items[at]).first
        chosen = p.lines.length > 1
          ? { k: at, head: null, tail: null, row: top + p.h, cost: 99, split: 1, more: null, scene: null }
          : { k: at + 1, head: null, tail: null, row: top + p.h, cost: 99, split: 0, more: null, scene: null }
        if (chosen.k >= items.length) { chosen = null; done = true }
      }
    }
    if (chosen?.split) {
      const it = chosen.k === at && carry ? carry : items[chosen.k]
      const p = it.first
      const offset = doc.page.breakAtSentences && SENTENCE.has(p.e.type) && !splitCost(p, chosen.split)
        ? sentenceCut(p, chosen.split) : p.lines[chosen.split - 1].to
      const [head, tail] = cutAtLine(p, chosen.split, offset)
      chosen.row -= (chosen.split - head.lines.length) * p.h
      chosen.head = { ...single(head, false, -1), space: it.space }
      chosen.tail = single(tail, false, -1)
    }

    // Lay the lines down.
    const end = chosen ? chosen.k + (chosen.head ? 1 : 0) : items.length
    let y = top
    for (let k = at; k < end; k++) {
      const it: Item = chosen?.head && k === chosen.k ? chosen.head : k === at && carry ? carry : items[k]
      if (k > at) {
        for (let s = 0; s + 1 <= it.space + EPS; s++)
          page.lines.push({ kind: 'blank', elementId: it.first.e.id, type: it.first.style, elementType: it.first.e.type,
            runs: [], from: it.first.from, to: it.first.from, col: it.first.col, row: tidy(y + s), rev: 0 })
        y += it.space
      }
      if (it.columns) for (const c of it.columns) layColumn(page, c, y)
      else layPiece(page, it.first, y)
      y += it.rows
    }
    let more = '', sceneBottom = ''
    if (chosen?.more && mores.dialogueMore) {
      more = mores.moreText
      page.lines.push(furniture('more', more, chosen.more, tidy(styles.character.left * 10), y, styles.character))
      y += 1
    }
    if (chosen?.scene) {
      sceneBottom = mores.sceneBottomText
      const right = styles.action.right * 10
      page.lines.push(furniture('sceneBottom', sceneBottom, chosen.scene, tidy(right - textWidth(sceneBottom)), y + 1, styles.scene))
      y += 2
    }
    page.spare = Math.max(0, tidy(cap - y))
    for (const l of page.lines) if (l.rev > page.rev) page.rev = l.rev
    pages.push(page)

    if (!chosen) break
    const next = chosen.tail ?? items[chosen.k]
    const opener = next.columns ? (next.columns[0].pieces[0] ?? next.columns[1].pieces[0]) : next.first
    const b: PageBreak = { label: '', pageIndex: pages.length, elementId: opener.e.id, offset: opener.from, spare: page.spare }
    if (more) b.more = more
    if (sceneBottom) b.sceneBottom = sceneBottom
    if (chosen.tail?.columns && next.columns![0].pieces[0] && next.columns![1].pieces[0]) {
      const r = next.columns![1].pieces[0]
      b.dualRight = { elementId: r.e.id, offset: r.from }
    }
    breaks.push(b)
    if (next.group >= 0) groupStart[next.group] = pages.length
    topCue = chosen.more
    sceneRuns = chosen.scene ? (chosen.scene === topScene ? sceneRuns + 1 : 1) : 0
    topScene = chosen.scene
    at = chosen.k
    carry = chosen.tail
  } while (true)

  function continues(a: Piece, b: Piece): ScriptElement | null {
    if (!mores.sceneContinued || !a.scene || a.scene !== b.scene || b.e.type === 'act' || isOmitted(a.scene)) return null
    return a.scene
  }
  function contdLine(c: ScriptElement): string {
    const text = liveOf(c).text.replace(new RegExp(CONTD, 'gi'), '').replace(/\s+/g, ' ').trim()
    return (styles.character.caps ? text.toUpperCase() : text) + (text ? ' ' : '') + mores.contdText
  }
  function furniture(kind: LaidLine['kind'], text: string, e: ScriptElement, col: number, row: number, type: ElementStyle): LaidLine {
    return { kind, elementId: e.id, type, elementType: e.type, runs: [{ text }], from: 0, to: 0, col, row: tidy(row), rev: 0,
      ...(kind === 'sceneTop' && e.scene?.number ? { sceneNumber: e.scene.number } : {}) }
  }
  function layPiece(page: LaidPage, p: Piece, y: number, side?: 'left' | 'right') {
    const id = p.e.id
    if (!pageIndexOf.has(id)) pageIndexOf.set(id, page.index)
    lineCount.set(id, (lineCount.get(id) ?? 0) + p.lines.length)
    const align = p.e.align ?? p.style.align
    p.lines.forEach((l, n) => {
      const free = Math.max(0, p.cols - l.width)
      const line: LaidLine = {
        kind: 'text', elementId: id, type: p.style, elementType: p.e.type, runs: l.runs, from: l.from, to: l.to,
        col: align === 'left' || !align ? p.col : tidy(p.col + (align === 'right' ? free : Math.floor(free / 2))),
        row: tidy(y + n * p.h), rev: n === 0 && p.from === 0 && p.e.revDeleted ? Math.max(l.rev, p.e.revDeleted) : l.rev,
      }
      if (side) line.dual = side
      if (n === 0 && p.from === 0 && p.e.scene?.number) line.sceneNumber = p.e.scene.number
      page.lines.push(line)
    })
  }
  function layColumn(page: LaidPage, c: Column, y: number) {
    if (!c.pieces.length) return
    const box = dualColumns(doc, 'character', c.side)
    if (c.contd) {
      page.lines.push({ ...furniture('contd', contdLine(c.contd), c.contd, box.col, y, styles.character), dual: c.side })
      y += 1
    }
    c.pieces.forEach((p, n) => {
      if (n) y += p.space
      layPiece(page, p, y, c.side)
      y += rowsOf(p)
    })
    if (c.more) page.lines.push({ ...furniture('more', mores.moreText, c.pieces[c.pieces.length - 1].cue!, box.col, y, styles.character), dual: c.side })
  }
  function columnRows(pieces: Piece[]): number {
    return pieces.reduce((n, p, k) => n + rowsOf(p) + (k ? p.space : 0), 0)
  }
  function splitDual(it: Item, room: number, must: boolean): [Item, Item] | null {
    const heads: Column[] = [], tails: Column[] = []
    for (const c of it.columns!) {
      const [h, t] = splitColumn(c, room)
      heads.push(h); tails.push(t)
    }
    if (!heads[0].pieces.length && !heads[1].pieces.length) {
      if (!must) return null
      const n = it.columns![0].pieces.length ? 0 : 1
      const c = it.columns![n], p = c.pieces[0]
      const [a, b] = p.lines.length > 1 ? cutAtLine(p, 1, p.lines[0].to) : [p, null]
      heads[n] = { ...c, pieces: [a], rows: rowsOf(a), contd: null, more: false }
      const rest = b ? [b, ...c.pieces.slice(1)] : c.pieces.slice(1)
      tails[n] = { ...c, pieces: rest, rows: columnRows(rest), contd: null, more: false }
    }
    const block = (cs: Column[]): Item => ({ first: cs[0].pieces[0] ?? cs[1].pieces[0] ?? it.first, columns: [cs[0], cs[1]],
      rows: Math.max(cs[0].rows, cs[1].rows), space: it.space, forced: false, group: -1 })
    if (!tails[0].pieces.length && !tails[1].pieces.length) return null
    return [block(heads), block(tails)]
  }
  function splitColumn(c: Column, room: number): [Column, Column] {
    const none: Column = { side: c.side, pieces: [], rows: 0, contd: null, more: false }
    if (c.rows <= room + EPS) return [c, none]
    let y = c.contd ? 1 : 0
    let best: { k: number; n: number; cost: number; rows: number; more: boolean } | null = null
    const offer = (k: number, n: number, cost: number, rows: number, more: boolean) => {
      if (rows + (more ? moreRows : 0) <= room + EPS && (!best || cost <= best.cost)) best = { k, n, cost, rows, more }
    }
    for (let k = 0; k < c.pieces.length && y <= room; k++) {
      const p = c.pieces[k], q = c.pieces[k - 1]
      if (q) {
        offer(k, 0, seam(q, p, c.pieces[k - 2] ?? null), y, !!p.cue && p.cue === q.cue && SPEECH.has(p.e.type))
        y += p.space
      }
      for (let n = 1; n < p.lines.length; n++) offer(k, n, splitCost(p, n), y + n * p.h, SPEECH.has(p.e.type) && !!p.cue)
      y += rowsOf(p)
    }
    const b = best as { k: number; n: number; cost: number; rows: number; more: boolean } | null
    if (!b) return [none, c]
    const head = c.pieces.slice(0, b.k), tail = c.pieces.slice(b.k)
    if (b.n) {
      const [x, z] = cutAtLine(tail[0], b.n, tail[0].lines[b.n - 1].to)
      head.push(x); tail[0] = z
    }
    const more = b.more && mores.dialogueMore, contd = b.more && mores.dialogueContd && cap >= 8 ? tail[0].cue : null
    return [
      { ...c, pieces: head, rows: b.rows + (more ? 1 : 0), more },
      { ...c, pieces: tail, rows: columnRows(tail) + (contd ? 1 : 0), contd, more: false },
    ]
  }

  /* Labels. */
  if (locks) {
    const used = new Set<string>(doc.lockedPages.map(l => l.label))
    locks.groups.forEach((g, n) => {
      const from = groupStart[n], to = n + 1 < locks.groups.length ? groupStart[n + 1] : pages.length
      let last = ''
      const sets = new Set<number>()
      for (let i = from; i < to; i++) {
        const k = i - from, m = g.labels.length
        for (const l of pages[i].lines) if (l.rev) sets.add(l.rev)
        if (k >= m) {
          last = insertLabel(last.split('-').pop()!, used); used.add(last)
          const { revisions } = doc
          pages[i].pushedBy = sets.size ? [...sets] : revisions.sets.some(s => s.id === revisions.active) ? [revisions.active] : []
          pages[i].rev = Math.max(pages[i].rev, ...pages[i].pushedBy!)
        }
        else last = i === to - 1 ? rangeLabel(g.labels[k], g.labels[m - 1]) : g.labels[k]
        pages[i].label = last
      }
    })
  } else for (const p of pages) p.label = String(p.index + 1)
  for (const b of breaks) b.label = pages[b.pageIndex].label
  if (elements !== doc.elements) {
    // Outline text is on no page, but belongs beside the line it leads into.
    let near = pages.length - 1
    for (const e of [...doc.elements].reverse()) if (e.type === 'outline') pageIndexOf.set(e.id, near); else near = pageIndexOf.get(e.id) ?? near
  }
  const pageOf = new Map<string, string>()
  for (const [id, i] of pageIndexOf) pageOf.set(id, pages[i].label)

  const used = cap - pages[pages.length - 1].spare
  return { pages, breaks, pageOf, pageIndexOf, linesPerPage: cap, autoContd, lineCount,
    eighths: (pages.length - 1) * 8 + Math.max(1, Math.round(used / cap * 8)) }
}

/** Split a piece after `n` lines at `offset`, stepping over a newline that ended the line. */
function cutAtLine(p: Piece, n: number, offset: number): [Piece, Piece] {
  const line = p.lines[n - 1]
  if (offset !== line.to) return cut(p, offset)
  const next = p.lines[n]
  return [
    { ...p, to: line.to, suffix: '', lines: p.lines.slice(0, n) },
    { ...p, from: next.from, space: 0, lines: p.lines.slice(n) },
  ]
}
function maxRev(e: ScriptElement): number {
  let n = e.revDeleted ?? 0
  for (const r of e.runs) if (r.rev && r.rev > n) n = r.rev
  return n
}

/* ------------------------------------------------------------------ helpers */

/** Freeze the current pages. Store the result in `doc.lockedPages`. Existing A pages keep their labels. */
export function lockPages(doc: ScriptDocument): LockedPage[] {
  const layout = layoutScript(doc)
  const first = printing(doc.elements)[0]
  if (!first) return []
  return [{ label: layout.pages[0].label, elementId: first.id, offset: 0 },
    ...layout.breaks.map(b => ({ label: b.label, elementId: b.elementId, offset: b.offset }))]
}
/** Return to free pagination with plain page numbers. */
export const unlockPages = (doc: ScriptDocument): ScriptDocument => ({ ...doc, lockedPages: [] })

export const pageLabelAt = (layout: Layout, elementId: string): string => layout.pageOf.get(elementId) ?? layout.pages[0]?.label ?? '1'

/** Length of every scene in eighths of a page, by scene heading id. Never less than one eighth. */
export function sceneLengths(doc: ScriptDocument, layout: Layout): Map<string, number> {
  const out = new Map<string, number>()
  const rows = new Map<string, number>()
  const isScene = new Set(doc.elements.filter(e => e.type === 'scene').map(e => e.id))
  let current: string | null = null
  for (const page of layout.pages) {
    let start = 0
    const close = (row: number) => { if (current) rows.set(current, (rows.get(current) ?? 0) + row - start) }
    for (const l of page.lines) {
      if (l.kind !== 'text' || !l.elementId || l.elementId === current || !isScene.has(l.elementId)) continue
      close(l.row)
      current = l.elementId
      start = l.row
      if (!rows.has(current)) rows.set(current, 0)
    }
    // A few lines pushed over by a page rule still count: a full page is eight eighths.
    const last = page.index === layout.pages.length - 1
    close(!last && page.spare <= 6 ? layout.linesPerPage : layout.linesPerPage - page.spare)
  }
  for (const id of isScene) out.set(id, Math.max(1, Math.round((rows.get(id) ?? 0) / layout.linesPerPage * 8)))
  return out
}
/** 11 gives "1 3/8". */
export function formatEighths(n: number): string {
  n = Math.max(0, Math.round(n))
  const whole = Math.floor(n / 8), part = n % 8
  if (!part) return String(whole)
  return (whole ? whole + ' ' : '') + part + '/8'
}
