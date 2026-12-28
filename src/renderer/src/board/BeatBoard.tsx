/** The beat board: an endless desk of cards you can move, connect and send to the script. */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type PointerEvent as RPointerEvent } from 'react'
import { liveTextOf, type Beat, type FlowLine } from '@core/model'
import {
  addFlowLine, arrangeGrid, BEAT_H, BEAT_MIN_H, BEAT_MIN_W, BEAT_W, boundsOf, cloneBeats, connector, deleteBeats, fitView, freeSpot, laneOf,
  marqueeHits, newBeat, rectFrom, routeLine, sendBeatsToOutline, sendBeatsToScript, snapRect, zoomAt, type Guide, type Point, type Rect, type Viewport,
} from '@core/planning'
import { renderBoardHtml } from '@core/printPlan'
import { PrintPlan } from './PrintPlan'
import { withNumbers } from '../state/actions'
import { useApp } from '../state/store'
import { beatDrag, Btn, ColorButton, Empty, Field, Icon, isMac, isTyping, jumpToElement, layoutNow, MenuItem, MOD, modKey, NumberField, Popover, Portal, stockName, tint, useAnnouncer, useSize } from './shared'

type Gesture =
  | { kind: 'pan' }
  | { kind: 'move'; ids: Set<string>; dx: number; dy: number; guides: Guide[]; away: Point | null; landing: boolean }
  | { kind: 'marquee'; rect: Rect; base: string[] }
  | { kind: 'resize'; id: string; w: number; h: number }
  | { kind: 'connect'; from: string; to: Point; over: string | null }

const CLIP = 'application/x-goldenrod-beats'
const NONE: ReadonlySet<string> = new Set()
const views = new Map<string, Viewport>()
/** Boards the writer has panned or zoomed. Until then the view keeps fitting its pane. */
const placed = new Set<string>()
let snapOn = true
let mapOn = true
let clipboard: { beats: Beat[]; flowLines: FlowLine[] } | null = null

/** Downscale to at most 1200px and return a data URL. PNGs keep their transparency. */
async function readImage(file: Blob): Promise<{ url: string; ratio: number }> {
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, 1200 / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k))
  const g = c.getContext('2d')!
  g.imageSmoothingQuality = 'high'
  g.drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close()
  const ratio = c.height / c.width
  if (file.type !== 'image/jpeg') {
    const a = g.getImageData(0, 0, c.width, c.height).data
    for (let i = 3; i < a.length; i += 4 * 7) if (a[i] < 250) return { url: c.toDataURL('image/png'), ratio }
  }
  return { url: c.toDataURL('image/jpeg', 0.86), ratio }
}
const imageFiles = (t: DataTransfer | null) => [...(t?.files ?? [])].filter(f => /^image\/(png|jpe?g|webp|gif|bmp|avif)$/.test(f.type))

// -------------------------------------------------------------------- card

interface CardProps {
  beat: Beat; dx: number; dy: number; w: number; h: number
  selected: boolean; editing: 'title' | 'text' | null; lifted: boolean; target: boolean; scene: string | null
  onPatch: (id: string, patch: Partial<Beat>, key: string) => void
  onDone: () => void
}
const Card = memo(function Card({ beat, dx, dy, w, h, selected, editing, lifted, target, scene, onPatch, onDone }: CardProps) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!editing) return
    const f = box.current!.querySelectorAll('textarea')[editing === 'title' ? 0 : 1]
    f?.focus(); f?.setSelectionRange(f.value.length, f.value.length)
  }, [editing])
  return (
    <div ref={box} className="bb-card" data-beat={beat.id} data-selected={selected || undefined} data-lifted={lifted || undefined} data-target={target || undefined}
      tabIndex={0} role="group" aria-roledescription="beat" aria-current={selected || undefined}
      aria-label={`${beat.title || beat.text.slice(0, 60) || 'Untitled beat'}, ${stockName(beat.color)}${beat.page !== undefined ? `, planned for page ${beat.page}` : ''}${scene ? `, linked to scene ${scene}` : ''}`}
      style={{ ...tint(beat.color), width: w, height: h, transform: `translate3d(${beat.x + dx}px, ${beat.y + dy}px, 0)` }}>
      <div className="bb-paper">
        {beat.image && <img src={beat.image} alt="" draggable={false} />}
        <div className="bb-body">
          {editing ? <>
            <Field className="bb-title" aria-label="Beat title" placeholder="Beat title" single value={beat.title} onCommit={title => onPatch(beat.id, { title }, 'title')} onDone={onDone} />
            <Field className="bb-text" aria-label="Beat text" placeholder="What happens?" value={beat.text} onCommit={text => onPatch(beat.id, { text }, 'text')} onDone={onDone} />
          </> : <>
            <div className="bb-title" data-blank={!beat.title || undefined}>{beat.title || (beat.text || beat.image ? '' : 'Untitled beat')}</div>
            {beat.text && <div className="bb-text">{beat.text}</div>}
          </>}
        </div>
        {(beat.page !== undefined || scene) && !editing && <div className="bb-foot">
          {beat.page !== undefined && <span>p. {beat.page}</span>}
          {scene && <span><LinkGlyph />Scene {scene}</span>}
        </div>}
      </div>
      {(['left', 'right', 'top', 'bottom'] as const).map(s => <i key={s} className="bb-port" data-port={s} title="Drag to another beat to connect" />)}
      <i className="bb-corner" data-corner title="Drag to resize" />
    </div>
  )
})

