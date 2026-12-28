import { describe, expect, it } from 'vitest'
import { el, newDocument, type OutlineItem, type ScriptDocument } from '@core/model'
import type { LaidLine, Layout } from '@core/layout'
import * as P from '@core/planning'

/** One element per `at` entry, placed on a fake layout of 50 lines a page. */
function script(at: [string, 'scene' | 'act' | 'action', number][]): { doc: ScriptDocument; layout: Layout } {
  const elements = at.map(([text, type]) => el(type, text, type === 'scene' ? { scene: {} } : {}))
  const pages = Array.from({ length: Math.floor(Math.max(...at.map(a => a[2]))) + 1 }, (_, index) => ({ index, label: String(index + 1), lines: [] as LaidLine[], rev: 0, spare: 0 }))
  const pageIndexOf = new Map<string, number>()
  at.forEach(([, type, p], i) => {
    const page = Math.floor(p)
    pageIndexOf.set(elements[i].id, page)
    pages[page].lines.push({ kind: 'text', elementId: elements[i].id, type: null, elementType: type, runs: [], from: 0, to: 0, col: 15, row: Math.round((p - page) * 50), rev: 0 })
  })
  const layout: Layout = { pages, breaks: [], pageOf: new Map(), pageIndexOf, linesPerPage: 50, eighths: pages.length * 8, autoContd: new Set(), lineCount: new Map() }
  return { doc: newDocument({ elements }), layout }
}
const item = (id: string, start: number, end: number, laneId = 'acts'): OutlineItem => ({ id, laneId, title: id, text: '', color: '#fff', start, end })

