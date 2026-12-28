/**
 * Pure helpers behind the planning views: board geometry, the outline timeline
 * and the bridges between beats, outline items and the script.
 *
 * Timeline coordinates are pages elapsed: page 1 covers 0 to 1, page 2 covers 1 to 2.
 */
import type { Beat, FlowLine, OutlineItem, OutlineLane, ScriptDocument, ScriptElement } from './model'
import type { Layout } from './layout'
import { el, liveTextOf, uid } from './model'
import { sceneRange } from './numbering'

export interface Rect { x: number; y: number; w: number; h: number }
export interface Point { x: number; y: number }
export interface Viewport { x: number; y: number; z: number }
/** A guide drawn while dragging: a vertical (x) or horizontal (y) line in board space. */
export interface Guide { axis: 'x' | 'y'; at: number; from: number; to: number }

export const BEAT_W = 232
export const BEAT_H = 148
export const BEAT_MIN_W = 148
export const BEAT_MIN_H = 92
export const MIN_ZOOM = 0.12
export const MAX_ZOOM = 2.5
/** Shortest an outline item may be: one eighth of a page. */
export const MIN_ITEM = 0.125

export const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n))
export const snapTo = (n: number, step: number): number => (step > 0 ? Math.round(n / step) * step : n)

// ---------------------------------------------------------------- geometry

export function boundsOf(rects: Rect[]): Rect | null {
  if (!rects.length) return null
  let x = Infinity, y = Infinity, r = -Infinity, b = -Infinity
  for (const q of rects) {
    x = Math.min(x, q.x); y = Math.min(y, q.y)
    r = Math.max(r, q.x + q.w); b = Math.max(b, q.y + q.h)
  }
  return { x, y, w: r - x, h: b - y }
}

export const rectsTouch = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

export function rectFrom(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }
}

export const marqueeHits = (marquee: Rect, beats: Beat[]): string[] =>
  beats.filter(b => rectsTouch(marquee, b)).map(b => b.id)

/** Zoom by `factor` while the board point under `at` (viewport pixels) stays still. */
export function zoomAt(v: Viewport, at: Point, factor: number): Viewport {
  const z = clamp(v.z * factor, MIN_ZOOM, MAX_ZOOM)
  const k = z / v.z
  return { x: at.x - (at.x - v.x) * k, y: at.y - (at.y - v.y) * k, z }
}

export function fitView(bounds: Rect | null, width: number, height: number, pad = 64): Viewport {
  if (!bounds || width <= 0 || height <= 0) return { x: pad, y: pad, z: 1 }
  const z = clamp(Math.min((width - pad * 2) / Math.max(1, bounds.w), (height - pad * 2) / Math.max(1, bounds.h)), MIN_ZOOM, 1.1)
  return { x: (width - bounds.w * z) / 2 - bounds.x * z, y: (height - bounds.h * z) / 2 - bounds.y * z, z }
}

/** Align a moving rectangle with its neighbours' edges and centers. Returns the correction and the guides to draw. */
export function snapRect(moving: Rect, others: Rect[], threshold: number): { dx: number; dy: number; guides: Guide[] } {
  const axis = (k: 'x' | 'y') => {
    const size = k === 'x' ? 'w' : 'h'
    const mine = [moving[k], moving[k] + moving[size] / 2, moving[k] + moving[size]]
    let best = Infinity
    for (const o of others) {
      for (const t of [o[k], o[k] + o[size] / 2, o[k] + o[size]])
        for (const m of mine) if (Math.abs(t - m) < Math.abs(best)) best = t - m
    }
    return Math.abs(best) <= threshold ? best : null
  }
  const dx = axis('x'), dy = axis('y')
  const placed: Rect = { ...moving, x: moving.x + (dx ?? 0), y: moving.y + (dy ?? 0) }
  const guides: Guide[] = []
  const collect = (k: 'x' | 'y') => {
    const size = k === 'x' ? 'w' : 'h', other = k === 'x' ? 'y' : 'x', otherSize = k === 'x' ? 'h' : 'w'
    const found: (Guide | null)[] = []
    for (const m of [placed[k], placed[k] + placed[size] / 2, placed[k] + placed[size]]) {
      const hits = others.filter(o => [o[k], o[k] + o[size] / 2, o[k] + o[size]].some(t => Math.abs(t - m) < 0.01))
      if (!hits.length) { found.push(null); continue }
      const all = [...hits, placed]
      found.push({ axis: k, at: m, from: Math.min(...all.map(r => r[other])), to: Math.max(...all.map(r => r[other] + r[otherSize])) })
    }
    // Matching edges say it all; a center line on top of them is noise.
    if (found[0] && found[2]) found[1] = null
    guides.push(...found.filter(g => g !== null))
  }
  if (dx !== null) collect('x')
  if (dy !== null) collect('y')
  return { dx: dx ?? 0, dy: dy ?? 0, guides }
}

