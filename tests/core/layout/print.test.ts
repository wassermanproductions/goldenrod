import { describe, expect, it } from 'vitest'
import { el, liveTextOf } from '@core/model'
import { layoutScript, lockPages } from '@core/layout'
import { renderCardsHtml, renderPrintHtml, renderTableHtml } from '@core/print'
import { applyRevision, clearRevisions, deleteRevised, reviseElement, revisedPages, revisionLabel, startRevision } from '@core/revisions'
import { docOf, linesOf, randomScript } from './helpers'

const count = (s: string, re: RegExp) => (s.match(re) ?? []).length
const sheets = (html: string) => count(html, /<section class="p"/g)
const words = (html: string) => html.replace(/<style>.*?<\/style>|<title>.*?<\/title>|<[^>]+>/gs, '')

describe('renderPrintHtml', () => {
  it('prints one sheet per page, plus the title page', () => {
    const d = randomScript(3, 80), n = layoutScript(d).pages.length
    expect(sheets(renderPrintHtml(d))).toBe(n)
    expect(sheets(renderPrintHtml(d, { titlePage: true }))).toBe(n + 1)
  })
  it('escapes everything a script can carry', () => {
    const evil = `</style><script>x</script>"'&`
    const d = docOf([{ ...el('action'), runs: [{ text: evil, color: '"><img>', highlight: 'red;x:url(//a)' }] }], { title: evil })
    d.titlePage = { ...d.titlePage, author: evil, contact: evil, visible: true }
    d.header = { ...d.header, left: evil, onFirstPage: true }
    d.revisions.sets = [{ id: 1, name: evil, mark: evil, color: evil, page: evil, date: evil }]
    for (const html of [renderPrintHtml(d, { watermark: evil }), renderTableHtml(evil, evil, [evil], [[evil]]), renderCardsHtml([{ title: evil, text: evil, color: evil }])]) {
      expect(html).not.toMatch(/<script|<img|url\(\/\//)
      expect(count(html, /<\/style>/g)).toBe(1)
    }
  })
  it('prints numbers, marks and paper colours on request', () => {
    let d = docOf([el('scene', 'int. a', { scene: { number: '12A' } }), el('action', 'x')])
    d = startRevision(d, 0, '2026-12-05')
    d.elements = [d.elements[0], reviseElement(d.elements[1], 1)]
    const html = renderPrintHtml(d, { sceneNumbers: true })
    expect(count(html, />12A</g)).toBe(2)
    expect(count(html, />\*</g)).toBe(1)
    expect(html).toContain('background:#cfe3fb')
    expect(html).toContain('<h2')
    const bare = renderPrintHtml(d, { sceneNumbers: false, revisionMarks: false, pageColors: false, headings: false })
    expect(bare).not.toMatch(/>12A<|>\*<|#cfe3fb"|<h2/)
  })
  it('fills header tokens', () => {
    const d = docOf([el('scene', 'INT. A', { scene: { number: '4' } }), el('action', linesOf(70))], { title: 'Low Harbor' })
    d.header = { ...d.header, left: '{title} {scene}', right: '{page}. {nope}' }
    expect(renderPrintHtml(d)).toContain('<span>Low Harbor 4</span><span></span><span>2. {nope}</span>')
  })
  it('chooses pages and scenes', () => {
    const d = docOf([el('scene', 'INT. ONE', { scene: {} }), el('action', linesOf(130)), el('scene', 'INT. TWO', { scene: {} }), el('action', 'tail')])
    expect(sheets(renderPrintHtml(d, { pages: { from: 2, to: 2 } }))).toBe(1)
    expect(sheets(renderPrintHtml(d, { pages: 'revised' }))).toBe(1)
    const one = words(renderPrintHtml(d, { sceneIds: [d.elements[2].id] }))
    expect(one).toContain('INT. TWO')
    expect(one).not.toContain('INT. ONE')
    d.lockedPages = lockPages(d)
    d.elements = [d.elements[0], el('action', linesOf(60)), ...d.elements.slice(1)]
    expect(layoutScript(d).pages.map(p => p.label)).toContain('1A')
    expect(sheets(renderPrintHtml(d, { pages: { from: 1, to: 1 } }))).toBeGreaterThan(1)
  })
  it('numbers notes and lists them at the end', () => {
    const note = (id: string, extra = {}) => ({ id, title: 'T' + id, text: 'Body', category: '', color: '', author: '', createdAt: '', updatedAt: '', resolved: false, ...extra })
    const d = docOf([{ ...el('action'), runs: [{ text: 'a', note: 'x' }, { text: 'b', note: 'done' }] }])
    d.notes = [note('g', { general: true }), note('x'), note('done', { resolved: true })]
    const html = renderPrintHtml(d, { notes: true })
    expect(html).toContain('<sup>1</sup>')
    expect(html).toMatch(/Tx<i>Page 1/)
    expect(html).toContain('General')
    expect(html).not.toContain('Tdone')
    expect(renderPrintHtml(d)).not.toContain('<sup>')
  })
  it('highlights a character and leaves out deletions', () => {
    const d = docOf([el('character', 'ORLA (V.O.)'), { ...el('dialogue'), runs: [{ text: 'stay' }, { text: 'gone', change: { kind: 'del', author: '', at: '' } }] }, el('action', 'x')])
    d.characters = [{ name: 'Orla', highlight: true, color: '#58b58a' }]
    const html = renderPrintHtml(d, { characterHighlights: true })
    expect(count(html, /color-mix/g)).toBe(2)
    expect(html).not.toContain('gone')
  })
})

describe('tables and cards', () => {
  it('repeats heads and fills missing cells', () => {
    const html = renderTableHtml('R', '', ['A', 'B'], [['x', 1], ['y']], { landscape: true })
    expect(html).toContain('size:11in 8.5in')
    expect(html).toContain('table-header-group')
    expect(count(html, /<td/g)).toBe(4)
  })
  it('puts the asked number of cards on a sheet', () => {
    const cards = Array.from({ length: 7 }, (_, i) => ({ title: 'C' + i, text: '' }))
    expect([1, 2, 4, 6].map(k => count(renderCardsHtml(cards, k), /<section/g))).toEqual([7, 4, 2, 2])
  })
})

describe('revisions', () => {
  it('starts sets in colour order and accepts custom ones', () => {
    let d = startRevision(docOf([]), undefined, '2026-01-02')
    expect(d.revisions).toMatchObject({ active: 1, mode: true, sets: [{ name: 'Blue', date: '2026-01-02' }] })
    d = startRevision(d)
    expect(d.revisions.active).toBe(2)
    d = startRevision(d, { name: 'Network', page: '#ffffff' })
    expect(d.revisions.sets.at(-1)).toMatchObject({ id: 3, name: 'Network', page: '#ffffff' })
    expect(startRevision(d, 0).revisions).toMatchObject({ active: 1, sets: d.revisions.sets })
    expect(revisionLabel(d, 1)).toBe('Blue Rev. 1/2/26')
    expect(revisionLabel(d, 0)).toBe('')
  })
  it('stamps part of a run list', () => {
    expect(applyRevision([{ text: 'abcd', b: true }, { text: 'ef' }], 2, 5, 4)).toEqual(
      [{ text: 'ab', b: true }, { text: 'cd', b: true, rev: 4 }, { text: 'e', rev: 4 }, { text: 'f' }])
  })
  it('clears old sets only, everywhere', () => {
    const base = startRevision(startRevision(docOf([])))
    const e = { ...el('action'), runs: [{ text: 'a', rev: 1 }, { text: 'b', rev: 2 }], revDeleted: 1, alts: [[{ text: 'z', rev: 1 }]] }
    const plain = el('action', 'p')
    const out = clearRevisions({ ...base, elements: [e, plain, el('scene', 'OMITTED', { scene: { omitted: [e] } })] }, 1)
    expect(out.elements[0]).toMatchObject({ runs: [{ text: 'a' }, { text: 'b', rev: 2 }], alts: [[{ text: 'z' }]] })
    expect(out.elements[0].revDeleted).toBeUndefined()
    expect(out.elements[1]).toBe(plain)
    expect(out.elements[2].scene!.omitted![0].runs[0].rev).toBeUndefined()
    expect(out.revisions.sets.map(s => s.id)).toEqual([2])
    expect(clearRevisions(out).revisions).toMatchObject({ sets: [], mode: false })
  })
  it('lists revised pages, including those with only a deletion', () => {
    const els = [el('action', linesOf(54)), el('action', 'gone'), el('action', 'next')]
    const d = docOf(deleteRevised(els, 1, 2))
    expect(d.elements.map(liveTextOf)).toHaveLength(2)
    expect(revisedPages(layoutScript(d)).map(p => p.label)).toEqual(['2'])
    expect(revisedPages(layoutScript(d), 1)).toEqual([])
  })
})
