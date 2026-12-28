import { describe, expect, it } from 'vitest'
import { undo } from 'prosemirror-history'
import { AllSelection, TextSelection } from 'prosemirror-state'
import { newDocument, type ScriptDocument } from '@core/model'
import { Bench, type Spec } from './helpers'
import * as E from '../../../src/renderer/src/editor/edit'
import { clearRevised, listChanges, markRevised, resolveChanges, trackedDelete } from '../../../src/renderer/src/editor/changes'
import { compile, findKey, findMatches, findTr, replaceTr } from '../../../src/renderer/src/editor/find'

const track = (s: Spec[]) => new Bench(s, { trackChanges: true })
const back = (b: Bench) => { if (!b.run(E.backspace)) { const t = trackedDelete(b.state, -1); if (t) b.dispatch(t) } }
const fwd = (b: Bench) => { if (!b.run(E.deleteForward)) { const t = trackedDelete(b.state, 1); if (t) b.dispatch(t) } }
const settle = (b: Bench, ok: boolean) => { const t = resolveChanges(b.state, 'all', ok); if (t) b.dispatch(t); return b.plain }

describe('track changes', () => {
  it('marks insertions as one change', () => { const b = track([['action', 'Rain| falls']]); b.type(' now'); expect(b.tracked).toEqual(['Rain+ now+ falls']); expect(listChanges(b.state.doc)).toMatchObject([{ kind: 'ins', author: 'Ana', text: ' now' }]) })
  it('Backspace strikes and steps over struck text', () => {
    const b = track([['action', 'abcd|']]); back(b); back(b); expect(b.tracked).toEqual(['ab-cd-']); expect(b.view).toEqual(['action:ab|cd'])
    b.dispatch(b.state.tr.setSelection(TextSelection.atEnd(b.state.doc))); back(b); expect(b.tracked).toEqual(['a-bcd-'])
  })
  it('Delete moves forward', () => { const b = track([['action', '|abcd']]); fwd(b); fwd(b); expect(b.tracked).toEqual(['-ab-cd']); expect(b.view).toEqual(['action:ab|cd']) })
  it('a run of Backspaces is one change', () => {
    const b = track([['action', 'abcd|']]); for (let i = 0; i < 3; i++) { b.now = `2026-01-01T10:00:0${i}.000Z`; back(b) }
    expect(listChanges(b.state.doc)).toMatchObject([{ kind: 'del', text: 'bcd' }])
  })
  it('own insertions really go', () => { const b = track([['action', 'a|b']]); b.type('xy'); back(b); expect(b.tracked).toEqual(['a+x+b']); back(b); expect(b.tracked).toEqual(['ab']) })
  it('typing over a selection keeps the old words', () => { const b = track([['action', 'a |big| cat']]); b.type('w'); expect(b.tracked[0]).toBe('a -big-+w+ cat'); expect(b.state.selection.from).toBe(7) })
  it('deleting dual dialogue never leaves a side empty', () => {
    const b = track([['action', 'Rain.'], ['character', 'MARA', { dual: 'left' }], ['dialogue', 'Hi.', { dual: 'left' }], ['character', '|', { dual: 'right' }], ['dialogue', '', { dual: 'right' }]])
    b.type('ben'); b.dispatch(b.state.tr.setSelection(new AllSelection(b.state.doc)).deleteSelection())
    expect(() => b.state.doc.check()).not.toThrow()
    expect(b.tracked.filter(Boolean)).toEqual(['-Rain.-', '-MARA-', '-Hi.-'])
  })
  it('deletes across paragraphs without joining them', () => {
    const b = track([['action', 'one |two'], ['action', 'mid'], ['dialogue', 'three| four']]); b.run(E.backspace)
    expect(b.tracked).toEqual(['one -two-', '-mid-', '-three- four'])
    const c = track([['action', 'one |two'], ['action', 'mid'], ['dialogue', 'three| four']]); c.run(E.backspace)
    expect(settle(b, true)).toEqual(['action:one ', 'dialogue: four']); expect(settle(c, false)).toEqual(['action:one two', 'action:mid', 'dialogue:three four'])
  })
  it('splits, joins and new paragraphs', () => {
    const b = track([['action', 'one|two']]); b.run(E.enter(b.env)); expect(b.tracked).toEqual(['one', 'two']); back(b); expect(b.tracked).toEqual(['onetwo'])
    const c = track([['action', 'one|']]); c.run(E.enter(c.env)); c.type('New'); expect(c.tracked).toEqual(['one', '+New+']); expect(settle(c, false)).toEqual(['action:one'])
  })
  it('resolves one at a time', () => {
    const b = track([['action', 'a|bc']]); b.type('X'); fwd(b); expect(b.tracked).toEqual(['a+X+-b-c'])
    const [ins, del] = listChanges(b.state.doc); b.dispatch(resolveChanges(b.state, ins.id, true)!); expect(b.tracked).toEqual(['aX-b-c'])
    b.dispatch(resolveChanges(b.state, del.id, false)!); expect(b.tracked).toEqual(['aXbc'])
  })
  it("strikes another author's insertion, and undo is clean", () => {
    const b = new Bench([['action', '', { runs: [{ text: 'a' }, { text: 'bo', change: { kind: 'ins', author: 'Ben', at: '2026-01-01T00:00:00Z' } }] }]], { trackChanges: true })
    b.dispatch(b.state.tr.setSelection(TextSelection.atEnd(b.state.doc))); back(b); expect(b.tracked).toEqual(['a+b+-o-']); b.run(undo); expect(b.tracked).toEqual(['a+bo+'])
  })
  it('random edits always leave a valid script, and rejecting restores the text', () => {
    let seed = 11; const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n
    for (let k = 0; k < 40; k++) {
      const b = track([['scene', 'INT. BARN'], ['action', 'alpha beta gamma'], ['character', 'IDA'], ['dialogue', 'delta epsilon']])
      b.prefs.autoCapitalize = false
      for (let i = 0; i < 12; i++) {
        const size = b.state.doc.content.size
        b.dispatch(b.state.tr.setSelection(TextSelection.between(b.state.doc.resolve(rnd(size)), b.state.doc.resolve(rnd(size)))))
        if (rnd(3) === 0) b.type('q'); else back(b)
        b.state.doc.check()
      }
      expect(settle(b, false).map(s => s.slice(s.indexOf(':') + 1)).join('')).toBe('INT. BARNalpha beta gammaIDAdelta epsilon')
      expect(listChanges(b.state.doc)).toEqual([])
    }
  })
})