/** Beats in reading order: top to bottom in rows, then left to right. */
export function readingOrder(beats: Beat[]): Beat[] {
  const rows: Beat[][] = []
  for (const b of [...beats].sort((a, c) => a.y - c.y)) {
    const row = rows[rows.length - 1]
    if (row && b.y < row[0].y + row[0].h / 2) row.push(b)
    else rows.push([b])
  }
  return rows.flatMap(r => r.sort((a, b) => a.x - b.x))
}

/** Lay the chosen beats (all when `ids` is empty) out in a tidy grid, planned pages first. */
export function arrangeGrid(beats: Beat[], ids: Iterable<string> = [], gap = 28): Beat[] {
  const pick = new Set(ids)
  const chosen = pick.size ? beats.filter(b => pick.has(b.id)) : beats
  if (chosen.length < 2) return beats
  const order = readingOrder(chosen)
  if (chosen.every(b => b.page !== undefined)) order.sort((a, b) => a.page! - b.page!)
  const cols = Math.max(2, Math.ceil(Math.sqrt(order.length * 1.35)))
  const start = boundsOf(chosen)!
  const colW: number[] = []
  order.forEach((b, i) => { colW[i % cols] = Math.max(colW[i % cols] ?? 0, b.w) })
  const at = new Map<string, Point>()
  let y = start.y
  for (let i = 0; i < order.length; i += cols) {
    const row = order.slice(i, i + cols)
    let x = start.x
    row.forEach((b, c) => { at.set(b.id, { x, y }); x += colW[c] + gap })
    y += Math.max(...row.map(b => b.h)) + gap
  }
  return beats.map(b => (at.has(b.id) ? { ...b, ...at.get(b.id)! } : b))
}

/** First free spot for a new card, stepping diagonally off anything already there. */
export function freeSpot(beats: Beat[], x: number, y: number): Point {
  const p = { x, y }
  while (beats.some(b => Math.abs(b.x - p.x) < 12 && Math.abs(b.y - p.y) < 12)) { p.x += 24; p.y += 24 }
  return p
}

// ------------------------------------------------------------------- beats

export function newBeat(partial: Partial<Beat> = {}): Beat {
  return { id: uid('b'), title: '', text: '', color: '#e0a526', x: 0, y: 0, w: BEAT_W, h: BEAT_H, ...partial }
}

/** Copies of `source` beats plus the flow lines that run between them. */
export function cloneBeats(source: Beat[], lines: FlowLine[], dx = 28, dy = 28): { beats: Beat[]; flowLines: FlowLine[] } {
  const ids = new Map(source.map(b => [b.id, uid('b')]))
  return {
    // A copy is a new idea: it does not inherit the original's scene link.
    beats: source.map(({ sceneId: _link, ...b }) => ({ ...b, id: ids.get(b.id)!, x: b.x + dx, y: b.y + dy })),
    flowLines: lines.filter(l => ids.has(l.from) && ids.has(l.to))
      .map(l => ({ ...l, id: uid('f'), from: ids.get(l.from)!, to: ids.get(l.to)! })),
  }
}

export function deleteBeats(doc: ScriptDocument, ids: Iterable<string>): ScriptDocument {
  const gone = new Set(ids)
  if (!doc.beats.some(b => gone.has(b.id))) return doc
  return {
    ...doc,
    beats: doc.beats.filter(b => !gone.has(b.id)),
    flowLines: doc.flowLines.filter(l => !gone.has(l.from) && !gone.has(l.to)),
    outline: doc.outline.some(o => o.beatId && gone.has(o.beatId))
      ? doc.outline.map(o => (o.beatId && gone.has(o.beatId) ? { ...o, beatId: undefined } : o)) : doc.outline,
  }
}

