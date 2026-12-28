import { describe, expect, it } from 'vitest'
import { el, type ScriptElement } from '@core/model'
import { layoutScript } from '@core/layout'
import { clearSceneNumbers, moveScene, omitScene, renumberScenes, restoreScene, sceneList, sceneRange } from '@core/numbering'
import { docOf } from './helpers'

const scene = (name: string, number?: string): ScriptElement => el('scene', `INT. ${name} - DAY`, { scene: number ? { number } : {} })
const nums = (els: ScriptElement[]) => els.filter(e => e.type === 'scene').map(e => e.scene?.number)
const number = (els: ScriptElement[], locked = false) => { const d = docOf(els); d.numbering = { ...d.numbering, locked }; return renumberScenes(d) }

describe('scene numbers', () => {
  it('numbers in order and reuses unchanged elements', () => {
    const els = [el('transition', 'FADE IN:'), scene('A'), el('action', 'x'), scene('B', '9')]
    const out = number(els)
    expect(nums(out)).toEqual(['1', '2'])
    expect(out[2]).toBe(els[2])
    expect(nums(clearSceneNumbers(out))).toEqual([undefined, undefined])
  })
  it('keeps the number of an omitted scene', () => {
    const els = [scene('A'), scene('B'), scene('C'), scene('D')]
    const first = number(els)
    const cut = omitScene(first, els[1].id)
    expect(nums(number(cut.filter(e => e.id !== els[0].id)))).toEqual(['2', '3', '4'])
  })
  it('adds letters when locked', () => {
    expect(nums(number([scene('A', '12'), scene('n'), scene('n'), scene('B', '13')], true))).toEqual(['12', '12A', '12B', '13'])
    expect(nums(number([scene('A', '12'), scene('n'), scene('n'), scene('B', '12A'), scene('n')], true))).toEqual(['12', '12AA', '12AB', '12A', '12B'])
    expect(nums(number([scene('n'), scene('n'), scene('A', '1'), scene('n')], true))).toEqual(['A1', 'B1', '1', '1A'])
    expect(nums(number([scene('A', '5'), scene('copy', '5'), scene('B', '6')], true))).toEqual(['5', '5A', '6'])
    expect(nums(number([scene('A'), scene('B')], true))).toEqual(['1', '2'])
  })
  it('stays unique over a long insert', () => {
    const out = nums(number([scene('A', '1'), ...Array.from({ length: 60 }, () => scene('n')), scene('B', '2')], true))
    expect(new Set(out).size).toBe(62)
    expect(out[26]).toBe('1Z')
    expect(out[27]).toBe('1AA')
  })
})

describe('scene editing', () => {
  const a = scene('A'), b = scene('B'), c = scene('C')
  const script = [el('transition', 'FADE IN:'), a, el('action', 'a1'), el('act', 'ACT TWO'), b, el('action', 'b1'), c, el('action', 'c1')]
  const shape = (els: ScriptElement[]) => els.map(e => e.runs[0]?.text.replace(/INT\. | - DAY/g, '')).join('|')
  it('finds ranges that stop at act headings', () => {
    expect(sceneRange(script, a.id)).toEqual({ from: 1, to: 3 })
    expect(sceneRange(script, script[2].id)).toBeNull()
  })
  it('moves scenes both ways and to the end', () => {
    expect(shape(moveScene(script, c.id, a.id))).toBe('FADE IN:|C|c1|A|a1|ACT TWO|B|b1')
    expect(shape(moveScene(script, a.id, c.id))).toBe('FADE IN:|ACT TWO|B|b1|A|a1|C|c1')
    expect(shape(moveScene(script, a.id, null))).toBe('FADE IN:|ACT TWO|B|b1|C|c1|A|a1')
    expect(moveScene(script, c.id, null)).toBe(script)
    expect(moveScene(script, b.id, c.id)).toBe(script)
    expect(moveScene(script, a.id, 'nope')).toBe(script)
  })
  it('omits and restores without loss', () => {
    const cut = omitScene(script, b.id)
    expect(shape(cut)).toBe('FADE IN:|A|a1|ACT TWO|OMITTED|C|c1')
    expect(omitScene(cut, b.id)).toBe(cut)
    expect(restoreScene(cut, b.id)).toEqual(script)
    const renumbered = restoreScene(number(cut), b.id)
    expect(nums(renumbered)).toEqual(['1', '2', '3'])
    expect(restoreScene(script, b.id)).toBe(script)
  })
  it('lists scenes', () => {
    const d = docOf([el('action', 'before'), el('scene', 'Ext./Int. Old Mill - Loft - Night', { scene: { number: '3', color: '#123456', silent: ['dog'] } }),
      el('character', "Orla (CONT'D)"), el('dialogue', 'x'), el('character', 'ORLA'), el('act', 'END'), el('scene', 'NOWHERE', { scene: {} })])
    const [x, y] = sceneList(d, layoutScript(d))
    expect(x).toMatchObject({ index: 0, number: '3', intro: 'EXT./INT.', location: 'OLD MILL - LOFT', time: 'NIGHT', page: '1', eighths: 2,
      color: '#123456', characters: ['ORLA', 'DOG'], firstElementIndex: 1, lastElementIndex: 4 })
    expect(y).toMatchObject({ intro: '', location: 'NOWHERE', time: '', firstElementIndex: 6, lastElementIndex: 6 })
    expect(sceneList(docOf([el('action', 'only')]))).toEqual([])
  })
})