const LinkGlyph = () => <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden="true"><path d="M5 7 7 5M5.500 3.500 7 2a2.100 2.100 0 0 1 3 3L8.500 6.500M6.500 8.500 5 10a2.100 2.100 0 0 1-3-3l1.500-1.500" /></svg>
const FitGlyph = () => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.500 5.500v-3h3M10.500 2.500h3v3M13.500 10.500v3h-3M5.500 13.500h-3v-3" /><rect x="5.250" y="6" width="5.500" height="4" rx=".6" /></svg>
const GridGlyph = () => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" aria-hidden="true"><path d="M2.500 3h4.750v4H2.500zM8.750 3h4.750v4H8.750zM2.500 9h4.750v4H2.500zM8.750 9h4.750v4H8.750z" /></svg>
const SnapGlyph = () => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 1.750v12.500" strokeDasharray="1.500 2" /><path d="M2 4h4M2 6.500h4M10 9.500h4M10 12h4" /></svg>
const MapGlyph = () => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.500" /><path d="M8.500 8H12v3H8.500z" /><path d="M4 5.250h3M4 7.250h2" strokeLinecap="round" /></svg>
const ImageGlyph = () => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" aria-hidden="true"><rect x="2.250" y="3" width="11.500" height="10" rx="1.200" /><path d="m2.500 11 3.250-3.500 2.500 2.500 1.750-1.750 3.500 3.250" /><circle cx="10.500" cy="5.750" r=".9" /></svg>
const FlipGlyph = () => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.500 6h11M10.500 3l3 3M13.500 10h-11M5.500 13l-3-3" /></svg>

// -------------------------------------------------------------- flow lines

const Line = memo(function Line({ line, a, b, cards, lane, selected, name, onPick }: { line: FlowLine; a: Rect; b: Rect; cards: Beat[]; lane: number; selected: boolean; name: string; onPick: (id: string) => void }) {
  const { d, end, angle } = useMemo(() => routeLine(a, b, cards.filter(c => c.id !== line.from && c.id !== line.to), lane), [a, b, cards, lane, line.from, line.to])
  const head = [0.42, -0.42].map(o => `${end.x - 9 * Math.cos(angle + o)},${end.y - 9 * Math.sin(angle + o)}`)
  return (
    <g className="bb-line" data-line={line.id} data-selected={selected || undefined} style={line.color ? tint(line.color) : undefined}
      tabIndex={0} role="button" aria-label={name} aria-pressed={selected} onFocus={() => onPick(line.id)}>
      <path className="bb-hit" d={d} />
      <path className="bb-stroke" d={d} />
      <polyline className="bb-stroke" points={`${head[0]} ${end.x},${end.y} ${head[1]}`} />
    </g>
  )
})

// ------------------------------------------------------------------- board

export function BeatBoard() {
  const doc = useApp(s => s.doc)
  if (!doc) return null
  return <Board key={doc.id} />
}