/** Connect two cards. Ignores self links and duplicates in the same direction. */
export function addFlowLine(doc: ScriptDocument, from: string, to: string): ScriptDocument {
  if (from === to || doc.flowLines.some(l => l.from === from && l.to === to)) return doc
  return { ...doc, flowLines: [...doc.flowLines, { id: uid('f'), from, to }] }
}

export type Side = 'left' | 'right' | 'top' | 'bottom'
/** Pick facing sides for a connector and its cubic control points. */
export function connector(a: Rect, b: Rect): { p1: Point; c1: Point; c2: Point; p2: Point; mid: Point } {
  const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 }, bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 }
  const dx = bc.x - ac.x, dy = bc.y - ac.y
  const horizontal = Math.abs(dx) / (a.w + b.w) >= Math.abs(dy) / (a.h + b.h)
  const s = horizontal ? Math.sign(dx) || 1 : Math.sign(dy) || 1
  const p1 = horizontal ? { x: ac.x + s * a.w / 2, y: ac.y } : { x: ac.x, y: ac.y + s * a.h / 2 }
  const p2 = horizontal ? { x: bc.x - s * b.w / 2, y: bc.y } : { x: bc.x, y: bc.y - s * b.h / 2 }
  const reach = Math.max(28, (horizontal ? Math.abs(p2.x - p1.x) : Math.abs(p2.y - p1.y)) / 2)
  const c1 = horizontal ? { x: p1.x + s * reach, y: p1.y } : { x: p1.x, y: p1.y + s * reach }
  const c2 = horizontal ? { x: p2.x - s * reach, y: p2.y } : { x: p2.x, y: p2.y - s * reach }
  const mid = { x: (p1.x + 3 * c1.x + 3 * c2.x + p2.x) / 8, y: (p1.y + 3 * c1.y + 3 * c2.y + p2.y) / 8 }
  return { p1, c1, c2, p2, mid }
}

export interface Route { d: string; end: Point; angle: number; mid: Point; points: Point[] }
const GUTTER = 14
const crosses = (p: Point, q: Point, r: Rect): boolean =>
  Math.max(p.x, q.x) > r.x + 2 && Math.min(p.x, q.x) < r.x + r.w - 2 && Math.max(p.y, q.y) > r.y + 2 && Math.min(p.y, q.y) < r.y + r.h - 2
const blocked = (pts: Point[], cards: Rect[]): boolean => cards.some(r => pts.some((p, i) => i > 0 && crosses(pts[i - 1], p, r)))
const lengthOf = (pts: Point[]): number => pts.reduce((n, p, i) => (i ? n + Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) : 0), 0)

function polyline(raw: Point[]): Route {
  const points = raw.filter((p, i) => !i || Math.abs(p.x - raw[i - 1].x) > 0.5 || Math.abs(p.y - raw[i - 1].y) > 0.5)
  let d = `M${points[0].x} ${points[0].y}`
  for (let i = 1; i < points.length - 1; i++) {
    const [p, c, n] = [points[i - 1], points[i], points[i + 1]]
    const inn = Math.hypot(c.x - p.x, c.y - p.y), out = Math.hypot(n.x - c.x, n.y - c.y), r = Math.min(10, inn / 2, out / 2)
    d += `L${c.x - (c.x - p.x) / inn * r} ${c.y - (c.y - p.y) / inn * r}Q${c.x} ${c.y} ${c.x + (n.x - c.x) / out * r} ${c.y + (n.y - c.y) / out * r}`
  }
  const end = points[points.length - 1], before = points[points.length - 2]
  d += `L${end.x} ${end.y}`
  let left = lengthOf(points) / 2, mid = points[0]
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], len = Math.hypot(b.x - a.x, b.y - a.y)
    if (left <= len) { mid = { x: a.x + (b.x - a.x) * left / (len || 1), y: a.y + (b.y - a.y) * left / (len || 1) }; break }
    left -= len
  }
  return { d, end, angle: Math.atan2(end.y - before.y, end.x - before.x), mid, points }
}

/** Lines side by side take slightly different tracks, by their place in the list. */
export const laneOf = (i: number): number => (i % 3 - 1) * 4

