/** Index cards: the script as a deck you can shuffle. */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as RPointerEvent, useLayoutEffect } from 'react'
import { liveTextOf, type ScriptElement } from '@core/model'
import { sceneList, type SceneInfo } from '@core/numbering'
import { eighthsLabel, fitNames, insertSceneAfter, isActEnd, moveScenes, removeScenes } from '@core/planning'
import { renderCardsHtml } from '@core/print'
import { setScene, setScenes, toggleOmit, withNumbers } from '../state/actions'
import { useApp } from '../state/store'
import { Btn, ColorButton, Empty, Field, Icon, isTyping, jumpToElement, MenuItem, modKey, MOD, Popover, Portal, Segmented, STOCK, tint, useAnnouncer, usePlanLayout, useSize } from './shared'

type Face = 'summary' | 'script'
type EditField = 'heading' | 'title' | 'summary'
interface Group { id: string; title: string; scenes: SceneInfo[] }
interface DragState { ids: string[]; x: number; y: number; over: string | null; side: 'before' | 'after' }

const settings = { size: 262, face: 'summary' as Face, acts: true }
const scrolls = new Map<string, number>()
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
const named = (s: string) => s.toLowerCase().replace(/(^|[\s.'-])\p{L}/gu, c => c.toUpperCase())
const numberOf = (s: SceneInfo) => s.number || String(s.index + 1)

let pen: CanvasRenderingContext2D | null = null
const widths = new Map<string, number>()
/** Width of a cast chip: the name plus its padding. */
function chipWidth(name: string): number {
  let w = widths.get(name)
  if (w === undefined) {
    pen ??= document.createElement('canvas').getContext('2d')!
    pen.font = `500 12px ${getComputedStyle(document.body).fontFamily}`
    widths.set(name, w = Math.ceil(pen.measureText(name).width) + 13)
  }
  return w
}

const Card = memo(function Card({ s, room, body, selected, dragged, drop, editing, tab, onDone, onAdd }: {
  s: SceneInfo; room: number; body: ScriptElement[] | null; selected: boolean; dragged: boolean; drop: 'before' | 'after' | null; editing: EditField | null; tab: boolean
  onDone: () => void; onAdd: (id: string) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  // Before the next key arrives, so nothing typed straight after opening a field is lost.
  useLayoutEffect(() => {
    if (!editing) return
    const f = box.current!.querySelector<HTMLTextAreaElement>(`textarea[data-f="${editing}"]`)
    f?.focus(); f?.setSelectionRange(f.value.length, f.value.length)
  }, [editing])
  const setHeading = (text: string) => useApp.getState().update(d => ({ ...d, elements: d.elements.map(e => (e.id === s.id ? { ...e, runs: text.trim() ? [{ text: text.trim().toUpperCase() }] : [] } : e)) }), { key: `card-heading:${s.id}` })
  const length = `${eighthsLabel(s.eighths)} pg`, page = s.page && `p. ${s.page}`
  const cast = s.characters.map(named)
  // The length and page are set in the script font: 7.2px a character.
  const fits = fitNames(cast.map(chipWidth), room - 26 - length.length * 7.3 - (page ? page.length * 7.3 + 12 : 0) - 14, 4, 30)
  const hidden = cast.slice(fits)
  return (
    <div ref={box} className="ic-cell" role="listitem" data-scene={s.id} data-selected={selected || undefined} data-dragged={dragged || undefined} data-drop={drop ?? undefined} style={tint(s.color)}>
      <div className="ic-card" tabIndex={tab ? 0 : -1} aria-current={selected || undefined} aria-roledescription="scene card"
        aria-label={`Scene ${numberOf(s)}, ${s.heading || 'no heading'}${s.title ? `, ${s.title}` : ''}, ${eighthsLabel(s.eighths)} pages${s.page ? ` from page ${s.page}` : ''}${s.summary ? `. ${s.summary}` : ''}${s.characters.length ? `. With ${s.characters.map(named).join(', ')}` : ''}`}>
        <div className="ic-top"><b>{numberOf(s)}</b>
          {editing === 'heading' ? <Field single data-f="heading" aria-label="Scene heading" placeholder="INT. PLACE - DAY" value={s.heading} onCommit={setHeading} onDone={onDone} />
            : <span>{s.heading || 'Untitled scene'}</span>}</div>
        {editing === 'title' ? <Field single className="ic-title" data-f="title" aria-label="Card title" placeholder="Card title" value={s.title} onCommit={title => setScene(s.id, { title: title || undefined }, `card-title:${s.id}`)} onDone={onDone} />
          : s.title && <div className="ic-title" data-edit="title">{s.title}</div>}
        {editing === 'summary' ? <Field className="ic-summary" data-f="summary" delay={500} aria-label="Summary" placeholder="What changes in this scene?" value={s.summary} onCommit={summary => setScene(s.id, { summary: summary || undefined }, `card-summary:${s.id}`)} onDone={onDone} />
          : body ? <div className="ic-summary ic-script">{body.map(e => <p key={e.id} data-t={e.type}>{liveTextOf(e)}</p>)}{!body.length && <p>This scene has no text yet.</p>}</div>
            : <div className="ic-summary ic-static" data-edit="summary" data-blank={!s.summary || undefined}>{s.summary || 'Add a summary'}</div>}
        <div className="ic-foot">
          <div className="ic-cast">{cast.slice(0, fits).map(c => <span key={c}>{c}</span>)}{hidden.length > 0 && <span data-more title={hidden.join(', ')}><i aria-hidden="true">{fits ? '+' : ''}{hidden.length}{fits ? '' : ' cast'}</i><em className="pl-sr">and {hidden.join(', ')}</em></span>}</div>
          <span>{length}</span>{page && <span>{page}</span>}
        </div>
      </div>
      <button type="button" className="ic-add" tabIndex={-1} aria-label={`Add a scene after ${numberOf(s)}`} title="Add a scene here" onClick={() => onAdd(s.id)}><Icon name="plus" size={14} /></button>
    </div>
  )
})

export function IndexCards() {
  const doc = useApp(s => s.doc)
  return doc ? <Cards key={doc.id} /> : null
}

function Cards() {
  const doc = useApp(s => s.doc)!
  const update = useApp(s => s.update)
  const toast = useApp(s => s.toast)
  const layout = usePlanLayout(doc)
  const [size, setSize] = useState(settings.size)
  const [face, setFace] = useState(settings.face)
  const [byAct, setByAct] = useState(settings.acts)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [anchor, setAnchor] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ id: string; field: EditField } | null>(null)
  const [drag, setDrag] = useState<DragState | null>(null)
  const [live, announce] = useAnnouncer()
  const [scroller, { w: space }] = useSize<HTMLDivElement>()
  const columns = Math.max(1, Math.floor((space + 16) / (size + 16))), room = Math.floor((space - 16 * (columns - 1)) / columns)

  const scenes = useMemo(() => sceneList(doc, layout ?? undefined), [doc.elements, layout])
  const bodies = useMemo(() => (face === 'script' ? new Map(scenes.map(s => [s.id, doc.elements.slice(s.firstElementIndex + 1, Math.min(s.lastElementIndex, s.firstElementIndex + 24) + 1).filter(e => e.type !== 'outline' && liveTextOf(e).trim())])) : null), [face, scenes, doc.elements])
  const words = query.trim().toLowerCase()
  const visible = useMemo(() => (words ? scenes.filter(s => words.split(/\s+/).every(w => `${numberOf(s)} ${s.heading} ${s.title} ${s.summary} ${s.characters.join(' ')} ${STOCK.find(c => c.hex === s.color)?.name ?? ''}`.toLowerCase().includes(w))) : scenes), [scenes, words])
  const { groups, hasActs } = useMemo(() => {
    const shown = new Set(visible.map(s => s.id)), at = new Map(scenes.map(s => [s.id, s]))
    const all: Group[] = [{ id: '', title: '', scenes: [] }]
    for (const e of doc.elements) {
      if (e.type === 'act') { const title = liveTextOf(e).trim(); if (title && !isActEnd(title)) all.push({ id: e.id, title, scenes: [] }) }
      else if (e.type === 'scene' && shown.has(e.id)) all[all.length - 1].scenes.push(at.get(e.id)!)
    }
    return { groups: all.filter(g => g.scenes.length || (g.id && !words)), hasActs: all.length > 1 }
  }, [doc.elements, scenes, visible, words])
  const grouped = byAct && hasActs
  const total = visible.reduce((n, s) => n + s.eighths, 0)
  const first = visible.find(s => picked.has(s.id))?.id ?? visible[0]?.id
  const chosen = useMemo(() => scenes.filter(s => picked.has(s.id)), [scenes, picked])
  const now = useRef({ visible, picked }); now.current = { visible, picked }

  useEffect(() => {
    const el = scroller.current!, id = doc.id
    el.scrollTop = scrolls.get(id) ?? 0
    const keep = () => scrolls.set(id, el.scrollTop)
    el.addEventListener('scroll', keep, { passive: true })
    return () => el.removeEventListener('scroll', keep)
  }, [doc.id])

  const focusCard = (id: string) => setTimeout(() => {
    const n = scroller.current?.querySelector<HTMLElement>(`[data-scene="${CSS.escape(id)}"] .ic-card`)
    n?.focus({ preventScroll: true }); n?.scrollIntoView({ block: 'nearest' })
  })
  const pick = (id: string) => { setPicked(new Set([id])); setAnchor(id) }
  const done = useCallback(() => setEditing(e => { if (e) focusCard(e.id); return null }), [])
  const addAfter = useCallback((id: string | null) => {
    let made = ''
    update(d => {
      const color = id ? d.elements.find(e => e.id === id)?.scene?.color : undefined
      const r = insertSceneAfter(d.elements, id, color)
      made = r.id
      return withNumbers({ ...d, elements: r.elements })
    })
    setQuery('')
    pick(made); setEditing({ id: made, field: 'heading' })
    setTimeout(() => scroller.current?.querySelector(`[data-scene="${made}"]`)?.scrollIntoView({ block: 'nearest' }))
  }, [update])
  const move = (ids: string[], target: string, side: 'before' | 'after', key?: string) => {
    let moved = false
    update(d => { const elements = moveScenes(d.elements, ids, target, side); moved = elements !== d.elements; return moved ? withNumbers({ ...d, elements }) : d }, { key })
    return moved
  }
  const remove = () => {
    const ids = [...picked]
    if (!ids.length) return
    update(d => { const elements = removeScenes(d.elements, ids); return elements === d.elements ? d : withNumbers({ ...d, elements }) })
    setPicked(new Set())
    toast(`${plural(ids.length, 'scene')} deleted`, 'info', { label: 'Undo', run: () => useApp.getState().undoDoc() })
    scroller.current?.focus({ preventScroll: true })
  }
  const print = async (perPage: number) => {
    const list = picked.size ? chosen : visible
    const html = renderCardsHtml(list.map(s => ({
      number: numberOf(s), title: s.heading || s.title || 'Untitled scene', color: s.color || undefined,
      text: [s.title, face === 'script' ? bodies!.get(s.id)!.map(liveTextOf).join('\n') : s.summary].filter(Boolean).join('\n\n'),
      footer: [s.characters.map(named).join(', '), `${eighthsLabel(s.eighths)} pages`, s.page && `p. ${s.page}`].filter(Boolean).join('  ·  '),
    })), perPage, { width: doc.page.width, height: doc.page.height })
    try { await window.goldenrod.print(html, { width: doc.page.width, height: doc.page.height, outline: false }) }
    catch (e) { toast(`The cards could not be printed. ${e instanceof Error ? e.message : ''}`.trim(), 'error') }
  }

  // --------------------------------------------------------------- pointer

  const onPointerDown = (e: RPointerEvent) => {
    const t = e.target as HTMLElement
    if (e.button !== 0 || isTyping(t) || t.closest('button')) return
    const id = t.closest<HTMLElement>('[data-scene]')?.dataset.scene
    if (editing && editing.id !== id) setEditing(null)
    if (!id) { if (t.closest('.ic-scroll')) setPicked(new Set()); return }
    const toggled = modKey(e), range = e.shiftKey && anchor
    let ids: Set<string>
    if (range) {
      const a = visible.findIndex(s => s.id === anchor), b = visible.findIndex(s => s.id === id)
      ids = new Set(a < 0 ? [id] : visible.slice(Math.min(a, b), Math.max(a, b) + 1).map(s => s.id))
    } else if (toggled) { ids = new Set(picked); if (ids.has(id)) ids.delete(id); else ids.add(id); setAnchor(id) }
    else { ids = picked.has(id) ? new Set(picked) : new Set([id]); setAnchor(id) }
    setPicked(ids)
    if (!ids.has(id)) return
    const el = scroller.current!, x0 = e.clientX, y0 = e.clientY, pid = e.pointerId, field = t.closest<HTMLElement>('[data-edit]')?.dataset.edit as EditField | undefined
    const moving = scenes.filter(s => ids.has(s.id)).map(s => s.id)
    let state: DragState | null = null, last = { x: x0, y: y0 }, raf = 0
    const place = () => {
      const hit = document.elementFromPoint(last.x, last.y)?.closest<HTMLElement>('[data-scene]')
      let over = state?.over ?? null, side = state?.side ?? 'after'
      if (hit && el.contains(hit)) {
        const r = hit.getBoundingClientRect()
        over = ids.has(hit.dataset.scene!) ? null : hit.dataset.scene!
        side = last.x < r.left + r.width / 2 ? 'before' : 'after'
      }
      state = { ids: moving, x: last.x, y: last.y, over, side }
      setDrag(state)
    }
    const tick = () => {
      const r = el.getBoundingClientRect()
      const v = last.y < r.top + 60 ? last.y - r.top - 60 : last.y > r.bottom - 60 ? last.y - r.bottom + 60 : 0
      if (v) { el.scrollTop += v / 4 }
      place()
      raf = requestAnimationFrame(tick)
    }
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return
      last = { x: ev.clientX, y: ev.clientY }
      if (!raf && Math.hypot(last.x - x0, last.y - y0) > 5) { el.setPointerCapture(pid); raf = requestAnimationFrame(tick) }
    }
    const finish = (commit: boolean, ev?: PointerEvent) => {
      cancelAnimationFrame(raf)
      if (raf && ev) { last = { x: ev.clientX, y: ev.clientY }; place() }
      removeEventListener('pointermove', onMove); removeEventListener('pointerup', onUp); removeEventListener('pointercancel', onCancel); removeEventListener('keydown', onEsc, true)
      if (el.hasPointerCapture(pid)) el.releasePointerCapture(pid)
      setDrag(null)
      if (!commit) return
      if (!raf) {
        if (!toggled && !range) { if (ids.size > 1) setPicked(new Set([id])); if (field) setEditing({ id, field }); else focusCard(id) }
        return
      }
      if (state?.over && move(moving, state.over, state.side)) announce(`${plural(moving.length, 'scene')} moved`)
      focusCard(id)
    }
    const onUp = (ev: PointerEvent) => { if (ev.pointerId === pid) finish(true, ev) }
    const onCancel = () => finish(false)
    const onEsc = (ev: globalThis.KeyboardEvent) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(false) } }
    addEventListener('pointermove', onMove); addEventListener('pointerup', onUp); addEventListener('pointercancel', onCancel); addEventListener('keydown', onEsc, true)
  }

  // -------------------------------------------------------------- keyboard

  const neighbour = (id: string, key: string): string | null => {
    const i = visible.findIndex(s => s.id === id)
    if (key === 'ArrowLeft') return visible[i - 1]?.id ?? null
    if (key === 'ArrowRight') return visible[i + 1]?.id ?? null
    // Up and down follow what is drawn, so they work across act groups.
    const cells = [...scroller.current!.querySelectorAll<HTMLElement>('[data-scene]')].map(n => ({ id: n.dataset.scene!, r: n.getBoundingClientRect() }))
    const me = cells.find(c => c.id === id)!.r, dir = key === 'ArrowDown' ? 1 : -1
    const rows = cells.filter(c => (c.r.top - me.top) * dir > 4)
    if (!rows.length) return null
    const y = dir > 0 ? Math.min(...rows.map(c => c.r.top)) : Math.max(...rows.map(c => c.r.top))
    return rows.filter(c => Math.abs(c.r.top - y) < 4).sort((a, b) => Math.abs(a.r.left - me.left) - Math.abs(b.r.left - me.left))[0].id
  }
  const onKeyDown = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement
    if (isTyping(t) || t.closest('button')) return
    const stop = () => { e.preventDefault(); e.stopPropagation() }
    if (modKey(e) && e.key === 'a') { stop(); setPicked(new Set(visible.map(s => s.id))); announce(`${plural(visible.length, 'scene')} selected`); return }
    const id = t.closest<HTMLElement>('[data-scene]')?.dataset.scene
    if (e.key === 'Escape') { stop(); setPicked(new Set()); return }
    if (!id) return
    if (e.key.startsWith('Arrow')) {
      stop()
      const n = neighbour(id, e.key)
      if (!n) return
      if (e.altKey) {
        const ids = picked.has(id) ? chosen.map(s => s.id) : [id]
        const back = e.key === 'ArrowLeft' || e.key === 'ArrowUp'
        // Step past whatever is already travelling with this card.
        const list = visible.filter(s => !ids.includes(s.id) || s.id === (back ? ids[0] : ids[ids.length - 1]))
        const edge = back ? ids[0] : ids[ids.length - 1]
        const target = e.key === 'ArrowUp' || e.key === 'ArrowDown' ? (ids.includes(n) ? null : n) : list[list.findIndex(s => s.id === edge) + (back ? -1 : 1)]?.id
        if (target && move(ids, target, back ? 'before' : 'after', 'cards:shift')) {
          const at = sceneList(useApp.getState().doc!).findIndex(s => s.id === id) + 1
          announce(`Moved to position ${at} of ${scenes.length}`)
        }
        focusCard(id)
        return
      }
      if (e.shiftKey) {
        const a = visible.findIndex(s => s.id === (anchor ?? id)), b = visible.findIndex(s => s.id === n)
        setPicked(new Set(visible.slice(Math.min(a, b), Math.max(a, b) + 1).map(s => s.id)))
        if (!anchor) setAnchor(id)
      } else pick(n)
      focusCard(n)
      return
    }
    if (e.key === 'Enter') { stop(); if (modKey(e)) jumpToElement(id); else { pick(id); setEditing({ id, field: 'summary' }) } return }
    if (e.key === ' ') { stop(); const s = new Set(picked); if (s.has(id)) s.delete(id); else s.add(id); setPicked(s); setAnchor(id); return }
    if (e.key === 'n' && !modKey(e)) { stop(); addAfter(id); return }
    if (e.key === 'Delete' || e.key === 'Backspace') { stop(); if (!picked.size) setPicked(new Set([id])); if (picked.size) remove() }
  }

  const card = (s: SceneInfo) => <Card key={s.id} s={s} room={room} body={bodies?.get(s.id) ?? null} selected={picked.has(s.id)} dragged={!!drag && drag.ids.includes(s.id)} drop={drag?.over === s.id ? drag.side : null}
    editing={editing?.id === s.id ? editing.field : null} tab={s.id === first} onDone={done} onAdd={addAfter} />
  const lead = drag ? scenes.find(s => s.id === drag.ids[0]) : null
  const one = chosen.length === 1 ? chosen[0] : null

  return (
    <section className="pl ic" aria-label="Index cards">
      <header className="pl-bar">
        <label className="ic-search"><Icon name="search" size={14} /><input className="pl-search" type="search" aria-label="Filter scenes" placeholder="Filter scenes" value={query} onChange={e => setQuery(e.target.value)}
          onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); if (query) setQuery(''); else e.currentTarget.blur() } }} /></label>
        <Segmented label="Card face" value={face} onChange={f => setFace(settings.face = f)} options={[{ id: 'summary', label: 'Summary' }, { id: 'script', label: 'Script' }]} />
        {hasActs && <Btn icon="bookmark" label="Group by act" on={byAct} onClick={() => setByAct(settings.acts = !byAct)}>Acts</Btn>}
        <span className="pl-gap" />
        <span className="pl-stat"><b>{words ? `${visible.length} of ${scenes.length}` : scenes.length}</b> {scenes.length === 1 && !words ? 'scene' : 'scenes'}, <b>{eighthsLabel(words || !layout ? total : layout.eighths)}</b> pages</span>
        <span className="pl-keep"><input className="ic-size" type="range" min={190} max={420} step={2} value={size} aria-label="Card size" title="Card size" onChange={e => setSize(settings.size = Number(e.target.value))} />
        <Popover label="Print cards" align="end" button={<Icon name="printer" />}>{close => <>
          <h3>{picked.size ? `Print ${plural(picked.size, 'selected card')}` : `Print ${plural(visible.length, 'card')}`}</h3>
          {[2, 4, 6, 9].map(n => <MenuItem key={n} icon="printer" onPick={() => { close(); void print(n) }}>{n} on a page</MenuItem>)}
        </>}</Popover></span>
      </header>
      <div className="ic-scroll" ref={scroller} tabIndex={-1} data-dragging={!!drag || undefined} style={{ '--w': `${size}px` } as CSSProperties} onPointerDown={onPointerDown} onKeyDown={onKeyDown}
        onDoubleClick={e => { const t = e.target as HTMLElement, id = t.closest<HTMLElement>('[data-scene]')?.dataset.scene; if (id && !isTyping(t) && !t.closest('[data-edit],button')) jumpToElement(id) }}>
        {grouped ? groups.map(g => <section key={g.id || 'before'} aria-label={g.title || 'Before the first act'}>
          {g.title && <div className="ic-act"><h2><button type="button" title="Open in the script" onClick={() => jumpToElement(g.id)}>{g.title}</button></h2><span>{plural(g.scenes.length, 'scene')}, {eighthsLabel(g.scenes.reduce((n, s) => n + s.eighths, 0))} pages</span></div>}
          <div className="ic-grid" role="list">{g.scenes.map(card)}</div>
        </section>) : <div className="ic-grid" role="list">{visible.map(card)}</div>}
        {!visible.length && (words
          ? <Empty title="No scenes match" action={<button type="button" className="pl-btn pl-strong" onClick={() => setQuery('')}>Clear the filter</button>}>Search looks at headings, titles, summaries, characters and card colors.</Empty>
          : <Empty title="No scenes yet" action={<button type="button" className="pl-btn pl-strong" onClick={() => addAfter(null)}>Add a scene</button>}>Every scene in the script gets a card here.</Empty>)}
      </div>
      {chosen.length > 0 && !drag && !editing && <div className="pl-float ic-bar" role="toolbar" aria-label="Selected scenes">
        <b>{one ? `Scene ${numberOf(one)}` : plural(chosen.length, 'scene')}</b>
        <ColorButton value={chosen[0].color} label="Card color" onPick={color => setScenes([...picked], { color }, 'cards:color')} />
        {one && <><Btn icon="edit" label="Edit heading" onClick={() => setEditing({ id: one.id, field: 'heading' })}>Heading</Btn>
          <Btn icon="note" label="Edit card title" onClick={() => setEditing({ id: one.id, field: 'title' })}>Title</Btn>
          <Btn icon="external" label="Open in script" title={`Open in script (${MOD}Enter)`} onClick={() => jumpToElement(one.id)} />
          <Btn icon="plus" label="Add a scene after" title="Add a scene after (N)" onClick={() => addAfter(one.id)} /></>}
        <span className="pl-sep" />
        <Btn icon="eye" label={chosen.every(s => s.omitted) ? 'Restore scene' : 'Omit scene'} title={chosen.every(s => s.omitted) ? 'Restore' : 'Omit (keeps the scene number)'} on={chosen.every(s => s.omitted)} onClick={() => toggleOmit([...picked])} />
        <Btn icon="trash" label="Delete" danger onClick={remove} />
      </div>}
      {drag && lead && <Portal><div className="ic-ghost" data-stack={drag.ids.length > 1 || undefined} style={{ ...tint(lead.color), left: drag.x, top: drag.y }}>{numberOf(lead)} {lead.heading || 'Untitled scene'}{drag.ids.length > 1 && <em>and {drag.ids.length - 1} more</em>}</div></Portal>}
      {live}
    </section>
  )
}

export default IndexCards
