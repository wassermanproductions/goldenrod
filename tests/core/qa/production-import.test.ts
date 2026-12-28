/** Bringing a new draft into a locked script, and marking what dialogs rewrite. */
import { describe, expect, it } from 'vitest'
import { el, liveTextOf, newDocument, type ScriptDocument } from '@core/model'
import { lockPages, layoutScript } from '@core/layout'
import { renumberScenes } from '@core/numbering'
import { startRevision } from '@core/revisions'
import { asRevised, importAsRevision } from '../../../src/renderer/src/dialogs/importDraft'

const scene = (n: number) => [el('scene', `INT. KILN ROOM ${n} - DAY`, { scene: { summary: `Card ${n}` } }), el('action', `Shelf ${n} holds nine cracked bowls and a folded apron.`), el('character', 'IMOGEN'), el('dialogue', `Firing number ${n} went cold before dawn. Nobody touched the damper.`)]
function locked(): ScriptDocument {
  const d = newDocument({ title: 'Kiln', elements: Array.from({ length: 24 }, (_, i) => scene(i + 1)).flat() })
  d.numbering = { ...d.numbering, enabled: true, locked: true }
  d.elements = renumberScenes(d)
  d.lockedPages = lockPages(d)
  d.snapshots = [{ id: 's1', name: 'White', at: '2026-01-01', elements: d.elements }]
  return startRevision(d, undefined, '2026-01-02')
}
/** The same words with new ids and nothing else, as a text import gives them. */
const plain = (d: ScriptDocument) => newDocument({ elements: d.elements.map(e => el(e.type, liveTextOf(e), e.type === 'scene' ? { scene: {} } : {})) })

describe('import as revision', () => {
  it('keeps everything the production already relies on', () => {
    const d = locked()
    d.elements[1] = { ...d.elements[1], runs: [{ text: 'Shelf 1 holds ', b: true }, { text: 'nine cracked bowls', rev: 1, tags: ['t'], note: 'n' }, { text: ' and a folded apron.' }] }
    const draft = plain(d)
    draft.elements.splice(8, 0, el('scene', 'EXT. ASH PIT - NIGHT', { scene: {} }), el('action', 'Embers.'))
    const out = importAsRevision(d, draft)
    expect([out.id, out.title, out.snapshots, out.numbering]).toEqual([d.id, d.title, d.snapshots, d.numbering])
    expect(out.revisions.sets.map(s => s.name)).toEqual(['Blue', 'Pink'])
    expect(out.lockedPages).toEqual(d.lockedPages)
    expect(out.elements[1].runs).toEqual(d.elements[1].runs)
    expect(out.elements.filter(e => e.type === 'scene').slice(0, 5).map(e => [e.scene!.number, e.scene!.summary])).toEqual([['1', 'Card 1'], ['2', 'Card 2'], ['2A', undefined], ['3', 'Card 3'], ['4', 'Card 4']])
    expect(out.elements.filter(e => e.runs.some(r => r.rev === 2)).map(liveTextOf)).toEqual(['EXT. ASH PIT - NIGHT', 'Embers.'])
    expect(new Set(out.elements.map(e => e.id)).size).toBe(out.elements.length)
  })
  it('marks only the words that changed and keeps earlier marks around them', () => {
    const d = locked()
    d.elements[3] = { ...d.elements[3], runs: [{ text: 'Firing number 1', rev: 1 }, { text: ' went cold before dawn. Nobody touched the damper.' }] }
    const draft = plain(d)
    draft.elements[3] = el('dialogue', 'Firing number 1 went cold before noon. Nobody touched the damper.')
    expect(importAsRevision(d, draft).elements[3].runs).toEqual([{ text: 'Firing number 1', rev: 1 }, { text: ' went cold before ' }, { text: 'noon', rev: 2 }, { text: '. Nobody touched the damper.' }])
  })
  it('keeps page numbers when the draft cuts the line a locked page opened on', () => {
    const d = locked(), first = d.lockedPages[1].elementId
    const draft = plain({ ...d, elements: d.elements.filter(e => e.id !== first) })
    const out = importAsRevision(d, draft)
    expect(layoutScript(out).pages.map(p => p.label)).toEqual(layoutScript(d).pages.map(p => p.label))
  })
  it('never mutates either script', () => {
    const d = locked(), draft = plain(d), before = JSON.stringify([d, draft])
    importAsRevision(d, draft)
    expect(JSON.stringify([d, draft])).toBe(before)
  })
})

describe('rewrites in revision mode', () => {
  const change = (d: ScriptDocument) => ({ ...d, elements: d.elements.map(e => e.type === 'character' ? { ...e, runs: [{ text: 'ODETTE' }] } : e) })
  it('are marked while the mode is on and left alone while it is off', () => {
    const d = locked()
    const on = asRevised(d, change(d))
    expect(on.elements.filter(e => e.runs.some(r => r.rev === 1)).every(e => e.type === 'character')).toBe(true)
    expect(on.elements.filter(e => e.runs.some(r => r.rev === 1))).toHaveLength(24)
    const off = { ...d, revisions: { ...d.revisions, mode: false } }
    expect(asRevised(off, change(off)).elements.some(e => e.runs.some(r => r.rev))).toBe(false)
  })
})