/**
 * Path of a flow line. A plain curve where nothing is in the way; otherwise it
 * leaves through the gutter between rows, so it never runs behind other cards
 * and never arrives beside an arrow that is leaving. `lane` keeps lines that
 * share a gutter a few pixels apart.
 */
export function routeLine(a: Rect, b: Rect, cards: Rect[] = [], lane = 0): Route {
  const c = connector(a, b)
  const down = b.y - (a.y + a.h), up = a.y - (b.y + b.h), gap = Math.max(down, up)
  const apart = a.x + a.w <= b.x || b.x + b.w <= a.x
  const curve = (): Route => {
    const points = Array.from({ length: 17 }, (_, i) => {
      const t = i / 16, u = 1 - t
      const at = (k: 'x' | 'y') => u * u * u * c.p1[k] + 3 * u * u * t * c.c1[k] + 3 * u * t * t * c.c2[k] + t * t * t * c.p2[k]
      return { x: at('x'), y: at('y') }
    })
    return { d: `M${c.p1.x} ${c.p1.y}C${c.c1.x} ${c.c1.y} ${c.c2.x} ${c.c2.y} ${c.p2.x} ${c.p2.y}`, end: c.p2, angle: Math.atan2(c.p2.y - c.c2.y, c.p2.x - c.c2.x), mid: c.mid, points }
  }
  const plain = curve()
  const nextRow = gap >= 8 && gap <= 60 && apart
  if (!nextRow && !blocked(plain.points, cards)) return plain
  const ax = a.x + a.w / 2 + lane, bx = b.x + b.w / 2 + lane, options: Point[][] = []
  if (gap >= 8) {
    const s = down > up ? 1 : -1
    const from = s > 0 ? a.y + a.h : a.y, to = s > 0 ? b.y : b.y + b.h
    const inset = Math.min(gap / 2, GUTTER), y1 = from + s * inset + lane, y2 = to - s * inset + lane
    options.push([{ x: ax, y: from }, { x: ax, y: y1 }, { x: bx, y: y1 }, { x: bx, y: to }], [{ x: ax, y: from }, { x: ax, y: y2 }, { x: bx, y: y2 }, { x: bx, y: to }])
    for (const x of [b.x - GUTTER, b.x + b.w + GUTTER, a.x - GUTTER, a.x + a.w + GUTTER])
      options.push([{ x: ax, y: from }, { x: ax, y: y1 }, { x: x + lane, y: y1 }, { x: x + lane, y: y2 }, { x: bx, y: y2 }, { x: bx, y: to }])
  } else {
    const under = Math.max(a.y + a.h, b.y + b.h) + GUTTER + lane, over = Math.min(a.y, b.y) - GUTTER + lane
    options.push([{ x: ax, y: a.y + a.h }, { x: ax, y: under }, { x: bx, y: under }, { x: bx, y: b.y + b.h }], [{ x: ax, y: a.y }, { x: ax, y: over }, { x: bx, y: over }, { x: bx, y: b.y }])
  }
  const clear = options.filter(o => !blocked(o, cards)).sort((x, y) => lengthOf(x) - lengthOf(y))[0]
  // On a crowded, uneven board there may be no clean way round; the curve reads best then.
  return clear ? polyline(clear) : plain
}

/** The first names that fit in `room` pixels, leaving space for a "+n" when some do not. */
export function fitNames(widths: number[], room: number, gap: number, moreWidth: number): number {
  let used = 0
  for (let i = 0; i < widths.length; i++) {
    used += widths[i] + (i ? gap : 0)
    if (used + (i < widths.length - 1 ? gap + moreWidth : 0) > room) {
      const rest = widths.slice(i + 1).reduce((n, w) => n + w + gap, used)
      return rest <= room ? widths.length : i
    }
  }
  return widths.length
}

// ---------------------------------------------------------- script geometry

/** Where every element starts, in pages elapsed. */
export function positionsOf(layout: Layout): Map<string, number> {
  const at = new Map<string, number>()
  const per = layout.linesPerPage || 54
  layout.pages.forEach((page, i) => {
    for (const line of page.lines)
      if (line.kind === 'text' && line.elementId && !at.has(line.elementId))
        at.set(line.elementId, i + clamp(line.row / per, 0, 0.999))
  })
  // Empty paragraphs may not print a line; fall back to the page they sit on.
  for (const [id, i] of layout.pageIndexOf) if (!at.has(id)) at.set(id, i)
  return at
}

