import { describe, expect, it } from 'vitest'
import { el, liveTextOf, newDocument, normalizeDocument, type ScriptDocument } from '@core/model'
import { boundaryAfter, insertScript } from '@core/combine'
import { layoutScript, lockPages } from '@core/layout'

const note = (id: string, text: string, general = false) => ({ id, title: '', text, category: '', color: '', author: '', createdAt: '', updatedAt: '', resolved: false, ...(general ? { general } : {}) })
const beat = (id: string, title: string, y: number, extra = {}) => ({ id, title, text: '', color: '', x: 0, y, w: 200, h: 100, ...extra })
const scene = (id: string, text: string, extra = {}) => el('scene', text, { id, scene: { ...extra } })
const host = (extra: Partial<ScriptDocument> = {}) => newDocument({ elements: [scene('a', 'INT. ATTIC - DAY'), el('action', 'Dust.', { id: 'b' }), scene('c', 'EXT. LANE - DAY'), el('action', 'Mud.', { id: 'd' })],
  notes: [note('n1', 'Mine'), note('g1', 'Whole script', true)], tags: [{ id: 't1', categoryId: 'props', label: 'Lamp' }], beats: [beat('b1', 'Open', 0)], characters: [{ name: 'WREN', want: 'Out' }],
  tagCategories: [{ id: 'props', name: 'Props', color: '#111111' }], ...extra })
const guest = () => newDocument({ tagCategories: [{ id: 'x9', name: 'props', color: '#222222' }, { id: 'boats', name: 'Boats', color: '#333333' }], tags: [{ id: 't1', categoryId: 'x9', label: 'lamp' }, { id: 't2', categoryId: 'boats', label: 'Dinghy' }],
  notes: [note('n1', 'Theirs'), note('g9', 'Whole script', true)], beats: [beat('b1', 'Storm', 0, { sceneId: 'a' }), beat('b2', 'Open', 10)], flowLines: [{ id: 'f', from: 'b1', to: 'b2' }],
  characters: [{ name: 'Wren', want: 'In', age: '30' }, { name: 'TOBIAS' }], smart: { ...newDocument().smart, locations: ['PIER'] }, macros: [{ id: 'm', trigger: 'pp', text: 'PIER' }],
  revisions: { ...newDocument().revisions, sets: [{ id: 1, name: 'Blue', color: '', page: '', mark: '*', date: '' }] }, titlePage: { ...newDocument().titlePage, title: 'TWO', visible: true },
  elements: [scene('a', 'INT. PIER - NIGHT', { number: '9', omitted: undefined }), el('action', '', { id: 'b', revDeleted: 1, runs: [{ text: 'A lamp', rev: 1, tags: ['t1'], note: 'n1' }, { text: ' and a dinghy', tags: ['t2'] }] })] })

