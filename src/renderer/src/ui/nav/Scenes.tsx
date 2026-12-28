import { useEffect, useMemo, useRef, useState } from 'react'
import { liveTextOf } from '@core/model'
import { eighthsLabel, type SceneData } from '@core/reports'
import { useApp } from '../../state/store'
import { useDerived } from '../../state/derived'
import { linesOf, deleteScenes, duplicateScenes, jumpTo, moveScenes, setScenes, toggleOmit } from '../../state/actions'
import { runCommand } from '../../commands'
import { Icon } from '../../icons'
import { Button, Empty, IconButton, PALETTE, plural, Search, Swatches } from '../common'
import { openMenu, type MenuItem } from '../menu'

type Row = { kind: 'scene'; scene: SceneData; top: number; h: number } | { kind: 'act'; id: string; label: string; top: number; h: number }

/** The place gives way first, so the time of day at the end stays readable. */
function Heading({ text }: { text: string }) {
  const at = text.lastIndexOf(' - ')
  if (at < 0 || text.length - at > 22) return <span className="g-scene-h g-ellipsis">{text || 'Untitled scene'}</span>
  return <span className="g-scene-h"><span className="g-ellipsis">{text.slice(0, at)}</span><span className="g-scene-t">{text.slice(at)}</span></span>
}

export function sceneMenu(ids: string[]): MenuItem[] {
  const doc = useApp.getState().doc!
  const first = doc.elements.find(e => e.id === ids[0])
  const omitted = ids.every(id => doc.elements.find(e => e.id === id)?.scene?.omitted)
  return [
    { node: close => <Swatches label="Scene color" none="No color" custom={false} value={first?.scene?.color} onChange={color => { setScenes(ids, { color }); close() }} /> },
    { sep: true },
    { label: 'Go to scene', icon: 'chevronRight', run: () => jumpTo(ids[0]) },
    { label: ids.length > 1 ? 'Duplicate scenes' : 'Duplicate scene', icon: 'copy', run: () => duplicateScenes(ids) },
    { label: omitted ? 'Restore' : 'Omit', icon: 'eye', hint: omitted ? undefined : 'Keeps the number', run: () => toggleOmit(ids) },
    { sep: true },
    { label: ids.length > 1 ? `Delete ${ids.length} scenes` : 'Delete scene', icon: 'trash', danger: true, run: () => deleteScenes(ids) },
  ]
}