/** Length of the script in pages elapsed, to the last printed line. */
export function scriptLength(layout: Layout): number {
  const per = layout.linesPerPage || 54
  for (let i = layout.pages.length - 1; i >= 0; i--) {
    const rows = layout.pages[i].lines.filter(l => l.kind !== 'blank').map(l => l.row)
    if (rows.length) return i + Math.min(1, (Math.max(...rows) + 1) / per)
  }
  return 0
}

export interface ScriptBlock { id: string; kind: 'scene' | 'act'; label: string; number: string; color?: string; start: number; end: number }

/** Scenes and act breaks as spans on the page ruler. */
export function scriptBlocks(doc: ScriptDocument, layout: Layout): { scenes: ScriptBlock[]; acts: ScriptBlock[]; length: number } {
  const at = positionsOf(layout), length = scriptLength(layout)
  const scenes: ScriptBlock[] = [], acts: ScriptBlock[] = []
  let count = 0
  let last = 0
  for (const e of doc.elements) {
    if (e.type !== 'scene' && e.type !== 'act') continue
    const start = at.get(e.id) ?? last
    last = start
    const text = liveTextOf(e).trim()
    if (e.type === 'act' && !text) continue
    if (e.type === 'scene') count++
    const list = e.type === 'scene' ? scenes : acts
    if (scenes.length && scenes[scenes.length - 1].end > start) scenes[scenes.length - 1].end = start
    if (e.type === 'act' && acts.length) acts[acts.length - 1].end = start
    list.push({ id: e.id, kind: e.type, label: text || e.scene?.title || 'Untitled scene', number: e.type === 'scene' ? e.scene?.number || String(count) : '', color: e.scene?.color, start, end: Math.max(start, length) })
  }
  return { scenes, acts, length }
}

/** True for closing lines such as "END OF ACT ONE", which do not open an act. */
export const isActEnd = (label: string): boolean => /^end\b/i.test(label.trim())

// ------------------------------------------------------------------ scenes

/**
 * Move whole scenes next to another one, keeping their order. Act headings stay
 * where they are, so "after" the last scene of an act and "before" the first
 * scene of the next one are different places.
 */
export function moveScenes(elements: ScriptElement[], ids: Iterable<string>, targetId: string, side: 'before' | 'after'): ScriptElement[] {
  const set = new Set(ids)
  if (!set.size || set.has(targetId)) return elements
  const moved: ScriptElement[] = [], rest: ScriptElement[] = []
  for (let i = 0; i < elements.length;) {
    const r = set.has(elements[i].id) ? sceneRange(elements, elements[i].id) : null
    if (r) { moved.push(...elements.slice(r.from, r.to)); i = r.to } else rest.push(elements[i++])
  }
  const t = sceneRange(rest, targetId)
  if (!t || !moved.length) return elements
  const at = side === 'before' ? t.from : t.to
  const out = [...rest.slice(0, at), ...moved, ...rest.slice(at)]
  return out.every((e, i) => e === elements[i]) ? elements : out
}

/** Remove whole scenes. A script always keeps at least one element. */
export function removeScenes(elements: ScriptElement[], ids: Iterable<string>): ScriptElement[] {
  const set = new Set(ids)
  const out: ScriptElement[] = []
  for (let i = 0; i < elements.length;) {
    const r = set.has(elements[i].id) ? sceneRange(elements, elements[i].id) : null
    if (r) i = r.to; else out.push(elements[i++])
  }
  return out.length === elements.length ? elements : out.length ? out : [el('scene', '', { scene: {} })]
}

/** A blank scene straight after another one (or at the end). */
export function insertSceneAfter(elements: ScriptElement[], sceneId: string | null, color?: string): { elements: ScriptElement[]; id: string } {
  const made = el('scene', '', { scene: color ? { color } : {} })
  const at = (sceneId && sceneRange(elements, sceneId)?.to) || elements.length
  return { elements: [...elements.slice(0, at), made, ...elements.slice(at)], id: made.id }
}

// --------------------------------------------------------- board to script

