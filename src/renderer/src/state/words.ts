/** The dictionary's answers, kept so each word is asked about once, and the thesaurus, read when first used. */
import { keyOf, matchCase, matchQuotes, plain, resetScans } from '@core/spelling'
import { wantsParticiple } from '@core/inflect'
import type { Thesaurus } from '@core/thesaurus'
import { openTool, runCommand } from '../commands'
import { useApp, type WordSpot } from './store'

const app = () => useApp.getState()
const speller = () => window.goldenrod.spelling

/* ── Spelling ──────────────────────────────────────────────────────────── */

export const known = new Map<string, boolean>()
/** Told whenever an answer may have changed. */
const waiting = new Set<() => void>()
export const onDictionary = (fn: () => void) => { waiting.add(fn); return () => { waiting.delete(fn) } }
function changed() { resetScans(); for (const fn of [...waiting]) fn() }

const SLICE = 8
const pause = () => new Promise<void>(r => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r() }; c.port2.postMessage(0) })
/** Ask about words a few at a time. Each answer can take a millisecond, so the window gets a turn in between. */
export async function ask(words: string[], wanted: () => boolean): Promise<void> {
  let began = performance.now()
  for (let i = 0; i < words.length; i += 4) {
    const some = words.slice(i, i + 4)
    speller().check(some).forEach((ok, k) => known.set(some[k], ok))
    if (performance.now() - began < SLICE) continue
    await pause()
    if (!wanted()) return
    began = performance.now()
  }
}
/** A dictionary that has not arrived accepts anything, so ask about something no language has. */
export const dictionaryWorks = () => !speller().check(['zqxvkjw'])[0]

export function suggestions(word: string): string[] {
  const w = plain(word), found = speller().suggest(w)
  const caps = w.length > 1 && w === w.toUpperCase()
  const all = found.length || !caps ? found : speller().suggest(w.toLowerCase())
  return [...new Set(all.map(s => matchQuotes(word, matchCase(word, s))))].filter(s => s !== word).slice(0, 7)
}
export async function learn(word: string) {
  const w = plain(word)
  if (!await speller().learn(w)) return app().toast('That word could not be added to the dictionary.', 'error')
  accept(w)
  app().toast(`Added “${w}” to the dictionary`, 'success', { label: 'Undo', run: () => { void speller().forget(w).then(() => { known.clear(); changed() }) } })
}
function accept(w: string) {
  for (const f of new Set([w, w.toLowerCase(), w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()])) known.set(f, true)
  changed()
}
/** The list belongs to the script rather than its text, so it is not a step to undo. */
export const ignoreWord = (word: string) => app().update(d => (d.ignoredWords.some(w => keyOf(w) === keyOf(word)) ? d : { ...d, ignoredWords: [...d.ignoredWords, plain(word)] }), { undo: false })
export const stopIgnoring = (word: string) => app().update(d => ({ ...d, ignoredWords: d.ignoredWords.filter(w => w !== word) }), { undo: false })

/* ── Thesaurus ─────────────────────────────────────────────────────────── */

let book: Promise<Thesaurus> | null = null
export function thesaurus(): Promise<Thesaurus> {
  return book ??= Promise.all([import('@core/thesaurus'), fetch('/thesaurus/words.txt').then(r => { if (!r.ok) throw new Error('Missing word list'); return r.text() })])
    .then(([m, text]) => new m.Thesaurus(text)).catch(e => { book = null; throw e })
}
/** Put `text` in place of a word, in the same capitals. Returns where it now stands. */
export function replaceWith(at: WordSpot, text: string): WordSpot | null {
  const next = matchQuotes(at.text, matchCase(at.text, text))
  if (!app().editor?.replaceWords([{ ...at, was: at.text, text: next }])) return null
  return { ...at, text: next, to: at.from + next.length }
}

/** Answers the right-click menu. */
export function startWords(): () => void {
  let at: WordSpot | null = null
  const offs = [
    window.goldenrod.spelling.onChange(() => { known.clear(); changed() }),
    window.goldenrod.onContext(async () => {
      const ed = app().editor
      if (!ed || !document.activeElement?.closest('.ProseMirror')) return null
      const spot = at = ed.wordAt(true)
      return { word: at?.text ?? '', // The first look-up reads the whole word list. The menu does not wait for that on a slow computer.
        groups: spot ? await Promise.race([thesaurus().then(t => t.brief(spot.text, wantsParticiple(spot.before))), new Promise<null>(r => setTimeout(r, 200, null))]) : [] }
    }),
    window.goldenrod.onContextPick((action, value) => {
      if (action === 'learned') accept(plain(value))
      else if (action === 'ignore') ignoreWord(value)
      else if (action === 'spelling') runCommand('tools.spelling')
      else if (action === 'thesaurus') openTool('thesaurus', at ?? undefined)
      else if (at && !(action === 'fix' ? app().editor?.replaceWords([{ ...at, was: at.text, text: value }]) : replaceWith(at, value))) app().toast('That word has changed since. Try again.')
    }),
  ]
  return () => offs.forEach(f => f())
}
