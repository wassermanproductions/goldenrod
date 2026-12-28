/** Autocomplete: heading and cue parsing, learned lists, context-ranked suggestions. */
import { liveTextOf, type ElementType, type ScriptDocument, type ScriptElement, type SmartLists } from './model'

export interface ParsedHeading {
  intro: string
  location: string
  sublocation: string
  time: string
  number: string
}
export type SuggestionKind = 'intro' | 'location' | 'sublocation' | 'time' | 'character' | 'extension' | 'transition'
export interface Suggestion {
  label: string
  /** Text to put in place of `textBeforeCursor.slice(replaceFrom)`. */
  insert: string
  replaceFrom: number
  kind: SuggestionKind
  /** The likely answer before a letter is typed, so Return may take it. */
  guess?: true
}
export interface CollectedSmart extends SmartLists {
  /** Speaking frequency by name. Names that are only listed or profiled have 0. */
  characterCounts: Map<string, number>
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim()
const upper = (s: string) => clean(s).toUpperCase()

const INTRO = /^(INT\.?\s*\/\s*EXT|EXT\.?\s*\/\s*INT|I\.?\s*\/\s*E|E\.?\s*\/\s*I|INT|EXT|EST)(?:\.\s*|\s+|$)/i
const DASH = /\s+[-\u2013\u2014]+\s+/

const TIME_KEYS = new Set(['DAY', 'NIGHT', 'MORNING', 'AFTERNOON', 'EVENING', 'DAWN', 'DUSK', 'LATER', 'CONTINUOUS',
  'SAME', 'SUNRISE', 'SUNSET', 'NOON', 'MIDDAY', 'MIDNIGHT', 'TWILIGHT', 'DAYBREAK', 'FLASHBACK', 'PRESENT', 'SUNDOWN',
  'NIGHTFALL', 'EARLIER'])
const TIME_WORDS = new Set([...TIME_KEYS, 'EARLY', 'LATE', 'MID', 'PRE', 'THAT', 'THE', 'NEXT', 'PREVIOUS', 'MOMENTS', 'MOMENT',
  'MINUTES', 'MINUTE', 'HOURS', 'HOUR', 'SECONDS', 'DAYS', 'WEEKS', 'WEEK', 'MONTHS', 'MONTH', 'YEARS', 'YEAR', 'NIGHTS', 'A', 'AN',
  'FEW', 'SEVERAL', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN', 'TWENTY', 'THIRTY', 'TIME',
  'GOLDEN', 'MAGIC', 'BEFORE', 'AFTER', 'OF', 'SAME', 'FIRST', 'LAST', 'FOLLOWING', 'AND', 'TO', 'INTO'])

/** True for "NIGHT", "LATE AFTERNOON", "TWO DAYS LATER", "3:15 AM", but not "DAY ROOM". */
export function isTimeOfDay(text: string, known?: readonly string[]): boolean {
  const t = upper(text.replace(/\([^)]*\)?|\[[^\]]*\]?/g, ' '))
  if (!t) return false
  if (known?.some(k => upper(k) === t)) return true
  if (/^\d{1,2}([:.]\d{2})?\s*([AP]\.?M\.?)?$/.test(t) && /[:.]|M/.test(t)) return true
  if (/^(MAGIC|GOLDEN) HOUR$/.test(t)) return true
  const words = t.split(/[\s/,-]+/).filter(Boolean)
  return words.some(w => TIME_KEYS.has(w)) && words.every(w => TIME_WORDS.has(w) || /^\d+$/.test(w))
}

function canonicalIntro(raw: string): string {
  const k = raw.toUpperCase().replace(/[\s.]/g, '')
  switch (k) {
    case 'INT/EXT': return 'INT./EXT.'
    case 'EXT/INT': return 'EXT./INT.'
    case 'I/E': return 'I/E.'
    case 'E/I': return 'E/I.'
    default: return k + '.'
  }
}