const HEADING = /^(int|ext|est|i\/e|int\.?\/ext|ext\.?\/int)[.\s]/i
export const looksLikeHeading = (s: string): boolean => HEADING.test(s.trim())

/** Element index where something planned for `page` belongs: the closest scene boundary, or the end. */
export function insertionIndex(doc: ScriptDocument, layout: Layout | null, page?: number): number {
  const end = doc.elements.length
  if (page === undefined || !layout) return end
  const at = positionsOf(layout)
  const target = page - 1
  let best = end, distance = Math.abs(scriptLength(layout) - target)
  doc.elements.forEach((e, i) => {
    if (e.type !== 'scene') return
    const d = Math.abs((at.get(e.id) ?? Infinity) - target)
    if (d < distance) { best = i; distance = d }
  })
  return best
}

const isBlankScript = (doc: ScriptDocument): boolean => doc.elements.every(e => !liveTextOf(e).trim() && !e.scene?.omitted?.length)

export interface Sendable { title: string; text: string; color?: string; page?: number }

/** Insert a scene heading (with title, summary and color) or an act break. */
export function insertPlanned(doc: ScriptDocument, source: Sendable, kind: 'scene' | 'act', layout: Layout | null): { doc: ScriptDocument; elementId: string } {
  const title = source.title.trim() || source.text.trim().split('\n')[0].slice(0, 60) || (kind === 'act' ? 'New act' : 'New scene')
  const made: ScriptElement = kind === 'act' ? el('act', title.toUpperCase())
    : el('scene', title.toUpperCase(), { scene: { title, summary: source.text.trim(), color: source.color } })
  if (isBlankScript(doc)) return { doc: { ...doc, elements: [made] }, elementId: made.id }
  const i = insertionIndex(doc, layout, source.page)
  return { doc: { ...doc, elements: [...doc.elements.slice(0, i), made, ...doc.elements.slice(i)] }, elementId: made.id }
}

/** Turn beats into script elements in page order. A beat already linked to a live scene refreshes its card instead of adding another. */
export function sendBeatsToScript(doc: ScriptDocument, ids: Iterable<string>, kind: 'scene' | 'act', layout: Layout | null): { doc: ScriptDocument; elementIds: string[]; updated: number } {
  const pick = new Set(ids)
  const beats = readingOrder(doc.beats.filter(b => pick.has(b.id))).sort((a, b) => (a.page ?? Infinity) - (b.page ?? Infinity) || 0)
  const scenes = new Set(doc.elements.filter(e => e.type === 'scene').map(e => e.id))
  const elementIds: string[] = []
  let out = doc, updated = 0
  for (const b of beats) {
    if (kind === 'scene' && b.sceneId && scenes.has(b.sceneId)) {
      out = { ...out, elements: out.elements.map(e => (e.id === b.sceneId ? { ...e, scene: { ...e.scene, title: b.title.trim() || e.scene?.title, summary: b.text.trim() || e.scene?.summary, color: b.color } } : e)) }
      elementIds.push(b.sceneId); updated++
      continue
    }
    const r = insertPlanned(out, b, kind, layout)
    out = r.doc
    elementIds.push(r.elementId)
    if (kind === 'scene') out = { ...out, beats: out.beats.map(x => (x.id === b.id ? { ...x, sceneId: r.elementId } : x)) }
  }
  return { doc: out, elementIds, updated }
}

export const DEFAULT_ITEM_PAGES = 4

/** Put beats on an outline lane. Beats without a planned page follow the lane's last item. */
export function sendBeatsToOutline(doc: ScriptDocument, ids: Iterable<string>, laneId?: string, at?: number, length = DEFAULT_ITEM_PAGES): { doc: ScriptDocument; itemIds: string[] } {
  const pick = new Set(ids)
  const beats = readingOrder(doc.beats.filter(b => pick.has(b.id)))
  if (!beats.length) return { doc, itemIds: [] }
  let lanes = doc.lanes
  let lane = laneId ? lanes.find(l => l.id === laneId) : lanes.find(l => l.id === 'beats') ?? lanes[lanes.length - 1]
  if (!lane) { lane = { id: uid('l'), name: 'Beats', color: '#58b58a' }; lanes = [...lanes, lane] }
  const lid = lane.id
  let cursor = at ?? Math.max(0, ...doc.outline.filter(o => o.laneId === lid).map(o => o.end))
  const made = beats.map(b => {
    const start = at === undefined && b.page !== undefined ? Math.max(0, b.page - 1) : cursor
    if (at !== undefined || b.page === undefined) cursor = start + length
    return { id: uid('o'), laneId: lid, title: b.title, text: b.text, color: b.color, start, end: start + length, beatId: b.id } satisfies OutlineItem
  })
  return { doc: { ...doc, lanes, outline: [...doc.outline, ...made] }, itemIds: made.map(m => m.id) }
}

