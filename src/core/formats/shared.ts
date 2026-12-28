/** Helpers every importer and exporter leans on. */
import {
  el, mergeRuns, newDocument,
  type ElementType, type Run, type ScriptDocument, type ScriptElement, type TitlePageField,
} from '../model'

export const SCENE_RE = /^\s*(?:INT\.?\s*\/\s*EXT|EXT\.?\s*\/\s*INT|I\.?\/E|E\.?\/I|INT|EXT|EST)(?:\.\s*\S|\.\s*$|\s+\S|-)/i
// The length guard keeps long capital-letter paragraphs from being tried at every split.
export const TRANSITION_RE = /^(?=.{1,80}$)\s*(?:(?:[A-Z][A-Z' -]*\s)?(?:CUT|DISSOLVE|FADE|WIPE|IRIS|MATCH|SMASH|JUMP|BACK|INTERCUT|FLASH)[A-Z' -]*\s(?:TO|WITH)(?:\s[A-Z ]+)?\s*[:.]|FADE (?:IN|OUT)\s*[:.]?|(?:CUT|FADE) TO BLACK\s*[:.]?|[A-Z' -]+ TO:|TIME CUT:|THE END\.?)\s*$/
export const ACT_RE = /^\s*(?:END (?:OF )?)?(?:(?:ACT|SEQUENCE)\s+(?:[IVX]+|\d+|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN)|TEASER|COLD OPEN|TAG)\b[^a-z]{0,24}$/
export const SHOT_RE = /^\s*(?:ANGLE ON|CLOSE ON|CLOSE-UP|CLOSEUP|CLOSER ON|CLOSE SHOT|INSERT|WIDE ON|WIDE SHOT|AERIAL SHOT|POV|REVERSE ANGLE|TRACKING SHOT|BACK TO SCENE|ON THE SCREEN)\b[^a-z]*$/
export const SCENE_NUMBER_RE = /^(?:[A-Z]{0,3}\d+(?:[A-Z]{0,3}|[.-]\d+[A-Z]{0,2}))[.)]?$/

/** Characters XML 1.0 cannot carry, including unpaired surrogates. */
const ILLEGAL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g
export const stripIllegal = (s: string): string => s.replace(ILLEGAL, '')

const XML: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;', '\r': '&#13;', '\n': '&#10;', '\t': '&#9;' }
export const xmlText = (s: string): string => stripIllegal(String(s)).replace(/[&<>\r]/g, c => XML[c])
export const xmlAttr = (s: string): string => stripIllegal(String(s)).replace(/[&<>"\r\n\t]/g, c => XML[c])
export const htmlText = (s: string): string => stripIllegal(String(s)).replace(/[&<>"']/g, c => c === "'" ? '&#39;' : XML[c])

export const hasLower = (s: string): boolean => /\p{Ll}/u.test(s)
export const hasLetter = (s: string): boolean => /\p{L}/u.test(s)
export const isCaps = (s: string): boolean => hasLetter(s) && !hasLower(s)
/** Upper case except inside trailing parentheses, which often read "(cont'd)". */
export const isCue = (s: string): boolean => {
  const name = s.replace(/\([^)]*\)?/g, '').replace(/\^\s*$/, '').trim()
  return !!name && name.length <= 50 && isCaps(name) && !/[:!?]$/.test(name) && !(/\.$/.test(name) && name.split(/\s+/).length > 3)
}

/** Runs as they read once tracked changes are applied: deletions gone, insertions plain. */
export function liveRuns(e: { runs: Run[] }): Run[] {
  const out = mergeRuns(e.runs.filter(r => r.change?.kind !== 'del').map(({ change: _c, ...r }) => r))
  // Formatting may start in the middle of an emoji. Half a character cannot be written, so keep its halves together.
  for (let i = 0; i + 1 < out.length; i++) if (/[\uD800-\uDBFF]$/.test(out[i].text) && /^[\uDC00-\uDFFF]/.test(out[i + 1].text)) {
    out[i].text += out[i + 1].text[0]
    out[i + 1].text = out[i + 1].text.slice(1)
  }
  return out.filter(r => r.text)
}
export const joinText = (runs: Run[]): string => runs.map(r => r.text).join('')

/** Trim whitespace at both ends of a run list. */
export function trimRuns(runs: Run[]): Run[] {
  const out = runs.filter(r => r.text).map(r => ({ ...r }))
  while (out.length && !(out[0].text = out[0].text.trimStart())) out.shift()
  while (out.length && !(out[out.length - 1].text = out[out.length - 1].text.trimEnd())) out.pop()
  return out
}

/** Split runs at newlines. */
export function splitLines(runs: Run[]): Run[][] {
  const out: Run[][] = [[]]
  for (const r of runs) r.text.split('\n').forEach((t, i) => {
    if (i) out.push([])
    if (t) out[out.length - 1].push({ ...r, text: t })
  })
  return out
}

/** Cut runs to the character range [from, to). */
export function sliceRuns(runs: Run[], from: number, to = Infinity): Run[] {
  const out: Run[] = []
  let at = 0
  for (const r of runs) {
    const a = Math.max(from - at, 0), b = Math.min(to - at, r.text.length)
    if (b > a) out.push({ ...r, text: r.text.slice(a, b) })
    at += r.text.length
  }
  return out
}

export const elRuns = (type: ElementType, runs: Run[], extra: Partial<ScriptElement> = {}): ScriptElement => ({
  ...el(type), ...(type === 'scene' ? { scene: {} } : {}), ...extra, runs: mergeRuns(runs),
})

/** Longest-first greedy wrap of runs to a column count; keeps formatting, breaks over-long words. */
export function wrap(runs: Run[], cols: number): Run[][] {
  const out: Run[][] = []
  for (const line of splitLines(runs)) {
    const text = joinText(line)
    let at = 0
    if (!text) { out.push([]); continue }
    while (text.length - at > cols) {
      let cut = text.lastIndexOf(' ', at + cols)
      if (cut <= at) {
        cut = at + cols
        if (/[\uD800-\uDBFF]/.test(text[cut - 1]) && cols > 1) cut--
      }
      out.push(sliceRuns(line, at, cut))
      at = cut
      while (text[at] === ' ') at++
    }
    if (at < text.length || !at) out.push(sliceRuns(line, at))
  }
  return out
}

export interface Block { kind: 'single' | 'dual'; left: ScriptElement[]; right: ScriptElement[] }
/** Group the flat list into single elements and side-by-side dialogue blocks. */
export function blocksOf(elements: ScriptElement[]): Block[] {
  const out: Block[] = []
  for (let i = 0; i < elements.length;) {
    if (elements[i].dual) {
      const b: Block = { kind: 'dual', left: [], right: [] }
      while (i < elements.length && elements[i].dual === 'left') b.left.push(elements[i++])
      while (i < elements.length && elements[i].dual === 'right') b.right.push(elements[i++])
      out.push(b)
    } else out.push({ kind: 'single', left: [elements[i++]], right: [] })
  }
  return out
}

// ---- Title pages -----------------------------------------------------------

export interface TitleLine { text: string; align: 'left' | 'center' | 'right'; field?: keyof TitlePageField }

const CREDIT = /^(?:(?:an? )?(?:original )?(?:screen|tele)?play(?: and story)?|written|created|story|adapted|script|book|words)?(?: (?:and|&) (?:directed|created|written))?(?: for (?:the )?(?:screen|television))?\s*by\b[\s:]*/i
const BASED = /^(?:based (?:up)?on|adapted from|from the (?:novel|play|book|story|short|memoir|podcast)|inspired by|story by|suggested by)\b/i
const COPYRIGHT = /\u00a9|\bcopyright\b|\(c\)\s*\d{4}|all rights reserved/i
const DATE = /^(?:\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}|(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day,? )?(?:\d{1,2}(?:st|nd|rd|th)? )?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?: \d{1,2}(?:st|nd|rd|th)?)?,? \d{4})$/i
const DRAFT = /\b(?:draft|revis(?:ed|ion)|rev\.|version|polish|outline|shooting script|production (?:script|white))\b/i

// Credits that are not the writer's.
const OTHER_CREDIT = /^(?:(?:executive |co-?)?(?:directed|produced|edited|story edited)\b.*?\bby|a film by|(?:director|producer|executive producer|showrunner|story editor)\s*:)[\s:]*/i
const QUOTED = /^["\u201c].+["\u201d]$/
const EPISODE = /^(?:["\u201c]?pilot(?: episode| script)?["\u201d]?|(?:episode|ep\.?|season|series)\s*#?\s*(?:\d+|[ivx]+|one|two|three|four|five|six|seven|eight|nine|ten)\b.*|s\d{1,2}\s*e\d{1,3}\b.*|\d{1,2}x\d{2}\b.*)$/i

/** Work out title page fields from loose lines; blank lines separate groups. */
export function titleFromLines(lines: TitleLine[]): TitlePageField {
  const tp: TitlePageField = { title: '', episode: '', credit: '', author: '', basedOn: '', draft: '', date: '', contact: '', copyright: '', notes: '', extra: '', visible: false }
  const add = (k: Exclude<keyof TitlePageField, 'visible'>, v: string) => { tp[k] = tp[k] ? tp[k] + '\n' + v : v }
  if (lines.some(l => l.field)) {
    for (const l of lines) if (l.field && l.field !== 'visible') {
      if (l.field in tp) add(l.field, l.text)
    }
    tp.visible = Object.values(tp).some(v => typeof v === 'string' && !!v.trim())
    return tp
  }
  lines = lines.flatMap(l => l.text.split('\n').map(text => ({ ...l, text })))
  type Group = { rows: string[]; align: TitleLine['align'] }
  const groups: Group[] = []
  let cur: Group | null = null
  for (const l of lines) {
    const t = l.text.replace(/\s+/g, ' ').trim()
    if (!t) { cur = null; continue }
    if (!cur || cur.align !== l.align) groups.push(cur = { rows: [], align: l.align })
    cur.rows.push(t)
  }
  let stage: 'title' | 'author' | 'rest' = 'title'
  // "Directed by" on a line of its own waits for the name below it.
  let named = true
  groups.forEach(g => {
    let into: 'title' | 'episode' | 'author' | 'basedOn' | 'extra' | null = null
    for (const row of g.rows) {
      if (COPYRIGHT.test(row)) { add('copyright', row); into = null; continue }
      const other = row.match(OTHER_CREDIT)
      if (other) { add('extra', row); named = other[0].length < row.length; into = 'extra'; continue }
      if (!named) { add('extra', row); named = true; into = 'extra'; continue }
      if (tp.title && g.align !== 'left' && EPISODE.test(row)) { add('episode', row); into = 'episode'; continue }
      if (stage !== 'title' && BASED.test(row) && (tp.author || !/^story by/i.test(row))) { add('basedOn', row); into = 'basedOn'; stage = 'rest'; continue }
      const credit = row.match(CREDIT)
      if (credit && !tp.author && (credit[0].trim().length === row.length || credit[0].length >= 3)) {
        const rest = row.slice(credit[0].length).trim()
        tp.credit = credit[0].replace(/[\s:]+$/, '')
        stage = 'author'
        if (rest) { add('author', rest); into = 'author' }
        continue
      }
      if (into === 'basedOn') { add('basedOn', row); continue }
      if (stage === 'author' && (!tp.author || into === 'author')) { add('author', row); into = 'author'; continue }
      if (stage === 'title' && tp.title && g.align !== 'left' && (QUOTED.test(row) || (into === 'episode' && !DRAFT.test(row) && !DATE.test(row)))) { add('episode', row); into = 'episode'; continue }
      if (into === 'extra' && /^(?:&|and\b)/i.test(row)) { add('extra', row); continue }
      if (DATE.test(row)) { tp.date ? add('notes', row) : tp.date = row; continue }
      if (stage === 'title' && (!tp.title || into === 'title') && g.align !== 'right') { add('title', row); into = 'title'; continue }
      if (DRAFT.test(row)) { add('draft', row); continue }
      add(g.align === 'center' && !/[@\d]/.test(row) ? 'notes' : 'contact', row)
    }
    if (stage === 'author' && tp.author) stage = 'rest'
  })
  tp.visible = Object.values(tp).some(v => typeof v === 'string' && !!v.trim())
  return tp
}

export const titleHasContent = (tp: TitlePageField): boolean =>
  [tp.title, tp.episode, tp.author, tp.basedOn, tp.extra, tp.draft, tp.date, tp.contact, tp.copyright, tp.notes].some(v => v.trim())

/** The standard arrangement: title block a third of the way down, contact details at the foot. */
export function titleToLines(tp: TitlePageField): TitleLine[] {
  if (!titleHasContent(tp)) return []
  const out: TitleLine[] = []
  const gap = (n: number) => { for (let i = 0; i < n; i++) out.push({ text: '', align: 'left' }) }
  const put = (field: Exclude<keyof TitlePageField, 'visible'>, align: TitleLine['align']) => {
    if (!tp[field]) return false
    for (const text of tp[field].split('\n')) out.push({ text, align, field })
    return true
  }
  gap(16)
  if (put('title', 'center')) gap(tp.episode ? 1 : 3)
  if (put('episode', 'center')) gap(3)
  if (put('credit', 'center')) gap(1)
  if (put('author', 'center')) gap(3)
  if (put('basedOn', 'center')) gap(2)
  if (put('extra', 'center')) gap(2)
  if (put('notes', 'center')) gap(2)
  const foot = (['draft', 'date', 'copyright', 'contact'] as const).filter(k => tp[k])
  const rows = foot.reduce((n, k) => n + tp[k].split('\n').length + 1, 0)
  gap(Math.max(1, 52 - out.length - rows))
  for (const k of foot) { put(k, 'left'); gap(1) }
  while (out.length && !out[out.length - 1].text && !out[out.length - 1].field) out.pop()
  return out
}

/** A blank document ready to receive imported elements. */
export function importedDocument(partial: Partial<ScriptDocument>): ScriptDocument {
  const doc = newDocument({ template: 'imported', ...partial })
  if (!doc.elements.length) doc.elements = [el('scene', '', { scene: {} })]
  for (const e of doc.elements) if (e.type === 'scene' && !e.scene) e.scene = {}
  if (doc.titlePage.title.trim()) doc.title = doc.titlePage.title.replace(/\s+/g, ' ').trim()
  if (doc.elements.some(e => e.scene?.number)) doc.numbering = { ...doc.numbering, enabled: true }
  return doc
}
