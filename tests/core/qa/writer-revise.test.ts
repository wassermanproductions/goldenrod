import { describe, expect, it } from 'vitest'
import { el, liveTextOf, newDocument, type ScriptDocument, type ScriptElement } from '@core/model'
import { layoutScript } from '@core/layout'
import { omitScene, renumberScenes, restoreScene } from '@core/numbering'
import { moveScenes, removeScenes } from '@core/planning'
import { revisedPages, startRevision } from '@core/revisions'
import { undo } from 'prosemirror-history'
import { markStructure } from '../../../src/renderer/src/state/revise'
import * as E from '../../../src/renderer/src/editor/edit'
import { Bench } from '../editor/helpers'

const scene = (id: string, n = 1): ScriptElement[] => [
  { ...el('scene', `INT. PIER ${id} - DAY`, { scene: {} }), id },
  ...Array.from({ length: n }, (_, i) => ({ ...el('action', `The tide counts to ${id} and ${i}.`), id: `${id}-${i}` }))]
const script = (n = 1) => { const d = startRevision(newDocument({ elements: ['a', 'b', 'c', 'd'].flatMap(id => scene(id, n)) })); return { ...d, elements: renumberScenes(d) } }
const change = (d: ScriptDocument, elements: ScriptElement[]) => markStructure(d, { ...d, elements })
/** Ids of marked lines; "id^" is a deletion mark in front of the line. */
const marks = (d: ScriptDocument) => d.elements.flatMap(e => [...(e.revDeleted ? [e.id + '^'] : []), ...(e.runs.some(r => r.rev) ? [e.id] : [])])

describe('scene changes made outside the editor in revision mode', () => {
  it('omitting marks the OMITTED line and puts its page in the revised set', () => {
    const d = script(30), out = change(d, omitScene(d.elements, 'c'))
    expect(marks(out)).toEqual(['c'])
    expect(revisedPages(layoutScript(out)).length).toBeGreaterThan(0)
  })
  it('restoring in the same set cancels out; in a later set it marks the scene', () => {
    const d = script(), gone = change(d, omitScene(d.elements, 'b'))
    expect(marks(change(gone, restoreScene(gone.elements, 'b')))).toEqual([])
    const later = startRevision(gone)
    expect(change(later, restoreScene(later.elements, 'b')).elements.filter(e => e.runs.some(r => r.rev === 2)).map(e => e.id)).toEqual(['b', 'b-0'])
  })
  it('deleting marks the next line, or the last when nothing follows', () => {
    const d = script()
    expect(marks(change(d, removeScenes(d.elements, ['b'])))).toEqual(['c^'])
    expect(marks(change(d, removeScenes(d.elements, ['d'])))).toEqual(['c-0^'])
  })
  it('moving marks both places', () => {
    const d = script()
    expect(marks(change(d, moveScenes(d.elements, ['a'], 'c', 'after')))).toEqual(['b^', 'a', 'a-0'])
  })
  it('copies and retyped headings are marked, other edits and other modes are not', () => {
    const d = script(), copy = scene('b').map(e => ({ ...e, id: e.id + '2' }))
    expect(marks(change(d, [...d.elements.slice(0, 4), ...copy, ...d.elements.slice(4)]))).toEqual(['b2', 'b-02'])
    expect(marks(change(d, d.elements.map(e => (e.id === 'b' ? { ...e, runs: [{ text: 'EXT. PIER - DAWN' }] } : e))))).toEqual(['b'])
    expect(marks(change(d, d.elements.map(e => (e.id === 'b' ? { ...e, scene: { ...e.scene, color: '#fff' } } : e))))).toEqual([])
    const off = { ...d, revisions: { ...d.revisions, mode: false } }
    expect(marks(change(off, removeScenes(off.elements, ['b'])))).toEqual([])
  })
  it('text typed in this set can go without a trace', () => {
    const d = script(), added = change(d, [...d.elements, ...scene('e')])
    expect(marks(added)).toEqual(['e', 'e-0'])
    expect(marks(change(added, removeScenes(added.elements, ['e'])))).toEqual([])
  })
})

describe('Select Scene, then Delete', () => {
  const start = (extra: Partial<ScriptDocument> = {}) => { const b = new Bench([['scene', 'INT. A'], ['action', 'One.'], ['scene', 'INT. B|'], ['action', 'Two.'], ['scene', 'INT. C'], ['action', 'Three.']], extra); b.run(E.selectScene); return b }
  it('removes the scene whole and one undo brings it back', () => {
    const b = start(); b.run(E.backspace)
    expect(b.view).toEqual(['scene:INT. A', 'action:One.', 'scene:|INT. C', 'action:Three.'])
    b.run(undo)
    expect(b.elements.map(e => liveTextOf(e))).toEqual(['INT. A', 'One.', 'INT. B', 'Two.', 'INT. C', 'Three.'])
  })
  it('removes the last scene, and keeps one line when it is the only scene', () => {
    const b = new Bench([['scene', 'INT. A'], ['action', 'One.'], ['scene', 'INT. B'], ['action', 'Two.|']]); b.run(E.selectScene); b.run(E.deleteForward)
    expect(b.elements.map(e => liveTextOf(e))).toEqual(['INT. A', 'One.'])
    const only = new Bench([['scene', 'INT. A'], ['action', 'One.|']]); only.run(E.selectScene); only.run(E.backspace)
    expect(only.elements).toHaveLength(1)
  })
  it('strikes the scene when changes are tracked', () => {
    const b = start({ trackChanges: true }); b.run(E.backspace); b.state.doc.check()
    expect(b.elements.flatMap(e => e.runs.filter(r => r.change?.kind === 'del').map(r => r.text))).toEqual(['INT. B', 'Two.'])
  })
})
