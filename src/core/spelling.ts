/**
 * Which words of a script are worth checking, and what to make of the answers. The dictionary itself
 * belongs to the system, so everything here works from a table of answers and says which are missing.
 */
import { liveTextOf, type ScriptDocument, type ScriptElement } from './model'
import { collectSmart } from './smart'

/** A word as it stands in an element's live text. Hyphenated words stay together. */
export interface Word { text: string; from: number; to: number; /** An apostrophe follows, as in goin'. */ clipped: boolean }
export interface Miss {
  elementId: string
  /** Place of the element in the list that was scanned. */
  index: number
  text: string
  from: number
  to: number
  /** The word without regard to case or apostrophe style. */
  key: string
}

const WORD = /[\p{L}\p{M}\p{N}]+(?:['\u2019\u2010\u2011-][\p{L}\p{M}\p{N}]+)*/gu
const ADDRESS = /\S*(?:@|:\/\/)\S*|\bwww\.\S+|\S+\.(?:com|org|net|edu|gov|io|tv)\b\S*/gi
/** Scripts written without spaces between words have nothing a word list could answer. */
const UNSPACED = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/
const ELISIONS = new Set(['em', 'til', 'cause', 'bout', 'round', 'cuz', 'tis', 'twas', 'n', 'nother', 'nuff', 'neath', 'fraid', 'scuse', 'sup', 'ere'])

export const plain = (s: string) => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u2010\u2011]/g, '-')
export const keyOf = (s: string) => plain(s).toLowerCase()

