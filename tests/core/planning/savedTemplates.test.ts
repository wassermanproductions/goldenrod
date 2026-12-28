import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { el, newDocument, screenplayStyles } from '@core/model'
import { documentFromTemplate, readTemplateFile, templateFile, templateFromDocument } from '@core/templates'
import { Templates } from '../../../src/main/storage'

const source = () => {
  const styles = screenplayStyles()
  styles.action.left = 1.7
  return newDocument({ title: 'Salt Line', styles, template: 'stage-play', macros: [{ id: 'm', trigger: 'xx', text: 'EXCHANGE' }],
    titlePage: { ...newDocument().titlePage, title: 'SALT LINE', contact: 'The harbor office', visible: true },
    header: { left: 'Salt', center: '', right: '{page}', visible: true, onFirstPage: true }, tagCategories: [{ id: 'boats', name: 'Boats', color: '#123456' }],
    numbering: { enabled: true, left: true, right: false, locked: true, start: 4 }, trackChanges: true,
    notes: [{ id: 'n1', title: '', text: 'private', category: '', color: '', author: '', createdAt: '', updatedAt: '', resolved: false }],
    tags: [{ id: 't1', categoryId: 'boats', label: 'dinghy' }], beats: [{ id: 'b', title: 'x', text: '', color: '', x: 0, y: 0, w: 1, h: 1 }],
    sessions: [{ date: '2026-01-01', words: 5, pages: 1, minutes: 1 }], snapshots: [{ id: 's', name: 'old', at: '', elements: [] }],
    revisions: { ...newDocument().revisions, mode: true, sets: [{ id: 1, name: 'Blue', color: '', page: '', mark: '*', date: '' }] },
    lockedPages: [{ label: '1', elementId: 'e1', offset: 0 }],
    elements: [el('scene', 'INT. PIER - DAY', { id: 'e1', scene: { number: '4', summary: 'Tide' } }), el('scene', 'OMITTED', { scene: { number: '5', omitted: [el('action', 'gone')] } }),
      el('action', '', { id: 'e2', revDeleted: 1, alts: [[{ text: 'a' }], [{ text: 'b' }]], altIndex: 0,
        runs: [{ text: 'The ', b: true, rev: 1 }, { text: 'boat', note: 'n1', tags: ['t1'] }, { text: ' old', change: { kind: 'del', author: '', at: '' } }, { text: ' waits.', change: { kind: 'ins', author: '', at: '' } }] })] })
}

describe('saved templates', () => {
  it('keeps the setup and leaves everything private behind', () => {
    const doc = source(), t = templateFromDocument(doc, { text: false }), blank = newDocument()
    for (const k of ['styles', 'page', 'header', 'mores', 'smart', 'macros', 'tagCategories', 'titlePage', 'template'] as const) expect(t[k], k).toEqual(doc[k])
    expect(t.numbering).toEqual({ ...doc.numbering, locked: false })
    for (const k of ['notes', 'tags', 'beats', 'sessions', 'snapshots', 'lockedPages', 'revisions', 'trackChanges', 'title'] as const) expect(t[k], k).toEqual(blank[k])
    expect(t.elements).toHaveLength(1)
    expect(t.elements[0].runs).toEqual([])
  })
  it('strips marks from starter text and gives each new script its own ids', () => {
    const json = JSON.stringify(templateFromDocument(source(), { text: true })), a = documentFromTemplate(json), b = documentFromTemplate(json)
    expect(a.elements.map(e => e.runs)).toEqual([[{ text: 'INT. PIER - DAY' }], [{ text: 'The ', b: true }, { text: 'boat waits.' }]])
    expect(a.elements[0].scene).toEqual({ number: '4', summary: 'Tide' })
    expect(Object.keys(a.elements[1]).sort()).toEqual(['id', 'runs', 'type'])
    expect(a.id).not.toBe(b.id)
    expect(new Set([...a.elements, ...b.elements].map(e => e.id)).size).toBe(4)
    expect(json).not.toMatch(/private|gone|dinghy/)
  })
  it('does not share anything with the script it came from', () => {
    const doc = source(), t = templateFromDocument(doc, { text: true })
    t.styles.action.left = 3
    expect(doc.styles.action.left).toBe(1.7)
  })
  it('goes through a file and refuses anything else', () => {
    const json = JSON.stringify(templateFromDocument(source(), { text: true }))
    const back = readTemplateFile(templateFile('House style', json))
    expect(back.name).toBe('House style')
    expect(back.doc.styles.action.left).toBe(1.7)
    expect(() => readTemplateFile('{"columns":[]}')).toThrow('not a Goldenrod template')
    expect(() => readTemplateFile('nope')).toThrow('not a Goldenrod template')
  })
})

describe('the template folder', () => {
  let dir: string
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'gr-templates-')) })
  afterEach(() => rm(dir, { recursive: true, force: true }))
  it('saves, replaces, lists by name, skips damaged files and deletes', async () => {
    const t = new Templates(dir)
    expect(await t.list()).toEqual([])
    await t.save({ id: 'b', name: 'Pilot', json: '{}' }); await t.save({ id: 'a', name: 'Feature', json: '{}' }); await t.save({ id: 'b', name: 'Episode', json: '{"x":1}' })
    await t.save({ id: '../../out', name: 'Zed', json: '{}' })
    await writeFile(join(dir, 'bad.json'), '{')
    expect((await t.list()).map(x => x.name)).toEqual(['Episode', 'Feature', 'Zed'])
    expect(JSON.parse(await readFile(join(dir, 'b.json'), 'utf8')).json).toBe('{"x":1}')
    await t.remove('b')
    expect((await t.list()).map(x => x.name)).toEqual(['Feature', 'Zed'])
  })
})
