import { describe, expect, it } from 'vitest'
import { el, newDocument, type ScriptElement } from '@core/model'
import { characterName, collectSmart, detectType, isTimeOfDay, parseHeading, suggest } from '@core/smart'

const doc = (...elements: ScriptElement[]) => newDocument({ elements })
const labels = (s: { label: string }[]) => s.map(x => x.label)

describe('parseHeading', () => {
  it.each([
    ['INT. KITCHEN - DAY', 'INT.', 'KITCHEN', '', 'DAY'],
    ['ext. boat yard - slipway - late afternoon', 'EXT.', 'BOAT YARD', 'SLIPWAY', 'LATE AFTERNOON'],
    ['INT/EXT CAR \u2014 NIGHT', 'INT./EXT.', 'CAR', '', 'NIGHT'],
    ['I/E. VAN - 3:15 AM', 'I/E.', 'VAN', '', '3:15 AM'],
    ['INT. HOSPITAL - DAY ROOM', 'INT.', 'HOSPITAL', 'DAY ROOM', ''],
    ['EXT. NIGHT MARKET', 'EXT.', 'NIGHT MARKET', '', ''],
    ['INT. HALL - NIGHT - CONTINUOUS', 'INT.', 'HALL', '', 'NIGHT - CONTINUOUS'],
    ['INT. HALL - TWO DAYS LATER', 'INT.', 'HALL', '', 'TWO DAYS LATER'],
    ['INT. WALK-IN FRIDGE - NIGHT (RAIN)', 'INT.', 'WALK-IN FRIDGE', '', 'NIGHT (RAIN)'],
    ['THE ROOF', '', 'THE ROOF', '', ''], ['', '', '', '', ''], ['INT.', 'INT.', '', '', ''],
  ])('%s', (text, intro, location, sublocation, time) => {
    expect(parseHeading(text)).toEqual({ intro, location, sublocation, time, number: '' })
  })
  it('reads scene numbers', () => {
    expect(parseHeading('12A INT. HALL - DAY 12A')).toMatchObject({ number: '12A', location: 'HALL', time: 'DAY' })
    expect(parseHeading('INT. HALL - DAY #7#')).toMatchObject({ number: '7', time: 'DAY' })
  })
  it('knows custom times', () => {
    expect(isTimeOfDay('MOONRISE')).toBe(false)
    expect(parseHeading('EXT. MOOR - MOONRISE', ['Moonrise']).time).toBe('MOONRISE')
  })
})

it('strips cue extensions', () => {
  expect(characterName("Dorit (V.O.) (CONT'D)")).toBe('DORIT')
  expect(characterName('MINA (O')).toBe('MINA')
  expect(characterName('LOMAX ^')).toBe('LOMAX')
  expect(characterName('GUARD  2')).toBe('GUARD 2')
})

describe('detectType', () => {
  it.each([['int. ', 'scene'], ['EXT. yard', 'scene'], ['INT ', 'scene'], ['int./ext. car', 'scene'], ['CUT TO:', 'transition'], ['smash cut to:', 'transition'],
    ['FADE OUT.', 'transition'], ['MATCH DISSOLVE TO:', 'transition'], ['ACT TWO', 'act'], ['INSERT - THE LEDGER', 'shot'],
    ['int', null], ['into the room', null], ['He said this to:', null], ['ext ', null], ['She cuts to the chase', null], ['MARA', null], ['', null]])('%s', (t, want) => expect(detectType(t)).toBe(want))
})

