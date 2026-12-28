import { describe, expect, it } from 'vitest'
import { newDocument } from '@core/model'
import { undo } from 'prosemirror-history'
import { Bench } from './helpers'
import { indexDoc } from '../../../src/renderer/src/editor/convert'
import { lineAttrs } from '../../../src/renderer/src/editor/schema'
import { replaceWords, wordAt } from '../../../src/renderer/src/editor/words'

const idOf = (b: Bench, i: number) => lineAttrs(indexDoc(b.state.doc).lines[i].node).id
const swap = (b: Bench, ...list: [number, number, string, string][]) => {
  const r = replaceWords(b.state, list.map(([line, from, was, text]) => ({ elementId: idOf(b, line), from, to: from + was.length, was, text })))
  b.dispatch(r.tr); return r.count
}

describe('replacing words', () => {
  it('changes several at once and undoes them together', () => {
    const b = new Bench([['action', 'teh cat and teh dog|'], ['dialogue', 'teh end']])
    expect(swap(b, [0, 0, 'teh', 'the'], [0, 12, 'teh', 'the'], [1, 0, 'teh', 'the'])).toBe(3)
    expect(b.plain).toEqual(['action:the cat and the dog', 'dialogue:the end'])
    b.run(undo); expect(b.plain).toEqual(['action:teh cat and teh dog', 'dialogue:teh end'])
  })
  it('leaves a word alone that has changed since', () => {
    const b = new Bench([['action', 'the cat|']]); expect(swap(b, [0, 0, 'teh', 'the'])).toBe(0); expect(b.plain).toEqual(['action:the cat'])
  })
  it('is tracked, and finds its place past struck text', () => {
    const b = new Bench([['action', 'a |big| wierd cat']], { trackChanges: true })
    b.type('w'); swap(b, [0, 4, 'wierd', 'weird'])
    expect(b.tracked[0]).toMatch(/^a -big-\+w\+ /); expect(b.tracked[0]).toContain('-wierd-'); expect(b.tracked[0]).toContain('+weird+')
    b.run(undo); expect(b.tracked).toEqual(['a -big-+w+ wierd cat'])
  })
  it('is marked as revised in revision mode', () => {
    const b = new Bench([['action', 'a wierd cat|']], { revisions: { ...newDocument().revisions, active: 2, mode: true, sets: [] } })
    swap(b, [0, 2, 'wierd', 'weird']); expect(b.elements[0].runs).toEqual([{ text: 'a ' }, { text: 'weird', rev: 2 }, { text: ' cat' }])
  })
  it('finds the word at the cursor, without its possessive, and none in a cue', () => {
    expect(wordAt(new Bench([['action', 'the keep|er\u2019s lamp']]).state)).toMatchObject({ text: 'keeper', from: 4, to: 10, before: 'the ' })
    expect(wordAt(new Bench([['action', 'the |lamp room| here']]).state)).toMatchObject({ text: 'lamp room' })
    expect(wordAt(new Bench([['character', 'KEE|PER']]).state)).toBeNull()
  })
})
