import { afterEach, describe, expect, it, vi } from 'vitest'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { el, liveTextOf, newDocument, normalizeDocument, type Beat, type ScriptDocument, type ScriptElement } from '@core/model'
import { exportFile, importFile, parseDocx, parseFdx, serializeDocx, serializeFdx, serializeFountain, serializeHtml, serializeRtf } from '@core/formats/index'
import { layoutScript, lockPages } from '@core/layout'
import { moveScene, omitScene, renumberScenes, restoreScene, sceneList, sceneRange } from '@core/numbering'
import { compareScripts, mergeAsRevision } from '@core/compare'
import { renderPrintHtml } from '@core/print'
import { analyzeScenes, castReport, characterReport, dialogueReport, notesReport, sceneReport, scriptReport, statistics, tagsReport } from '@core/reports'
import { insights } from '@core/insights'
import { fixAll } from '@core/check'
import { useApp } from '../../../src/renderer/src/state/store'
import { Backups, DiskVersions, atomicWrite } from '../../../src/main/storage'
import { safeFileName } from '../../../src/main/util'
import { TOOLS } from '../../../mcp/server'
import { problems, randomScript, rng } from '../layout/helpers'

const scene = (t: string, extra: object = {}) => el('scene', t, { scene: extra })
const texts = (d: { elements: ScriptElement[] } | ScriptElement[]) => (Array.isArray(d) ? d : d.elements).map(liveTextOf)
const enc = (s: string) => new TextEncoder().encode(s)
const temp = () => fs.mkdtemp(join(tmpdir(), 'goldenrod-qa-'))
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })

describe('undo outside the script editor', () => {
  const s = useApp.getState
  const beat = (id: string): Beat => ({ id, title: id, text: '', color: '#ffffff', x: 0, y: 0, w: 1, h: 1 })
  const addBeat = (id: string) => s().update(d => ({ ...d, beats: [...d.beats, beat(id)] }))
  const open = () => { const d = newDocument({ elements: [scene('INT. A - DAY'), el('action', 'one'), scene('INT. B - DAY')] }); s().load(d, null); return d }
  it('never takes back typing done since the change', () => {
    const d = open()
    addBeat('b1')
    s().syncFromEditor([...d.elements, el('action', 'two pages')])
    s().undoDoc()
    expect(s().doc!.beats).toEqual([])
    expect(texts(s().doc!)).toContain('two pages')
    s().redoDoc()
    expect(s().doc!.beats).toHaveLength(1)
    expect(texts(s().doc!)).toContain('two pages')
  })
  it('passes over a scene move that typing has overtaken', () => {
    const d = open()
    s().update(x => ({ ...x, elements: moveScene(x.elements, d.elements[2].id, d.elements[0].id) }))
    s().syncFromEditor([...s().doc!.elements, el('action', 'new')])
    const now = s().doc!.elements
    s().undoDoc()
    expect(s().doc!.elements).toBe(now)
  })
  it('still undoes and redoes a scene move, also after automatic renumbering', () => {
    const d = open()
    s().update(x => ({ ...x, elements: moveScene(x.elements, d.elements[2].id, d.elements[0].id) }))
    s().syncFromEditor(renumberScenes(s().doc!))
    s().undoDoc()
    expect(texts(s().doc!)).toEqual(texts(d))
    s().redoDoc()
    expect(texts(s().doc!)[0]).toBe('INT. B - DAY')
  })
  it('joins keyed changes into one step and keeps the first state', () => {
    open()
    for (const t of ['a', 'ab', 'abc']) s().update(d => ({ ...d, title: t }), { key: 'title' })
    expect(s().undoStack).toHaveLength(1)
    s().undoDoc()
    expect(s().doc!.title).toBe('Untitled Screenplay')
    s().redoDoc()
    expect(s().doc!.title).toBe('abc')
  })
  it('does not remove something added without an undo step', () => {
    open()
    addBeat('b1')
    s().update(d => ({ ...d, beats: [...d.beats, beat('kept')] }), { undo: false })
    s().undoDoc()
    expect(s().doc!.beats.map(b => b.id)).toContain('kept')
  })
})

