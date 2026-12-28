import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { newDocument, normalizeDocument, type ElementType, type ScriptDocument, type ScriptElement } from '@core/model'
import { matchCase, matchQuotes, occurrences, quietWords, resetScans, scan, skipsFor } from '@core/spelling'
import { inflect, wantsParticiple } from '@core/inflect'
import { Thesaurus } from '@core/thesaurus'
import { findNames, initial, ORIGINS, type NameFilter } from '@core/names'

const el = (id: string, type: ElementType, text: string, extra: Partial<ScriptElement> = {}): ScriptElement => ({ id, type, runs: [{ text }], ...extra })
const doc = (elements: ScriptElement[], more: Partial<ScriptDocument> = {}): ScriptDocument => ({ ...newDocument(), elements, ...more })
/** Answers every question the way a dictionary with these mistakes would. */
function misses(d: ScriptDocument, wrong: string[]) {
  resetScans()
  const known = new Map<string, boolean>()
  for (let i = 0; i < 20; i++) {
    const r = scan(d.elements, skipsFor(d), known)
    if (!r.need.length) return r.misses.map(m => m.text)
    for (const w of r.need) known.set(w, !wrong.some(x => w.toLowerCase().includes(x)))
  }
  throw new Error('The scan never settled')
}

describe('spelling', () => {
  it('finds mistakes in order and says where they stand', () => {
    const d = doc([el('a', 'action', 'A wierd light.'), el('b', 'dialogue', 'I recieve it.')])
    expect(misses(d, ['wierd', 'reciev'])).toEqual(['wierd', 'recieve'])
    expect(occurrences(d.elements, 'wierd')).toMatchObject([{ elementId: 'a', from: 2, to: 7, text: 'wierd' }])
  })
  it('leaves names, headings, extensions and omitted scenes alone', () => {
    const d = doc([
      el('s', 'scene', 'INT. ZORBLAX HALL - NIGHT', { scene: {} as never }), el('a', 'action', 'Oyelaran\u2019s lamp.'),
      el('c', 'character', 'OYELARAN (V.O.)'), el('d', 'dialogue', 'Fine.'),
      el('o', 'scene', 'INT. HOLE - DAY', { scene: { omitted: { elements: [el('x', 'action', 'zorblax')] } } as never }),
    ])
    expect(misses(d, ['zorblax', 'oyelaran'])).toEqual([])
  })
  it('honors the words ignored in the script, in any capitals', () => {
    const e = [el('a', 'action', 'The gribble. Gribble! GRIBBLE.')]
    expect(misses(doc(e), ['gribble'])).toHaveLength(3)
    expect(misses(doc(e, { ignoredWords: ['gribble'] }), ['gribble'])).toEqual([])
  })
  it('opens scripts saved before there was a list', () => {
    const old: any = JSON.parse(JSON.stringify(newDocument())); delete old.ignoredWords
    expect(normalizeDocument(old).ignoredWords).toEqual([])
  })
  it('handles curly apostrophes and hyphens', () => {
    expect(misses(doc([el('a', 'action', 'Don\u2019t go. The keeper\u2019s half-lit room.')]), ['zzz'])).toEqual([])
    expect(misses(doc([el('a', 'action', 'A well-knwon man.')]), ['knwon'])).toHaveLength(1)
  })
  it('keeps capitals and quotes when a word is replaced', () => {
    expect(matchCase('Wierd', 'weird')).toBe('Weird'); expect(matchCase('WIERD', 'weird')).toBe('WEIRD'); expect(matchCase('wierd', 'weird')).toBe('weird')
    expect(matchQuotes('dosn\u2019t', "doesn't")).toBe('doesn\u2019t')
  })
  it('marks names and ignored words for no underline', () => {
    const d = doc([el('c', 'character', 'OYELARAN'), el('d', 'dialogue', 'Hi.')], { ignoredWords: ['gribble'] })
    const t = 'Oyelaran has a gribble lamp'
    expect(quietWords(t, skipsFor(d)).map(w => t.slice(w.from, w.to))).toEqual(['Oyelaran', 'gribble'])
  })
  it('scans a feature-length script quickly', () => {
    const d = doc(Array.from({ length: 3000 }, (_, i) => el(`e${i}`, i % 3 ? 'action' : 'dialogue', `The keeper counts lamp number word${'abcdefghij'[i % 10]} along the harbor wall.`)))
    const t = performance.now(); misses(d, ['zzz'])
    expect(performance.now() - t).toBeLessThan(2000)
  })
})

describe('thesaurus', () => {
  const book = new Thesaurus(readFileSync(join(import.meta.dirname, '../../../src/renderer/public/thesaurus/words.txt'), 'utf8'))
  const words = (w: string) => book.lookup(w, false).flatMap(m => [...m.same, ...m.close, ...m.exact, ...m.general])
  it('answers in the form of the word asked about', () => {
    expect(words('walked')).toContain('marched'); expect(words('walks')).toContain('marches'); expect(words('walking')).toContain('marching')
  })
  it('groups by meaning and part of speech', () => { expect(new Set(book.lookup('light', false).map(m => m.part)).size).toBeGreaterThan(1) })
  it('has nothing for a word nobody uses', () => { expect(book.lookup('zqxvkjw', false)).toEqual([]) })
  it('carries its license and stays small', () => {
    const file = readFileSync(join(import.meta.dirname, '../../../src/renderer/public/thesaurus/words.txt'))
    expect(file.length).toBeLessThan(4e6); expect(file.subarray(0, 3000).toString()).toContain('Princeton University')
    expect(readFileSync(join(import.meta.dirname, '../../../NOTICE'), 'utf8')).toContain('WordNet 3.1 Copyright 2011')
  })
  it('knows irregular words', () => {
    expect(inflect('run', 'v', 'past')).toBe('ran'); expect(inflect('take', 'v', 'participle')).toBe('taken'); expect(inflect('stop', 'v', 'ing')).toBe('stopping')
    expect(wantsParticiple('She has ')).toBe(true); expect(wantsParticiple('She ')).toBe(false)
  })
})

describe('names', () => {
  const f: NameFilter = { kind: 'all', origin: 'all', first: '', last: '', part: 'full' }
  it('filters by letter and origin', () => {
    const list = findNames({ ...f, first: 'M', origin: ORIGINS[0].id }, 3)
    expect(list.length).toBeGreaterThan(0)
    for (const n of list) { expect(initial(n.name)).toBe('M'); expect(n.origin).toBe(ORIGINS[0].label) }
  })
  it('gives no repeats, and other names for another draw', () => {
    const a = findNames(f, 1).map(n => n.name), b = findNames(f, 2).map(n => n.name)
    expect(new Set(a).size).toBe(a.length); expect(a).not.toEqual(b); expect(findNames(f, 1).map(n => n.name)).toEqual(a)
  })
})