describe('suggest', () => {
  const cue = (n: string) => [el('character', n), el('dialogue', 'Words.')]
  const d = doc(
    el('scene', 'INT. KITCHEN - DAY', { scene: {} }), ...cue('ANA'), ...cue('ANA'), ...cue('ZED'),
    el('scene', "EXT. SAM'S KITCHEN - PANTRY - NIGHT", { scene: { silent: ['Quiet Tom'] } }), el('action', 'ROWAN PIKE (30s) waits. Zed is here.'),
    ...cue('BEA'), ...cue('CAL (O.S.)'), el('character', 'ZE', { id: 'here' }), el('dialogue', ''),
    el('scene', 'INT. KIT', { id: 'head', scene: {} }))

  it('puts the other person in the exchange first, then scene cast', () => {
    const got = labels(suggest(d, 'here', 'character', ''))
    expect(got[0]).toBe('BEA')
    expect(got.indexOf('ZED')).toBeLessThan(got.indexOf('ANA'))
    expect(got.indexOf('QUIET TOM')).toBeLessThan(got.indexOf('ANA'))
    expect(got).toContain('ROWAN PIKE')
  })
  it('never offers the half-typed or fully typed text', () => {
    expect(labels(suggest(d, 'here', 'character', 'ZE'))).toEqual(['ZED'])
    expect(suggest(d, 'here', 'character', 'ZED')).toEqual([])
    expect(suggest(d, 'head', 'scene', 'INT. KIT').map(s => s.label)).not.toContain('KIT')
  })
  it('offers extensions after a bracket', () => {
    expect(suggest(d, 'here', 'character', 'ZED (o')).toEqual(expect.arrayContaining([{ label: '(O.S.)', insert: '(O.S.)', replaceFrom: 4, kind: 'extension' }]))
    expect(suggest(d, 'here', 'character', 'ZED (O.S.)')).toEqual([])
  })
  it('walks a heading: intro, location, time', () => {
    expect(suggest(d, 'head', 'scene', 'in')[0]).toEqual({ label: 'INT.', insert: 'INT. ', replaceFrom: 0, kind: 'intro' })
    const loc = suggest(d, 'head', 'scene', 'INT. KIT')
    expect(loc[0]).toEqual({ label: 'KITCHEN', insert: 'KITCHEN', replaceFrom: 5, kind: 'location' })
    expect(labels(loc)).toContain("SAM'S KITCHEN")
    const time = suggest(d, 'head', 'scene', 'INT. KITCHEN - N')
    expect(time[0]).toEqual({ label: 'NIGHT', insert: 'NIGHT', replaceFrom: 15, kind: 'time' })
    expect(suggest(d, 'head', 'scene', 'INT. KITCHEN -')[0].insert.startsWith(' ')).toBe(true)
    expect(suggest(d, 'head', 'scene', "INT. SAM'S KITCHEN - ").some(s => s.label === 'PANTRY' && s.kind === 'sublocation')).toBe(true)
    expect(suggest(d, 'head', 'scene', 'INT. KITCHEN - DAY')).toEqual([])
  })
  it('offers transitions and nothing for prose', () => {
    expect(labels(suggest(d, null, 'transition', 'CUT'))).toEqual(['CUT TO:', 'SMASH CUT TO:', 'MATCH CUT TO:', 'JUMP CUT TO:', 'TIME CUT:'])
    expect(suggest(d, null, 'action', 'IN')).toEqual([])
  })
  it('merges and ranks the lists', () => {
    const c = collectSmart(d)
    expect(c.characters[0]).toBe('ANA')
    expect(c.characterCounts.get('ANA')).toBe(2)
    expect(c.intros).toContain('I/E.')
    expect(c.times).toContain('DUSK')
  })
  it('stays fast at 3000 elements when each keystroke makes a new array', () => {
    const big = Array.from({ length: 3000 }, (_, i) => i % 30 === 0 ? el('scene', `INT. ROOM ${i} - DAY`, { scene: {} }) : i % 2 ? el('character', 'P' + i % 40) : el('dialogue', 'Some words here.'))
    let x = newDocument({ elements: big })
    suggest(x, big[2999].id, 'character', '')
    const t = performance.now()
    for (let i = 0; i < 20; i++) { x = { ...x, elements: [...x.elements] }; suggest(x, big[2999].id, 'character', 'P') }
    expect((performance.now() - t) / 20).toBeLessThan(25)
  })
})