describe('scenes', () => {
  it('restores every copy of an omitted scene in full', () => {
    const a = scene('INT. A - DAY')
    const cut = omitScene([a, el('action', 'precious')], a.id)
    const both = [...cut, ...cut.map(e => ({ ...structuredClone(e), id: 'copy' }))]
    const back = restoreScene(restoreScene(both, a.id), 'copy')
    expect(texts(back)).toEqual(['INT. A - DAY', 'precious', 'INT. A - DAY', 'precious'])
    expect(new Set(back.map(e => e.id)).size).toBe(4)
  })
  it('agrees across reports about omitted scenes, act breaks and running time', () => {
    const d = newDocument({ elements: [scene('INT. A - DAY', { silent: ['EXTRA'] }), el('character', 'JOE'), el('dialogue', 'hi there'), scene('INT. B - NIGHT', { silent: ['GHOST'] }),
      el('act', 'ACT TWO'), el('character', 'ANN'), el('dialogue', 'yes'), scene('EXT. C - DAY'), el('character', 'JOE'), el('dialogue', 'ok')] })
    d.numbering = { ...d.numbering, start: 10 }
    d.elements = omitScene(d.elements, d.elements[3].id)
    const l = layoutScript(d)
    expect(characterReport(d, l).rows.map(r => r.name)).not.toContain('GHOST')
    expect(castReport(d, l).summary[1].value).toBe('2')
    expect(sceneReport(d, l).rows.map(r => r.cast)).toEqual(['JOE, EXTRA (silent)', '', 'JOE'])
    expect(sceneList(d, l).map(s => s.characters)).toEqual([['JOE', 'EXTRA'], [], ['JOE']])
    expect(statistics(d, l).summary[1].value).toBe(insights(d, l).totals.runtimeMinutes + 'm')
    const csv = (exportFile(d, 'csv-dialogue') as string).split('\r\n')
    expect(csv[1]).toMatch(/^1,10,/)
    expect(csv[2]).toMatch(/^2,,,ANN/)
    expect(csv[3]).toMatch(/^3,12,/)
  })
  it('format fixes never delete an empty line that holds alternates', () => {
    const line = el('dialogue', '', { alts: [[], [{ text: 'other version' }]], altIndex: 0 })
    const d = newDocument({ elements: [scene('INT. A - DAY'), el('character', 'JOE'), line, el('action', 'x')] })
    expect(fixAll(d).elements.some(e => e.alts?.[1]?.[0].text === 'other version')).toBe(true)
  })
})

describe('a two-act script', () => {
  // ANN speaks, and carries a note and a tag, after the act heading but before the next scene.
  const twoActs = () => {
    const d = newDocument({ elements: [
      el('act', 'ACT ONE'), scene('INT. A - DAY'), el('character', 'JOE'), el('dialogue', 'hello'),
      el('act', 'ACT TWO'), el('action', 'Months pass by.'), el('character', 'ANN'), { ...el('dialogue'), runs: [{ text: 'later', note: 'n', tags: ['t'] }] },
      scene('INT. B - NIGHT'), el('character', 'JOE'), el('dialogue', 'bye')] })
    d.notes = [{ id: 'n', title: 'N', text: '', category: 'Story', color: '#ffffff', author: '', createdAt: '', updatedAt: '', resolved: false }]
    d.tags = [{ id: 't', categoryId: d.tagCategories[0].id, label: 'Key' }]
    return d
  }
  it('gives the text after an act heading to no scene, in every report', () => {
    const d = twoActs(), l = layoutScript(d), scenes = analyzeScenes(d, l)
    for (const s of scenes) expect({ from: s.start, to: s.end }).toEqual(sceneRange(d.elements, s.element.id))
    expect(scenes.map(s => [s.cast, s.dialogueWords, s.actionWords])).toEqual([[['JOE'], 1, 0], [['JOE'], 1, 0]])
    expect(sceneReport(d, l).rows.map(r => r.cast)).toEqual(['JOE', 'JOE'])
    expect(castReport(d, l).rows.map(r => r.speaking)).toEqual(['JOE', 'JOE'])
    expect(scriptReport(d, l).rows.map(r => r.notes)).toEqual(['', ''])
    expect(notesReport(d, l).rows[0].scene).toBe('')
    expect(tagsReport(d, l).rows[0]).toMatchObject({ uses: 1, scenes: '' })
    expect(dialogueReport(d, 'ANN', l).rows).toMatchObject([{ scene: '', dialogue: 'later' }])
    const i = insights(d, l)
    expect(i.interactions).toEqual([])
    expect(i.totals.speeches).toBe(3)
    expect(characterReport(d, l).rows.find(r => r.name === 'ANN')).toMatchObject({ sceneCount: 0 })
  })
  it('reports a moved scene without its act break', () => {
    const act = el('act', 'ACT TWO')
    const one = [scene('INT. BARN - DAY'), el('action', 'A horse kicks the old red door.')]
    const two = [scene('EXT. LAKE - NIGHT'), el('action', 'Slow boats drift across black water.'), el('action', 'Nobody rows them home.')]
    const three = [scene('INT. ATTIC - DAY'), el('action', 'Dust settles on forgotten letters.'), el('action', 'She reads each one aloud twice.')]
    const r = compareScripts({ elements: [...one, act, ...two, ...three] }, { elements: [act, ...two, ...one, ...three] })
    expect(r.summary.movedScenes).toHaveLength(1)
    expect(r.entries.filter(e => e.kind === 'moved').map(e => e.b!.type)).not.toContain('act')
    expect(r.summary).toMatchObject({ added: 0, removed: 0, changed: 0 })
  })
})

