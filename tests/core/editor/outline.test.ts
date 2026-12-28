import { describe, expect, it } from 'vitest'
import { el, newDocument, type ScriptElement } from '@core/model'
import { layoutScript } from '@core/layout'
import { Bench, type Spec } from './helpers'
import * as E from '../../../src/renderer/src/editor/edit'
import { bottomRow, hideOutline, neighbor, outlinePlugin, outlineRoom } from '../../../src/renderer/src/editor/outline'

const hide = (b: Bench) => { b.state = b.state.reconfigure({ plugins: [...b.state.plugins, outlinePlugin(true)] }); return b }
const rev = { mode: true, active: 1, showMarks: true, showColors: false, showPageColor: false, sets: [{ id: 1, name: 'Blue', color: '', page: '', mark: '*', date: '' }] }

describe('writing outline text', () => {
  it('changes level, type and back', () => {
    const b = new Bench([['action', 'The storm|']])
    b.run(E.setType('outline', { outline: 2 })); expect(b.elements[0]).toMatchObject({ type: 'outline', outline: 2 })
    b.run(E.setType('outline', { outline: 3 })); expect(b.elements[0].outline).toBe(3)
    b.run(E.setType('outline')); expect(b.elements[0]).not.toHaveProperty('outline')
    b.run(E.setType('outline', { outline: 1 })); b.run(E.setType('action')); expect(b.elements[0]).not.toHaveProperty('outline'); expect(b.plain).toEqual(['action:The storm'])
  })
  it('Return follows a heading with body text, and an empty line goes back to the script', () => {
    const b = new Bench([['outline', 'Act one|', { outline: 1 }]])
    b.run(E.enter(b.env)); b.type('why'); expect(b.elements.map(e => e.outline)).toEqual([1, undefined]); b.run(E.enter(b.env)); b.run(E.enter(b.env))
    expect(b.view.at(-1)).toBe('action:|')
  })
  it('never runs together with script text', () => {
    const at = (s: Spec[]) => new Bench(s)
    const a = at([['outline', 'Plan'], ['action', '|Rain.']]); a.run(E.backspace); expect(a.view).toEqual(['outline:Plan|', 'action:Rain.'])
    const c = at([['action', 'Rain.|'], ['outline', 'Plan']]); c.run(E.deleteForward); expect(c.view).toEqual(['action:Rain.', 'outline:|Plan'])
    const d = at([['action', 'Ra|in.'], ['action', 'gone'], ['outline', 'Pl|an']]); d.run(E.backspace); expect(d.view).toEqual(['action:Ra|', 'outline:an'])
  })
  it('is stepped around while hidden, and kept', () => {
    const s: Spec[] = [['action', 'One'], ['outline', 'Plan'], ['action', '|Two']]
    const b = hide(new Bench(s)); b.run(E.backspace); expect(b.view).toEqual(['action:One|Two', 'outline:Plan'])
    const c = hide(new Bench([['action', 'One|'], ['outline', 'Plan'], ['action', 'Two']])); expect(neighbor(c.state, 0, 1)!.index).toBe(2)
    c.run(E.deleteForward); expect(c.view).toEqual(['action:One|Two', 'outline:Plan'])
  })
  it('hiding moves the cursor out', () => {
    const b = new Bench([['outline', 'Pl|an'], ['action', 'Rain']]); b.state = b.state.reconfigure({ plugins: [outlinePlugin(false)] })
    b.dispatch(hideOutline(b.state, true)!); expect(b.view).toEqual(['outline:Plan', 'action:|Rain'])
    expect(hideOutline(new Bench([['outline', 'Pl|an']]).state, true)).toBeNull()
  })
  it('stays out of dual dialogue and page breaks', () => {
    const b = new Bench([['character', 'A|', { dual: 'left' }], ['dialogue', 'Hi', { dual: 'left' }], ['character', 'B', { dual: 'right' }], ['dialogue', 'Yo', { dual: 'right' }]])
    expect(b.run(E.setType('outline'))).toBe(false)
    const c = new Bench([['action', 'One'], ['outline', 'Pl|an'], ['action', 'Two']]); c.run(E.togglePageBreak); expect(c.elements.map(e => !!e.pageBreak)).toEqual([false, false, true])
  })
  it('is never marked as revised', () => {
    const b = new Bench([['outline', 'Plan|'], ['action', 'Rain']], { revisions: rev }); b.type(' B'); b.run(E.backspace)
    expect(b.elements.some(e => e.revDeleted || e.runs.some(r => r.rev))).toBe(false)
  })
})

describe('room for outline text on the page', () => {
  const out = (text: string, extra: Partial<ScriptElement> = {}) => el('outline', text, extra)
  const room = (elements: ScriptElement[], shown = true) => { const d = newDocument({ elements }), l = layoutScript(d); return { l, r: outlineRoom(d, l, shown) } }
  it('opens a gap above the line it precedes', () => {
    const { r } = room([el('scene', 'INT. A - DAY', { scene: {} }), out('x '.repeat(50)), el('action', 'Rain.')])
    expect(r).toEqual({ pages: [[{ at: 2, rows: 3 }]], lead: null })
  })
  it('at the top it also brings back the space the first line had lost', () => {
    const els = [out('Plan', { outline: 1 }), el('action', 'Rain.')]
    expect(room(els).r).toEqual({ pages: [[{ at: 0, rows: 2 }]], lead: els[1].id })
    expect(room(els, false).r).toEqual({ pages: [[]], lead: els[1].id })
  })
  it('sits at the foot of the page before a line that opens a page, and after the last line', () => {
    const { r, l } = room([el('action', 'One.'), out('Plan'), el('action', 'Two.', { pageBreak: true }), out('End')])
    expect(r.pages).toEqual([[{ at: 1, rows: 2 }], [{ at: 1, rows: 2 }]]); expect(bottomRow(l.pages[0].lines)).toBe(1)
  })
})