describe('board geometry', () => {
  it('keeps the point under the cursor still while zooming, and clamps', () => {
    const v = { x: 40, y: -20, z: 1 }, at = { x: 300, y: 200 }
    const n = P.zoomAt(v, at, 1.5)
    expect((at.x - n.x) / n.z).toBeCloseTo((at.x - v.x) / v.z)
    expect((at.y - n.y) / n.z).toBeCloseTo((at.y - v.y) / v.z)
    expect(P.zoomAt(v, at, 1000).z).toBe(P.MAX_ZOOM)
    expect(P.zoomAt(v, at, 0).z).toBe(P.MIN_ZOOM)
  })
  it('fits content centered inside the viewport', () => {
    const v = P.fitView({ x: 100, y: 100, w: 2000, h: 500 }, 1000, 600, 50)
    expect(v.z).toBeCloseTo(0.45)
    expect(100 * v.z + v.x).toBeCloseTo(50)
    expect(P.fitView(null, 1000, 600).z).toBe(1)
  })
  it('snaps to neighbours within the threshold and reports a guide', () => {
    const others = [{ x: 0, y: 0, w: 100, h: 100 }]
    const s = P.snapRect({ x: 4, y: 300, w: 100, h: 100 }, others, 6)
    expect(s.dx).toBe(-4)
    expect(s.dy).toBe(0)
    expect(s.guides.length).toBeGreaterThan(0)
    expect(s.guides[0]).toMatchObject({ axis: 'x', at: 0, from: 0, to: 400 })
    expect(P.snapRect({ x: 20, y: 300, w: 90, h: 100 }, others, 6).guides).toEqual([])
  })
  it('selects whatever a marquee touches', () => {
    const beats = [P.newBeat({ x: 0, y: 0 }), P.newBeat({ x: 1000, y: 0 })]
    expect(P.marqueeHits(P.rectFrom({ x: 50, y: 50 }, { x: -10, y: -10 }), beats)).toEqual([beats[0].id])
  })
  it('arranges into a grid without overlaps, in page order when every beat has one', () => {
    const beats = Array.from({ length: 11 }, (_, i) => P.newBeat({ x: i * 7, y: i * 3, page: 11 - i, h: 100 + i * 10 }))
    const out = P.arrangeGrid(beats)
    for (const a of out) for (const b of out) if (a !== b) expect(P.rectsTouch(a, b)).toBe(false)
    expect(P.readingOrder(out).map(b => b.page)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    expect(beats[0].x).toBe(0)
  })
  it('arranges only the selection', () => {
    const beats = [P.newBeat({ x: 0 }), P.newBeat({ x: 3 }), P.newBeat({ x: 900, y: 900 })]
    expect(P.arrangeGrid(beats, [beats[0].id, beats[1].id])[2]).toBe(beats[2])
    expect(P.arrangeGrid(beats, [beats[0].id])).toBe(beats)
  })
  it('finds a free spot', () => {
    expect(P.freeSpot([P.newBeat({ x: 0, y: 0 })], 0, 0)).toEqual({ x: 24, y: 24 })
  })
})

describe('beats and flow lines', () => {
  it('clones inner connections and drops scene links', () => {
    const [a, b, c] = [P.newBeat({ sceneId: 's' }), P.newBeat(), P.newBeat()]
    const r = P.cloneBeats([a, b], [{ id: '1', from: a.id, to: b.id, label: 'then' }, { id: '2', from: b.id, to: c.id }])
    expect(r.beats).toHaveLength(2)
    expect(r.beats[0].sceneId).toBeUndefined()
    expect(r.flowLines).toHaveLength(1)
    expect(r.flowLines[0]).toMatchObject({ from: r.beats[0].id, to: r.beats[1].id, label: 'then' })
  })
  it('deletes beats with their lines and unlinks outline items', () => {
    const [a, b] = [P.newBeat(), P.newBeat()]
    let doc = newDocument({ beats: [a, b], outline: [{ ...item('o', 0, 1), beatId: a.id }] })
    doc = P.addFlowLine(doc, a.id, b.id)
    expect(P.addFlowLine(doc, a.id, b.id)).toBe(doc)
    expect(P.addFlowLine(doc, a.id, a.id)).toBe(doc)
    const out = P.deleteBeats(doc, [a.id])
    expect(out.beats).toEqual([b])
    expect(out.flowLines).toEqual([])
    expect(out.outline[0].beatId).toBeUndefined()
    expect(doc.beats).toHaveLength(2)
  })
  it('connects facing sides', () => {
    const c = P.connector({ x: 0, y: 0, w: 100, h: 100 }, { x: 300, y: 0, w: 100, h: 100 })
    expect(c.p1).toEqual({ x: 100, y: 50 })
    expect(c.p2).toEqual({ x: 300, y: 50 })
    expect(c.mid.x).toBeCloseTo(200)
  })
})

describe('flow line routes', () => {
  const grid = Array.from({ length: 15 }, (_, i) => ({ x: (i % 5) * 249, y: Math.floor(i / 5) * 178, w: 221, h: 150 }))
  const inside = (p: P.Point, r: P.Rect) => p.x > r.x + 2 && p.x < r.x + r.w - 2 && p.y > r.y + 2 && p.y < r.y + r.h - 2
  it('never runs behind another card on a grid', () => {
    for (let i = 0; i < 15; i++) for (let j = 0; j < 15; j++) if (i !== j) {
      const others = grid.filter((_, k) => k !== i && k !== j)
      const { points } = P.routeLine(grid[i], grid[j], others, (i % 3 - 1) * 4)
      points.forEach((p, k) => {
        if (!k) return
        for (let t = 0; t <= 1; t += 0.02) {
          const at = { x: points[k - 1].x + (p.x - points[k - 1].x) * t, y: points[k - 1].y + (p.y - points[k - 1].y) * t }
          expect(others.some(r => inside(at, r))).toBe(false)
        }
      })
    }
  })
  it('wraps to the next row through the gutter and arrives from above', () => {
    const r = P.routeLine(grid[4], grid[5], grid.filter((_, k) => k !== 4 && k !== 5))
    expect(r.end).toEqual({ x: 110.5, y: 178 })
    expect(r.angle).toBeCloseTo(Math.PI / 2)
    expect(r.mid.y).toBe(164)
  })
  it('stays a straight run between neighbours', () => {
    const r = P.routeLine(grid[0], grid[1], grid.slice(2))
    expect(r.end).toEqual({ x: 249, y: 75 })
    expect(r.angle).toBeCloseTo(0)
  })
})

describe('cast chips', () => {
  it('shows whole names, then a count', () => {
    expect(P.fitNames([50, 40, 45, 40], 200, 4, 24)).toBe(4)
    expect(P.fitNames([50, 40, 45, 40], 150, 4, 24)).toBe(2)
    expect(P.fitNames([50, 40], 94, 4, 24)).toBe(2)
    expect(P.fitNames([90], 40, 4, 24)).toBe(0)
    expect(P.fitNames([], 40, 4, 24)).toBe(0)
  })
})

describe('script geometry', () => {
  const { doc, layout } = script([['ACT ONE', 'act', 0], ['INT. A - DAY', 'scene', 0.1], ['x', 'action', 0.2], ['INT. B - DAY', 'scene', 1.5], ['ACT TWO', 'act', 2], ['INT. C - DAY', 'scene', 2.1], ['z', 'action', 2.5]])
  it('builds contiguous blocks', () => {
    const b = P.scriptBlocks(doc, layout)
    expect(b.scenes.map(s => [s.start, s.end])).toEqual([[0.1, 1.5], [1.5, 2], [2.1, b.length]])
    expect(b.acts.map(a => [a.start, a.end])).toEqual([[0, 2], [2, b.length]])
    expect(b.length).toBeCloseTo(2.52)
    expect(b.scenes.map(s => s.number)).toEqual(['1', '2', '3'])
  })
  it('chooses the nearest scene boundary for a page', () => {
    expect(P.insertionIndex(doc, layout, 1)).toBe(1)
    expect(P.insertionIndex(doc, layout, 3)).toBe(5)
    expect(P.insertionIndex(doc, layout, 90)).toBe(7)
    expect(P.insertionIndex(doc, layout)).toBe(7)
    expect(P.insertionIndex(doc, null, 2)).toBe(7)
  })
})

describe('sending to the script and outline', () => {
  it('creates linked scenes at the planned page, then updates instead of duplicating', () => {
    const { doc, layout } = script([['INT. A - DAY', 'scene', 0], ['INT. B - DAY', 'scene', 2], ['z', 'action', 3]])
    const beat = P.newBeat({ title: 'The key', text: 'She finds it.', page: 3, color: '#123456' })
    const r = P.sendBeatsToScript({ ...doc, beats: [beat] }, [beat.id], 'scene', layout)
    expect(r.doc.elements.map(e => e.runs[0].text)).toEqual(['INT. A - DAY', 'THE KEY', 'INT. B - DAY', 'z'])
    expect(r.doc.elements[1].scene).toMatchObject({ title: 'The key', summary: 'She finds it.', color: '#123456' })
    expect(r.doc.beats[0].sceneId).toBe(r.elementIds[0])
    const again = P.sendBeatsToScript(r.doc, [beat.id], 'scene', layout)
    expect(again.updated).toBe(1)
    expect(again.doc.elements).toHaveLength(4)
    expect(doc.elements).toHaveLength(3)
  })
  it('replaces the blank heading of a new script and can add acts', () => {
    const beat = P.newBeat({ title: 'Act one' })
    const r = P.sendBeatsToScript(newDocument({ beats: [beat] }), [beat.id], 'act', null)
    expect(r.doc.elements).toHaveLength(1)
    expect(r.doc.elements[0]).toMatchObject({ type: 'act', runs: [{ text: 'ACT ONE' }] })
    expect(r.doc.beats[0].sceneId).toBeUndefined()
  })
  it('puts beats on the outline by page, after the last item, or where dropped', () => {
    const [a, b] = [P.newBeat({ title: 'a', page: 10 }), P.newBeat({ title: 'b', x: 500 })]
    const doc = newDocument({ beats: [a, b], outline: [item('o', 0, 6, 'beats')] })
    const r = P.sendBeatsToOutline(doc, [a.id, b.id])
    expect(r.doc.outline.slice(1).map(o => [o.start, o.end, o.beatId])).toEqual([[9, 13, a.id], [6, 10, b.id]])
    const d = P.sendBeatsToOutline(doc, [a.id, b.id], 'acts', 20, 2)
    expect(d.doc.outline.slice(1).map(o => [o.laneId, o.start])).toEqual([['acts', 20], ['acts', 22]])
    expect(P.sendBeatsToOutline(newDocument({ beats: [a], lanes: [] }), [a.id]).doc.lanes).toHaveLength(1)
  })
})

describe('outline', () => {
  const items = [item('a', 0, 10), item('b', 10, 20), item('c', 25, 30), item('z', 10, 12, 'other')]
  const spans = (l: OutlineItem[]) => l.map(i => [i.start, i.end])
  it('ripples later items in the same lane only', () => {
    expect(spans(P.placeItem(items, 'a', { start: 0, end: 14 }, true))).toEqual([[0, 14], [14, 24], [29, 34], [10, 12]])
    expect(spans(P.placeItem(items, 'b', { start: 12, end: 22 }, true))).toEqual([[0, 10], [12, 22], [27, 32], [10, 12]])
    expect(spans(P.placeItem(items, 'a', { start: 0, end: 14 }))).toEqual([[0, 14], [10, 20], [25, 30], [10, 12]])
  })
  it('never starts before page one or collapses', () => {
    expect(spans(P.placeItem(items, 'b', { start: -5, end: 5 }))[1]).toEqual([0, 10])
    expect(spans(P.placeItem(items, 'b', { start: 10, end: 3 }))[1]).toEqual([10, 10 + P.MIN_ITEM])
    expect(spans(P.placeItem(items, 'b', { start: 40, end: 20 }))[1]).toEqual([20 - P.MIN_ITEM, 20])
    expect(P.placeItem(items, 'b', { start: 10, end: 20 })).toBe(items)
  })
  it('moves between lanes without rippling', () => {
    const r = P.placeItem(items, 'a', { start: 2, end: 12, laneId: 'other' }, true)
    expect(r[0]).toMatchObject({ laneId: 'other', start: 2 })
    expect(r[1]).toBe(items[1])
  })
  it('snaps to edges before whole pages', () => {
    expect(P.snapPage(4.4, [4.6], 0.3)).toBe(4.6)
    expect(P.snapPage(4.1, [], 0.3)).toBe(4)
    expect(P.snapPage(4.5, [], 0.3)).toBe(4.5)
  })
  it('stacks overlapping items', () => {
    const r = P.packRows([item('a', 0, 5), item('b', 3, 8), item('c', 5, 9)])
    expect([r.row.get('a'), r.row.get('b'), r.row.get('c'), r.rows]).toEqual([0, 1, 0, 2])
    expect(P.packRows([]).rows).toBe(1)
  })
  it('reorders and deletes lanes', () => {
    const { lanes } = newDocument()
    expect(P.moveLane(lanes, 'beats', 0).map(l => l.id)).toEqual(['beats', 'acts', 'sequences'])
    expect(P.moveLane(lanes, 'acts', -1)).toBe(lanes)
    const out = P.deleteLane(newDocument({ outline: [item('a', 0, 1), item('b', 0, 1, 'beats')] }), 'acts')
    expect(out.lanes.map(l => l.id)).toEqual(['sequences', 'beats'])
    expect(out.outline.map(o => o.id)).toEqual(['b'])
  })
  it('sizes the ruler and its ticks', () => {
    expect(P.rulerPages(110, 87.2)).toBe(110)
    expect(P.rulerPages(90, 117.2)).toBe(118)
    expect(P.rulerPages(0, 0)).toBe(1)
    expect(P.tickStep(8)).toBe(10)
    expect(P.tickStep(60)).toBe(1)
  })
  it('writes eighths the way call sheets do', () => {
    expect([0, 3, 8, 19].map(P.eighthsLabel)).toEqual(['0', '3/8', '1', '2 3/8'])
  })
})

describe('scenes', () => {
  const { doc } = script([['ACT ONE', 'act', 0], ['A', 'scene', 0.1], ['a', 'action', 0.2], ['B', 'scene', 0.3], ['b', 'action', 0.4], ['ACT TWO', 'act', 0.5], ['C', 'scene', 0.6]])
  const e = doc.elements, text = (l: typeof e) => l.map(x => x.runs[0]?.text ?? '').join(' ')
  const [A, B, C] = [e[1].id, e[3].id, e[6].id]
  it('moves scenes without dragging act headings along', () => {
    expect(text(P.moveScenes(e, [B], C, 'before'))).toBe('ACT ONE A a ACT TWO B b C')
    expect(text(P.moveScenes(e, [C], B, 'after'))).toBe('ACT ONE A a B b C ACT TWO')
    expect(text(P.moveScenes(e, [C, A], B, 'after'))).toBe('ACT ONE B b A a C ACT TWO')
  })
  it('returns the same array when nothing changes', () => {
    expect(P.moveScenes(e, [A], B, 'before')).toBe(e)
    expect(P.moveScenes(e, [A], A, 'after')).toBe(e)
    expect(P.moveScenes(e, [A], 'nope', 'after')).toBe(e)
  })
  it('removes scenes but keeps act headings', () => {
    expect(text(P.removeScenes(e, [B]))).toBe('ACT ONE A a ACT TWO C')
    expect(P.removeScenes(e.slice(1, 3), [A])).toHaveLength(1)
  })
  it('adds a scene at the end of the one before it', () => {
    const r = P.insertSceneAfter(e, B)
    expect(r.elements.findIndex(x => x.id === r.id)).toBe(5)
  })
})
