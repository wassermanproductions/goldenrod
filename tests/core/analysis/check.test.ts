import { describe, expect, it } from 'vitest'
import { el, newDocument, textOf, type ScriptElement } from '@core/model'
import { checkFormat, fixAll, looksLikeTypo } from '@core/check'

const S = (t = 'INT. HALL - DAY') => el('scene', t, { scene: {} })
const D = (...elements: ScriptElement[]) => newDocument({ elements })
const rules = (d: ReturnType<typeof D>) => checkFormat(d).map(i => i.rule)
const fixed = (d: ReturnType<typeof D>) => fixAll(d).elements.map(textOf)
const say = (n: string, t = 'Yes.') => [el('character', n), el('dialogue', t)]

describe('checkFormat', () => {
  it('is quiet on a clean or empty script', () => {
    expect(checkFormat(newDocument())).toEqual([])
    expect(rules(D(S(), el('action', 'He is 5\'10" tall.  She (almost) laughs. "Go," she says.'), ...say('McCALL (O.S.)'), el('transition', 'FADE OUT.'), el('transition', 'FADE IN:'), S('EXT. YARD - NIGHT')))).toEqual([])
  })
  it('finds and fixes line problems', () => {
    const d = D(S('KITCHEN - DAY'), S('INT. HALL'), el('action', ''), el('action', ' Two  spaces here.'), el('character', 'ana (V.O.)'), el('parenthetical', 'softly'), el('dialogue', 'Yes. '))
    expect(new Set(rules(d))).toEqual(new Set(['heading-intro', 'heading-time', 'empty', 'edge-space', 'double-space', 'cue-case', 'parentheses']))
    expect(fixed(d)).toEqual(['INT. KITCHEN - DAY', 'INT. HALL - DAY', 'Two spaces here.', 'ANA (V.O.)', '(softly)', 'Yes.'])
    expect(checkFormat(fixAll(d))).toEqual([])
  })
  it('finds structural problems', () => {
    expect(rules(D(S(), el('character', 'ANA'), el('action', 'Leaves.')))).toEqual(['cue-alone'])
    expect(rules(D(S(), el('dialogue', 'Who said this?')))).toEqual(['dialogue-alone'])
    expect(rules(D(S(), el('parenthetical', '(quietly)'), el('action', 'x')))).toEqual(['parenthetical-alone'])
    expect(rules(D(S(), el('action', 'x'), el('transition', 'CUT TO:'), el('transition', 'DISSOLVE TO:'), S()))).toEqual(['transition-pair'])
    expect(rules(D(S(), el('action', 'He says \u201cwait and goes (slowly.')))).toEqual(['quotes', 'brackets'])
    expect(rules(D(S(), el('action', 'word '.repeat(130).trim())))).toEqual(['long-action'])
  })
  it('locked numbering', () => {
    const d = { ...D(S(), S()), numbering: { enabled: true, left: true, right: true, locked: true, start: 1 } }
    d.elements[0].scene!.number = '1'
    expect(rules(d)).toEqual(['scene-number'])
    expect(checkFormat(fixAll(d))).toEqual([])
  })
  it('near-duplicate names', () => {
    const lines = (n: string, k: number) => Array.from({ length: k }, () => say(n)).flat()
    const d = D(S(), ...lines('MARLOWE', 6), S(), el('character', 'MARLOW (O.S.)'), el('dialogue', 'Hm.'))
    const hit = checkFormat(d).find(i => i.rule === 'similar-character')!
    expect(hit.message).toContain('MARLOWE')
    expect(textOf(hit.fix!(d).elements.at(-2)!)).toBe('MARLOWE (O.S.)')
    // Two regulars, and two people talking to each other, are different people.
    expect(rules(D(S(), ...lines('MARIA', 6), S(), ...lines('MARIO', 5)))).toEqual([])
    expect(rules(D(S(), ...lines('MARIA', 6), ...say('MARIO')))).toEqual([])
    expect(looksLikeTypo('GUARD 1', 'GUARD 2')).toBe(false)
    expect(looksLikeTypo('TWIN A', 'TWIN B')).toBe(false)
    expect(looksLikeTypo('JOHN', 'JOAN')).toBe(false)
    const p = D(S('INT. WAREHOUSE - DAY'), S('INT. WAREHOUSE - NIGHT'), S('INT. WAREHUOSE - DAY'))
    expect(rules(p)).toEqual(['similar-location'])
    expect(textOf(fixAll(p).elements[2])).toBe('INT. WAREHOUSE - DAY')
  })
  it('fixes keep formatting, alternates and tracked deletions, and do not mutate', () => {
    const e = el('action', '', { runs: [{ text: 'Two  ' }, { text: 'gone ', change: { kind: 'del', author: 'a', at: '' } }, { text: 'bold', b: true }, { text: ' ' }] })
    e.alts = [e.runs, [{ text: 'other' }]]; e.altIndex = 0
    const d = D(S(), e)
    const before = JSON.stringify(d)
    const out = fixAll(d).elements[1]
    expect(out.runs).toEqual([{ text: 'Two ' }, { text: 'gone ', change: { kind: 'del', author: 'a', at: '' } }, { text: 'bold', b: true }])
    expect(out.alts![0]).toEqual(out.runs)
    expect(JSON.stringify(d)).toBe(before)
  })
})
