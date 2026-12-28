import { describe, expect, it } from 'vitest'
import type { FindFormat, FindQuery } from '../../../src/renderer/src/state/store'
import { findKey, findMatches, findTr, replaceTr } from '../../../src/renderer/src/editor/find'
import { Bench } from './helpers'

const bench = () => new Bench([
  ['action', '', { runs: [{ text: 'The ' }, { text: 'red ', b: true }, { text: 'lamp', b: true, i: true }, { text: ' and the lamp' }] }],
  ['dialogue', '', { runs: [{ text: 'A lamp', u: true }, { text: ', ' }, { text: 'lit', highlight: '#ffe27a' }, { text: ' twice', rev: 1 }, { text: ' over', note: 'n1' }] }],
])
const q = (formats: FindFormat[] | null, text = '', extra: Partial<FindQuery> = {}): FindQuery => ({ text, matchCase: false, wholeWord: false, regex: false, types: null, formats, ...extra })
const found = (x: Bench, query: FindQuery) => findMatches(x.state.doc, query).map(m => x.state.doc.textBetween(m.from, m.to))

describe('finding by format', () => {
  it('finds each stretch that has the format when there is no text', () => {
    const x = bench()
    expect(found(x, q(['bold']))).toEqual(['red lamp'])
    expect(found(x, q(['italic']))).toEqual(['lamp'])
    expect(found(x, q(['underline']))).toEqual(['A lamp'])
    expect(found(x, q(['highlight']))).toEqual(['lit'])
    expect(found(x, q(['revised']))).toEqual([' twice'])
    expect(found(x, q(['note']))).toEqual([' over'])
    expect(found(x, q(['bold', 'italic']))).toEqual(['lamp'])
    expect(found(x, q(['bold', 'underline']))).toEqual([])
    expect(found(x, q(null))).toEqual([])
  })
  it('narrows a text search to words that have the format all the way through', () => {
    const x = bench()
    expect(found(x, q(null, 'lamp'))).toHaveLength(3)
    expect(found(x, q(['bold'], 'lamp'))).toEqual(['lamp'])
    expect(found(x, q(['bold'], 'red lamp'))).toEqual(['red lamp'])
    expect(found(x, q(['italic'], 'red lamp'))).toEqual([])
    expect(found(x, q(['underline'], 'lamp', { types: ['action'] }))).toEqual([])
  })
  it('replaces only those, and keeps their format', () => {
    const x = bench(), swap = (query: FindQuery, text: string) => { x.dispatch(findTr(x.state, query)); x.dispatch(replaceTr(x.state, query, findKey.getState(x.state)!.matches, text)) }
    swap(q(['bold'], 'lamp'), 'lantern')
    expect(x.plain[0]).toBe('action:The red lantern and the lamp')
    expect(x.elements[0].runs.find(r => r.text === 'lantern')).toMatchObject({ b: true, i: true })
    swap(q(['highlight']), 'out')
    expect(x.plain[1]).toBe('dialogue:A lamp, out twice over')
    expect(x.elements[1].runs.find(r => r.text === 'out')).toMatchObject({ highlight: '#ffe27a' })
  })
})