export function wordsOf(text: string): Word[] {
  const t = text.replace(ADDRESS, m => ' '.repeat(m.length))
  return [...t.matchAll(WORD)].map(m => {
    const to = m.index + m[0].length
    return { text: m[0], from: m.index, to, clipped: /['\u2019]/.test(t[to] ?? '') }
  })
}

const isCaps = (s: string) => s === s.toUpperCase() && s !== s.toLowerCase()
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase()
const capital = (s: string) => { const c = s.charAt(0); return c !== c.toLowerCase() }
/** `word` in the capitals of the one it replaces. */
export function matchCase(sample: string, word: string): string {
  if (isCaps(sample) && sample.replace(/[^\p{L}]/gu, '').length > 1) return word.toUpperCase()
  return capital(sample) && word === word.toLowerCase() ? word.charAt(0).toUpperCase() + word.slice(1) : word
}
/** Apostrophes drawn the way the replaced word had them. */
export const matchQuotes = (sample: string, word: string) => (/\u2019/.test(sample) ? word.replace(/'/g, '\u2019') : word)

/* ── What to leave alone ───────────────────────────────────────────────── */

export interface Skips { names: ReadonlySet<string>; places: ReadonlySet<string>; ignored: ReadonlySet<string>; id: string }
const skipCache = new Map<string, Skips>()
/** Words that belong to this script. Equal lists give the very same object, so results can be cached against it. */
export function skipsFor(doc: ScriptDocument): Skips {
  const s = collectSmart(doc)
  const split = (list: readonly string[]) => new Set(list.flatMap(x => wordsOf(x).flatMap(w => { const k = keyOf(w.text); return [k, ...k.split('-'), k.replace(/'s$/, '')] })).filter(Boolean))
  const names = split(s.characters), places = split(s.locations), ignored = new Set(doc.ignoredWords.map(keyOf))
  const id = [names, places, ignored].map(x => [...x].sort().join(' ')).join('|')
  let hit = skipCache.get(id)
  if (!hit) {
    if (skipCache.size > 20) skipCache.clear()
    skipCache.set(id, hit = { names, places, ignored, id })
  }
  return hit
}
/** Names count when they are written as names: "Will" is a character, "will" is a word like any other. */
const skipped = (word: string, s: Skips, places: boolean): boolean => {
  const k = keyOf(word)
  return s.ignored.has(k) || (capital(word) && (s.names.has(k) || (places && s.places.has(k))))
}
/** Stretches of a line that should carry no underline on the page. */
export function quietWords(text: string, s: Skips): { from: number; to: number }[] {
  if (!s.names.size && !s.ignored.size) return []
  return wordsOf(text).filter(w => skipped(w.text, s, false) || skipped(w.text.replace(/['\u2019]s$/i, ''), s, false))
}

/* ── Judging ───────────────────────────────────────────────────────────── */

/** Answers from the dictionary by exact word: true is spelled right. */
export type Known = ReadonlyMap<string, boolean>
/** Words that may be in either of several forms; any one of them being right is enough. Null while unknown. */
function any(forms: string[], known: Known, need: Set<string>): boolean | null {
  let waiting = false
  for (const f of forms) {
    const k = known.get(f)
    if (k) return true
    if (k === undefined) { need.add(f); waiting = true }
  }
  return waiting ? null : false
}
function forms(word: string): string[] {
  const p = plain(word)
  if (!isCaps(p) || p.length < 2) return [p]
  // Some dictionaries take any run of capitals for an abbreviation, which would hide a typo in SLMAS.
  const lower = [p.toLowerCase(), title(p)]
  return p.length <= 4 ? [p, ...lower] : lower
}
/** The parts of one word that are misspelled, or null when the dictionary has not answered yet. */
function judge(w: Word, s: Skips, known: Known, need: Set<string>): { from: number; to: number }[] | null {
  if (UNSPACED.test(w.text) || skipped(w.text, s, true)) return []
  const parts = [...w.text.matchAll(/[^\u2010\u2011-]+/g)]
  const compound = parts.length > 1
  if (compound) {
    const whole = any(forms(w.text), known, need)
    if (whole === null) return null
    if (whole) return []
  }
  const out: { from: number; to: number }[] = []
  let waiting = false
  parts.forEach((m, i) => {
    const text = m[0], bare = text.replace(/['\u2019]s$/i, '')
    if (/\p{N}/u.test(text) || text.length < (compound ? 3 : 2) || skipped(text, s, true) || skipped(bare, s, true) || ELISIONS.has(keyOf(text))) return
    const tries = [...forms(text)]
    if (bare !== text) tries.push(...forms(bare))
    if (w.clipped && i === parts.length - 1 && /in$/i.test(text)) tries.push(plain(text).toLowerCase() + 'g')
    const ok = any(tries, known, need)
    if (ok === null) waiting = true
    else if (!ok) out.push({ from: w.from + m.index, to: w.from + m.index + bare.length })
  })
  return waiting ? null : out
}

export interface Scan {
  misses: Miss[]
  /** Dictionary questions to ask before the scan is complete. */
  need: string[]
  /** How many of `misses` come before the first unanswered word, so are certainly next in line. */
  settled: number
}
const done = new WeakMap<ScriptElement, { s: Skips; misses: Omit<Miss, 'index'>[] }>()
const tokens = new WeakMap<ScriptElement, Word[]>()
/** Headings and cues hold names, places, intros and extensions; an omitted scene is only a heading. */
export const isChecked = (e: ScriptElement) => e.type !== 'scene' && e.type !== 'character' && !e.scene?.omitted
/** Forget earlier results, after the dictionary itself changed. */
let era = 0
export const resetScans = () => { era++ }
const eras = new WeakMap<ScriptElement, number>()

/** Go through `elements` once, beginning at `start` and wrapping round. Stops asking after `limit` questions. */
export function scan(elements: readonly ScriptElement[], s: Skips, known: Known, start = 0, limit = 200): Scan {
  const misses: Miss[] = [], need = new Set<string>()
  let settled = -1
  for (let n = 0; n < elements.length; n++) {
    const index = (start + n) % elements.length, e = elements[index]
    if (!isChecked(e)) continue
    const hit = done.get(e)
    if (hit?.s === s && eras.get(e) === era) { for (const m of hit.misses) misses.push({ ...m, index }); continue }
    if (need.size >= limit) continue
    let words = tokens.get(e)
    if (!words) tokens.set(e, words = wordsOf(liveTextOf(e)))
    const found: Omit<Miss, 'index'>[] = []
    let waiting = false
    for (const w of words) {
      const bad = judge(w, s, known, need)
      if (!bad) waiting = true
      else for (const b of bad) { const text = w.text.slice(b.from - w.from, b.to - w.from); found.push({ elementId: e.id, text, ...b, key: keyOf(text) }) }
    }
    if (waiting) { if (settled < 0) settled = misses.length; continue }
    done.set(e, { s, misses: found }); eras.set(e, era)
    for (const m of found) misses.push({ ...m, index })
  }
  return { misses, need: [...need], settled: settled < 0 ? misses.length : settled }
}

/** Every place `key` is written in `elements`, whole words only. */
export function occurrences(elements: readonly ScriptElement[], key: string): Miss[] {
  const out: Miss[] = []
  elements.forEach((e, index) => {
    if (!isChecked(e)) return
    for (const w of wordsOf(liveTextOf(e))) {
      const parts = keyOf(w.text) === key ? [{ from: w.from, to: w.to }] : [...w.text.matchAll(/[^\u2010\u2011-]+/g)].map(m => ({ from: w.from + m.index, to: w.from + m.index + m[0].replace(/['\u2019]s$/i, '').length }))
      for (const p of parts) { const text = w.text.slice(p.from - w.from, p.to - w.from); if (keyOf(text) === key) out.push({ elementId: e.id, index, text, ...p, key }) }
    }
  })
  return out
}