/** Split a scene heading into its parts. Everything returned is upper case with single spaces. */
export function parseHeading(text: string, knownTimes?: readonly string[]): ParsedHeading {
  let rest = clean(text)
  let number = ''
  const trailing = rest.match(/\s*#([^#\s]+)#$/)
  if (trailing) { number = trailing[1].toUpperCase(); rest = rest.slice(0, trailing.index) }
  const leading = rest.match(/^([A-Z]{0,2}\d+[A-Z]{0,2})[.)]?\s+(?=(?:INT|EXT|EST|I\.?\/E|E\.?\/I)\b)/i)
  if (leading) {
    number ||= leading[1].toUpperCase()
    rest = rest.slice(leading[0].length)
    const tail = rest.match(/\s+(\S+)$/)
    if (tail && tail[1].toUpperCase() === number) rest = rest.slice(0, tail.index)
  }
  let intro = ''
  const m = rest.match(INTRO)
  if (m) { intro = canonicalIntro(m[1]); rest = rest.slice(m[0].length) }
  const parts = upper(rest).replace(/^[-\u2013\u2014]+\s+/, '').split(DASH).map(p => p.replace(/\s*[-\u2013\u2014]+$/, '').trim()).filter(Boolean)
  const times: string[] = []
  while (parts.length && isTimeOfDay(parts[parts.length - 1], knownTimes)) {
    // "INT. DAY" has no location, but "EXT. NIGHT MARKET" does: only whole time phrases are taken.
    times.unshift(parts.pop()!)
  }
  return { intro, location: parts[0] ?? '', sublocation: parts.slice(1).join(' - '), time: times.join(' - '), number }
}

/** Cue name without (V.O.), (CONT'D), dual markers or stray spacing, upper case. */
export function characterName(text: string): string {
  const at = text.indexOf('(')
  return upper((at > 0 ? text.slice(0, at) : at === 0 ? '' : text).replace(/\^\s*$/, ''))
}

const EXTENSION = /\([^()]*\)/g

/** What one element contributes to the lists; cached per element so typing re-parses one line. */
interface Facts { runs: unknown; type: ElementType; name?: string; exts?: string[]; intro?: string; loc?: string; sub?: string; time?: string; trans?: string; intros?: string[] }
const factCache = new WeakMap<ScriptElement, Facts>()

