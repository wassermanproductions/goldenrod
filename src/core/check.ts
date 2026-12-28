/** Format check: likely slips in the script, most with a one-click fix. */
import { printing, ELEMENT_LABELS, liveTextOf, mergeRuns, type ElementType, type Run, type ScriptDocument, type ScriptElement } from './model'
import { renumberScenes } from './numbering'
import { characterName, parseHeading } from './smart'

export interface Issue {
  /** Stable while the problem exists: rule + element. */
  id: string
  rule: string
  severity: 'error' | 'warning' | 'info'
  elementId: string
  message: string
  fixLabel?: string
  /** Pure: returns a new document. Safe to chain with other fixes. */
  fix?: (doc: ScriptDocument) => ScriptDocument
}

interface Edit { from: number; to: number; insert: string }

/** Replace live-text ranges, keeping the formatting of the run each edit starts in. */
function editRuns(runs: Run[], edits: Edit[]): Run[] {
  let out = runs
  for (const e of [...edits].sort((a, b) => b.from - a.from)) {
    const next: Run[] = []
    let at = 0
    let put = false
    for (const r of out) {
      if (r.change?.kind === 'del') { next.push(r); continue }
      const end = at + r.text.length
      const x = Math.min(Math.max(e.from, at), end) - at
      const y = Math.min(Math.max(e.to, at), end) - at
      const here = !put && e.from >= at && (e.from < end || e.from === end && e.from === e.to)
      if (here) put = true
      next.push({ ...r, text: r.text.slice(0, x) + (here ? e.insert : '') + r.text.slice(y) })
      at = end
    }
    if (!put && e.insert) next.push({ ...(next[next.length - 1] ?? {}), text: e.insert, change: undefined })
    out = next
  }
  return mergeRuns(out)
}

const withRuns = (e: ScriptElement, runs: Run[]): ScriptElement =>
  ({ ...e, runs, ...(e.alts && e.altIndex !== undefined ? { alts: e.alts.map((a, i) => i === e.altIndex ? runs : a) } : {}) })
const mapElement = (id: string, f: (e: ScriptElement) => ScriptElement) => (doc: ScriptDocument): ScriptDocument =>
  ({ ...doc, elements: doc.elements.map(e => e.id === id ? f(e) : e) })
/** Fix by recomputing the edits against the text as it is now, so chained fixes never use stale offsets. */
const textFix = (id: string, edits: (text: string) => Edit[]) => mapElement(id, e => withRuns(e, editRuns(e.runs, edits(liveTextOf(e)))))
const removeElement = (id: string) => (doc: ScriptDocument): ScriptDocument =>
  doc.elements.length > 1 ? { ...doc, elements: doc.elements.filter(e => e.id !== id) } : doc
const retype = (id: string, type: ElementType) => mapElement(id, e => ({ ...e, type }))

/** Extra spaces inside a line. Two spaces after a sentence is a typing habit, not a slip. */
const doubled = (t: string): Edit[] => [...t.matchAll(/(?<=\S)( {2,})(?=\S)/g)]
  .filter(m => !/[.?!:]["'\u201d\u2019)\]]*$/.test(t.slice(0, m.index))).map(m => ({ from: m.index, to: m.index + m[0].length, insert: ' ' }))
const edges = (t: string): Edit[] => {
  const lead = t.length - t.trimStart().length
  const tail = t.trimEnd().length
  return [...(lead ? [{ from: 0, to: lead, insert: '' }] : []), ...(tail < t.length && tail >= lead ? [{ from: tail, to: t.length, insert: '' }] : [])]
}
const nameEnd = (t: string) => { const p = t.indexOf('('); return p > 0 ? t.slice(0, p).trimEnd().length : t.trimEnd().length }

export function editDistance(a: string, b: string, max = 3): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let row = Array.from({ length: b.length + 1 }, (_, j) => j)
  let above: number[] = []
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, above[j - 2] + 1)
      next.push(v)
    }
    if (Math.min(...next) > max) return max + 1
    above = row; row = next
  }
  return row[b.length]
}

/** "MARLOW" / "MARLOWE", but not "GUARD 1" / "GUARD 2", "TWIN A" / "TWIN B" or "LUKE" / "DUKE". */
export function looksLikeTypo(a: string, b: string): boolean {
  if (a === b) return false
  const squash = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, '')
  if (squash(a) === squash(b)) return true
  const short = Math.min(a.length, b.length)
  if (short < 5) return false
  const digits = (s: string) => s.replace(/\D/g, '')
  if (digits(a) !== digits(b)) return false
  const wa = a.split(' '), wb = b.split(' ')
  if (wa.length === wb.length) {
    const diff = wa.map((w, i) => [w, wb[i]]).filter(([x, y]) => x !== y)
    // Every differing word must itself be long enough for a slip to be likelier than a different name.
    if (diff.some(([x, y]) => Math.min(x.length, y.length) < 5 || x[0] !== y[0])) return false
  }
  return editDistance(a, b, 2) <= (short >= 9 ? 2 : 1)
}