describe('inserting a script', () => {
  it('goes to the scene boundary after the cursor', () => {
    const { elements } = host()
    expect(['a', 'b', 'c', null].map(id => boundaryAfter(elements, id))).toEqual([2, 2, 4, 4])
    const acts = [el('act', 'ACT ONE', { id: 'x' }), ...elements]
    expect(boundaryAfter(acts, 'x')).toBe(1)
  })
  it('gives everything fresh ids and joins the lists without doubles', () => {
    const r = insertScript(host(), guest(), { after: 'b', pageBreak: true, heading: 'Part two' }), { doc } = r
    expect(doc.elements.map(liveTextOf)).toEqual(['INT. ATTIC - DAY', 'Dust.', 'Part two', 'INT. PIER - NIGHT', 'A lamp and a dinghy', 'EXT. LANE - DAY', 'Mud.'])
    expect(new Set(doc.elements.map(e => e.id)).size).toBe(7)
    expect(doc.elements[2]).toMatchObject({ id: r.first, type: 'act', pageBreak: true }); expect(doc.elements[3].pageBreak).toBeUndefined()
    expect(doc.tagCategories.map(c => c.name)).toEqual(['Props', 'Boats']); expect(doc.tags.map(t => t.label)).toEqual(['Lamp', 'Dinghy'])
    expect(doc.tags[1].categoryId).toBe(doc.tagCategories[1].id)
    const [lamp, boat] = doc.elements[4].runs
    expect(lamp).toMatchObject({ tags: ['t1'] }); expect(lamp.rev).toBeUndefined(); expect(boat.tags).toEqual([doc.tags[1].id]); expect(doc.elements[4].revDeleted).toBeUndefined()
    expect(doc.notes.map(n => n.text)).toEqual(['Mine', 'Whole script', 'Theirs']); expect(lamp.note).toBe(doc.notes[2].id); expect(lamp.note).not.toBe('n1')
    expect(doc.beats.map(b => b.title)).toEqual(['Open', 'Storm']); expect(doc.beats[1].sceneId).toBe(doc.elements[3].id); expect(doc.beats[1].y).toBeGreaterThan(100)
    expect(doc.flowLines).toMatchObject([{ from: doc.beats[1].id, to: 'b1' }])
    expect(doc.characters).toEqual([{ name: 'WREN', want: 'Out', age: '30' }, { name: 'TOBIAS' }])
    expect(doc.smart.locations).toEqual(['PIER']); expect(doc.macros).toHaveLength(1)
    expect(r.scenes).toBe(1); expect(r.skipped).toEqual(expect.arrayContaining(['title page', 'scene numbers', 'revision marks']))
    expect(doc.revisions).toEqual(host().revisions); expect(doc.titlePage).toEqual(host().titlePage)
    expect(JSON.parse(JSON.stringify(normalizeDocument(JSON.parse(JSON.stringify(doc))).elements))).toEqual(JSON.parse(JSON.stringify(doc.elements)))
  })
  it('twice adds the text again but no list entry again', () => {
    const one = insertScript(host(), guest(), { after: null, pageBreak: false, heading: '' }).doc, two = insertScript(one, guest(), { after: null, pageBreak: false, heading: '' }).doc
    expect(two.elements).toHaveLength(8); expect(new Set(two.elements.map(e => e.id)).size).toBe(8)
    for (const k of ['tags', 'tagCategories', 'beats', 'flowLines', 'characters', 'macros', 'lanes'] as const) expect(two[k], k).toHaveLength(one[k].length)
    expect(new Set(two.notes.map(n => n.id)).size).toBe(4)
  })
  it('numbers new scenes around locked ones and keeps locked pages where they were', () => {
    let h = host({ numbering: { enabled: true, left: true, right: true, locked: true, start: 1 } })
    h = { ...h, elements: h.elements.map(e => (e.type === 'scene' ? { ...e, scene: { number: e.id === 'a' ? '1' : '2' } } : e)) }
    h = { ...h, elements: h.elements.map(e => (e.id === 'c' ? { ...e, pageBreak: true } : e)) }
    h.lockedPages = lockPages(h)
    const { doc } = insertScript(h, guest(), { after: 'a', pageBreak: false, heading: '' })
    expect(doc.elements.filter(e => e.type === 'scene').map(e => e.scene!.number)).toEqual(['1', '1A', '2'])
    expect(doc.lockedPages).toEqual(h.lockedPages)
    expect(layoutScript(doc).pageOf.get('c')).toBe('2')
  })
  it('fills an empty script, and keeps two elements of one name apart', () => {
    const style = newDocument().styles.action
    const other = { ...guest(), customElements: [{ name: 'Radio', type: 'action' as const, style: { ...style, italic: true } }] }
    other.elements = [...other.elements, el('action', 'Static.', { custom: 'Radio' })]
    const blank = newDocument({ customElements: [{ name: 'Radio', type: 'action', style }] })
    const { doc } = insertScript(blank, other, { after: null, pageBreak: false, heading: '' })
    expect(doc.elements).toHaveLength(3); expect(doc.elements[2].custom).toBe('Radio 2'); expect(doc.customElements.map(c => c.name)).toEqual(['Radio', 'Radio 2'])
  })
})
