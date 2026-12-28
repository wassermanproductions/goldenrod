/** The outline timeline: planned lanes against the real script, measured in pages. */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as RPointerEvent } from 'react'
import { uid, type OutlineItem, type OutlineLane } from '@core/model'
import {
  clamp, DEFAULT_ITEM_PAGES, deleteLane, eighthsLabel, insertPlanned, isActEnd, MIN_ITEM, moveLane, packRows, placeItem, rulerPages,
  scriptBlocks, sendBeatsToOutline, snapPage, tickStep, type ScriptBlock,
} from '@core/planning'
import { renderOutlineHtml } from '@core/printPlan'
import { PrintPlan } from './PrintPlan'
import { withNumbers } from '../state/actions'
import { useApp } from '../state/store'
import { beatDrag, Btn, ColorButton, Field, Icon, isTyping, jumpToElement, layoutNow, MenuItem, MOD, modKey, NumberField, Popover, STOCK, tint, useAnnouncer, usePlanLayout, usePositions, useSize } from './shared'

const HEAD = 176
const ROW = 46
const MIN_PPP = 2
const MAX_PPP = 160
const zooms = new Map<string, { ppp: number | null; left: number }>()
let rippleOn = false
let snapOn = true

type Edge = 'move' | 'start' | 'end'
interface Drag { id: string; edge: Edge; start: number; end: number; laneId: string }
interface Preview { laneId: string; start: number; end: number; count: number }

const RippleGlyph = () => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 5h3.500v6H2zM7.500 8H14M11.500 5.500 14 8l-2.500 2.500" /></svg>
const SnapGlyph = () => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 2.500v5a4 4 0 0 0 8 0v-5H9.500v5a1.500 1.500 0 0 1-3 0v-5zM4 5h2.500M9.500 5H12" /></svg>
const FitGlyph = () => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.500 3v10M13.500 3v10M5 8h6M6.500 6 4.750 8l1.750 2M9.500 6l1.750 2L9.500 10" /></svg>

const pageOf = (p: number) => Math.floor(p + 1e-6) + 1
const spanLabel = (start: number, end: number) => {
  const a = pageOf(start), b = Math.max(a, Math.ceil(end - 1e-6))
  return a === b ? `page ${a}` : `pages ${a} to ${b}`
}

// ------------------------------------------------------------------- items

const Item = memo(function Item({ item, start, end, row, ppp, selected, editing, dragging, linked, onRename, onDone }: {
  item: OutlineItem; start: number; end: number; row: number; ppp: number; selected: boolean; editing: boolean; dragging: boolean; linked: boolean
  onRename: (id: string, title: string) => void; onDone: () => void
}) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { if (editing) { const f = box.current!.querySelector('textarea'); f?.focus(); f?.select() } }, [editing])
  const w = Math.max(6, (end - start) * ppp - 2)
  // Narrow items give both lines to the title; whatever still does not fit shows in full on hover and focus.
  const title = item.title || 'Untitled', small = w < 84
  const room = w - (small ? 10 : 20) - (linked && w > 110 ? 18 : 0)
  const oneLine = title.length * 7.9 <= room
  // Two-line titles use the narrower interface font, and only break between words.
  const wrap = !oneLine && Math.max(...title.split(/[\s-]+/).map(x => x.length)) * 6.9 <= room
  const clipped = (!oneLine && !(wrap && title.length * 6.9 <= room * 1.6)) || (!!item.text && (!oneLine || item.text.length * 6.3 > room))
  return <>
    <div ref={box} className="ot-item" data-item={item.id} data-selected={selected || undefined} data-dragging={dragging || undefined} data-tight={small || undefined} tabIndex={0} role="group" aria-roledescription="outline item"
      aria-label={`${item.title || 'Untitled'}, ${spanLabel(start, end)}${linked ? ', linked to a beat' : ''}`} aria-current={selected || undefined}
      style={{ ...tint(item.color), left: start * ppp + 1, top: row * ROW + 5, width: w, height: ROW - 8 }}>
      <i className="ot-edge" data-edge="start" /><i className="ot-edge" data-edge="end" />
      {editing ? <Field className="ot-edit" single aria-label="Item title" placeholder="What happens here?" value={item.title} onCommit={t => onRename(item.id, t)} onDone={onDone} />
        : <div className="ot-name" data-wrap={wrap || undefined}><b>{title}</b>{item.text && oneLine && <span>{item.text}</span>}</div>}
      {linked && !editing && w > 110 && <Icon name="board" size={12} />}
    </div>
    {clipped && !editing && !dragging && <div className="ot-full" aria-hidden="true" style={{ left: start * ppp + 1, top: row * ROW + ROW + 1 }}><b>{title}</b>{item.text && <span>{item.text}</span>}</div>}
  </>
})

