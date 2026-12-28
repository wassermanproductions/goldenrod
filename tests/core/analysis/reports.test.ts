import { describe, expect, it } from 'vitest'
import { layoutScript } from '@core/layout'
import { el, newDocument } from '@core/model'
import * as R from '@core/reports'
import { arcCharacters, characterArc, insights, sessionHistory } from '@core/insights'

const doc = newDocument({
  title: 'Test', elements: [
    el('scene', 'INT. HALL - DAY', { id: 's1', scene: { number: '1', summary: 'They meet.', silent: ['Guard'], arcBeats: { ANA: 'Hopeful' } } }),
    el('action', '', { runs: [{ text: 'A ' }, { text: 'brass key', tags: ['key'] }, { text: ' on ' }, { text: 'the table', note: 'n1' }, { text: ' gone', change: { kind: 'del', author: 'x', at: '' } }] }),
    el('character', "ANA (CONT'D)"), el('parenthetical', '(softly)'), el('dialogue', 'One two three.'), el('character', 'BO'), el('dialogue', 'Four, five.'),
    el('scene', 'EXT. YARD - GATE - CONTINUOUS', { id: 's2', scene: { number: '2' } }), el('character', 'BO'), el('dialogue', 'Six.'),
    el('scene', 'INT. HALL - NIGHT', { id: 's3', scene: { number: '3' } }), el('action', 'Empty hall.'),
    el('scene', '', { id: 's4', scene: { number: '4', omitted: [] } }),
  ],
  tags: [{ id: 'key', categoryId: 'props', label: 'Brass key' }, { id: 'unused', categoryId: 'cast', label: 'Nobody' }],
  notes: [{ id: 'n1', title: 'Table', text: 'Which table?', category: 'Story', color: '', author: 'S', createdAt: '2026-01-02T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z', resolved: false },
    { id: 'n2', title: 'All', text: 'General', category: 'Story', color: '', author: 'S', createdAt: '', updatedAt: '', resolved: true, general: true }],
  characters: [{ name: 'Ana', gender: 'Female', role: 'Lead' }],
})
const layout = layoutScript(doc)