// ----------------------------------------------------------------- outline

/**
 * Move or resize one item. With `ripple`, everything later in the same lane
 * shifts by the same amount as the item's end, so the gaps are kept.
 */
export function placeItem(items: OutlineItem[], id: string, next: { start: number; end: number; laneId?: string }, ripple = false): OutlineItem[] {
  const item = items.find(i => i.id === id)
  if (!item) return items
  const laneId = next.laneId ?? item.laneId
  const moving = next.start !== item.start && Math.abs((next.end - next.start) - (item.end - item.start)) < 1e-6
  let start = next.start, end = next.end
  if (moving) { const len = end - start; start = Math.max(0, start); end = start + len }
  else if (next.start !== item.start) start = clamp(start, 0, end - MIN_ITEM)
  else end = Math.max(end, start + MIN_ITEM)
  const same = laneId === item.laneId
  const shift = ripple && same ? end - item.end : 0
  if (same && start === item.start && end === item.end) return items
  return items.map(i => {
    if (i.id === id) return { ...i, laneId, start, end }
    if (shift && i.laneId === laneId && i.start > item.start) {
      const s = Math.max(0, i.start + shift)
      return { ...i, start: s, end: s + (i.end - i.start) }
    }
    return i
  })
}

/** Snap a page coordinate to whole pages and, more strongly, to other edges. */
export function snapPage(p: number, edges: number[], threshold: number, step = 1): number {
  let best = p, distance = threshold
  for (const e of edges) if (Math.abs(e - p) <= distance) { best = e; distance = Math.abs(e - p) }
  if (best !== p) return best
  const whole = snapTo(p, step)
  return Math.abs(whole - p) <= threshold ? whole : p
}

/** Rows for overlapping items, so nothing in a lane hides anything else. */
export function packRows(items: OutlineItem[]): { row: Map<string, number>; rows: number } {
  const ends: number[] = []
  const row = new Map<string, number>()
  for (const i of [...items].sort((a, b) => a.start - b.start || a.end - b.end)) {
    let r = ends.findIndex(e => e <= i.start + 1e-6)
    if (r < 0) r = ends.length
    ends[r] = i.end
    row.set(i.id, r)
  }
  return { row, rows: Math.max(1, ends.length) }
}

export function moveLane(lanes: OutlineLane[], id: string, to: number): OutlineLane[] {
  const from = lanes.findIndex(l => l.id === id)
  const t = clamp(to, 0, lanes.length - 1)
  if (from < 0 || from === t) return lanes
  const out = [...lanes]
  out.splice(t, 0, ...out.splice(from, 1))
  return out
}

export function deleteLane(doc: ScriptDocument, id: string): ScriptDocument {
  if (!doc.lanes.some(l => l.id === id)) return doc
  return { ...doc, lanes: doc.lanes.filter(l => l.id !== id), outline: doc.outline.filter(o => o.laneId !== id) }
}

/** Ruler extent: the target length or the script, whichever is longer, with room for planned items past both. */
export const rulerPages = (target: number, actual: number, items: OutlineItem[] = []): number =>
  Math.max(1, Math.ceil(Math.max(target || 0, actual, ...items.map(i => i.end))))

/** Pick a tick step that keeps ruler labels at least `minPx` apart. */
export const tickStep = (pxPerPage: number, minPx = 44): number =>
  [1, 2, 5, 10, 20, 25, 50, 100].find(s => s * pxPerPage >= minPx) ?? 200

/** "2 3/8", "5/8", "1". */
export function eighthsLabel(eighths: number): string {
  const n = Math.max(0, Math.round(eighths))
  const whole = Math.floor(n / 8), rest = n % 8
  return whole && rest ? `${whole} ${rest}/8` : rest ? `${rest}/8` : String(whole)
}