const ScriptLane = memo(function ScriptLane({ scenes, acts, ppp, current, onJump }: { scenes: ScriptBlock[]; acts: ScriptBlock[]; ppp: number; current: string | null; onJump: (id: string) => void }) {
  return <>
    {acts.filter(a => !isActEnd(a.label)).map(a => <button key={a.id} type="button" className="ot-act" style={{ left: a.start * ppp, width: Math.max(4, (a.end - a.start) * ppp - 2) }} title={`${a.label} · ${spanLabel(a.start, a.end)}`} onClick={() => onJump(a.id)}><span>{a.label}</span></button>)}
    {scenes.map(s => {
      const w = Math.max(2, (s.end - s.start) * ppp - 1)
      return <button key={s.id} type="button" className="ot-scene" data-current={s.id === current || undefined} data-plain={!s.color || undefined} tabIndex={-1} style={{ ...tint(s.color), left: s.start * ppp, width: w }}
        aria-label={`Scene ${s.number}, ${s.label}, ${eighthsLabel((s.end - s.start) * 8)} pages`} title={`${s.number}. ${s.label}\n${eighthsLabel((s.end - s.start) * 8)} pages from page ${pageOf(s.start)}`} onClick={() => onJump(s.id)}>
        {w > 20 && <b>{s.number}</b>}{w > 74 && <span>{s.label}</span>}
      </button>
    })}
  </>
})

// ---------------------------------------------------------------- timeline

export function OutlineTimeline() {
  const doc = useApp(s => s.doc)
  return doc ? <Timeline key={doc.id} /> : null
}