function factsOf(e: ScriptElement, times: readonly string[]): Facts {
  const hit = factCache.get(e)
  if (hit && hit.runs === e.runs && hit.type === e.type) return hit
  const f: Facts = { runs: e.runs, type: e.type }
  if (e.type === 'character') {
    const t = liveTextOf(e)
    f.name = characterName(t)
    f.exts = (t.match(EXTENSION) ?? []).map(upper)
  } else if (e.type === 'scene') {
    const h = parseHeading(liveTextOf(e), times)
    f.intro = h.intro; f.loc = h.location; f.sub = h.sublocation; f.time = h.time
  } else if (e.type === 'transition') {
    f.trans = upper(liveTextOf(e))
  } else if (e.type === 'action') {
    // "MARA OYELARAN (40s, ...)": a character introduced but not yet speaking.
    const found: string[] = []
    for (const m of liveTextOf(e).matchAll(/(?:^|[\s"\u201c])((?:[A-Z][A-Z'\u2019.-]+)(?: [A-Z][A-Z'\u2019.-]*){0,3}),? \((?=\d|(?:early|mid|late)\b|(?:teens|twenties|thirties|forties|fifties|sixties|seventies|eighties)\b)/g))
      found.push(upper(m[1]))
    if (found.length) f.intros = found
  }
  factCache.set(e, f)
  return f
}

interface Tally { count: number; last: number }
interface Index {
  lists: SmartLists
  profiles: unknown
  names: Map<string, Tally>
  exts: Map<string, Tally>
  intros: Map<string, Tally>
  /** Full locations, "LIGHTHOUSE - LAMP ROOM". */
  locs: Map<string, Tally>
  times: Map<string, Tally>
  trans: Map<string, Tally>
  introduced: Set<string>
  position: Map<string, number>
  collected?: CollectedSmart
}
const indexCache = new WeakMap<ScriptElement[], Index>()

const bump = (m: Map<string, Tally>, k: string | undefined, i: number) => {
  if (!k) return
  const t = m.get(k)
  if (t) { t.count++; t.last = i } else m.set(k, { count: 1, last: i })
}
const fullLoc = (f: Facts) => f.loc ? f.loc + (f.sub ? ' - ' + f.sub : '') : ''

function indexOf(doc: ScriptDocument): Index {
  const hit = indexCache.get(doc.elements)
  if (hit && hit.lists === doc.smart && hit.profiles === doc.characters) return hit
  const x: Index = { lists: doc.smart, profiles: doc.characters, names: new Map(), exts: new Map(), intros: new Map(), locs: new Map(),
    times: new Map(), trans: new Map(), introduced: new Set(), position: new Map() }
  doc.elements.forEach((e, i) => {
    x.position.set(e.id, i)
    const f = factsOf(e, doc.smart.times)
    switch (e.type) {
      case 'character':
        bump(x.names, f.name, i)
        f.exts!.forEach(v => bump(x.exts, v, i))
        break
      case 'scene':
        bump(x.intros, f.intro, i); bump(x.locs, fullLoc(f), i); bump(x.times, f.time, i)
        break
      case 'transition': bump(x.trans, f.trans, i); break
      case 'action': f.intros?.forEach(n => x.introduced.add(n)); break
    }
  })
  indexCache.set(doc.elements, x)
  return x
}

/** Used entries by frequency then recency, then the listed-only entries in their own order. */
function rank(listed: readonly string[], used: Map<string, Tally>, skip = ''): string[] {
  const live = [...used].filter(([k, t]) => !(k === skip && t.count === 1))
    .sort((a, b) => b[1].count - a[1].count || b[1].last - a[1].last).map(([k]) => k)
  const seen = new Set(live)
  for (const l of listed) {
    const k = upper(l)
    if (k && !seen.has(k)) { seen.add(k); live.push(k) }
  }
  return live
}
const nameList = (doc: ScriptDocument, x: Index, skip = '') =>
  rank([...doc.characters.map(c => characterName(c.name)), ...doc.smart.characters.map(characterName), ...x.introduced], x.names, skip)

/** The document's autocomplete lists merged with everything the script already uses. */
export function collectSmart(doc: ScriptDocument): CollectedSmart {
  const x = indexOf(doc)
  if (x.collected) return x.collected
  const characters = nameList(doc, x)
  return x.collected = {
    characters,
    locations: rank(doc.smart.locations, x.locs),
    times: rank(doc.smart.times, x.times),
    intros: rank(doc.smart.intros, x.intros),
    transitions: rank(doc.smart.transitions, x.trans),
    extensions: rank(doc.smart.extensions, x.exts),
    characterCounts: new Map(characters.map(n => [n, x.names.get(n)?.count ?? 0])),
  }
}

const LIMIT = 12
/** Letters without their accents, so "zoe" finds ZO\u00cb. */
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}+/gu, '')
/** Prefix matches first, then matches at the start of a later word. Never the exact text typed. */
function match(options: readonly string[], typed: string): string[] {
  const whole = typed.replace(/\s+/g, ' ').replace(/^ /, '').toUpperCase()
  const exact = whole.trim(), q = plain(whole)
  const starts: string[] = []
  const inside: string[] = []
  for (const o of options) {
    if (o === exact) continue
    const p = plain(o)
    if (!exact || p.startsWith(q)) starts.push(o)
    else if (p.includes(' ' + q) || p.includes('/' + q)) inside.push(o)
  }
  return [...starts, ...inside].slice(0, LIMIT)
}

/** Names in the order most likely to speak next at `at`. */
function likelySpeakers(doc: ScriptDocument, x: Index, at: number, skip: string): { names: string[]; exchange: boolean } {
  const all = nameList(doc, x, skip)
  if (at < 0) return { names: all, exchange: false }
  const recent: string[] = []
  const mentioned: string[] = []
  const actions: string[] = []
  let heading: ScriptElement | undefined
  for (let i = at - 1; i >= 0; i--) {
    const e = doc.elements[i]
    if (e.type === 'scene') { heading = e; break }
    if (e.type === 'character') {
      const n = factsOf(e, doc.smart.times).name!
      if (n && !recent.includes(n)) recent.push(n)
    } else if (e.type === 'action' && actions.length < 60) actions.push(liveTextOf(e))
  }
  if (actions.length) {
    const words = ' ' + actions.join(' ').toUpperCase().replace(/[^\p{L}\p{N}]+/gu, ' ') + ' '
    for (const n of all) if (!recent.includes(n) && words.includes(' ' + n.replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ')) mentioned.push(n)
  }
  const silent = (heading?.scene?.silent ?? []).map(characterName)
  const [last, ...others] = recent
  return { names: [...new Set([...others, ...mentioned, ...silent, ...(last ? [last] : []), ...all])].filter(Boolean), exchange: others.length > 0 }
}

/**
 * Suggestions for the line being typed. `elementId` places the line in the scene; the line's own
 * half-typed text never counts as a known name or location.
 */
export function suggest(doc: ScriptDocument, elementId: string | null, type: ElementType, textBeforeCursor: string): Suggestion[] {
  const list = suggestAll(doc, elementId, type, textBeforeCursor)
  const no = doc.unsuggested
  return no?.length ? list.filter(s => !no.includes(s.label)) : list
}
function suggestAll(doc: ScriptDocument, elementId: string | null, type: ElementType, textBeforeCursor: string): Suggestion[] {
  if (type !== 'scene' && type !== 'character' && type !== 'transition') return []
  const x = indexOf(doc)
  const at = elementId ? x.position.get(elementId) ?? -1 : -1
  const own = at >= 0 ? factsOf(doc.elements[at], doc.smart.times) : undefined
  const text = textBeforeCursor
  const make = (kind: SuggestionKind, replaceFrom: number, suffix = '', prefix = '') => (label: string): Suggestion =>
    ({ label, insert: prefix + label + suffix, replaceFrom, kind })

  if (type === 'transition')
    return match(rank(doc.smart.transitions, x.trans, own?.trans), text).map(make('transition', 0))

  if (type === 'character') {
    const paren = text.lastIndexOf('(')
    if (paren >= 0) {
      if (text.indexOf(')', paren) >= 0 || !text.slice(0, paren).trim()) return []
      const already = new Set((text.slice(0, paren).match(EXTENSION) ?? []).map(upper))
      const own1 = new Set(own?.exts ?? [])
      const options = rank(doc.smart.extensions, x.exts).filter(e => !already.has(e) &&
        !(own1.has(e) && x.exts.get(e)?.count === 1 && !doc.smart.extensions.some(l => upper(l) === e)))
      return match(options, text.slice(paren)).map(make('extension', paren))
    }
    const { names, exchange } = likelySpeakers(doc, x, at, own?.name ?? '')
    const found = match(names, text).map(make('character', 0))
    // Two people talking: the other one is almost always next.
    if (exchange && !text.trim() && found.length) found[0].guess = true
    return found
  }

  const lead = text.length - text.trimStart().length
  const intro = text.slice(lead).match(INTRO)
  // "INT." is complete but may still become "INT./EXT."; wait for the space before offering places.
  if (!intro || lead + intro[0].length === text.length && !/\s$/.test(text))
    return match(rank(doc.smart.intros, x.intros, own?.intro), text.slice(lead)).map(make('intro', lead, ' '))
  const from = lead + intro[0].length
  const body = text.slice(from)
  let cut = -1
  for (const m of body.matchAll(/\s[-\u2013\u2014]+(?=\s|$)/g)) cut = m.index + m[0].length
  const locs = rank(doc.smart.locations, x.locs, own ? fullLoc(own) : '')
  if (cut < 0) {
    const bases = locs.flatMap(l => l.includes(' - ') ? [l, l.slice(0, l.indexOf(' - '))] : [l])
    return match([...new Set(bases)], body).map(make('location', from))
  }
  const tail = body.slice(cut)
  const pad = tail.length - tail.trimStart().length
  const start = from + cut + pad
  const prefix = pad ? '' : ' '
  const base = upper(body.slice(0, cut).replace(/\s[-\u2013\u2014]+$/, '')).split(DASH).join(' - ')
  if (isTimeOfDay(base.split(' - ').pop()!, doc.smart.times) && base.includes(' - ')) return []
  const times = match(rank(doc.smart.times, x.times, own?.time), tail).map(make('time', start, '', prefix))
  if (!tail.trim() && times.length) times[0].guess = true
  const subs = match([...new Set(locs.filter(l => l.startsWith(base + ' - ')).map(l => l.slice(base.length + 3)))], tail)
    .map(make('sublocation', start, '', prefix))
  return [...times, ...subs].slice(0, LIMIT + 4)
}

const TRANSITION = /^(?:(?:SMASH|MATCH|JUMP|HARD|TIME|QUICK|SLOW|FLASH)\s+)?(?:CUT|DISSOLVE|FADE|WIPE|IRIS)\s+(?:BACK\s+)?TO\s*:$/i
// FADE IN: is not one of these: it opens a script at the left margin.
const TRANSITION_EXACT = /^(?:FADE\s+OUT\s*[.:]|FADE\s+TO\s+(?:BLACK|WHITE)\s*[.:]|(?:TIME|JUMP|SMASH|MATCH)\s+CUT\s*:|INTERCUT(?:\s+WITH)?\s*:)$/i
const ACT = /^(?:ACT\s+(?:ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|[IVX]+|\d+)|TEASER|COLD OPEN|END OF (?:ACT\b.*|TEASER|COLD OPEN|EPISODE|SHOW))$/

/** The element a freshly typed line obviously wants to be, or null to leave it alone. */
export function detectType(text: string): ElementType | null {
  const t = text.trimStart()
  if (/^(?:INT|EXT|INT\.?\/EXT|EXT\.?\/INT|I\/E)\.\s/i.test(t) || /^(?:INT|EXT|INT\/EXT|EXT\/INT|I\/E|EST\.)\s/.test(t)) return 'scene'
  const line = clean(t)
  if (TRANSITION.test(line) || TRANSITION_EXACT.test(line) || /^[A-Z][A-Z ]{1,28} TO:$/.test(line)) return 'transition'
  if (ACT.test(line)) return 'act'
  if (/^(?:CLOSE ON|CLOSE UP|ANGLE ON|WIDE ON|INSERT)\s*[:\u2013\u2014-]/.test(line)) return 'shot'
  return null
}
