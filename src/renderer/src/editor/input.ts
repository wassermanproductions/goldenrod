/** Typed text: capitals, smart quotes, parentheses, automatic element changes, macros. */
import type { EditorState, Transaction } from 'prosemirror-state'
import { closeHistory } from 'prosemirror-history'
import { M, schema } from './schema'
import { rememberCase, typedCase } from './normalize'
import { CAPS_STORED, here, retype, type EditorEnv, type Here } from './lines'

type Dispatch = (tr: Transaction) => void
const BOUNDARY = /[\s.,;:!?)"”’\]]/
const PROSE = ['action', 'dialogue', 'general']

export const smartQuote = (ch: string, before: string): string => {
  const open = !before || /[\s([{\u2014\u2013\u201c\u2018-]$/.test(before)
  return ch === '"' ? (open ? '\u201c' : '\u201d') : open ? '\u2018' : '\u2019'
}
export const startsSentence = (before: string): boolean =>
  /^["'“‘(]*$/.test(before) || /\n["'“‘(]*$/.test(before) || (/[.!?]["'”’)]*\s+["'“‘(]*$/.test(before) && !/(?:\.\.\.|\b(?:e\.g|i\.e|vs|etc|approx|no)\.)["'”’)]*\s+["'“‘(]*$/i.test(before))

/** Replace an abbreviation that ends at the caret. The caret must sit right after the trigger. */
export function expandMacro(env: EditorEnv, state: EditorState, before: string, end: number): Transaction | null {
  for (const m of env.doc().macros) {
    const t = m.trigger
    if (!t || before.length < t.length || before.slice(-t.length).toLowerCase() !== t.toLowerCase()) continue
    const lead = before.slice(0, -t.length)
    if (/[\p{L}\p{N}]$/u.test(lead) && /^[\p{L}\p{N}]/u.test(t)) continue
    const tr = state.tr
    const from = end - t.length
    const marks = state.doc.resolve(from + 1).marks().filter(x => x.type !== M.change)
    // "Teh" at the start of a sentence becomes "The".
    const typed = before.slice(-t.length), loud = t.length > 1 && typed === typed.toUpperCase() && typed !== t && t === t.toLowerCase()
    const out = loud ? m.text.toUpperCase() : typed[0] !== t[0] && typed[0] === t[0].toUpperCase() ? m.text.slice(0, 1).toUpperCase() + m.text.slice(1) : m.text
    if (out) tr.replaceWith(from, end, schema.text(out, marks)); else tr.delete(from, end)
    if (m.element && !lead.trim()) retype(tr, state.doc.resolve(from).before(), m.element)
    return tr
  }
  return null
}

/** Handles one typed string. False lets the browser's own insertion stand. */
export function typeText(env: EditorEnv, getState: () => EditorState, dispatch: Dispatch, from: number, to: number, text: string): boolean {
  const state = getState()
  const $from = state.doc.resolve(from)
  if ($from.parent !== state.doc.resolve(to).parent) return false
  const l = here(state)
  if (!l || $from.before() !== l.pos) return false
  if (l.attrs.scene?.omitted) return true
  const start = l.start
  const before = l.text.slice(0, from - start)
  const after = l.text.slice(to - start)
  const prefs = env.prefs()

  if (text === ')' && from === to && l.type === 'parenthetical' && after === ')') {
    dispatch(state.tr.setSelection((state.selection.constructor as any).create(state.doc, from + 1)))
    return true
  }
  if (text === '(' && l.type === 'parenthetical' && before === '(' && from === to) return true
  if (text === '(' && l.type === 'dialogue' && !l.text) {
    const tr = retype(state.tr, l.pos, 'parenthetical')
    dispatch(tr.setSelection((state.selection.constructor as any).create(tr.doc, l.pos + 2)).scrollIntoView())
    return true
  }

  let out = text
  if (CAPS_STORED.includes(l.type) && env.doc().styles[l.type].caps) {
    out = text.toUpperCase()
    // Kept in case this line turns out to be something else: "some words" typed on a heading, then made Action.
    const known = typedCase.get(l.attrs.id) ?? ''
    if (!after && known.toUpperCase().startsWith(before) && out.length === text.length)
      rememberCase(l.attrs.id, known.slice(0, before.length) + (prefs.autoCapitalize && text.length === 1 && startsSentence(before) ? out : text))
  }
  else if (prefs.autoCapitalize && PROSE.includes(l.type) && text.length === 1 && text !== text.toUpperCase() && startsSentence(before)) out = text.toUpperCase()
  if (prefs.smartQuotes && (text === '"' || text === "'")) out = smartQuote(text, before)

  const boundary = text.length === 1 && BOUNDARY.test(text) && from === to
  const conversion = from === to ? conversionFor(l, before + out, after) : null
  const fixI = boundary && prefs.autoCapitalize && PROSE.includes(l.type) && /(^|[\s("“‘—-])i$/.test(before)
  const contraction = from === to && prefs.autoCapitalize && PROSE.includes(l.type) && /['’]/.test(out) && /(^|[\s("“‘—-])i$/.test(before)
  const macro = boundary && env.doc().macros.some(m => m.trigger && before.toLowerCase().endsWith(m.trigger.toLowerCase()))
  const struck = state.doc.resolve(from).marks().some(m => m.type === M.change && m.attrs.kind === 'del')
  if (out === text && !conversion && !fixI && !contraction && !macro && !struck) return false

  const tr = state.tr
  const marks = (state.storedMarks ?? (to > from ? state.doc.resolve(from).marksAcross(state.doc.resolve(to)) ?? [] : $from.marks()))
    .filter(m => !(m.type === M.change && m.attrs.kind === 'del'))
  tr.replaceWith(from, to, schema.text(out, marks))
  if (fixI || contraction) tr.replaceWith(from - 1, from, schema.text('I', $from.marks()))
  dispatch(tr.scrollIntoView())

  // Corrections are their own undo step: one undo brings back exactly what was typed.
  if (macro) {
    const now = getState()
    const x = expandMacro(env, now, before, from)
    if (x) { dispatch(closeHistory(x)); dispatch(closeHistory(getState().tr)); return true }
  }
  if (conversion) {
    const now = getState()
    // Every other transition sits at the right; a script fades in at the left, in capitals.
    if (conversion === 'transition' && /^\s*fade in/i.test(before)) {
      const words = (before + out).toUpperCase()
      // A new script starts on a heading, which this is not.
      if (l.type !== 'action') dispatch(closeHistory(retype(now.tr, l.pos, 'action')))
      const shown = getState().doc.textBetween(start, start + words.length)
      if (words !== shown) dispatch(closeHistory(getState().tr.replaceWith(start, start + words.length, schema.text(words, $from.marks()))))
    } else dispatch(closeHistory(retype(now.tr, l.pos, conversion)))
    dispatch(closeHistory(getState().tr))
  }
  return true
}

const HEADING = /^(?:int|ext|i\/e|int\.?\/ext|ext\.?\/int)\.$/i
const HEADING_SPACE = /^(?:INT|EXT|I\/E|INT\/EXT|EXT\/INT)\s$/i
const CUT = /^(?:(?:(?:smash|match|jump|hard|time|quick|slow|flash) )?cut to|dissolve to|fade to(?: black| white)?|fade (?:in|out)|wipe to|intercut with|(?:smash|match|jump|time) cut):$/i
const FADE_DOT = /^(?:FADE (?:IN|OUT|TO BLACK|TO WHITE))\.$/

/** The element a line has just become by typing its last character. */
export function conversionFor(l: Pick<Here, 'type' | 'dual'>, text: string, after: string): 'scene' | 'transition' | null {
  if (l.dual || !['action', 'general', 'scene'].includes(l.type)) return null
  const t = text.replace(/^\s+/, '')
  if (l.type !== 'scene' && (HEADING.test(t) || HEADING_SPACE.test(t))) return 'scene'
  if (!after.trim() && (CUT.test(t) || FADE_DOT.test(t))) return 'transition'
  return null
}
