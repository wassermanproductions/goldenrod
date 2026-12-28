import { describe, expect, it } from 'vitest'
import type { Beat, OutlineItem } from '@core/model'
import { renderBoardHtml, renderOutlineHtml, wordsFit } from '@core/printPlan'

const beat = (i: number, extra: Partial<Beat> = {}): Beat => ({ id: `b${i}`, title: `Beat ${i}`, text: '', color: '#4a86e0', x: (i % 10) * 300, y: Math.floor(i / 10) * 220, w: 240, h: 150, ...extra })
const count = (s: string, part: string) => s.split(part).length - 1
const sizes = (html: string) => [...html.matchAll(/font-size:([\d.]+)px/g)].map(m => +m[1])
const scale = (html: string) => +/scale\(([\d.]+)\)/.exec(html)![1]
const item = (i: number, extra: Partial<OutlineItem> = {}): OutlineItem => ({ id: `o${i}`, laneId: 'l', title: `Item ${i}`, text: '', color: '#5aa552', start: i * 4, end: i * 4 + 3, ...extra })
const plan = { title: 'Kiln', lanes: [{ id: 'l', name: 'Acts', color: '#e0a526' }], outline: [item(0), item(25)], scenes: [], acts: [], pages: 110, target: 110 }

describe('the beat board on paper', () => {
  it('keeps a small board at full size on one sheet, turned to suit it', () => {
    const wide = renderBoardHtml({ title: 'Kiln', beats: [beat(0), beat(1), beat(2)], flowLines: [] }, 'one')
    expect([wide.sheets, wide.width, wide.height, scale(wide.html)]).toEqual([1, 11, 8.5, 1])
    const tall = renderBoardHtml({ title: 'Kiln', beats: [beat(0), beat(10), beat(20), beat(30)], flowLines: [] }, 'one')
    expect([tall.width, tall.height]).toEqual([8.5, 11])
  })
  it('never sets words smaller than can be read, and lists what does not fit', () => {
    const beats = Array.from({ length: 60 }, (_, i) => beat(i, { title: 'The kiln went cold before anyone thought to look at the damper', text: 'Imogen counts the bowls again.' }))
    const r = renderBoardHtml({ title: 'Kiln', beats, flowLines: [] }, 'one'), k = scale(r.html)
    expect(r.sheets).toBe(1)
    expect(k).toBeLessThan(0.5)
    expect(Math.min(...sizes(r.html)) * k * 0.75).toBeGreaterThanOrEqual(6.49)
    expect(r.listed).toBe(60)
    expect(count(r.html, '<article>')).toBe(60)
    expect(count(r.html, 'Imogen counts the bowls again.')).toBeGreaterThanOrEqual(60)
  })
  it('spreads a big board over sheets, skips empty ones and draws every beat', () => {
    const beats = Array.from({ length: 60 }, (_, i) => beat(i))
    const r = renderBoardHtml({ title: 'Kiln', beats, flowLines: [{ id: 'f', from: 'b0', to: 'b1', label: 'so' }] }, 'tiled')
    expect(r.sheets).toBeGreaterThan(1)
    expect(r.listed).toBe(0)
    for (const b of beats) expect(r.html).toContain(`>${b.title}</b>`)
    const apart = renderBoardHtml({ title: 'Kiln', beats: [beat(0), beat(1, { x: 9000, y: 0 }), beat(2, { x: 0, y: 5000 })], flowLines: [] }, 'tiled')
    expect(apart.sheets).toBe(3)
  })
  it('escapes what the writer typed and refuses odd pictures and colors', () => {
    const r = renderBoardHtml({ title: '<b>', beats: [beat(0, { title: '<script>x</script>', color: 'red;}</style>', image: 'https://example.com/a.png' })], flowLines: [] }, 'one').html
    expect(r).not.toContain('<script>'); expect(r).not.toContain('example.com'); expect(r).not.toContain('red;}')
  })
  it('manages an empty board', () => expect(renderBoardHtml({ title: 'Kiln', beats: [], flowLines: [] }, 'tiled').sheets).toBe(1))
})

describe('the outline on paper', () => {
  it('fits the whole script on one sheet, with numbers where titles have no room', () => {
    const r = renderOutlineHtml({ ...plan, outline: [item(0, { end: 60 }), item(20, { title: 'The night the kiln went cold' })] }, 'one')
    expect([r.sheets, r.listed, r.width]).toEqual([1, 1, 11])
    expect(r.html).toContain('<b>Item 0</b>')
    expect(r.html).toContain('Acts, pages 81 to 83')
  })
  it('tiles along the pages, with the lane names on every sheet and running items on both sides', () => {
    const r = renderOutlineHtml({ ...plan, outline: [item(0, { start: 10, end: 40 })] }, 'tiled')
    expect(r.sheets).toBeGreaterThan(3)
    expect(count(r.html, '<span>Acts</span>')).toBe(r.sheets)
    expect(count(r.html, '<b>Item 0</b>')).toBeGreaterThan(1)
  })
  it('puts lanes that do not fit on more sheets', () => {
    const lanes = Array.from({ length: 30 }, (_, i) => ({ id: `l${i}`, name: `Lane ${i}.`, color: '#4a86e0' }))
    const r = renderOutlineHtml({ ...plan, lanes, pages: 10, target: 0 }, 'tiled')
    expect(r.sheets).toBeGreaterThan(1)
    for (const l of lanes) expect(r.html).toContain(`<span>${l.name}</span>`)
  })
})

it('words fit when the longest word and all the lines do', () => {
  expect(wordsFit('Snow', 60, 12, 8)).toBe(true)
  expect(wordsFit('Snowblindness', 40, 12, 8)).toBe(false)
  expect(wordsFit('Snow on the roof of the shed', 60, 12, 8)).toBe(false)
})