function Board() {
  const doc = useApp(s => s.doc)!
  const update = useApp(s => s.update)
  const toast = useApp(s => s.toast)
  const { beats, flowLines } = doc
  const [root, size] = useSize<HTMLDivElement>()
  const file = useRef<HTMLInputElement>(null)
  const [view, show] = useState<Viewport>(() => views.get(doc.id) ?? { x: 0, y: 0, z: 1 })
  /** The writer moves the view, which ends the automatic fit. */
  const setView = useCallback((v: Viewport | ((v: Viewport) => Viewport)) => { placed.add(doc.id); show(v) }, [doc.id])
  const [picked, setPicked] = useState<ReadonlySet<string>>(NONE)
  const [line, setLine] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ id: string; field: 'title' | 'text' } | null>(null)
  const [g, setG] = useState<Gesture | null>(null)
  const [space, setSpace] = useState(false)
  const [snap, setSnap] = useState(snapOn)
  const [map, setMap] = useState(mapOn)
  const [glide, setGlide] = useState(false)
  const [live, announce] = useAnnouncer()
  const now = useRef({ view, beats, picked, line })
  now.current = { view, beats, picked, line }
  const keyboardFocus = useRef(false)

  const byId = useMemo(() => new Map(beats.map(b => [b.id, b])), [beats])
  const scenes = useMemo(() => {
    let n = 0
    return doc.elements.filter(e => e.type === 'scene').map(e => { n++; return { id: e.id, number: e.scene?.number || String(n), heading: liveTextOf(e).trim() || e.scene?.title || 'Untitled scene' } })
  }, [doc.elements])
  const sceneNo = useMemo(() => new Map(scenes.map(s => [s.id, s.number])), [scenes])
  const selected = useMemo(() => beats.filter(b => picked.has(b.id)), [beats, picked])
  const activeLine = line ? flowLines.find(l => l.id === line) ?? null : null

  useEffect(() => { views.set(doc.id, view) }, [doc.id, view])
  const fit = useCallback((animate = true, only?: Beat[]) => {
    const r = root.current
    if (!r) return
    if (animate) { setGlide(true); setTimeout(() => setGlide(false), 260) }
    if (only?.length) placed.add(doc.id); else placed.delete(doc.id)
    show(fitView(boundsOf(only?.length ? only : now.current.beats), r.clientWidth, r.clientHeight, 72))
  }, [root, doc.id])
  useLayoutEffect(() => { if (!placed.has(doc.id)) fit(false) }, [size.w, size.h])

  // The wheel must be a non-passive native listener to stop the page itself zooming.
  useEffect(() => {
    const r = root.current!
    const onWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest?.('.pl-panel')) return
      e.preventDefault()
      const box = r.getBoundingClientRect()
      const unit = e.deltaMode === 1 ? 18 : 1
      if (e.ctrlKey || e.metaKey) {
        const d = Math.max(-60, Math.min(60, e.deltaY * unit))
        setView(v => zoomAt(v, { x: e.clientX - box.left, y: e.clientY - box.top }, Math.exp(-d * (Math.abs(e.deltaY) < 30 ? 0.012 : 0.0045))))
      } else setView(v => ({ ...v, x: v.x - (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit, y: v.y - (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * unit }))
    }
    r.addEventListener('wheel', onWheel, { passive: false })
    return () => r.removeEventListener('wheel', onWheel)
  }, [root])
  useEffect(() => {
    const up = (e: globalThis.KeyboardEvent) => { if (e.code === 'Space') setSpace(false) }
    const blur = () => setSpace(false)
    const mode = (e: Event) => { keyboardFocus.current = e.type === 'keydown' && (e as globalThis.KeyboardEvent).key === 'Tab' }
    addEventListener('keyup', up); addEventListener('blur', blur)
    addEventListener('keydown', mode, true); addEventListener('pointerdown', mode, true)
    return () => { removeEventListener('keyup', up); removeEventListener('blur', blur); removeEventListener('keydown', mode, true); removeEventListener('pointerdown', mode, true) }
  }, [])

  const toBoard = (x: number, y: number, v = now.current.view): Point => {
    const box = root.current!.getBoundingClientRect()
    return { x: (x - box.left - v.x) / v.z, y: (y - box.top - v.y) / v.z }
  }
  const pick = (ids: Iterable<string>) => { setPicked(new Set(ids)); setLine(null) }
  const patch = useCallback((id: string, p: Partial<Beat>, key: string) =>
    update(d => ({ ...d, beats: d.beats.map(b => (b.id === id ? { ...b, ...p } : b)) }), { key: `beat:${key}:${id}` }), [update])
  const patchPicked = (p: Partial<Beat>, key: string) =>
    update(d => ({ ...d, beats: d.beats.map(b => (picked.has(b.id) ? { ...b, ...p } : b)) }), { key: `beats:${key}:${[...picked].join()}` })
  const doneEditing = useCallback(() => { setEditing(null); root.current?.focus({ preventScroll: true }) }, [root])

  const add = (at?: Point, extra: Partial<Beat> = {}, edit = true) => {
    const r = root.current!
    const box = r.getBoundingClientRect()
    const w = extra.w ?? BEAT_W, h = extra.h ?? BEAT_H
    const c = at ?? toBoard(box.left + r.clientWidth / 2, box.top + r.clientHeight / 2)
    const last = now.current.beats[now.current.beats.length - 1]
    const beat = newBeat({ color: last?.color, ...extra, ...freeSpot(now.current.beats, Math.round(c.x - w / 2), Math.round(c.y - h / 2)) })
    update(d => ({ ...d, beats: [...d.beats, beat] }))
    pick([beat.id])
    if (edit) setEditing({ id: beat.id, field: 'title' })
    return beat
  }
  const remove = () => {
    if (activeLine) { update(d => ({ ...d, flowLines: d.flowLines.filter(l => l.id !== activeLine.id) })); setLine(null); announce('Connection deleted'); return }
    const n = selected.length
    if (!n) return
    update(d => deleteBeats(d, picked))
    pick([])
    announce(`${n} ${n === 1 ? 'beat' : 'beats'} deleted`)
    root.current?.focus({ preventScroll: true })
    if (n > 1) toast(`${n} beats deleted`, 'info', { label: 'Undo', run: () => useApp.getState().undoDoc() })
  }
  const insertCopies = (source: { beats: Beat[]; flowLines: FlowLine[] }, dx = 28, dy = 28) => {
    const c = cloneBeats(source.beats, source.flowLines, dx, dy)
    update(d => ({ ...d, beats: [...d.beats, ...c.beats], flowLines: [...d.flowLines, ...c.flowLines] }))
    pick(c.beats.map(b => b.id))
    return c
  }
  const duplicate = () => { if (selected.length) insertCopies({ beats: selected, flowLines }) }
  const arrange = () => {
    update(d => ({ ...d, beats: arrangeGrid(d.beats, picked.size > 1 ? picked : []) }))
    requestAnimationFrame(() => { if (picked.size < 2) fit() })
  }
  const toScript = (kind: 'scene' | 'act') => {
    const ids = [...picked]
    let result: ReturnType<typeof sendBeatsToScript> | null = null
    update(d => { result = sendBeatsToScript(d, ids, kind, layoutNow(d)); return withNumbers(result.doc) })
    const r = result as ReturnType<typeof sendBeatsToScript> | null
    if (!r) return
    const made = r.elementIds.length - r.updated, noun = kind === 'act' ? 'act break' : 'scene'
    toast([made && `${made} ${noun}${made > 1 ? 's' : ''} added to the script`, r.updated && `${r.updated} linked scene${r.updated > 1 ? 's' : ''} updated`].filter(Boolean).join(', '), 'success',
      { label: 'Show', run: () => jumpToElement(r.elementIds[0]) })
  }
  const toOutline = (laneId?: string) => {
    const n = picked.size
    update(d => sendBeatsToOutline(d, picked, laneId).doc)
    toast(`${n} ${n === 1 ? 'beat' : 'beats'} added to the outline`, 'success', { label: 'Show', run: () => useApp.getState().set({ view: 'outline' }) })
  }
  const setImage = async (files: File[], at?: Point, onto?: string) => {
    let offset = 0
    for (const f of files) {
      try {
        const { url, ratio } = await readImage(f)
        const target = onto ? now.current.beats.find(b => b.id === onto) : undefined
        if (target) patch(target.id, { image: url, h: Math.round(target.image ? target.h : target.h + Math.min(ratio * target.w, 200)) }, 'image')
        else add(at && { x: at.x + offset, y: at.y + offset }, { image: url, h: Math.round(Math.min(ratio * BEAT_W, 280) + 58) }, false)
        offset += 28; onto = undefined
      } catch { toast(`${f.name || 'That image'} could not be read. Try a PNG or JPEG.`, 'error') }
    }
  }

  // --------------------------------------------------------------- pointer

  const begin = (e: RPointerEvent, move: (ev: PointerEvent) => void, end: (ev: PointerEvent, cancelled: boolean) => void) => {
    const r = root.current!
    const id = e.pointerId
    r.setPointerCapture(id)
    let queued: PointerEvent | null = null, raf = 0
    const run = () => { raf = 0; if (queued) { const q = queued; queued = null; move(q) } }
    const onMove = (ev: PointerEvent) => { if (ev.pointerId !== id) return; queued = ev; raf ||= requestAnimationFrame(run) }
    const finish = (ev: PointerEvent | null, cancelled: boolean) => {
      r.removeEventListener('pointermove', onMove); r.removeEventListener('pointerup', onUp); r.removeEventListener('pointercancel', onCancel)
      removeEventListener('keydown', onEsc, true)
      cancelAnimationFrame(raf)
      if (!cancelled) run()
      if (r.hasPointerCapture(id)) r.releasePointerCapture(id)
      end(ev as PointerEvent, cancelled)
      setG(null)
    }
    const onUp = (ev: PointerEvent) => { if (ev.pointerId === id) { queued = ev; finish(ev, false) } }
    const onCancel = (ev: PointerEvent) => { if (ev.pointerId === id) finish(ev, true) }
    const onEsc = (ev: globalThis.KeyboardEvent) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(null, true) } }
    r.addEventListener('pointermove', onMove); r.addEventListener('pointerup', onUp); r.addEventListener('pointercancel', onCancel)
    addEventListener('keydown', onEsc, true)
  }

  const onPointerDown = (e: RPointerEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement
    if (t.closest('[data-ui]')) return
    if (isTyping(t)) return
    const x0 = e.clientX, y0 = e.clientY
    if (e.button === 1 || (e.button === 0 && space)) {
      e.preventDefault()
      const from = now.current.view
      setG({ kind: 'pan' })
      begin(e, ev => setView({ ...from, x: from.x + ev.clientX - x0, y: from.y + ev.clientY - y0 }), () => {})
      return
    }
    if (e.button !== 0) return
    const cardEl = t.closest<HTMLElement>('[data-beat]')
    const id = cardEl?.dataset.beat
    if (editing && editing.id !== id) setEditing(null)
    const lineEl = t.closest<HTMLElement>('[data-line]')
    if (lineEl) { setLine(lineEl.dataset.line!); setPicked(NONE); return }

    if (id && t.dataset.port) {
      e.preventDefault()
      const hit = (ev: PointerEvent) => {
        const over = document.elementsFromPoint(ev.clientX, ev.clientY).map(n => (n as HTMLElement).closest<HTMLElement>('[data-beat]')?.dataset.beat).find(b => b && b !== id)
        return over ?? null
      }
      begin(e, ev => setG({ kind: 'connect', from: id, to: toBoard(ev.clientX, ev.clientY), over: hit(ev) }), (ev, cancelled) => {
        if (cancelled) return
        const over = hit(ev)
        if (over) {
          let made: string | undefined
          update(d => { const n = addFlowLine(d, id, over); made = n.flowLines[n.flowLines.length - 1]?.id; return n })
          setPicked(NONE); setLine(made ?? null)
          announce('Beats connected')
        } else if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 60 && root.current!.contains(document.elementFromPoint(ev.clientX, ev.clientY))) {
          // Dropped on empty desk: the next beat in the chain starts there.
          const b = newBeat({ color: byId.get(id)?.color }), p = toBoard(ev.clientX, ev.clientY)
          update(d => addFlowLine({ ...d, beats: [...d.beats, { ...b, x: p.x - b.w / 2, y: p.y - 20 }] }, id, b.id))
          pick([b.id]); setEditing({ id: b.id, field: 'title' })
        }
      })
      return
    }
    if (id && t.dataset.corner !== undefined) {
      e.preventDefault()
      const b = byId.get(id)!
      const at = (ev: PointerEvent) => {
        const z = now.current.view.z
        let w = Math.max(BEAT_MIN_W, b.w + (ev.clientX - x0) / z), h = Math.max(BEAT_MIN_H, b.h + (ev.clientY - y0) / z)
        if (snap && !ev.altKey) {
          for (const o of beats) if (o.id !== id) { if (Math.abs(b.x + w - o.x - o.w) < 6 / z) w = o.x + o.w - b.x; if (Math.abs(b.y + h - o.y - o.h) < 6 / z) h = o.y + o.h - b.y }
        }
        return { w: Math.max(BEAT_MIN_W, Math.round(w)), h: Math.max(BEAT_MIN_H, Math.round(h)) }
      }
      if (!picked.has(id)) pick([id])
      begin(e, ev => setG({ kind: 'resize', id, ...at(ev) }), (ev, cancelled) => { if (!cancelled && (ev.clientX !== x0 || ev.clientY !== y0)) patch(id, at(ev), 'size') })
      return
    }

    const additive = e.shiftKey || modKey(e)
    if (id) {
      let ids = picked
      if (additive) { const n = new Set(picked); if (n.has(id)) n.delete(id); else n.add(id); ids = n }
      else if (!picked.has(id)) ids = new Set([id])
      if (ids !== picked) { setPicked(ids) }
      setLine(null)
      if (!ids.has(id)) return
      const moving = new Set(ids), start = beats.filter(b => moving.has(b.id)), others = beats.filter(b => !moving.has(b.id))
      const box = boundsOf(start)!
      let last = { dx: 0, dy: 0 }, moved = false
      const outside = (ev: PointerEvent) => { const r = root.current!.getBoundingClientRect(); return ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom }
      begin(e, ev => {
        if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return
        moved = true
        const z = now.current.view.z
        let dx = (ev.clientX - x0) / z, dy = (ev.clientY - y0) / z
        if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0 }
        const s = snap && !ev.altKey ? snapRect({ ...box, x: box.x + dx, y: box.y + dy }, others, 7 / z) : { dx: 0, dy: 0, guides: [] }
        last = { dx: dx + s.dx, dy: dy + s.dy }
        const away = outside(ev)
        const landing = away && beatDrag.over(ev.clientX, ev.clientY, [...moving])
        if (!away) beatDrag.leave()
        setG({ kind: 'move', ids: moving, ...(away ? { dx: 0, dy: 0 } : last), guides: away ? [] : s.guides, away: away ? { x: ev.clientX, y: ev.clientY } : null, landing })
      }, (ev, cancelled) => {
        if (cancelled) { beatDrag.leave(); return }
        if (!moved) { if (!additive && picked.size > 1) pick([id]); return }
        if (outside(ev)) { beatDrag.drop(ev.clientX, ev.clientY, [...moving]); beatDrag.leave(); return }
        update(d => ({ ...d, beats: d.beats.map(b => (moving.has(b.id) ? { ...b, x: Math.round(b.x + last.dx), y: Math.round(b.y + last.dy) } : b)) }))
      })
      return
    }

    // Empty desk: marquee.
    const base = additive ? [...picked] : []
    if (!additive) pick([])
    setLine(null)
    const p0 = toBoard(x0, y0)
    begin(e, ev => {
      const rect = rectFrom(p0, toBoard(ev.clientX, ev.clientY))
      setG({ kind: 'marquee', rect, base })
      const hits = marqueeHits(rect, now.current.beats)
      setPicked(new Set([...base, ...hits]))
    }, () => {})
  }

  const onDoubleClick = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('[data-ui]')) return
    // Pointer capture retargets clicks to the desk, so look at what is really there.
    const t = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement
    if (t.closest('[data-ui]') || isTyping(t) || t.closest('[data-line]')) return
    const id = t.closest<HTMLElement>('[data-beat]')?.dataset.beat
    if (id) { pick([id]); setEditing({ id, field: t.closest('.bb-text') ? 'text' : 'title' }) } else add(toBoard(e.clientX, e.clientY))
  }

  // -------------------------------------------------------------- keyboard

  const onKeyDown = (e: KeyboardEvent) => {
    if (isTyping(e.target) || (e.target as HTMLElement).closest('[data-ui]')) return
    const k = e.key
    const done = () => { e.preventDefault(); e.stopPropagation() }
    if (e.code === 'Space') { done(); if (!space) setSpace(true); return }
    if (modKey(e) && !e.altKey) {
      if (k === 'a' && !e.shiftKey) { done(); pick(beats.map(b => b.id)); announce(`${beats.length} beats selected`) }
      else if (k === 'd' && !e.shiftKey) { done(); duplicate() }
      return
    }
    if (e.altKey && !k.startsWith('Arrow')) return
    if (k === 'Delete' || k === 'Backspace') { done(); remove(); return }
    if (k === 'Escape') { done(); pick([]); return }
    if (k === 'Enter' && picked.size) { done(); setEditing({ id: [...picked][0], field: 'title' }); return }
    if (k === 'n' && !e.shiftKey) { done(); add(); return }
    if (k === '+' || k === '=' || k === '-') { done(); setView(v => zoomAt(v, { x: size.w / 2, y: size.h / 2 }, k === '-' ? 1 / 1.2 : 1.2)); return }
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k]
    if (!arrow) return
    done()
    const step = e.shiftKey ? 40 : 8
    if (!picked.size) { setView(v => ({ ...v, x: v.x - arrow[0] * 60, y: v.y - arrow[1] * 60 })); return }
    const ids = picked
    if (e.altKey) update(d => ({ ...d, beats: d.beats.map(b => (ids.has(b.id) ? { ...b, w: Math.max(BEAT_MIN_W, b.w + arrow[0] * step), h: Math.max(BEAT_MIN_H, b.h + arrow[1] * step) } : b)) }), { key: 'beats:size' })
    else update(d => ({ ...d, beats: d.beats.map(b => (ids.has(b.id) ? { ...b, x: b.x + arrow[0] * step, y: b.y + arrow[1] * step } : b)) }), { key: 'beats:nudge' })
  }

  const onCopy = (e: ClipboardEvent, cut = false) => {
    if (isTyping(e.target) || !selected.length) return
    e.preventDefault(); e.stopPropagation()
    clipboard = { beats: selected, flowLines: flowLines.filter(l => picked.has(l.from) && picked.has(l.to)) }
    e.clipboardData.setData('text/plain', selected.map(b => [b.title, b.text].filter(Boolean).join('\n')).join('\n\n'))
    e.clipboardData.setData(CLIP, clipboard.beats.map(b => b.id).join())
    if (cut) remove()
    else announce(`${selected.length} copied`)
  }
  const onPaste = (e: ClipboardEvent) => {
    if (isTyping(e.target)) return
    const imgs = imageFiles(e.clipboardData)
    const text = e.clipboardData.getData('text/plain').trim()
    const mine = e.clipboardData.getData(CLIP)
    if (!mine && !imgs.length && !text) return
    e.preventDefault(); e.stopPropagation()
    if (mine && clipboard) {
      const box = boundsOf(clipboard.beats)!, r = root.current!.getBoundingClientRect(), v = now.current.view
      const visible = box.x * v.z + v.x < size.w - 40 && (box.x + box.w) * v.z + v.x > 40 && box.y * v.z + v.y < size.h - 40 && (box.y + box.h) * v.z + v.y > 40
      const c = toBoard(r.left + size.w / 2, r.top + size.h / 2)
      clipboard = insertCopies(clipboard, visible ? 28 : c.x - box.x - box.w / 2, visible ? 28 : c.y - box.y - box.h / 2)
    } else if (imgs.length) void setImage(imgs, undefined, picked.size === 1 ? [...picked][0] : undefined)
    else {
      // Each paragraph of pasted text becomes a beat: first line is the title.
      const c = toBoard(root.current!.getBoundingClientRect().left + size.w / 2, root.current!.getBoundingClientRect().top + size.h / 2)
      const parts = text.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean).slice(0, 200)
      const cols = Math.ceil(Math.sqrt(parts.length))
      const made = parts.map((p, i) => {
        const [first, ...rest] = p.split('\n')
        const short = first.length <= 80
        return newBeat({ title: short ? first : '', text: short ? rest.join('\n') : p, x: Math.round(c.x + (i % cols - cols / 2) * (BEAT_W + 28)), y: Math.round(c.y - BEAT_H / 2 + Math.floor(i / cols) * (BEAT_H + 28)) })
      })
      update(d => ({ ...d, beats: [...d.beats, ...made] }))
      pick(made.map(b => b.id))
    }
  }
  const onDrop = (e: DragEvent) => {
    const imgs = imageFiles(e.dataTransfer)
    if (!imgs.length) return
    e.preventDefault(); e.stopPropagation()
    void setImage(imgs, toBoard(e.clientX, e.clientY), (e.target as HTMLElement).closest<HTMLElement>('[data-beat]')?.dataset.beat)
  }
  const onFocus = (e: React.FocusEvent) => {
    const id = (e.target as HTMLElement).dataset?.beat
    if (!id || !keyboardFocus.current) return
    pick([id])
    const b = byId.get(id)!
    setView(v => {
      const l = b.x * v.z + v.x, t = b.y * v.z + v.y, r = l + b.w * v.z, bt = t + b.h * v.z
      return { ...v, x: v.x + (l < 24 ? 24 - l : r > size.w - 24 ? size.w - 24 - r : 0), y: v.y + (t < 64 ? 64 - t : bt > size.h - 80 ? size.h - 80 - bt : 0) }
    })
  }

  // ---------------------------------------------------------------- render

  const place = (b: Beat): Rect => ({
    x: b.x + (g?.kind === 'move' && g.ids.has(b.id) ? g.dx : 0), y: b.y + (g?.kind === 'move' && g.ids.has(b.id) ? g.dy : 0),
    w: g?.kind === 'resize' && g.id === b.id ? g.w : b.w, h: g?.kind === 'resize' && g.id === b.id ? g.h : b.h,
  })
  const rects = useRef(new Map<string, Rect>())
  const rectOf = (b: Beat) => {
    // Same numbers, same object: keeps untouched lines out of the render.
    const n = place(b), o = rects.current.get(b.id)
    if (o && o.x === n.x && o.y === n.y && o.w === n.w && o.h === n.h) return o
    rects.current.set(b.id, n)
    return n
  }
  // Lines steer round the cards that are staying put.
  const movingIds = g?.kind === 'move' ? g.ids : null
  const still = useMemo(() => (movingIds ? beats.filter(b => !movingIds.has(b.id)) : beats), [beats, movingIds])
  const pickLine = useCallback((id: string) => { setLine(id); setPicked(NONE) }, [])
  const zoomBy = (f: number) => setView(v => zoomAt(v, { x: size.w / 2, y: size.h / 2 }, f))
  const one = selected.length === 1 ? selected[0] : null
  const dots = view.z < 0.35 ? 96 * view.z : 24 * view.z
  const connectFrom = g?.kind === 'connect' ? byId.get(g.from) : null
  const labels = flowLines.filter(l => l.label && byId.has(l.from) && byId.has(l.to))

  return (
    <section className="pl bb" aria-label="Beat board">
      <div ref={root} className="bb-desk" tabIndex={0} role="application" aria-roledescription="canvas" aria-label={`Beat board, ${beats.length} beats. Tab moves between beats, arrows nudge, Enter edits, N adds a beat.`}
        data-mode={g?.kind === 'pan' ? 'panning' : space ? 'space' : g?.kind === 'move' ? 'moving' : g?.kind ?? undefined} data-far={view.z < 0.4 || undefined}
        style={{ backgroundSize: `${dots}px ${dots}px`, backgroundPosition: `${view.x}px ${view.y}px` }}
        onPointerDown={onPointerDown} onDoubleClick={onDoubleClick} onKeyDown={onKeyDown} onFocus={onFocus}
        onCopy={onCopy} onCut={e => onCopy(e, true)} onPaste={onPaste} onDrop={onDrop}
        onDragOver={e => { if ([...e.dataTransfer.items].some(i => i.type.startsWith('image/'))) { e.preventDefault(); e.stopPropagation() } }}>
        <div className="bb-world" data-glide={glide || undefined} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})`, '--z': view.z } as React.CSSProperties}>
          <svg className="bb-lines" width="1" height="1">
            {flowLines.map((l, i) => {
              const a = byId.get(l.from), b = byId.get(l.to)
              return a && b && <Line key={l.id} line={l} a={rectOf(a)} b={rectOf(b)} cards={still} lane={laneOf(i)} selected={l.id === line} onPick={pickLine}
                name={`Connection from ${a.title || 'untitled'} to ${b.title || 'untitled'}${l.label ? `: ${l.label}` : ''}`} />
            })}
            {g?.kind === 'connect' && connectFrom && <path className="bb-stroke bb-draft" d={(() => {
              const over = g.over ? byId.get(g.over) : null
              const c = connector(connectFrom, over ?? { x: g.to.x, y: g.to.y, w: 0, h: 0 })
              return `M${c.p1.x} ${c.p1.y}C${c.c1.x} ${c.c1.y} ${c.c2.x} ${c.c2.y} ${c.p2.x} ${c.p2.y}`
            })()} />}
          </svg>
          {labels.map(l => {
            const { mid } = routeLine(rectOf(byId.get(l.from)!), rectOf(byId.get(l.to)!), still.filter(c => c.id !== l.from && c.id !== l.to), laneOf(flowLines.indexOf(l)))
            return <div key={l.id} className="bb-label" data-line={l.id} style={{ ...(l.color ? tint(l.color) : {}), transform: `translate(${mid.x}px, ${mid.y}px) translate(-50%, -50%)` }}>{l.label}</div>
          })}
          {beats.map(b => {
            const moving = g?.kind === 'move' && g.ids.has(b.id), sized = g?.kind === 'resize' && g.id === b.id
            return <Card key={b.id} beat={b} dx={moving ? g.dx : 0} dy={moving ? g.dy : 0} w={sized ? g.w : b.w} h={sized ? g.h : b.h}
              selected={picked.has(b.id)} editing={editing?.id === b.id ? editing.field : null} lifted={moving} target={g?.kind === 'connect' && g.over === b.id}
              scene={(b.sceneId && sceneNo.get(b.sceneId)) || null} onPatch={patch} onDone={doneEditing} />
          })}
          {g?.kind === 'move' && g.guides.map((q, i) => <i key={i} className="bb-guide" data-axis={q.axis}
            style={q.axis === 'x' ? { left: q.at, top: q.from - 14, height: q.to - q.from + 28 } : { top: q.at, left: q.from - 14, width: q.to - q.from + 28 }} />)}
          {g?.kind === 'marquee' && <i className="bb-marquee" style={{ left: g.rect.x, top: g.rect.y, width: g.rect.w, height: g.rect.h }} />}
        </div>
        {!beats.length && <Empty title="A clear desk">Double-click anywhere to write your first beat. Paste an outline and each paragraph becomes a card. Drop in images for reference.</Empty>}

        <div className="pl-float bb-top" data-ui>
          <Btn icon="plus" label="Add beat" title="Add beat (N)" onClick={() => add()}>Add beat</Btn>
          <span className="pl-sep" />
          <Btn icon={<GridGlyph />} label={picked.size > 1 ? 'Arrange selection in a grid' : 'Arrange in a grid'} disabled={beats.length < 2} onClick={arrange} />
          <Btn icon={<SnapGlyph />} label="Snap to other beats" title="Snap to other beats (hold Alt to ignore)" on={snap} onClick={() => setSnap(snapOn = !snap)} />
          <PrintPlan name="beat board" title={doc.title} align="start" disabled={!beats.length} make={fit => renderBoardHtml({ title: doc.title, beats, flowLines, sceneNumbers: sceneNo }, fit, doc.page)} />
        </div>

        <div className="bb-side" data-ui>
          {map && beats.length > 0 && <Minimap beats={beats} view={view} size={size} onMove={setView} />}
          <div className="pl-float">
            <Btn icon="minus" label="Zoom out" onClick={() => zoomBy(1 / 1.25)} />
            <button type="button" className="pl-btn bb-zoom" aria-label={`Zoom ${Math.round(view.z * 100)} percent. Reset to 100`} title="Actual size" onClick={() => zoomBy(1 / view.z)}>{Math.round(view.z * 100)}%</button>
            <Btn icon="plus" label="Zoom in" onClick={() => zoomBy(1.25)} />
            <span className="pl-sep" />
            <Btn icon={<FitGlyph />} label={picked.size ? 'Fit selection' : 'Fit everything'} onClick={() => fit(true, selected)} />
            <Btn icon={<MapGlyph />} label="Overview map" on={map} onClick={() => setMap(mapOn = !map)} />
          </div>
        </div>

        {selected.length > 0 && !g && <div className="pl-float bb-bar" data-ui role="toolbar" aria-label="Selected beats">
          {selected.length > 1 && <b>{selected.length} beats</b>}
          <ColorButton value={selected[0].color} onPick={color => patchPicked({ color }, 'color')} label="Card color" />
          {one && <Btn icon="edit" label="Edit" title="Edit (Enter)" onClick={() => setEditing({ id: one.id, field: 'title' })} />}
          {one && (one.image
            ? <Popover label="Image" button={<ImageGlyph />}>{close => <><MenuItem icon="swap" onPick={() => { close(); file.current!.click() }}>Replace image</MenuItem><MenuItem icon="trash" danger onPick={() => { close(); patch(one.id, { image: undefined }, 'image') }}>Remove image</MenuItem></>}</Popover>
            : <Btn icon={<ImageGlyph />} label="Add image" onClick={() => file.current!.click()} />)}
          <span className="pl-sep" />
          <label className="pl-inline">Page<NumberField label="Planned page" value={selected.every(b => b.page === selected[0].page) ? selected[0].page : undefined} onCommit={page => patchPicked({ page: page && Math.round(page) }, 'page')} /></label>
          {one && <label className="pl-inline bb-link"><LinkGlyph /><select aria-label="Linked scene" value={one.sceneId && sceneNo.has(one.sceneId) ? one.sceneId : ''} onChange={e => patch(one.id, { sceneId: e.target.value || undefined }, 'link')}>
            <option value="">No scene</option>{scenes.map(s => <option key={s.id} value={s.id}>{s.number}. {s.heading}</option>)}
          </select></label>}
          {one?.sceneId && sceneNo.has(one.sceneId) && <Btn icon="external" label="Open linked scene" onClick={() => jumpToElement(one.sceneId!)} />}
          <span className="pl-sep" />
          <Popover label="Send to" align="end" className="pl-strong" button={<>Send to<Icon name="chevronDown" size={12} /></>}>{close => <>
            <h3>Script</h3>
            <MenuItem icon="scenes" onPick={() => { close(); toScript('scene') }}>{one?.sceneId && sceneNo.has(one.sceneId) ? `Update scene ${sceneNo.get(one.sceneId)}` : selected.length > 1 ? 'New scenes' : 'New scene'}</MenuItem>
            <MenuItem icon="bookmark" onPick={() => { close(); toScript('act') }}>{selected.length > 1 ? 'Act breaks' : 'Act break'}</MenuItem>
            <h3>Outline</h3>
            {doc.lanes.map(l => <button key={l.id} type="button" className="pl-item" onClick={() => { close(); toOutline(l.id) }}><i className="pl-dot" style={tint(l.color)} /><span>{l.name}</span></button>)}
            {!doc.lanes.length && <MenuItem icon="plus" onPick={() => { close(); toOutline() }}>New lane</MenuItem>}
          </>}</Popover>
          <Btn icon="copy" label="Duplicate" title={`Duplicate (${MOD}D)`} onClick={duplicate} />
          <Btn icon="trash" label="Delete" title={`Delete (${isMac ? '⌫' : 'Del'})`} danger onClick={remove} />
        </div>}
        {activeLine && !g && <div className="pl-float bb-bar" data-ui role="toolbar" aria-label="Selected connection">
          <input className="pl-text" aria-label="Connection label" placeholder="Label this connection" value={activeLine.label ?? ''} onKeyDown={e => { if (!modKey(e)) e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') root.current?.focus({ preventScroll: true }) }}
            onChange={e => { const label = e.target.value || undefined; update(d => ({ ...d, flowLines: d.flowLines.map(l => (l.id === activeLine.id ? { ...l, label } : l)) }), { key: `line:${activeLine.id}` }) }} />
          <ColorButton value={activeLine.color} label="Line color" onPick={color => update(d => ({ ...d, flowLines: d.flowLines.map(l => (l.id === activeLine.id ? { ...l, color } : l)) }), { key: `line-color:${activeLine.id}` })} />
          <Btn icon={<FlipGlyph />} label="Reverse direction" onClick={() => update(d => ({ ...d, flowLines: d.flowLines.map(l => (l.id === activeLine.id ? { ...l, from: l.to, to: l.from } : l)) }))} />
          <Btn icon="trash" label="Delete connection" danger onClick={remove} />
        </div>}
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden data-ui
          onChange={e => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length && one) void setImage(f, undefined, one.id) }} />
      </div>
      {g?.kind === 'move' && g.away && <Portal><div className="bb-ghost" data-landing={g.landing || undefined} style={{ ...tint(byId.get([...g.ids][0])?.color), left: g.away.x, top: g.away.y }}>
        {g.ids.size > 1 ? `${g.ids.size} beats` : byId.get([...g.ids][0])?.title || 'Untitled beat'}
      </div></Portal>}
      {live}
    </section>
  )
}

const MAP_W = 176, MAP_H = 112
function Minimap({ beats, view, size, onMove }: { beats: Beat[]; view: Viewport; size: { w: number; h: number }; onMove: (fn: (v: Viewport) => Viewport) => void }) {
  const seen: Rect = { x: -view.x / view.z, y: -view.y / view.z, w: size.w / view.z, h: size.h / view.z }
  const content = useMemo(() => boundsOf(beats)!, [beats])
  const all = boundsOf([content, seen])!
  const k = Math.min((MAP_W - 12) / all.w, (MAP_H - 12) / all.h)
  const ox = (MAP_W - all.w * k) / 2 - all.x * k, oy = (MAP_H - all.h * k) / 2 - all.y * k
  // Freeze the scale for the length of a drag, or the map would slide under the pointer.
  const hold = useRef<{ k: number; ox: number; oy: number } | null>(null)
  const go = (e: RPointerEvent<SVGSVGElement>) => {
    const h = hold.current!
    const r = e.currentTarget.getBoundingClientRect()
    const x = (e.clientX - r.left - h.ox) / h.k, y = (e.clientY - r.top - h.oy) / h.k
    onMove(v => ({ ...v, x: size.w / 2 - x * v.z, y: size.h / 2 - y * v.z }))
  }
  const shapes = useMemo(() => beats.map(b => <rect key={b.id} x={b.x} y={b.y} width={b.w} height={b.h} style={tint(b.color)} />), [beats])
  return (
    <svg className="bb-map" width={MAP_W} height={MAP_H} role="img" aria-label="Overview of the board"
      onPointerDown={e => { hold.current = { k, ox, oy }; e.currentTarget.setPointerCapture(e.pointerId); go(e) }}
      onPointerMove={e => { if (hold.current) go(e) }} onPointerUp={() => { hold.current = null }} onPointerCancel={() => { hold.current = null }}>
      <g transform={`translate(${ox} ${oy}) scale(${k})`}>{shapes}<rect className="bb-seen" {...{ x: seen.x, y: seen.y, width: seen.w, height: seen.h }} vectorEffect="non-scaling-stroke" /></g>
    </svg>
  )
}

export default BeatBoard
