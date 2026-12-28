import { describe, expect, it } from 'vitest'
import { layoutScript, lockPages } from '@core/layout'
import { el, newDocument, type ScriptDocument } from '@core/model'
import { renderPrintHtml } from '@core/print'
import { revisedPages, startRevision } from '@core/revisions'

const filler = (n: number, tag: string) => Array.from({ length: n }, (_, i) => el('action', `${tag} ${i}`))
const locked = (): ScriptDocument => {
  const doc = newDocument({ elements: [el('scene', 'INT. QUARRY OFFICE - DAY', { scene: {} }), ...filler(80, 'Line')] })
  return { ...doc, lockedPages: lockPages(doc) }
}
const insert = (doc: ScriptDocument, at: number, n: number, rev?: number) => ({ ...doc, elements: [...doc.elements.slice(0, at),
  ...Array.from({ length: n }, (_, i) => el('action', '', { runs: [{ text: `New ${i}`, ...(rev ? { rev } : {}) }] })), ...doc.elements.slice(at)] })
const labels = (pages: { label: string }[]) => pages.map(p => p.label)

describe('revised pages on a locked script', () => {
  it('includes A pages that hold only pushed-down text', () => {
    const doc = insert(startRevision(locked(), 0), 2, 30, 1), layout = layoutScript(doc)
    const added = layout.pages.filter(p => /[A-Z]/.test(p.label))
    expect(added.length).toBeGreaterThan(0)
    expect(added[added.length - 1].lines.every(l => !l.rev)).toBe(true)
    expect(labels(revisedPages(layout, 1))).toEqual(['1', ...labels(added)])
    expect(labels(revisedPages(layout))).toEqual(['1', ...labels(added)])
    expect(layout.pages.find(p => p.label === '2')!.rev).toBe(0)
    const html = renderPrintHtml(doc, { layout, pages: 'revised', titlePage: false, fonts: { regular: '', bold: '', italic: '', boldItalic: '' } })
    for (const p of added) expect(html).toContain(`>${p.label}.<`)
  })
  it('credits the set that did the pushing, not a later one', () => {
    const blue = insert(startRevision(locked(), 0), 2, 30, 1)
    let pink = startRevision(blue, 1)
    pink = { ...pink, elements: pink.elements.map((e, i) => (i === pink.elements.length - 1 ? { ...e, runs: [{ text: 'Changed.', rev: 2 }] } : e)) }
    const layout = layoutScript(pink), pushed = labels(layout.pages.filter(p => p.pushedBy))
    expect(labels(revisedPages(layout, 2)).some(l => pushed.includes(l))).toBe(false)
    expect(labels(revisedPages(layout, 1))).toEqual(expect.arrayContaining(pushed))
  })
  it('credits the active set when the added text carries no marks, and leaves plain drafts alone', () => {
    expect(layoutScript(insert(startRevision(locked(), 0), 2, 30)).pages.filter(p => p.pushedBy).every(p => p.rev === 1)).toBe(true)
    expect(layoutScript(insert(locked(), 2, 30)).pages.every(p => p.rev === 0)).toBe(true)
  })
})