/** Templates whose headings are not INT./EXT. slug lines. */
const FREE_HEADINGS = new Set(['stage-play', 'musical', 'audio-drama', 'comic', 'short-story', 'treatment', 'query-letter', 'commercial', 'music-video', 'documentary'])
const LONG_ACTION_LINES = 8
const SPEECH = new Set<ElementType>(['dialogue', 'parenthetical', 'lyrics'])

export function checkFormat(doc: ScriptDocument): Issue[] {
  const issues: Issue[] = []
  const add = (rule: string, severity: Issue['severity'], elementId: string, message: string, fixLabel?: string, fix?: Issue['fix']) =>
    issues.push({ id: rule + ':' + elementId, rule, severity, elementId, message, ...(fix ? { fixLabel, fix } : {}) })
  const els = printing(doc.elements)
  const text = els.map(liveTextOf)
  const filled = (i: number, step: number) => { let j = i + step; while (j >= 0 && j < els.length && !text[j].trim()) j += step; return j }
  const names = new Map<string, { count: number; ids: string[] }>()
  const places = new Map<string, { count: number; ids: string[] }>()
  const talks = new Set<string>()
  const note = (m: typeof names, k: string, id: string) => { if (!k) return; const v = m.get(k); if (v) { v.count++; v.ids.push(id) } else m.set(k, { count: 1, ids: [id] }) }
  let lastCue = ''

  els.forEach((e, i) => {
    const t = text[i]
    const trimmed = t.trim()
    const label = ELEMENT_LABELS[e.type]
    if (!trimmed) {
      // The line being typed at the end, and paragraphs whose text is only a tracked deletion, are fine.
      if (els.length > 1 && i < els.length - 1 && !e.runs.length && !e.scene?.omitted && !e.alts?.some(a => liveTextOf({ runs: a }).trim()))
        add('empty', 'warning', e.id, `Empty ${label} line.`, 'Remove line', removeElement(e.id))
      return
    }
    const space = edges(t)
    if (space.length) add('edge-space', 'info', e.id, 'Extra space at the start or end of the line.', 'Trim', textFix(e.id, edges))
    if (e.type !== 'general' && doubled(t).length) add('double-space', 'info', e.id, 'Double space inside the line.', 'Use one space', textFix(e.id, doubled))

    const before = els[filled(i, -1)]
    const after = els[filled(i, 1)]
    if (e.type === 'scene') {
      lastCue = ''
      if (!e.scene?.omitted && !/^OMIT/i.test(trimmed) && !FREE_HEADINGS.has(doc.template)) {
        const h = parseHeading(t, doc.smart.times)
        note(places, h.location, e.id)
        if (!h.intro) add('heading-intro', 'warning', e.id, 'Scene heading does not start with INT. or EXT.', 'Add INT.', textFix(e.id, () => [{ from: 0, to: 0, insert: 'INT. ' }]))
        else if (!h.location) add('heading-location', 'warning', e.id, 'Scene heading has no location.')
        else if (!h.time) add('heading-time', 'info', e.id, 'Scene heading has no time of day.', 'Add DAY',
          textFix(e.id, s => [{ from: s.replace(/[\s\u2013\u2014-]+$/, '').length, to: s.length, insert: ' - DAY' }]))
      }
      if (doc.numbering.locked && !e.scene?.number && !e.scene?.omitted)
        add('scene-number', 'error', e.id, 'Scene numbers are locked and this scene has none.', 'Number scenes', d => ({ ...d, elements: renumberScenes(d) }))
    }
    if (e.type === 'character') {
      const n = characterName(t)
      note(names, n, e.id)
      if (lastCue && lastCue !== n) talks.add([lastCue, n].sort().join('\0'))
      lastCue = n
      if (!after || !SPEECH.has(after.type)) {
        const wordy = trimmed.split(/\s+/).length > 5 && trimmed !== trimmed.toUpperCase()
        add('cue-alone', 'error', e.id, `${n || 'This cue'} has no dialogue.`, wordy ? 'Change to Action' : undefined, wordy ? retype(e.id, 'action') : undefined)
      }
      // "McCALL" and "DeSOTO" are correct capitals.
      const cue = t.slice(0, nameEnd(t))
      if (/\p{Ll}/u.test(cue.replace(/\b(Mc|Mac|De|Di|La|Le|Van|Von|O['\u2019])(?=\p{Lu})/gu, '')))
        add('cue-case', 'info', e.id, `Character cue "${cue.trim()}" is not in capitals.`, 'Capitalise', textFix(e.id, s => [{ from: 0, to: nameEnd(s), insert: s.slice(0, nameEnd(s)).toUpperCase() }]))
    }
    if ((e.type === 'dialogue' || e.type === 'parenthetical') && (!before || before.type !== 'character' && !SPEECH.has(before.type) || !!before.dual !== !!e.dual)) {
      if (e.type === 'dialogue') add('dialogue-alone', 'error', e.id, 'Dialogue has no character cue.', 'Change to Action', retype(e.id, 'action'))
      else add('parenthetical-alone', 'error', e.id, 'Parenthetical is not attached to a character cue.', 'Change to Action', retype(e.id, 'action'))
    } else if (e.type === 'parenthetical' && (!after || after.type !== 'dialogue' && after.type !== 'lyrics'))
      add('parenthetical-end', 'warning', e.id, 'Parenthetical has no dialogue after it.')
    if (e.type === 'parenthetical' && !(trimmed.startsWith('(') && trimmed.endsWith(')')))
      add('parentheses', 'warning', e.id, 'Parenthetical is missing its parentheses.', 'Add parentheses',
        textFix(e.id, s => { const c = s.trim(); return [{ from: 0, to: s.length, insert: '(' + c.replace(/^\(/, '').replace(/\)$/, '') + ')' }] }))
    if (e.type === 'action') {
      const lines = Math.ceil(trimmed.length / 58)
      if (lines > LONG_ACTION_LINES) add('long-action', 'warning', e.id, `This action block runs about ${lines} lines. Consider breaking it up.`)
    }
    if (e.type === 'transition' && after?.type === 'transition' && !/^FADE IN/i.test(liveTextOf(after).trim()))
      add('transition-pair', 'warning', after.id, `Two transitions in a row: "${trimmed}" then "${liveTextOf(after).trim()}".`, 'Remove the second', removeElement(after.id))
    // Parentheticals have their own rule above.
    if (e.type !== 'parenthetical') {
      const c = (re: RegExp) => t.match(re)?.length ?? 0
      const straight = t.replace(/\d"/g, '').match(/"/g)?.length ?? 0
      // A speech that continues in the next paragraph leaves its quotation open on purpose.
      const continues = !!after && after.type === e.type && /^["\u201c]/.test(liveTextOf(after).trim())
      if ((straight % 2 || c(/\u201c/g) > c(/\u201d/g)) && !continues) add('quotes', 'warning', e.id, 'Quotation mark is never closed.')
      if (c(/\(/g) > c(/\)/g) || c(/\[/g) > c(/\]/g)) add('brackets', 'warning', e.id, 'Bracket is never closed.')
    }
  })

  const twins = (m: typeof names, rule: string, what: string, apart: (a: string, b: string) => boolean, rename: (from: string, to: string) => NonNullable<Issue['fix']>) => {
    const all = [...m].sort((a, b) => b[1].count - a[1].count)
    const done = new Set<string>()
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const [good, g] = all[i], [odd, o] = all[j]
      if (done.has(odd) || done.has(good) || !looksLikeTypo(good, odd) || apart(good, odd)) continue
      // Two names that are both used throughout are two people, or two places.
      if (o.count > 2 && o.count > g.count * 0.25) continue
      done.add(odd)
      add(rule, 'warning', o.ids[0], `${what} "${odd}" (${o.count}) looks like "${good}" (${g.count}).`, `Rename to ${good}`, rename(odd, good))
    }
  }
  twins(names, 'similar-character', 'Character', (a, b) => talks.has([a, b].sort().join('\0')), (from, to) => d => ({
    ...d, elements: d.elements.map(e => e.type === 'character' && characterName(liveTextOf(e)) === from ? withRuns(e, editRuns(e.runs, [{ from: 0, to: nameEnd(liveTextOf(e)), insert: to }])) : e),
  }))
  twins(places, 'similar-location', 'Location', () => false, (from, to) => d => ({
    ...d, elements: d.elements.map(e => {
      if (e.type !== 'scene') return e
      const t = liveTextOf(e)
      const at = t.toUpperCase().indexOf(from)
      return at >= 0 && parseHeading(t, d.smart.times).location === from ? withRuns(e, editRuns(e.runs, [{ from: at, to: at + from.length, insert: to }])) : e
    }),
  }))
  const order = new Map(els.map((e, i) => [e.id, i]))
  return issues.sort((a, b) => order.get(a.elementId)! - order.get(b.elementId)!)
}

/** Apply every available fix (or just the given issue ids), re-checking between passes. */
export function fixAll(doc: ScriptDocument, ids?: Iterable<string>): ScriptDocument {
  const only = ids ? new Set(ids) : null
  let out = doc
  for (let pass = 0; pass < 4; pass++) {
    const todo = checkFormat(out).filter(i => i.fix && (!only || only.has(i.id)))
    if (!todo.length) break
    for (const i of todo) out = i.fix!(out)
  }
  return out
}