describe('dates', () => {
  it('prints and stamps the local day, not the UTC one', () => {
    const tz = process.env.TZ
    process.env.TZ = 'America/Los_Angeles'
    try {
      vi.useFakeTimers({ now: new Date('2026-12-06T05:00:00Z') })
      const d = newDocument({ elements: [scene('INT. A - DAY')], header: { left: '{date}', center: '', right: '', visible: true, onFirstPage: true } })
      expect(renderPrintHtml(d)).toContain('<span>12/5/26</span>')
      expect(mergeAsRevision(d, d, 1).revisions.sets[0].date).toBe('2026-12-05')
    } finally { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz }
  })
})

describe('damaged and hostile files', () => {
  const junk: [string, object][] = [
    ['title page', { titlePage: { title: 5 } }], ['id', { id: 7 }], ['title', { title: null }], ['notes', { notes: [null] }], ['beats', { beats: [null, { id: 'b' }] }],
    ['characters', { characters: [{}] }], ['tags', { tags: [null] }], ['lists', { smart: { times: null, characters: [1] } }], ['revisions', { revisions: { sets: null } }],
    ['styles', { styles: { action: { left: null, right: 'x', spaceBefore: 1e9, lineSpacing: -1 } } }], ['paper', { page: { width: 'x', height: 1e300, linesPerInch: 1e9, top: 80 } }],
    ['omitted', { elements: [{ type: 'scene', runs: [{ text: 'X' }], scene: { omitted: 'x', silent: 4 } }] }],
    ['runs', { elements: [{ type: 'action', runs: [{ text: 'X', tags: 'x', color: 4, change: 1 }], alts: 'x', align: '"/>', dual: 2 }] }], ['others', { goals: null, sessions: [null], snapshots: [{ elements: [null] }] }],
  ]
  it.each(junk)('opens, saves and exports with a bad %s', (_name, bad) => {
    const d = normalizeDocument({ elements: [scene('INT. X - DAY')], ...bad })
    expect(typeof d.id === 'string' && !!d.id && typeof d.title === 'string').toBe(true)
    const l = layoutScript(d)
    for (const out of [serializeFdx(d), serializeFountain(d), serializeHtml(d), serializeRtf(d), renderPrintHtml(d, { notes: true })]) expect(out).not.toMatch(/NaN/)
    parseDocx(serializeDocx(d)); parseFdx(serializeFdx(d)); statistics(d, l); insights(d, l); restoreScene(d.elements, d.elements[0].id)
  })
  it('leaves a healthy script exactly as it was, alternates and hidden scenes included', () => {
    const a = scene('INT. A - DAY', { number: '4', color: '#123456' })
    const d = newDocument({ elements: [...omitScene([a, el('action', 'x')], a.id), el('dialogue', 'one', { alts: [[{ text: 'zero' }], [{ text: 'one' }], []], altIndex: 1 })] })
    expect(normalizeDocument(JSON.parse(JSON.stringify(d)))).toEqual(d)
  })
  it('never overwrites an alternate when the index is missing', () => {
    const d = normalizeDocument({ elements: [{ type: 'dialogue', runs: [{ text: 'live' }], alts: [[{ text: 'first' }], [{ text: 'second' }]] }] })
    expect(d.elements[0]).toMatchObject({ altIndex: 0, alts: [[{ text: 'live' }], [{ text: 'first' }], [{ text: 'second' }]] })
  })
  it('keeps script text out of the markup', () => {
    const X = '"\'></style></title><script>alert(1)</script><img src=x onerror=1>'
    const raw = JSON.parse(JSON.stringify(newDocument({ title: X, elements: [scene(X, { number: X, color: X }), el('character', X), { ...el('dialogue'), runs: [{ text: X, color: X, highlight: X, note: 'n', rev: 1 }] }] })))
    raw.notes = [{ id: 'n', title: X, text: X, category: X, author: X, color: X }]
    raw.titlePage = { ...raw.titlePage, title: X, author: X, visible: true }; raw.header = { left: X, visible: true, onFirstPage: true }; raw.watermark = { text: X, opacity: X, enabled: true }
    raw.page.width = X; raw.styles.action.left = X; raw.revisions.sets = [{ id: 1, name: X, color: X, page: X, mark: X, date: X }]; raw.characters = [{ name: X, color: X, highlight: true }]
    const d = normalizeDocument(raw)
    for (const html of [renderPrintHtml(d, { notes: true, characterHighlights: true, structureColors: true }), serializeHtml(d)]) expect(html).not.toMatch(/<script|<img/i)
  })
  it('opens awkward files without stalling', async () => {
    const fdx = (t: string, tail = '') => `<FinalDraft><Content><Paragraph Type="Action"><Text>${t}</Text></Paragraph></Content></FinalDraft>${tail}`
    const files: [string, string][] = [
      ['a.fdx', fdx('x', '<!---->'.repeat(500) + 'x')], ['b.fountain', 'INT. A' + ' '.repeat(100_000) + 'B\n\nhello'], ['c.txt', '.'.repeat(20_000)],
      ['d.txt', Array.from({ length: 30_000 }, (_, i) => ' '.repeat(i % 3 * 10) + 'line of text ' + i).join('\n')],
    ]
    for (const [name, body] of files) {
      const at = performance.now()
      layoutScript(await importFile(name, enc(body)))
      expect(performance.now() - at, name).toBeLessThan(2500)
    }
  }, 20_000)
})