describe('reports', () => {
  it('scenes', () => {
    const r = R.sceneReport(doc, layout, { cards: true })
    expect(r.rows).toHaveLength(4)
    expect(r.rows[0]).toMatchObject({ number: '1', page: '1', length: '2/8', cast: 'ANA, BO, GUARD (silent)', summary: 'They meet.', arcs: 'ANA: Hopeful', elementId: 's1' })
    expect(r.rows[3].heading).toBe('OMITTED')
  })
  it('locations group and count day and night', () => {
    const r = R.locationReport(doc, layout)
    expect(r.rows.find(x => x.location === 'HALL')).toMatchObject({ day: 1, night: 1, count: 2, scenes: '1, 3', setting: 'INT' })
    expect(r.rows.find(x => x.location === 'YARD')).toMatchObject({ sublocations: 'GATE', day: 1 })
  })
  it('characters', () => {
    const r = R.characterReport(doc, layout)
    expect(r.rows.find(x => x.name === 'BO')).toMatchObject({ speeches: 2, words: 3, sceneCount: 2, with: 'ANA (1), GUARD (1)' })
    expect(r.rows.find(x => x.name === 'ANA')).toMatchObject({ role: 'Lead', share: '50%' })
    expect(r.rows.find(x => x.name === 'GUARD')).toMatchObject({ speeches: 0, sceneCount: 1 })
  })
  it('cast, dialogue, notes, tags, breakdown', () => {
    expect(R.castReport(doc, layout).rows[0]).toMatchObject({ speaking: 'ANA, BO', silent: 'GUARD', count: 3 })
    const lines = R.dialogueReport(doc, 'bo', layout, { context: true }).rows
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatchObject({ cue: 'ANA: One two three.', dialogue: 'Four, five.', scene: '1' })
    expect(lines[1].cue).toBe('')
    expect(R.notesReport(doc, layout).rows.map(r => [r.scene, r.anchor, r.status])).toEqual([['1', 'the table', 'Open'], ['Script', '', 'Resolved']])
    expect(R.tagsReport(doc, layout).rows.find(r => r.item === 'Brass key')).toMatchObject({ category: 'Props', uses: 1, scenes: '1' })
    expect(R.tagsReport(doc, layout, { by: 'scene' }).rows).toEqual([expect.objectContaining({ number: '1', items: 'Brass key' })])
    expect(R.scriptReport(doc, layout).rows[0]).toMatchObject({ 'tag:props': 'Brass key', notes: 'Table', location: 'HALL' })
  })
  it('statistics', () => {
    const v = Object.fromEntries(R.statistics(doc, layout).rows.map(r => [r.metric, r.value]))
    expect(v).toMatchObject({ Pages: 1, Scenes: 3, Interior: 2, Exterior: 1, Night: 1, Speeches: 3, 'Dialogue words': '6', 'Action words': '8' })
  })
  it('survives an empty script', () => {
    const empty = newDocument()
    for (const f of [R.sceneReport, R.locationReport, R.characterReport, R.castReport, R.notesReport, R.scriptReport, R.statistics]) expect(() => f(empty)).not.toThrow()
    expect(R.statistics(empty).summary[0].value).toBe('0')
    expect(insights(empty).totals.pages).toBe(0)
  })
  it('CSV quotes and defuses formulas', () => {
    const csv = R.reportToCsv({ columns: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B, "x"' }], rows: [{ a: '=1+1', b: 'two\nlines' }, { a: -3, b: ' @x' }, { a: '- dash', b: 'say "hi"' }] })
    expect(csv).toBe('A,"B, ""x"""\r\n\'=1+1,"two\nlines"\r\n-3,\' @x\r\n\'- dash,"say ""hi"""\r\n')
  })
})

describe('insights', () => {
  const x = insights(doc, layout)
  it('presence, speakers, interactions', () => {
    expect(x.presence.matrix[x.presence.characters.indexOf('GUARD')]).toEqual([-1, 0, 0])
    expect(x.presence.matrix[x.presence.characters.indexOf('BO')]).toEqual([2, 1, 0])
    expect(x.interactions).toEqual([{ a: 'ANA', b: 'BO', exchanges: 1, scenes: 1 }])
    expect(x.topSpeakers.reduce((n, s) => n + s.share, 0)).toBeCloseTo(1)
    expect(x.gender).toEqual([{ label: 'Female', value: 3 }, { label: 'Not set', value: 3 }])
    expect(x.pacing).toHaveLength(10)
    expect(x.pageBalance[0].dialogue).toBeGreaterThan(0)
    expect(x.settings).toEqual([{ label: 'INT', value: 2 }, { label: 'EXT', value: 1 }])
  })
  it('counts streaks across a month end, with today still open', () => {
    const s = (date: string, words: number) => ({ date, words, pages: words / 200, minutes: 10 })
    const goals = { dailyPages: 0, dailyWords: 300, dailyMinutes: 0, targetPages: 100 }
    const h = sessionHistory({ goals, sessions: [s('2026-02-27', 400), s('2026-02-28', 100), s('2026-03-01', 300), s('2026-02-20', 5), s('2026-02-19', 5), s('2026-02-18', 5), s('2026-02-17', 5)] }, new Date(2026, 2, 2, 9))
    expect(h).toMatchObject({ streak: 3, bestStreak: 4, activeDays: 7 })
    expect(h.days).toHaveLength(30)
    expect(h.days[29]).toMatchObject({ date: '2026-03-02', words: 0, goalMet: false })
    expect(h.days[28].goalMet).toBe(true)
  })
})

describe('character arcs', () => {
  it('follows one character through every scene that is still in the script', () => {
    expect(characterArc(doc, 'ANA', layout).map(s => [s.elementId, s.lines, s.words, s.silent, s.beat])).toEqual([['s1', 1, 3, false, 'Hopeful'], ['s2', 0, 0, false, ''], ['s3', 0, 0, false, '']])
    expect(characterArc(doc, 'BO', layout).map(s => s.lines)).toEqual([1, 1, 0])
    expect(characterArc(doc, 'GUARD', layout).map(s => s.silent)).toEqual([true, false, false])
  })
  it('offers the cast, saved profiles and anyone with a beat, once each', () => {
    const d = newDocument({ elements: doc.elements.map(e => (e.id === 's3' ? { ...e, scene: { arcBeats: { CLEO: 'Listens' } } } : e)), characters: [{ name: 'Ana' }, { name: 'Dev' }] })
    expect(arcCharacters(d).sort()).toEqual(['ANA', 'BO', 'CLEO', 'DEV', 'GUARD'])
  })
})