describe('revision marks', () => {
  const rev = (s: Spec[], more: Partial<ScriptDocument> = {}) => { const d = newDocument(); return new Bench(s, { revisions: { ...d.revisions, active: 2, mode: true, sets: [] }, ...more }) }
  it('marks typed text only', () => { const b = rev([['action', 'a|b']]); b.type('xy'); expect(b.elements[0].runs).toEqual([{ text: 'a' }, { text: 'xy', rev: 2 }, { text: 'b' }]) })
  it('a deletion marks its neighbour', () => { const b = rev([['action', 'one |two| three']]); b.run(E.backspace); expect(b.elements[0].runs).toEqual([{ text: 'one' }, { text: ' ', rev: 2 }, { text: ' three' }]) })
  it('a deleted paragraph marks the next one', () => { const b = rev([['action', 'one'], ['action', '|two'], ['action', '|three']]); b.run(E.backspace); expect(b.plain).toEqual(['action:one', 'action:three']); expect(b.elements[1].revDeleted).toBe(2) })
  it('erasing fresh text leaves nothing', () => { const b = rev([['action', 'ab|']]); b.type('x'); b.dispatch(b.state.tr.delete(3, 4)); expect(b.elements[0].runs).toEqual([{ text: 'ab' }]) })
  it('mark and clear by hand; undo restores', () => {
    const b = new Bench([['action', '|one| two']]); b.dispatch(markRevised(b.state, 3)!); expect(b.elements[0].runs[0]).toEqual({ text: 'one', rev: 3 })
    b.dispatch(clearRevised(b.state)); expect(b.elements[0].runs).toEqual([{ text: 'one two' }])
    const c = rev([['action', 'a|']]); c.type('b'); c.run(undo); expect(c.elements[0].runs).toEqual([{ text: 'a' }])
  })
  it('accepting a tracked deletion while revising marks the spot', () => {
    const b = rev([['action', 'one |two| x']], { trackChanges: true }); b.run(E.backspace); b.dispatch(resolveChanges(b.state, 'all', true)!)
    expect(b.elements[0].runs.some(r => r.rev === 2)).toBe(true); expect(b.plain).toEqual(['action:one  x'])
  })
})

describe('find and replace', () => {
  const q = (text: string, x = {}) => ({ text, matchCase: false, wholeWord: false, regex: false, types: null, ...x })
  const b = () => new Bench([['action', '', { runs: [{ text: 'The Key, ' }, { text: 'key', b: true }, { text: ' keyring' }] }], ['dialogue', 'My key.']])
  it('counts by options', () => {
    const d = b().state.doc, n = (x: ReturnType<typeof q>) => findMatches(d, x).length
    expect([n(q('key')), n(q('key', { matchCase: true })), n(q('key', { wholeWord: true })), n(q('key', { types: ['dialogue'] })), n(q('k.y\\b', { regex: true })), n(q('.')), n(q('x*', { regex: true }))]).toEqual([4, 3, 3, 1, 3, 1, 0])
    expect(() => compile(q('(', { regex: true }))).toThrow(SyntaxError)
  })
  it('replaces everything as one undo, keeping formatting and groups', () => {
    const x = b(), query = q('(k)ey', { regex: true }); const before = x.elements
    x.dispatch(findTr(x.state, query)); x.dispatch(replaceTr(x.state, query, findKey.getState(x.state)!.matches, '$1it'))
    expect(x.plain).toEqual(['action:The Kit, kit kitring', 'dialogue:My kit.']); expect(x.elements[0].runs[1]).toEqual({ text: 'kit', b: true })
    x.run(undo); expect(x.elements).toEqual(before)
  })
})