describe('exchange files', () => {
  it('keeps an emoji whole when formatting starts inside it', () => {
    const d = newDocument({ elements: [{ ...el('action'), runs: [{ text: 'a \ud83d' }, { text: '\ude00 b', b: true }] }] })
    expect(texts(parseFdx(serializeFdx(d)))).toEqual(['a \ud83d\ude00 b'])
    expect(texts(parseDocx(serializeDocx(d)))).toEqual(['a \ud83d\ude00 b'])
  })
  it('keeps text, structure and locked pages through .fdx', () => {
    for (let s = 0; s < 120; s++) {
      const d = randomScript(s, 20)
      d.lockedPages = lockPages(d)
      const b = parseFdx(serializeFdx(d))
      const shape = (x: ScriptDocument) => x.elements.map(e => [e.type, liveTextOf(e), e.dual ?? '', !!e.pageBreak])
      expect(shape(b), `seed ${s}`).toEqual(shape(d))
      const locks = (x: ScriptDocument) => x.lockedPages.map(l => [l.label, x.elements.findIndex(e => e.id === l.elementId), l.offset])
      expect(locks(b), `seed ${s}`).toEqual(locks(d))
    }
  })
})

describe('production invariants', () => {
  it('keeps every locked label and all text when material is added', () => {
    for (let s = 0; s < 60; s++) {
      const d = randomScript(s, 80), r = rng(s), locked = { ...d, lockedPages: lockPages(d) }, at = r(d.elements.length)
      const added = Array.from({ length: 1 + r(10) }, () => el('action', 'New material here. '.repeat(1 + r(30))))
      const next = { ...locked, elements: [...d.elements.slice(0, at), ...added, ...d.elements.slice(at)] }
      const l = layoutScript(next), labels = l.pages.map(p => p.label)
      expect(problems(next, l), `seed ${s}`).toEqual([])
      expect(new Set(labels).size).toBe(labels.length)
      expect(labels).toEqual(expect.arrayContaining(locked.lockedPages.map(p => p.label)))
      expect(layoutScript({ ...next, lockedPages: lockPages(next) }).pages.map(p => p.label)).toEqual(labels)
    }
  })
  it('merging as a revision yields exactly the other script', () => {
    for (let s = 0; s < 80; s++) {
      const a = randomScript(s, 25), r = rng(s + 9)
      let els = a.elements.filter(() => r(8) > 0).map(e => r(6) ? e : { ...e, runs: [{ text: 'changed words here now' }] })
      const first = els.find(e => e.type === 'scene')
      if (first) els = moveScene(els, first.id, null)
      if (!els.length) continue
      expect(texts(mergeAsRevision(a, { ...a, elements: els }, 1)), `seed ${s}`).toEqual(texts(els))
      expect(compareScripts(a, a).summary.identical).toBe(true)
    }
  })
})

