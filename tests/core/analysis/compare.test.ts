import { describe, expect, it } from 'vitest'
import { el, liveTextOf, newDocument, textOf, type ScriptElement } from '@core/model'
import { compareScripts, diffWords, mergeAsRevision } from '@core/compare'

const d = (...elements: ScriptElement[]) => newDocument({ elements })
const s = (t: string) => el('scene', t, { scene: {} })
const kinds = (r: ReturnType<typeof compareScripts>) => r.entries.map(e => e.kind)
const revised = (e: ScriptElement) => e.runs.filter(r => r.rev === 2).map(r => r.text.trim()).join('|')

describe('compare', () => {
  it('same, changed, added, removed', () => {
    const a = d(s('INT. A - DAY'), el('action', 'The dog sleeps by the door.'), el('action', 'Rain.'), el('action', 'Exit.'))
    const b = d(s('INT. A - DAY'), el('action', 'The old dog sleeps by the fire.'), el('action', 'Exit.'), el('action', 'Thunder far away.'))
    const r = compareScripts(a, b)
    expect(kinds(r)).toEqual(['same', 'changed', 'removed', 'same', 'added'])
    expect(r.entries[1].words).toEqual([{ kind: 'same', text: 'The ' }, { kind: 'added', text: 'old ' }, { kind: 'same', text: 'dog sleeps by the ' }, { kind: 'removed', text: 'door' }, { kind: 'added', text: 'fire' }, { kind: 'same', text: '.' }])
    expect(r.summary).toMatchObject({ wordsAdded: 5, wordsRemoved: 2, identical: false })
    expect(compareScripts(a, a).summary.identical).toBe(true)
  })
  it('word diffs rebuild both sides', () => {
    const [x, y] = ['One two, three four.', 'One 2, three and a five!']
    const w = diffWords(x, y)
    expect(w.filter(c => c.kind !== 'added').map(c => c.text).join('')).toBe(x)
    expect(w.filter(c => c.kind !== 'removed').map(c => c.text).join('')).toBe(y)
  })
  it('finds a moved scene, even when edited on the way', () => {
    const scene = (n: number) => [s(`INT. ROOM ${n} - DAY`), el('action', `Somebody number ${n} walks in and sits.`), el('character', 'ANA'), el('dialogue', `This is line ${n} of ours.`)]
    const [one, two, three] = [scene(1), scene(2), scene(3)]
    const r = compareScripts(d(...one, ...two, ...three, ...scene(4)), d(...two, ...three, ...scene(4), ...scene(1).slice(0, 3), el('dialogue', 'This is line 1 of theirs.')))
    expect(r.summary.movedScenes).toMatchObject([{ heading: 'INT. ROOM 1 - DAY', from: 1, to: 4 }])
    expect(r.summary.moved).toBe(3)
    expect(r.summary.same).toBe(12)
  })
  it('every element appears exactly once', () => {
    const pick = (n: number) => ['Alpha bravo.', 'Charlie delta echo.', 'Foxtrot.', 'Golf hotel india juliet.', 'Kilo.'][n % 5]
    for (let seed = 1; seed < 40; seed++) {
      let x = seed
      const rnd = () => (x = x * 16807 % 2147483647)
      const make = () => d(...Array.from({ length: 5 + rnd() % 30 }, () => rnd() % 4 === 0 ? s('INT. ' + pick(rnd())) : el('action', pick(rnd()) + (rnd() % 3 ? '' : ' Extra words here.'))))
      const a = make(), b = make()
      const r = compareScripts(a, b)
      expect(r.entries.flatMap(e => e.b ? [e.b.id] : [])).toEqual(b.elements.map(e => e.id))
      expect(r.entries.flatMap(e => e.a ? [e.a.id] : []).sort()).toEqual(a.elements.map(e => e.id).sort())
    }
  })
  it('stamps only what changed', () => {
    const a = d(s('INT. A - DAY'), el('action', 'The dog sleeps.'), el('action', 'Cut this.'), el('action', 'Keep this whole line please.'), el('action', 'He very slowly turns.'))
    const b = d(s('INT. A - DAY'), el('action', '', { runs: [{ text: 'The ' }, { text: 'old dog', b: true }, { text: ' sleeps.' }] }), el('action', 'Keep this whole line please.'), el('action', 'He slowly turns.'), el('action', 'New.'))
    const m = mergeAsRevision(a, b, 2)
    expect(m.elements.map(textOf)).toEqual(b.elements.map(textOf))
    expect(m.elements.map(revised)).toEqual(['', 'old', '', 'slowly', 'New.'])
    expect(m.elements[1].runs.find(r => r.rev === 2)?.b).toBe(true)
    expect(m.elements[2].revDeleted).toBe(2)
    expect(m.revisions.active).toBe(2)
    expect(m.revisions.sets.map(x => x.name)).toEqual(['Pink'])
    expect(b.elements[1].runs.some(r => r.rev)).toBe(false)
  })
  it('ignores tracked deletions', () => {
    const b = d(el('action', '', { runs: [{ text: 'Hello ' }, { text: 'big ', change: { kind: 'del', author: 'x', at: '' } }, { text: 'world' }] }))
    expect(liveTextOf(b.elements[0])).toBe('Hello world')
    expect(compareScripts(d(el('action', 'Hello world')), b).summary.identical).toBe(true)
  })
  it('3000 against 3000 in time', () => {
    const word = (n: number) => ['river', 'stone', 'glass', 'paper', 'lamp', 'coat', 'road', 'voice', 'door', 'salt'][n % 10]
    const line = (i: number, k: number) => Array.from({ length: 12 }, (_, j) => word(i * 7 + j * (i % 5 + k))).join(' ') + ' ' + i
    const make = (k: number, unlike: number) => d(...Array.from({ length: 3000 }, (_, i) => i % 40 === 0 ? s(`INT. PLACE ${i} - DAY`) : el('action', i % unlike ? line(i, 1) : line(i, k))))
    for (const unlike of [7, 1]) {
      const a = make(1, unlike), b = make(3, unlike)
      const t = performance.now()
      compareScripts(a, b)
      expect(performance.now() - t).toBeLessThan(1500)
    }
    const repeat = (w: string) => d(...Array.from({ length: 3000 }, (_, i) => el('action', i % 3 ? 'Same words.' : w)))
    const t = performance.now()
    compareScripts(repeat('Left side.'), repeat('Right side.'))
    expect(performance.now() - t).toBeLessThan(1500)
  })
})