function Timeline() {
  const doc = useApp(s => s.doc)!
  const update = useApp(s => s.update)
  const toast = useApp(s => s.toast)
  const selection = useApp(s => s.selection)
  const layout = usePlanLayout(doc)
  const positions = usePositions(layout)
  const { lanes, outline, beats } = doc
  const [scroller, size] = useSize<HTMLDivElement>()
  const saved = zooms.get(doc.id)
  const [zoom, setZoom] = useState<number | null>(saved?.ppp ?? null)
  const [picked, setPicked] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [laneDrag, setLaneDrag] = useState<{ id: string; dy: number; to: number } | null>(null)
  const [ripple, setRipple] = useState(rippleOn)
  const [snap, setSnap] = useState(snapOn)
  const [live, announce] = useAnnouncer()

  const script = useMemo(() => (layout ? scriptBlocks(doc, layout) : { scenes: [], acts: [], length: 0 }), [doc.elements, layout])
  const target = doc.goals.targetPages
  const shown = useMemo(() => (drag ? placeItem(outline, drag.id, drag, ripple) : outline), [outline, drag, ripple])
  const pages = rulerPages(target, script.length, drag ? shown : outline)
  const fitPpp = clamp((size.w - HEAD - 24) / pages, MIN_PPP, 120)
  const ppp = zoom ?? fitPpp
  const width = pages * ppp + 24
  const step = tickStep(ppp)
  const laneItems = useMemo(() => {
    const m = new Map(lanes.map(l => [l.id, [] as OutlineItem[]]))
    for (const o of shown) m.get(o.laneId)?.push(o)
    return m
  }, [lanes, shown])
  const packed = useMemo(() => new Map([...laneItems].map(([id, items]) => [id, packRows(items)])), [laneItems])
  const item = picked ? outline.find(o => o.id === picked) ?? null : null
  const at = positions.get(selection.elementId ?? '') ?? positions.get(selection.sceneId ?? '')
  const now = useRef({ ppp, shown, outline, lanes, script, snap, pages })
  now.current = { ppp, shown, outline, lanes, script, snap, pages }

  useLayoutEffect(() => { if (saved && scroller.current) scroller.current.scrollLeft = saved.left }, [])
  useEffect(() => { zooms.set(doc.id, { ppp: zoom, left: scroller.current?.scrollLeft ?? 0 }) }, [zoom, doc.id])

  // ------------------------------------------------------------------ zoom

  const pendingLeft = useRef<number | null>(null)
  const zoomTo = useCallback((next: number, anchorX?: number) => {
    const s = scroller.current!
    const n = clamp(next, MIN_PPP, MAX_PPP), x = anchorX ?? (s.clientWidth - HEAD) / 2
    const page = (s.scrollLeft + x) / now.current.ppp
    pendingLeft.current = page * n - x
    setZoom(n)
  }, [scroller])
  useLayoutEffect(() => { if (pendingLeft.current !== null && scroller.current) { scroller.current.scrollLeft = pendingLeft.current; pendingLeft.current = null } }, [ppp])
  useEffect(() => {
    const s = scroller.current!
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const d = clamp(e.deltaY, -60, 60)
      zoomTo(now.current.ppp * Math.exp(-d * (Math.abs(e.deltaY) < 30 ? 0.012 : 0.0045)), Math.max(0, e.clientX - s.getBoundingClientRect().left - HEAD))
    }
    s.addEventListener('wheel', onWheel, { passive: false })
    return () => s.removeEventListener('wheel', onWheel)
  }, [zoomTo])

  // --------------------------------------------------------------- helpers

  const pageAt = (clientX: number) => { const s = scroller.current!; return (clientX - s.getBoundingClientRect().left - HEAD + s.scrollLeft) / now.current.ppp }
  const laneAt = (clientY: number, clientX?: number): string | null => {
    for (const n of scroller.current!.querySelectorAll<HTMLElement>('[data-lane]')) {
      const r = n.getBoundingClientRect()
      if (clientY >= r.top && clientY < r.bottom && (clientX === undefined || (clientX >= r.left && clientX <= r.right))) return n.dataset.lane!
    }
    return null
  }
  const snapped = (p: number, skip?: string, free?: boolean) => {
    if (free || !now.current.snap) return p
    const edges = [0, ...now.current.outline.filter(o => o.id !== skip).flatMap(o => [o.start, o.end]), ...now.current.script.acts.map(a => a.start)]
    return snapPage(p, edges, Math.min(0.5, 8 / now.current.ppp))
  }
  const patch = (id: string, p: Partial<OutlineItem>, key: string) =>
    update(d => ({ ...d, outline: d.outline.map(o => (o.id === id ? { ...o, ...p } : o)) }), { key: `outline:${key}:${id}` })
  const rename = useCallback((id: string, title: string) =>
    update(d => ({ ...d, outline: d.outline.map(o => (o.id === id ? { ...o, title } : o)) }), { key: `outline:title:${id}` }), [update])
  const done = useCallback(() => { setEditing(null); setTimeout(() => scroller.current?.querySelector<HTMLElement>('[data-selected]')?.focus({ preventScroll: true })) }, [scroller])
  const add = (laneId: string, start: number, end: number) => {
    const lane = lanes.find(l => l.id === laneId)!
    const o: OutlineItem = { id: uid('o'), laneId, title: '', text: '', color: lane.color, start: Math.max(0, start), end: Math.max(start + MIN_ITEM, end) }
    update(d => ({ ...d, outline: [...d.outline, o] }))
    setPicked(o.id); setEditing(o.id)
  }
  const addAfter = (laneId: string) => {
    const s = Math.max(0, ...outline.filter(o => o.laneId === laneId).map(o => o.end))
    add(laneId, s, s + DEFAULT_ITEM_PAGES)
  }
  const remove = (id: string) => {
    update(d => ({ ...d, outline: d.outline.filter(o => o.id !== id) }))
    setPicked(null); announce('Item deleted')
    scroller.current?.focus({ preventScroll: true })
  }
  const duplicate = (o: OutlineItem) => {
    const c = { ...o, id: uid('o'), beatId: undefined, start: o.end, end: o.end + (o.end - o.start) }
    update(d => ({ ...d, outline: [...d.outline, c] }))
    setPicked(c.id)
  }
  const promote = (o: OutlineItem, kind: 'scene' | 'act') => {
    let id = ''
    update(d => { const r = insertPlanned(d, { title: o.title, text: o.text, color: o.color, page: pageOf(o.start) }, kind, layoutNow(d)); id = r.elementId; return withNumbers(r.doc) })
    toast(kind === 'act' ? 'Act break added to the script' : 'Scene added to the script', 'success', { label: 'Show', run: () => jumpToElement(id) })
  }
  const addLane = () => {
    const lane: OutlineLane = { id: uid('l'), name: 'New lane', color: STOCK[1 + (lanes.length * 3) % 9].hex }
    update(d => ({ ...d, lanes: [...d.lanes, lane] }))
    setTimeout(() => { const f = document.querySelector<HTMLTextAreaElement>(`[data-lane-name="${lane.id}"]`); f?.focus(); f?.select() }, 30)
  }
  const dropLane = (l: OutlineLane) => {
    const n = outline.filter(o => o.laneId === l.id).length
    update(d => deleteLane(d, l.id))
    if (item?.laneId === l.id) setPicked(null)
    toast(`${l.name} deleted${n ? ` with ${n} ${n === 1 ? 'item' : 'items'}` : ''}`, 'info', { label: 'Undo', run: () => useApp.getState().undoDoc() })
  }

  // ------------------------------------------------- beats dropped from the board

  useEffect(() => beatDrag.register({
    over(x, y, ids) {
      const r = scroller.current!.getBoundingClientRect()
      const laneId = x > r.left + HEAD && x < r.right && y > r.top && y < r.bottom ? laneAt(y) : null
      if (!laneId) { setPreview(null); return false }
      const start = Math.max(0, snapped(pageAt(x)))
      setPreview({ laneId, start, end: start + DEFAULT_ITEM_PAGES, count: ids.length })
      return true
    },
    drop(x, y, ids) {
      const r = scroller.current!.getBoundingClientRect()
      const laneId = x > r.left + HEAD && x < r.right && y > r.top && y < r.bottom ? laneAt(y) : null
      setPreview(null)
      if (!laneId) return false
      let made: string[] = []
      update(d => { const s = sendBeatsToOutline(d, ids, laneId, Math.max(0, snapped(pageAt(x)))); made = s.itemIds; return s.doc })
      setPicked(made[0] ?? null)
      return true
    },
    leave: () => setPreview(null),
  }), [])

  // --------------------------------------------------------------- pointer

  const track = (e: RPointerEvent, move: (ev: PointerEvent) => void, end: (ev: PointerEvent | null) => void) => {
    const el = scroller.current!, id = e.pointerId
    el.setPointerCapture(id)
    let last: PointerEvent | null = null, raf = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      if (!last) return
      const r = el.getBoundingClientRect(), before = el.scrollLeft
      if (last.clientX > r.right - 28) el.scrollLeft += 12
      else if (last.clientX < r.left + HEAD + 20 && last.clientX > r.left) el.scrollLeft -= 12
      if (dirty || el.scrollLeft !== before) { dirty = false; move(last) }
    }
    let dirty = false
    const onMove = (ev: PointerEvent) => { if (ev.pointerId === id) { last = ev; dirty = true } }
    const finish = (ev: PointerEvent | null) => {
      cancelAnimationFrame(raf)
      el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerup', onUp); el.removeEventListener('pointercancel', onCancel); removeEventListener('keydown', onEsc, true)
      if (el.hasPointerCapture(id)) el.releasePointerCapture(id)
      if (ev) move(ev)
      end(ev)
    }
    const onUp = (ev: PointerEvent) => { if (ev.pointerId === id) finish(ev) }
    const onCancel = () => finish(null)
    const onEsc = (ev: globalThis.KeyboardEvent) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(null) } }
    el.addEventListener('pointermove', onMove); el.addEventListener('pointerup', onUp); el.addEventListener('pointercancel', onCancel); addEventListener('keydown', onEsc, true)
    raf = requestAnimationFrame(tick)
  }

  const onPointerDown = (e: RPointerEvent) => {
    const t = e.target as HTMLElement
    if (e.button !== 0 || t.closest('[data-ui]') || isTyping(t) || t.closest('button')) return
    const x0 = e.clientX, p0 = pageAt(x0)
    const node = t.closest<HTMLElement>('[data-item]')
    if (node) {
      const o = outline.find(i => i.id === node.dataset.item)!
      const edge = (t.dataset.edge as Edge) ?? 'move'
      if (editing && editing !== o.id) setEditing(null)
      setPicked(o.id)
      let result: Drag | null = null
      track(e, ev => {
        if (!result && Math.hypot(ev.clientX - x0, ev.clientY - e.clientY) < 4) return
        const d = pageAt(ev.clientX) - p0, len = o.end - o.start
        if (edge === 'move') {
          let start = snapped(o.start + d, o.id, ev.altKey)
          if (start === o.start + d) start = snapped(o.end + d, o.id, ev.altKey) - len
          start = Math.max(0, start)
          result = { id: o.id, edge, start, end: start + len, laneId: laneAt(ev.clientY) ?? o.laneId }
        } else if (edge === 'start') result = { id: o.id, edge, laneId: o.laneId, end: o.end, start: clamp(snapped(o.start + d, o.id, ev.altKey), 0, o.end - MIN_ITEM) }
        else result = { id: o.id, edge, laneId: o.laneId, start: o.start, end: Math.max(o.start + MIN_ITEM, snapped(o.end + d, o.id, ev.altKey)) }
        setDrag(result)
      }, ev => {
        setDrag(null)
        const r = result
        if (ev && r) update(d => { const n = placeItem(d.outline, o.id, r, ripple); return n === d.outline ? d : { ...d, outline: n } })
      })
      return
    }
    setPicked(null); setEditing(null)
    const laneId = t.closest<HTMLElement>('[data-lane]')?.dataset.lane
    if (!laneId) return
    // Draw a new item straight onto the lane.
    let span: [number, number] | null = null
    track(e, ev => {
      if (!span && Math.abs(ev.clientX - x0) < 8) return
      const a = Math.max(0, snapped(p0, undefined, ev.altKey)), b = Math.max(0, snapped(pageAt(ev.clientX), undefined, ev.altKey))
      span = [Math.min(a, b), Math.max(a, b)]
      setPreview({ laneId, start: span[0], end: Math.max(span[1], span[0] + MIN_ITEM), count: 0 })
    }, ev => {
      setPreview(null)
      if (ev && span && span[1] - span[0] >= MIN_ITEM) add(laneId, span[0], span[1])
    })
  }
  const onDoubleClick = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('[data-ui]')) return
    const t = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement // capture retargets the event itself
    if (t.closest('[data-ui]') || isTyping(t) || t.closest('button')) return
    const id = t.closest<HTMLElement>('[data-item]')?.dataset.item
    if (id) { setPicked(id); setEditing(id); return }
    const laneId = t.closest<HTMLElement>('[data-lane]')?.dataset.lane
    if (laneId) { const s = Math.max(0, snap ? Math.floor(pageAt(e.clientX)) : pageAt(e.clientX)); add(laneId, s, s + DEFAULT_ITEM_PAGES) }
  }
  const dragLane = (e: RPointerEvent, id: string) => {
    if (e.button !== 0) return
    e.preventDefault(); e.stopPropagation()
    const y0 = e.clientY, from = lanes.findIndex(l => l.id === id)
    const tops = [...scroller.current!.querySelectorAll<HTMLElement>('.ot-row[data-lane]')].map(n => n.getBoundingClientRect())
    let to = from
    track(e, ev => {
      const mid = tops[from].top + tops[from].height / 2 + ev.clientY - y0
      to = tops.reduce((n, r, i) => (i !== from && mid > r.top + r.height / 2 ? n + 1 : n), 0)
      setLaneDrag({ id, dy: ev.clientY - y0, to })
    }, ev => { setLaneDrag(null); if (ev && to !== from) update(d => ({ ...d, lanes: moveLane(d.lanes, id, to) })) })
  }

  // -------------------------------------------------------------- keyboard

  const onKeyDown = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement
    if (isTyping(t) || t.closest('[data-ui]')) return
    const stop = () => { e.preventDefault(); e.stopPropagation() }
    if (t.classList.contains('ot-scene') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      stop();
      ((e.key === 'ArrowLeft' ? t.previousElementSibling : t.nextElementSibling) as HTMLElement | null)?.focus()
      return
    }
    const id = t.dataset.item ?? picked
    const o = id ? outline.find(i => i.id === id) : null
    if (!o) return
    if (modKey(e)) { if (e.key === 'd') { stop(); duplicate(o) } return }
    if (e.key === 'Enter') { stop(); setPicked(o.id); setEditing(o.id); return }
    if (e.key === 'Delete' || e.key === 'Backspace') { stop(); remove(o.id); return }
    if (e.key === 'Escape') { stop(); setPicked(null); return }
    const dir = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
    if (dir) {
      stop()
      const by = dir * (e.shiftKey ? 0.125 : 1)
      const next = e.altKey ? { start: o.start, end: o.end + by } : { start: o.start + by, end: o.end + by }
      update(d => { const n = placeItem(d.outline, o.id, next, ripple); return n === d.outline ? d : { ...d, outline: n } }, { key: `outline:nudge:${o.id}` })
      return
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      stop()
      const to = lanes[lanes.findIndex(l => l.id === o.laneId) + (e.key === 'ArrowUp' ? -1 : 1)]
      if (to) { patch(o.id, { laneId: to.id }, 'lane'); announce(`Moved to ${to.name}`); setTimeout(() => scroller.current?.querySelector<HTMLElement>('[data-selected]')?.focus()) }
    }
  }

  // Move the ruler to keep the writer's page in view when it changes.
  useEffect(() => {
    const s = scroller.current
    if (!s || at === undefined || drag) return
    const x = at * now.current.ppp
    if (x < s.scrollLeft || x > s.scrollLeft + s.clientWidth - HEAD - 20) s.scrollTo({ left: x - (s.clientWidth - HEAD) / 3 })
  }, [at])

  const current = useMemo(() => {
    if (at === undefined) return null
    let id: string | null = null
    for (const s of script.scenes) { if (s.start <= at + 1e-6) id = s.id; else break }
    return id
  }, [script, at])

  const ticks: number[] = []
  for (let p = 0; p < pages; p++) if (p === 0 || (p + 1) % step === 0) ticks.push(p)
  const minor = ppp >= 6 ? 1 : ppp * 5 >= 6 ? 5 : 0
  const laneTop = (i: number) => {
    if (!laneDrag) return 0
    const from = lanes.findIndex(l => l.id === laneDrag.id)
    const h = (packed.get(laneDrag.id)?.rows ?? 1) * ROW + 3
    if (i === from) return laneDrag.dy
    return i > from && i <= laneDrag.to ? -h : i < from && i >= laneDrag.to ? h : 0
  }

  return (
    <section className="pl ot" aria-label="Outline timeline">
      <header className="pl-bar">
        <Btn icon="plus" label="Add lane" onClick={addLane}>Add lane</Btn>
        <span className="pl-sep" />
        <Btn icon={<RippleGlyph />} label="Ripple" title="Ripple: moving or stretching an item pushes everything after it in the lane" on={ripple} onClick={() => setRipple(rippleOn = !ripple)}>Ripple</Btn>
        <Btn icon={<SnapGlyph />} label="Snap" title="Snap to pages, acts and other items (hold Alt to ignore)" on={snap} onClick={() => setSnap(snapOn = !snap)}>Snap</Btn>
        <span className="pl-gap" />
        <span className="pl-stat">{script.length ? <><b>{eighthsLabel(layout?.eighths ?? 0)}</b> pages written</> : 'Nothing written yet'}{target > 0 && <> of <b>{target}</b></>}</span>
        <span className="pl-sep" />
        <span className="pl-keep"><Btn icon="minus" label="Zoom out" onClick={() => zoomTo(ppp / 1.4)} />
        <Btn icon="plus" label="Zoom in" onClick={() => zoomTo(ppp * 1.4)} />
        <Btn icon={<FitGlyph />} label="Fit the whole script" on={zoom === null} onClick={() => setZoom(null)} />
        <PrintPlan name="outline" title={doc.title} disabled={!lanes.length && !script.length} make={fit => renderOutlineHtml({ title: doc.title, lanes, outline, ...script, pages, target }, fit, doc.page)} /></span>
      </header>
      <div className="ot-scroll" ref={scroller} tabIndex={-1} data-drag={drag?.edge ?? (laneDrag ? 'lane' : undefined)} onPointerDown={onPointerDown} onDoubleClick={onDoubleClick} onKeyDown={onKeyDown}
        onScroll={e => { const z = zooms.get(doc.id); if (z) z.left = e.currentTarget.scrollLeft }}>
        <div className="ot-canvas" style={{ width: width + HEAD, '--ppp': `${ppp}px`, '--minor': `${minor * ppp}px` } as CSSProperties}>
          <div className="ot-row ot-ruler">
            <div className="ot-head"><span>Pages</span></div>
            <div className="ot-track" data-minor={minor || undefined}>
              {ticks.map(p => <span key={p} className="ot-tick" style={{ left: p * ppp }}>{p + 1}</span>)}
              {target > 0 && <span className="ot-goal" data-after={target * ppp < 72 || undefined} style={{ left: target * ppp }}><b>Goal</b></span>}
              {at !== undefined && <span className="ot-now" style={{ left: Math.max(11, at * ppp) }}><b>{selection.page && Number(selection.page) !== pageOf(at) ? selection.page : pageOf(at)}</b></span>}
            </div>
          </div>
          <div className="ot-row ot-script" data-acts={script.acts.length > 0 || undefined}>
            <div className="ot-head"><Icon name="page" size={14} /><span>Script</span></div>
            <div className="ot-track" role="group" aria-label={`Script, ${script.scenes.length} scenes. Arrow keys move between scenes.`} ref={n => { const f = n?.querySelector<HTMLElement>('.ot-scene'); if (f) f.tabIndex = 0 }}>
              {script.length ? <ScriptLane scenes={script.scenes} acts={script.acts} ppp={ppp} current={current} onJump={jumpToElement} /> : <em>Your scenes appear here as you write.</em>}
            </div>
          </div>
          {lanes.map((l, i) => {
            const pack = packed.get(l.id)!, items = laneItems.get(l.id)!
            const over = preview?.laneId === l.id
            return (
              <div key={l.id} className="ot-row" data-lane={l.id} data-lifted={laneDrag?.id === l.id || undefined} data-over={over || (drag && drag.laneId === l.id && drag.edge === 'move') || undefined} role="group" aria-label={`${l.name}, ${items.length} items`}
                style={{ ...tint(l.color), height: pack.rows * ROW + 2, transform: laneDrag ? `translateY(${laneTop(i)}px)` : undefined }}>
                <div className="ot-head" data-ui>
                  <button type="button" className="ot-grip" aria-label={`Reorder ${l.name}. Use the up and down arrows.`} title="Drag to reorder" onPointerDown={e => dragLane(e, l.id)}
                    onKeyDown={e => { const d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0; if (d) { e.preventDefault(); e.stopPropagation(); update(x => ({ ...x, lanes: moveLane(x.lanes, l.id, i + d) })) } }}><Icon name="grip" size={14} /></button>
                  <ColorButton value={l.color} label={`${l.name} color`} onPick={color => update(d => ({ ...d, lanes: d.lanes.map(x => (x.id === l.id ? { ...x, color } : x)) }), { key: `lane-color:${l.id}` })} />
                  <Field single data-lane-name={l.id} aria-label="Lane name" value={l.name} onCommit={name => update(d => ({ ...d, lanes: d.lanes.map(x => (x.id === l.id ? { ...x, name: name.trim() || 'Untitled lane' } : x)) }), { key: `lane-name:${l.id}` })} />
                  <Popover label={`${l.name} options`} button={<Icon name="dots" />} align="end">{close => <>
                    <MenuItem icon="plus" onPick={() => { close(); addAfter(l.id) }}>Add item</MenuItem>
                    <MenuItem icon="chevronUp" disabled={i === 0} onPick={() => { close(); update(d => ({ ...d, lanes: moveLane(d.lanes, l.id, i - 1) })) }}>Move up</MenuItem>
                    <MenuItem icon="chevronDown" disabled={i === lanes.length - 1} onPick={() => { close(); update(d => ({ ...d, lanes: moveLane(d.lanes, l.id, i + 1) })) }}>Move down</MenuItem>
                    <MenuItem icon="trash" danger onPick={() => { close(); dropLane(l) }}>Delete lane</MenuItem>
                  </>}</Popover>
                </div>
                <div className="ot-track">
                  {!items.length && !over && <em>Double-click or drag to add</em>}
                  {items.map(o => <Item key={o.id} item={o} start={o.start} end={o.end} row={pack.row.get(o.id) ?? 0} ppp={ppp} selected={picked === o.id} editing={editing === o.id} dragging={drag?.id === o.id} linked={!!o.beatId && beats.some(b => b.id === o.beatId)} onRename={rename} onDone={done} />)}
                  {over && <i className="ot-preview" style={{ left: preview.start * ppp, width: (preview.end - preview.start) * ppp }}>{preview.count > 1 ? `${preview.count} beats` : ''}</i>}
                </div>
              </div>
            )
          })}
          <div className="ot-marks" aria-hidden="true" style={{ left: HEAD }}>
            {script.acts.filter(a => !isActEnd(a.label) && a.start > 0.01).map(a => <i key={a.id} className="ot-actline" style={{ left: a.start * ppp }} />)}
            {target > 0 && <i className="ot-goalline" style={{ left: target * ppp }} />}
            {at !== undefined && <i className="ot-nowline" style={{ left: Math.round(at * ppp) - 1 }} />}
          </div>
        </div>
        {!lanes.length && <div className="ot-none">No lanes yet. Add one to start planning above the script.</div>}
      </div>
      {item && !drag && <div className="ot-inspect" data-ui role="group" aria-label={`Details of ${item.title || 'untitled item'}`} onPointerDown={e => e.stopPropagation()}>
        <div className="ot-inspect-text" style={tint(item.color)}>
          <Field single className="ot-inspect-title" aria-label="Title" placeholder="Title" value={item.title} onCommit={t => rename(item.id, t)} />
          <Field aria-label="Description" placeholder="What happens in this stretch?" value={item.text} onCommit={text => patch(item.id, { text }, 'text')} />
        </div>
        <div className="ot-inspect-tools">
          <ColorButton value={item.color} label="Item color" onPick={color => patch(item.id, { color }, 'color')} />
          <label className="pl-inline">Starts<NumberField label="Start page" step={0.125} value={item.start + 1} onCommit={v => v !== undefined && update(d => ({ ...d, outline: placeItem(d.outline, item.id, { start: v - 1, end: v - 1 + item.end - item.start }, ripple) }))} /></label>
          <label className="pl-inline">Length<NumberField label="Length in pages" min={0.125} step={0.125} value={item.end - item.start} onCommit={v => v !== undefined && update(d => ({ ...d, outline: placeItem(d.outline, item.id, { start: item.start, end: item.start + v }, ripple) }))} /></label>
          <label className="pl-inline"><Icon name="board" size={14} /><select aria-label="Linked beat" value={beats.some(b => b.id === item.beatId) ? item.beatId : ''} onChange={e => patch(item.id, { beatId: e.target.value || undefined }, 'beat')}>
            <option value="">No beat</option>{beats.map(b => <option key={b.id} value={b.id}>{b.title || b.text.slice(0, 40) || 'Untitled beat'}</option>)}
          </select></label>
          <span className="pl-gap" />
          <Popover label="Add to script" align="end" className="pl-strong" button={<>Add to script<Icon name="chevronDown" size={12} /></>}>{close => <>
            <MenuItem icon="scenes" onPick={() => { close(); promote(item, 'scene') }}>Scene at page {pageOf(item.start)}</MenuItem>
            <MenuItem icon="bookmark" onPick={() => { close(); promote(item, 'act') }}>Act break at page {pageOf(item.start)}</MenuItem>
          </>}</Popover>
          <Btn icon="copy" label="Duplicate" title={`Duplicate (${MOD}D)`} onClick={() => duplicate(item)} />
          <Btn icon="trash" label="Delete" danger onClick={() => remove(item.id)} />
          <Btn icon="close" label="Close details" onClick={() => setPicked(null)} />
        </div>
      </div>}
      {live}
    </section>
  )
}

export default OutlineTimeline