export function ScenesTab() {
  const scenes = useDerived(s => s.scenes)
  const elements = useApp(s => s.doc!.elements)
  const current = useApp(s => s.selection.sceneId)
  const [q, setQ] = useState('')
  const [filters, setFilters] = useState<{ character?: string; location?: string; color?: string }>({})
  const [summaries, setSummaries] = useState(false)
  const [picked, setPicked] = useState<string[]>([])
  const anchor = useRef<string | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ top: 0, height: 800 })
  const [drop, setDrop] = useState<{ y: number; before: string | null } | null>(null)
  const active = !!(q.trim() || filters.character || filters.location || filters.color)

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    return scenes.filter(s => (!filters.character || s.cast.includes(filters.character) || s.silent.includes(filters.character))
      && (!filters.location || s.parsed.location === filters.location) && (!filters.color || s.element.scene?.color === filters.color)
      && (!t || [s.number, s.heading, s.element.scene?.title, s.element.scene?.summary].join(' ').toLowerCase().includes(t)
        || linesOf(elements, s.element.id).some(e => liveTextOf(e).toLowerCase().includes(t))))
  }, [scenes, elements, q, filters])

  const { rows, total } = useMemo(() => {
    const rows: Row[] = []
    let top = 4
    const acts = active ? [] : elements.map((e, i) => ({ e, i })).filter(x => x.e.type === 'act' && liveTextOf(x.e).trim() && !/^end\b/i.test(liveTextOf(x.e).trim()))
    let a = 0
    const flush = (before: number) => { while (a < acts.length && acts[a].i < before) { rows.push({ kind: 'act', id: acts[a].e.id, label: liveTextOf(acts[a].e).trim(), top, h: 32 }); top += 32; a++ } }
    for (const s of shown) {
      flush(s.start)
      const h = summaries && (s.element.scene?.summary || s.element.scene?.title) ? 68 : 34
      rows.push({ kind: 'scene', scene: s, top, h }); top += h
    }
    flush(Infinity)
    return { rows, total: top + 8 }
  }, [shown, elements, summaries, active])

  useEffect(() => {
    const n = scroller.current
    if (!n) return
    const read = () => setView({ top: n.scrollTop, height: n.clientHeight })
    read()
    const o = new ResizeObserver(read); o.observe(n)
    n.addEventListener('scroll', read, { passive: true })
    return () => { o.disconnect(); n.removeEventListener('scroll', read) }
  }, [])
  useEffect(() => {
    const row = rows.find(r => r.kind === 'scene' && r.scene.element.id === current), n = scroller.current
    if (!row || !n) return
    if (row.top < n.scrollTop) n.scrollTop = row.top - 8
    else if (row.top + row.h > n.scrollTop + n.clientHeight) n.scrollTop = row.top + row.h - n.clientHeight + 8
  }, [current])
  useEffect(() => { setPicked(p => { const ok = p.filter(id => scenes.some(s => s.element.id === id)); return ok.length === p.length ? p : ok }) }, [scenes])

  const longest = Math.max(8, ...scenes.map(s => s.eighths))
  const ids = shown.map(s => s.element.id)
  const select = (id: string, e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => {
    if (e.shiftKey && anchor.current && ids.includes(anchor.current)) {
      const [a, b] = [ids.indexOf(anchor.current), ids.indexOf(id)].sort((x, y) => x - y)
      return setPicked(ids.slice(a, b + 1))
    }
    anchor.current = id
    if (e.metaKey || e.ctrlKey) return setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]))
    setPicked([]); jumpTo(id)
  }
  const target = (id: string) => (picked.includes(id) ? picked : [id])

  const drag = (id: string, e: React.PointerEvent) => {
    if (e.button || active) return
    const moving = target(id), x0 = e.clientX, y0 = e.clientY, n = scroller.current!
    let on = false, at: typeof drop = null, edge = 0, lastY = y0
    const place = () => {
      const y = lastY - n.getBoundingClientRect().top + n.scrollTop
      const list = rows.filter((r): r is Extract<Row, { kind: 'scene' }> => r.kind === 'scene')
      const hit = list.find(r => y < r.top + r.h / 2)
      const end = list[list.length - 1]
      at = hit ? { y: hit.top - 1, before: hit.scene.element.id } : { y: end.top + end.h - 1, before: null }
      setDrop(at)
    }
    const move = (m: PointerEvent) => {
      if (!on && Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return
      if (!on) { on = true; document.body.style.cursor = 'grabbing'; edge = window.setInterval(() => {
        const r = n.getBoundingClientRect(), d = lastY < r.top + 28 ? -9 : lastY > r.bottom - 28 ? 9 : 0
        if (d) { n.scrollTop += d; place() }
      }, 16) }
      lastY = m.clientY; place()
    }
    const done = (commit: boolean) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancel); removeEventListener('keydown', key, true)
      clearInterval(edge); document.body.style.cursor = ''; setDrop(null)
      if (on) { addEventListener('click', swallow, { capture: true, once: true }); setTimeout(() => removeEventListener('click', swallow, true)) }
      if (on && commit && at) moveScenes(moving, at.before)
    }
    const swallow = (c: Event) => { c.stopPropagation(); c.preventDefault() }
    const up = () => done(true), cancel = () => done(false)
    const key = (k: KeyboardEvent) => { if (k.key === 'Escape') { k.stopPropagation(); done(false) } }
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', cancel); addEventListener('keydown', key, true)
  }

  const uses = (get: (s: SceneData) => string[]) => { const m = new Map<string, number>(); for (const s of scenes) for (const v of get(s)) if (v) m.set(v, (m.get(v) ?? 0) + 1); return [...m].sort((a, b) => b[1] - a[1]) }
  const pick = (e: React.MouseEvent<HTMLElement>) => {
    const node = e.currentTarget
    const sub = (head: string, list: [string, number][], key: 'character' | 'location') => () => setTimeout(() => openMenu(node, [{ head }, ...list.map(([label, n]) => ({ label, hint: String(n), checked: filters[key] === label, run: () => setFilters(f => ({ ...f, [key]: label })) }))]))
    const colors = uses(s => [s.element.scene?.color ?? ''])
    openMenu(node, [
      { label: filters.character ? `Character: ${filters.character}` : 'Character…', icon: 'person', run: sub('Scenes with', uses(s => [...s.cast, ...s.silent]), 'character') },
      { label: filters.location ? `Location: ${filters.location}` : 'Location…', icon: 'folder', run: sub('Scenes at', uses(s => [s.parsed.location]), 'location') },
      colors.length > 0 && { sep: true }, colors.length > 0 && { node: close => <Swatches label="Filter by color" custom={false} none="Any color" value={filters.color} colors={colors.map(([c]) => [c, PALETTE.find(p => p[0] === c)?.[1] ?? c] as const)} onChange={color => { setFilters(f => ({ ...f, color })); close() }} /> },
      active && { sep: true }, active && { label: 'Clear filters', icon: 'close', run: () => { setFilters({}); setQ('') } },
    ])
  }

  return <>
    <div className="g-nav-tools">
      <Search value={q} onChange={setQ} placeholder="Find a scene" />
      <IconButton icon="filter" label="Filter scenes" aria-haspopup="menu" aria-pressed={!!(filters.character || filters.location || filters.color)} onClick={pick} />
      <IconButton icon="page" label="Show summaries" aria-pressed={summaries} onClick={() => setSummaries(v => !v)} />
    </div>
    {(filters.character || filters.location || filters.color) && <div className="g-chips" style={{ padding: '0 10px 8px' }}>
      {(['character', 'location', 'color'] as const).map(k => filters[k] && <button key={k} type="button" className="g-chip" aria-label={`Remove filter ${filters[k]}`} onClick={() => setFilters(f => ({ ...f, [k]: undefined }))}>
        {k === 'color' ? <i className="g-dot" style={{ background: filters.color }} /> : <span className="g-ellipsis">{filters[k]}</span>}<Icon name="close" size={11} /></button>)}
    </div>}
    <div className="g-scroll" ref={scroller} role="listbox" aria-label="Scenes" aria-multiselectable="true" onKeyDown={e => {
      const row = (e.target as HTMLElement).closest<HTMLElement>('[data-id]'), id = row?.dataset.id
      if (!id) return
      const i = ids.indexOf(id), go = (n: number) => { const next = ids[Math.max(0, Math.min(ids.length - 1, n))]; if (!next) return; e.preventDefault()
        const r = rows.find(x => x.kind === 'scene' && x.scene.element.id === next)!, s = scroller.current!
        if (r.top < s.scrollTop) s.scrollTop = r.top; else if (r.top + r.h > s.scrollTop + s.clientHeight) s.scrollTop = r.top + r.h - s.clientHeight
        if (e.shiftKey) select(next, { shiftKey: true, metaKey: false, ctrlKey: false })
        requestAnimationFrame(() => s.querySelector<HTMLElement>(`[data-id="${next}"]`)?.focus()) }
      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && !active) {
        e.preventDefault()
        const all = scenes.map(s => s.element.id), at = all.indexOf(id)
        if (e.key === 'ArrowUp' ? at > 0 : at < all.length - 1) { moveScenes([id], e.key === 'ArrowUp' ? all[at - 1] : all[at + 2] ?? null); requestAnimationFrame(() => requestAnimationFrame(() => scroller.current?.querySelector<HTMLElement>(`[data-id="${id}"]`)?.focus())) }
      } else if (e.key === 'ArrowDown') go(i + 1)
      else if (e.key === 'ArrowUp') go(i - 1)
      else if (e.key === 'Home') go(0)
      else if (e.key === 'End') go(ids.length - 1)
      else if (e.key === 'Enter') { e.preventDefault(); jumpTo(id) }
      else if (e.key === ' ') { e.preventDefault(); select(id, { shiftKey: false, metaKey: true, ctrlKey: true }) }
      else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); deleteScenes(target(id)) }
      else if (e.key === 'Escape') setPicked([])
      else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); openMenu(row!, sceneMenu(target(id))) }
    }}>
      {!shown.length ? (scenes.length ? <Empty icon="search" title="No scenes match" action={<Button s="sm" onClick={() => { setQ(''); setFilters({}) }}>Clear filters</Button>} />
        : <Empty icon="scenes" title="No scenes yet" action={<Button s="sm" onClick={() => runCommand('ins.scene')}>New scene</Button>}>Start a line with INT. or EXT. and it shows up here.</Empty>)
        : <div style={{ height: total, position: 'relative' }}>
          {rows.filter(r => r.top + r.h > view.top - 300 && r.top < view.top + view.height + 300).map(r => {
            if (r.kind === 'act') return <button key={r.id} type="button" className="g-act" style={{ top: r.top, height: r.h }} onClick={() => jumpTo(r.id)}><span className="g-ellipsis">{r.label}</span></button>
            const s = r.scene, p = s.element.scene, id = s.element.id
            return <div key={id} data-id={id} role="option" aria-selected={picked.includes(id)} aria-current={current === id || undefined} data-current={current === id || undefined} data-omitted={s.omitted || undefined}
              tabIndex={(current && ids.includes(current) ? current : ids[0]) === id ? 0 : -1} data-tip={s.heading || undefined} data-tip-cut className="g-scene" style={{ top: r.top, height: r.h - 1 }}
              onPointerDown={e => drag(id, e)} onClick={e => select(id, e)} onContextMenu={e => { e.preventDefault(); openMenu(e, sceneMenu(target(id))) }}>
              {p?.color && <i className="g-scene-c" style={{ background: p.color }} />}
              <span className="g-scene-n">{s.number}</span>
              <Heading text={s.heading} />
              <span className="g-scene-m" aria-label={`${eighthsLabel(s.eighths)} pages, page ${s.page}`}>{s.omitted ? 'Omitted' : `p.${s.page}`}</span>
              {r.h > 40 && <span className="g-scene-s">{[p?.title, p?.summary].filter(Boolean).join('. ')}</span>}
              {!s.omitted && <i className="g-scene-len" data-tip={`${eighthsLabel(s.eighths)} pages`} style={{ width: `calc((100% - 52px) * ${s.eighths / longest})` }} />}
            </div>
          })}
          {drop && <i className="g-drop" style={{ top: drop.y }} />}
        </div>}
    </div>
    <div className="g-nav-foot">
      {picked.length > 1 ? <><span>{picked.length} selected, {eighthsLabel(scenes.filter(s => picked.includes(s.element.id)).reduce((n, s) => n + s.eighths, 0))} pages</span><button type="button" style={{ color: 'var(--accent-text)' }} onClick={e => openMenu(e.currentTarget, sceneMenu(picked))}>Actions</button></>
        : <span>{active ? `${shown.length} of ${plural(scenes.length, 'scene')}` : plural(scenes.length, 'scene')}</span>}
      {picked.length < 2 && <button type="button" style={{ color: 'var(--accent-text)' }} onClick={() => runCommand('ins.scene')}>New scene</button>}
    </div>
  </>
}