describe('disk', () => {
  it('saves on drives that cannot resolve real paths', async () => {
    const dir = await temp(), f = join(dir, 'a.goldenrod')
    await fs.writeFile(f, 'old')
    vi.spyOn(fs, 'realpath').mockRejectedValue(Object.assign(new Error('EISDIR'), { code: 'EISDIR' }))
    await atomicWrite(f, 'new')
    expect(await fs.readFile(f, 'utf8')).toBe('new')
    await fs.rm(dir, { recursive: true })
  })
  it('orders backups made in the same millisecond', async () => {
    const dir = await temp(), f = join(dir, 'a.goldenrod'), b = new Backups(join(dir, 'b')), now = new Date('2026-12-01T00:00:00Z')
    for (const t of ['one', 'two', 'three', 'three']) { await fs.writeFile(f, t); await b.keep('d', f, now) }
    expect(await Promise.all((await b.list('d')).map(i => b.read('d', i.file)))).toEqual(['three', 'two', 'one'])
    await fs.rm(dir, { recursive: true })
  })
  it('notices when another program changed the open file', async () => {
    const dir = await temp(), f = join(dir, 'a.goldenrod'), v = new DiskVersions()
    await fs.writeFile(f, 'mine')
    expect(await v.changed(f)).toBe(false)
    await v.note(f)
    expect(await v.changed(f)).toBe(false)
    await fs.writeFile(f, 'theirs, longer')
    expect(await v.changed(f)).toBe(true)
    await v.note(f)
    expect(await v.changed(f)).toBe(false)
    await fs.rm(dir, { recursive: true })
  })
  it('caps the length of any suggested file name', () => {
    expect(safeFileName('Dr. ' + 'x'.repeat(400)).length).toBeLessThanOrEqual(180)
    expect(safeFileName('x'.repeat(400) + '.fountain')).toMatch(/^x{171}\.fountain$/)
  })
  it.skipIf(process.platform === 'win32')('external edits follow links and update the active alternate', async () => {
    const dir = await temp(), real = join(dir, 'real.goldenrod'), link = join(dir, 'link.goldenrod')
    const line = el('dialogue', 'old', { alts: [[{ text: 'old' }], [{ text: 'two' }]], altIndex: 0 })
    await fs.writeFile(real, JSON.stringify(newDocument({ elements: [scene('INT. A - DAY'), line] })), { mode: 0o600 })
    await fs.symlink(real, link)
    TOOLS.find(t => t.name === 'update_element')!.run({ script: link, id: line.id, text: 'NEW' })
    expect((await fs.lstat(link)).isSymbolicLink()).toBe(true)
    expect((await fs.stat(real)).mode & 0o777).toBe(0o600)
    expect(JSON.parse(await fs.readFile(real, 'utf8')).elements[1].alts).toEqual([[{ text: 'NEW' }], [{ text: 'two' }]])
    await fs.rm(dir, { recursive: true })
  })
})
