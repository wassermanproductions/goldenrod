/** Script insights: rhythm, balance, cast and habit, drawn by hand in SVG. */
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { arcCharacters, characterArc, insights, type Insights, type Share } from '@core/insights'
import { eighthsLabel } from '@core/planning'
import { analyzeScenes } from '@core/reports'
import type { Layout } from '@core/layout'
import type { ScriptDocument } from '@core/model'
import { useApp } from '../state/store'
import { setScene } from '../state/actions'
import { takeArc } from '../state/arc'
import { CommitInput } from '../ui/common'
import { Btn, Empty, jumpToElement, Segmented, useAnnouncer, usePlanLayout, useSize } from './shared'

const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`
const pct = (n: number) => `${Math.round(n * 100)}%`
const compact = (n: number) => (n >= 10000 ? `${(n / 1000).toFixed(n >= 100000 ? 0 : 1)}K` : n.toLocaleString())
const nice = (max: number, count = 3): number[] => {
  const raw = Math.max(max, 1e-9) / count, mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw)!
  return Array.from({ length: Math.ceil(max / step - 1e-9) + 1 }, (_, i) => Math.round(i * step * 1e6) / 1e6)
}
const named = (s: string) => s.toLowerCase().replace(/(^|[\s.'-])\p{L}/gu, c => c.toUpperCase())

/** Room for the longest name, within reason. */
const nameWidth = (names: string[]) => Math.min(150, Math.max(40, 14 + 7.4 * Math.max(0, ...names.map(n => n.length))))

// ---------------------------------------------------------------- scaffolding

interface Table { columns: string[]; rows: (string | number)[][] }

function Panel({ title, note, table, wide, tools, children }: { title: string; note?: ReactNode; table: Table; wide?: boolean; tools?: ReactNode; children: ReactNode }) {
  const [asTable, setAsTable] = useState(false)
  const id = useId()
  return (
    <section className="in-panel" data-wide={wide || undefined} aria-labelledby={id}>
      <header>
        <div><h2 id={id}>{title}</h2>{note && <p>{note}</p>}</div>
        {tools}
        <Btn icon="table" label={asTable ? `Show ${title} as a chart` : `Show ${title} as a table`} title={asTable ? 'Show the chart' : 'Show the numbers'} on={asTable} onClick={() => setAsTable(!asTable)} />
      </header>
      {asTable ? <div className="in-table" tabIndex={0} role="region" aria-label={`${title}, table`}>
        <table><thead><tr>{table.columns.map(c => <th key={c} scope="col">{c}</th>)}</tr></thead>
          <tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} data-num={typeof c === 'number' || undefined}>{typeof c === 'number' ? c.toLocaleString() : c}</td>)}</tr>)}</tbody></table>
      </div> : children}
    </section>
  )
}

interface TipState { x: number; y: number; body: ReactNode }
function Tip({ tip, width }: { tip: TipState | null; width: number }) {
  if (!tip) return null
  const right = tip.x > width - 220
  return <div className="in-tip" aria-hidden="true" style={{ left: tip.x, top: tip.y, transform: `translate(${right ? 'calc(-100% - 12px)' : '12px'}, -50%)` }}>{tip.body}</div>
}
const Legend = ({ items }: { items: { label: string; cls: string }[] }) => <ul className="in-legend">{items.map(i => <li key={i.label}><i className={i.cls} />{i.label}</li>)}</ul>

/** Left/right walks the marks; Enter opens. The chart is one tab stop however many marks it has. */
function useWalk(n: number, say: (i: number) => string, open?: (i: number) => void) {
  const [active, setActive] = useState<number | null>(null)
  const [live, announce] = useAnnouncer()
  const go = (i: number) => { setActive(i); announce(say(i)) }
  const onKeyDown = (e: KeyboardEvent) => {
    if (!n) return
    const i = active ?? -1
    const next = { ArrowRight: i + 1, ArrowLeft: i < 0 ? n - 1 : i - 1, ArrowDown: i + 1, ArrowUp: i < 0 ? n - 1 : i - 1, Home: 0, End: n - 1, PageDown: i + 10, PageUp: i - 10 }[e.key]
    if (next !== undefined) { e.preventDefault(); e.stopPropagation(); go(Math.max(0, Math.min(n - 1, next))) }
    else if (e.key === 'Enter' && active !== null && open) { e.preventDefault(); open(active) }
    else if (e.key === 'Escape') setActive(null)
  }
  return { active: active !== null && active < n ? active : null, setActive, live, props: { tabIndex: 0, onKeyDown, onBlur: () => setActive(null), onPointerLeave: () => setActive(null) } }
}

// ------------------------------------------------------------------- columns

interface Column { key: string; axis?: string; parts: { value: number; cls: string }[]; tip: ReactNode; say: string; /** A hollow mark on the baseline, for something there without a value. */ hollow?: boolean; /** A dot above the bar. */ dot?: boolean }
/** Vertical bars on one baseline, stacked when a column has several parts. */
function Columns({ data, height = 190, ticks, unit, reference, label, open }: {
  data: Column[]; height?: number; ticks: number[]; unit: (n: number) => string; reference?: { value: number; label: string }; label: string; open?: (i: number) => void
}) {
  const [ref, { w }] = useSize<HTMLDivElement>()
  const walk = useWalk(data.length, i => data[i].say, open)
  const L = 40, R = reference ? 12 + reference.label.length * 6.6 : 4, T = 12, B = 22
  const top = Math.max(ticks[ticks.length - 1], reference?.value ?? 0) || 1
  const slot = Math.max(0, w - L - R) / Math.max(1, data.length)
  const gap = slot >= 6 ? 2 : slot >= 3 ? 1 : 0.25
  const bar = Math.min(24, slot - gap)
  const y = (v: number) => T + (height - T - B) * (1 - v / top)
  const every = Math.max(1, Math.ceil(46 / Math.max(slot, 0.1)))
  const cx = (i: number) => L + slot * (i + 0.5)
  const at = (e: PointerEvent) => Math.floor((e.clientX - ref.current!.getBoundingClientRect().left - L) / slot)
  const onMove = (e: PointerEvent) => { const i = at(e); walk.setActive(i >= 0 && i < data.length ? i : null) }
  const total = (c: Column) => c.parts.reduce((n, p) => n + p.value, 0)
  const a = walk.active
  return (
    <div className="in-chart" ref={ref} style={{ height }} role="group" aria-roledescription="bar chart" aria-label={`${label}. ${plural(data.length, 'bar')}. Use the arrow keys to read each one${open ? ' and Enter to open it' : ''}.`}
      {...walk.props} data-open={(open && a !== null) || undefined} onPointerMove={onMove} onClick={e => { const i = at(e as unknown as PointerEvent); if (open && i >= 0 && i < data.length) open(i) }}>
      {w > 0 && <svg width={w} height={height} aria-hidden="true">
        {ticks.map(t => <g key={t}><line className={t === 0 ? 'in-base' : 'in-grid'} x1={L} x2={w - R} y1={y(t)} y2={y(t)} /><text className="in-tick" x={L - 8} y={y(t)} dy=".32em" textAnchor="end">{unit(t)}</text></g>)}
        {a !== null && <rect className="in-hover" x={L + slot * a} y={T - 4} width={slot} height={height - T - B + 4} />}
        {data.map((c, i) => {
          let run = 0
          const parts = c.parts.filter(p => p.value > 0)
          return <g key={c.key} data-dim={(a !== null && a !== i) || undefined}>{parts.map((p, j) => {
            const y0 = y(run), y1 = y(run + p.value)
            run += p.value
            const last = j === parts.length - 1, r = last ? Math.min(4, bar / 2, y0 - y1) : 0, h = Math.max(0.5, y0 - y1 - (last ? 0 : Math.min(2, (y0 - y1) / 3)))
            const x = cx(i) - bar / 2, t = y0 - h
            return <path key={j} className={p.cls} d={`M${x} ${y0}V${t + r}q0 ${-r} ${r} ${-r}h${bar - 2 * r}q${r} 0 ${r} ${r}V${y0}z`} />
          })}
            {c.hollow && <rect className="in-silent" x={cx(i) - bar / 2 + 0.5} y={y(0) - 7} width={Math.max(1, bar - 1)} height={6} rx={Math.min(3, bar / 3)} />}
            {c.dot && <circle className="s2" cx={cx(i)} cy={y(total(c)) - (c.hollow ? 14 : 7)} r={Math.min(3.5, Math.max(1.5, slot / 2 - 0.5))} />}</g>
        })}
        {reference && <><line className="in-ref" x1={L} x2={w - R} y1={y(reference.value)} y2={y(reference.value)} /><text className="in-reflabel" x={w - R + 8} y={y(reference.value)} dy=".32em">{reference.label}</text></>}
        {data.map((c, i) => i % every === 0 && c.axis && <text key={c.key} className="in-tick" x={cx(i)} y={height - 6} textAnchor="middle">{c.axis}</text>)}
      </svg>}
      <Tip width={w} tip={a === null ? null : { x: cx(a), y: Math.max(34, y(total(data[a]) / 2)), body: data[a].tip }} />
      {walk.live}
    </div>
  )
}

// -------------------------------------------------------------------- matrix

function Presence({ p, all }: { p: Insights['presence']; all: boolean }) {
  const [ref, { w }] = useSize<HTMLDivElement>()
  const names = p.characters.slice(0, all ? 24 : 10), n = p.scenes.length
  const [at, setAt] = useState<{ r: number; c: number } | null>(null)
  const [live, announce] = useAnnouncer()
  const L = nameWidth(names), row = 24, B = 22
  const slot = Math.max(3, (w - L - 4) / Math.max(1, n)), width = Math.max(w, L + slot * n + 4)
  const cell = Math.min(slot - (slot > 6 ? 2 : 0.5), 26)
  const peak = Math.max(1, ...p.matrix.slice(0, names.length).flat())
  const level = (v: number) => (v <= 0 ? 0 : v < peak * 0.08 ? 1 : v < peak * 0.22 ? 2 : v < peak * 0.5 ? 3 : 4)
  const every = Math.max(1, Math.ceil(40 / slot))
  const height = names.length * row + B
  const says = (r: number, c: number) => {
    const v = p.matrix[r][c]
    return v > 0 ? plural(v, 'word') + ' spoken' : v < 0 ? 'present, silent' : 'not in this scene'
  }
  const go = (r: number, c: number) => { setAt({ r, c }); announce(`${named(names[r])}, scene ${p.scenes[c].number} ${p.scenes[c].heading}: ${says(r, c)}`) }
  const scroll = useRef<HTMLDivElement>(null)
  return <>
    <div className="in-chart in-matrix" ref={ref} style={{ height: height + (width > w + 1 ? 12 : 0) }}>
      <div className="in-scroll" ref={scroll} role="group" aria-roledescription="grid chart" tabIndex={0} aria-label={`Who is in each scene. ${names.length} characters by ${n} scenes. Arrow keys move, Enter opens the scene.`} data-open={at ? true : undefined}
        onKeyDown={e => {
          const d = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[e.key]
          if (d) {
            e.preventDefault(); e.stopPropagation()
            const r = Math.max(0, Math.min(names.length - 1, (at?.r ?? 0) + (at ? d[0] : 0))), c = Math.max(0, Math.min(n - 1, (at?.c ?? 0) + (at ? d[1] : 0)))
            go(r, c)
            const x = L + slot * c, s = scroll.current!
            if (x < s.scrollLeft + L || x > s.scrollLeft + s.clientWidth - 20) s.scrollLeft = x - s.clientWidth / 2
          } else if (e.key === 'Enter' && at) jumpToElement(p.scenes[at.c].elementId)
          else if (e.key === 'Escape') setAt(null)
        }}
        onBlur={() => setAt(null)} onPointerLeave={() => setAt(null)}
        onPointerMove={e => { const b = scroll.current!.getBoundingClientRect(); const c = Math.floor((e.clientX - b.left + scroll.current!.scrollLeft - L) / slot), r = Math.floor((e.clientY - b.top) / row); setAt(c >= 0 && c < n && r >= 0 && r < names.length ? { r, c } : null) }}
        onClick={() => at && jumpToElement(p.scenes[at.c].elementId)}>
        {w > 0 && <svg width={width} height={height} aria-hidden="true">
          {names.map((name, r) => <g key={name}>
            <text className="in-name" x={L - 10} y={r * row + row / 2} dy=".34em" textAnchor="end" data-on={at?.r === r || undefined}>{named(name).length > L / 7.4 ? named(name).slice(0, Math.floor(L / 7.4) - 1) + '…' : named(name)}</text>
            <line className="in-grid" x1={L} x2={width - 4} y1={r * row + row / 2} y2={r * row + row / 2} />
            {p.matrix[r].map((v, c) => {
              if (!v) return null
              const x = L + slot * c + (slot - cell) / 2
              return v < 0 ? <rect key={c} className="in-silent" x={x + 0.5} y={r * row + 9} width={Math.max(1, cell - 1)} height={row - 18} rx={Math.min(3, cell / 3)} />
                : <rect key={c} className="in-heat" data-l={level(v)} x={x} y={r * row + 3} width={cell} height={row - 6} rx={Math.min(3, cell / 3)} />
            })}
          </g>)}
          {at && <><rect className="in-cross" x={L + slot * at.c} y={0} width={slot} height={names.length * row} /><rect className="in-focus" x={L + slot * at.c - 0.5} y={at.r * row + 1.5} width={slot + 1} height={row - 3} rx={3} /></>}
          {p.scenes.map((s, c) => c % every === 0 && <text key={s.elementId} className="in-tick" x={L + slot * (c + 0.5)} y={height - 6} textAnchor="middle">{s.number}</text>)}
        </svg>}
      </div>
      <Tip width={w} tip={at && { x: L + slot * (at.c + 0.5) - (scroll.current?.scrollLeft ?? 0), y: at.r * row + row / 2, body: <><b>{named(names[at.r])}</b><span>{says(at.r, at.c)}</span><span>Scene {p.scenes[at.c].number}. {p.scenes[at.c].heading}</span></> }} />
      {live}
    </div>
    <div className="in-scale"><span>Fewer words</span>{[1, 2, 3, 4].map(l => <i key={l} className="in-heat" data-l={l} />)}<span>More</span><i className="in-silent" /><span>Present, silent</span></div>
  </>
}

// ------------------------------------------------------------- character arc

let arcOf = ''
let onlyTheirs = false
/** One character from scene to scene: how much they say, and what changes in them. */
function Arc({ doc, layout }: { doc: ScriptDocument; layout: Layout }) {
  const box = useRef<HTMLDivElement>(null)
  const scenes = useMemo(() => analyzeScenes(doc, layout), [doc.elements, doc.smart, layout])
  const names = useMemo(() => arcCharacters(doc, layout, scenes), [scenes, doc.characters])
  const [picked, setPicked] = useState(arcOf)
  const [theirs, setTheirs] = useState(onlyTheirs)
  const name = names.includes(picked) ? picked : names[0]
  const arc = useMemo(() => (name ? characterArc(doc, name, layout, scenes) : []), [scenes, name])
  useEffect(() => {
    const go = () => {
      const w = takeArc()
      if (!w) return
      if (w.name) setPicked(arcOf = w.name)
      requestAnimationFrame(() => { box.current?.scrollIntoView({ block: 'start' }); box.current?.querySelector('select')?.focus({ preventScroll: true }) })
    }
    go(); addEventListener('goldenrod:arc', go)
    return () => removeEventListener('goldenrod:arc', go)
  }, [])
  if (!name) return null
  const there = arc.filter(s => s.lines || s.silent || s.beat), beats = arc.filter(s => s.beat), shown = theirs ? there : arc
  const says = (s: typeof arc[number]) => (s.lines ? `${plural(s.lines, 'line')}, ${plural(s.words, 'word')}` : s.silent ? 'Present, silent' : 'No lines')
  return <div ref={box} className="in-arcs" style={{ gridColumn: '1 / -1' }}>
    <Panel wide title="Character arc" note={`${named(name)} is in ${there.length} of ${plural(arc.length, 'scene')}, with an arc beat in ${beats.length}.`}
      table={{ columns: ['Scene', 'Heading', 'Page', 'Lines', 'Words', 'Arc beat'], rows: arc.map(s => [s.number, s.heading, s.page, s.silent ? 'silent' : s.lines || '', s.words || '', s.beat]) }}
      tools={<><select className="in-pick" aria-label="Character" value={name} onChange={e => setPicked(arcOf = e.target.value)}>{names.map(n => <option key={n} value={n}>{named(n)}</option>)}</select></>}>
      <Legend items={[{ label: 'Lines spoken', cls: 's1' }, { label: 'Present, silent', cls: 'in-hollow' }, { label: 'Arc beat', cls: 's2 in-round' }]} />
      <Columns label={`${named(name)}, lines in each scene`} height={150} ticks={nice(Math.max(...arc.map(s => s.lines), 1), 2).filter(Number.isInteger)} unit={String} open={i => jumpToElement(arc[i].elementId)}
        data={arc.map(s => ({ key: s.elementId, axis: s.number, parts: [{ value: s.lines, cls: 's1' }], hollow: s.silent, dot: !!s.beat, say: `Scene ${s.number}, ${s.heading}: ${says(s)}${s.beat ? `. Arc beat: ${s.beat}` : ''}`,
          tip: <><b>{says(s)}</b><span>Scene {s.number}. {s.heading}</span>{s.beat && <span>{s.beat}</span>}</> }))} />
      <Segmented label="Scenes listed" value={theirs ? 'theirs' : 'all'} onChange={v => setTheirs(onlyTheirs = v === 'theirs')} options={[{ id: 'all', label: 'Every scene' }, { id: 'theirs', label: 'Their scenes' }]} />
      <ul className="in-beats" aria-label={`${named(name)}, scene by scene`}>{shown.map(s => <li key={s.elementId} data-away={!(s.lines || s.silent || s.beat) || undefined}>
        <button type="button" title="Open in the script" onClick={() => jumpToElement(s.elementId)}><b>{s.number}</b><span>{s.heading || 'Untitled scene'}</span><em>{s.lines ? plural(s.lines, 'line') : s.silent ? 'Silent' : 'No lines'}{s.page && `, p. ${s.page}`}</em></button>
        <CommitInput key={name} multiline spellCheck aria-label={`${named(name)}, arc beat in scene ${s.number}`} placeholder="What changes for them here?" value={s.beat} onCommit={v => {
          const now = useApp.getState().doc!.elements.find(e => e.id === s.elementId)?.scene?.arcBeats
          const { [name]: _, ...rest } = now ?? {}
          setScene(s.elementId, { arcBeats: v.trim() ? { ...now, [name]: v.trim() } : rest })
        }} />
      </li>)}</ul>
      {!shown.length && <p className="in-none">{named(name)} is not in any scene yet.</p>}
    </Panel>
  </div>
}

// ---------------------------------------------------------------- horizontals

function Rows({ data, label }: { data: { key: string; name: string; value: number; shown: string; tip: ReactNode; say: string }[]; label: string }) {
  const [ref, { w }] = useSize<HTMLDivElement>()
  const walk = useWalk(data.length, i => data[i].say)
  const max = Math.max(1, ...data.map(d => d.value)), row = 28, L = nameWidth(data.map(d => d.name)), R = 48
  const a = walk.active
  return (
    <div className="in-chart" ref={ref} style={{ height: data.length * row }} role="group" aria-roledescription="bar chart" aria-label={`${label}. ${plural(data.length, 'bar')}. Use the arrow keys to read each one.`} {...walk.props}
      onPointerMove={e => { const i = Math.floor((e.clientY - ref.current!.getBoundingClientRect().top) / row); walk.setActive(i >= 0 && i < data.length ? i : null) }}>
      {w > 0 && <svg width={w} height={data.length * row} aria-hidden="true">{data.map((d, i) => {
        const len = Math.max(3, (w - L - R) * d.value / max), y = i * row + 7, r = Math.min(4, len / 2), fits = Math.floor(L / 7)
        return <g key={d.key} data-dim={(a !== null && a !== i) || undefined}>
          <text className="in-name" x={L - 10} y={i * row + row / 2} dy=".34em" textAnchor="end">{d.name.length > fits ? d.name.slice(0, fits - 1) + '…' : d.name}</text>
          <path className="s1" d={`M${L} ${y}h${len - r}q${r} 0 ${r} ${r}v${14 - 2 * r}q0 ${r} ${-r} ${r}H${L}z`} />
          <text className="in-value" x={L + len + 7} y={i * row + row / 2} dy=".34em">{d.shown}</text>
        </g>
      })}</svg>}
      <Tip width={w} tip={a === null ? null : { x: L + (w - L - R) * data[a].value / max / 2, y: a * row + row / 2, body: data[a].tip }} />
      {walk.live}
    </div>
  )
}

/** Who answers whom: characters on a line, arcs weighted by how often they trade lines. */
function Arcs({ data, limit = 9 }: { data: Insights['interactions']; limit?: number }) {
  const [ref, { w }] = useSize<HTMLDivElement>()
  const { names, pairs } = useMemo(() => {
    const weight = new Map<string, number>()
    for (const p of data) for (const n of [p.a, p.b]) weight.set(n, (weight.get(n) ?? 0) + p.exchanges)
    const top = [...weight].sort((a, b) => b[1] - a[1]).slice(0, limit).map(x => x[0])
    // Busiest in the middle keeps the long arcs down.
    const names: string[] = []
    top.forEach((n, i) => (i % 2 ? names.push(n) : names.unshift(n)))
    const set = new Set(names)
    return { names, pairs: data.filter(p => set.has(p.a) && set.has(p.b)) }
  }, [data, limit])
  const say = (i: number) => `${named(pairs[i].a)} and ${named(pairs[i].b)}: ${plural(pairs[i].exchanges, 'exchange')} in ${plural(pairs[i].scenes, 'scene')}`
  const walk = useWalk(pairs.length, say)
  const [who, setWho] = useState<string | null>(null)
  const pad = 40, gap = names.length > 1 ? (w - pad * 2) / (names.length - 1) : 0
  const x = (n: string) => pad + gap * names.indexOf(n)
  const max = Math.max(1, ...pairs.map(p => p.exchanges)), H = 236, base = H - 52
  const lift = (p: { a: string; b: string }) => Math.min(base - 14, 22 + Math.abs(x(p.a) - x(p.b)) * 0.42)
  const a = walk.active
  return (
    <div className="in-chart" ref={ref} style={{ height: H }} role="group" aria-roledescription="arc diagram" aria-label={`Who talks to whom. ${plural(pairs.length, 'pair')}. Use the arrow keys to read each one.`} {...walk.props} onPointerLeave={() => { walk.setActive(null); setWho(null) }}>
      {w > 0 && <svg width={w} height={H} aria-hidden="true">
        {pairs.map((p, i) => ({ p, i })).reverse().map(({ p, i }) => {
          const x1 = Math.min(x(p.a), x(p.b)), x2 = Math.max(x(p.a), x(p.b)), h = lift(p)
          const d = `M${x1} ${base}C${x1} ${base - h * 1.33} ${x2} ${base - h * 1.33} ${x2} ${base}`
          const on = a === i || (who !== null && (p.a === who || p.b === who)), dim = !on && (a !== null || who !== null)
          return <g key={i} data-dim={dim || undefined}>
            <path className="in-arc" d={d} strokeWidth={1.5 + 9 * p.exchanges / max} data-on={on || undefined} />
            <path className="in-archit" d={d} strokeWidth={Math.max(14, 9 * p.exchanges / max)} onPointerEnter={() => { setWho(null); walk.setActive(i) }} onPointerLeave={() => walk.setActive(null)} />
          </g>
        })}
        {names.map((n, i) => <g key={n} onPointerEnter={() => { walk.setActive(null); setWho(n) }} onPointerLeave={() => setWho(null)} data-dim={(who !== null && who !== n && !pairs.some(p => (p.a === who && p.b === n) || (p.b === who && p.a === n))) || undefined}>
          <rect x={x(n) - gap / 2} y={base - 12} width={Math.max(24, gap)} height={H - base + 12} fill="transparent" />
          <circle className="in-node" cx={x(n)} cy={base} r={6} />
          <text className="in-name" x={x(n)} y={base + (gap < 84 && i % 2 ? 38 : 23)} textAnchor="middle">{named(n).length > 12 ? named(n).slice(0, 11) + '…' : named(n)}</text>
        </g>)}
      </svg>}
      <Tip width={w} tip={a === null ? null : { x: (x(pairs[a].a) + x(pairs[a].b)) / 2, y: base - lift(pairs[a]), body: <><b>{named(pairs[a].a)} and {named(pairs[a].b)}</b><span>{plural(pairs[a].exchanges, 'exchange')} in {plural(pairs[a].scenes, 'scene')}</span></> }} />
      {walk.live}
    </div>
  )
}

function Split({ label, data, order, unit }: { label: string; data: Share[]; order?: string[]; unit: (n: number) => string }) {
  const total = data.reduce((n, d) => n + d.value, 0)
  const [on, setOn] = useState<string | null>(null)
  if (!total) return null
  const sorted = [...data].sort((a, b) => (order ? (order.indexOf(a.label) + 99) % 99 - (order.indexOf(b.label) + 99) % 99 : 0))
  let slot = 0
  // Largest remainders, so the shares always add up to 100.
  const shares = sorted.map(d => Math.floor(d.value / total * 100))
  sorted.map((d, i) => ({ i, rest: d.value / total * 100 - shares[i] })).sort((a, b) => b.rest - a.rest).slice(0, 100 - shares.reduce((a, b) => a + b, 0)).forEach(r => shares[r.i]++)
  // Four hues at most; the rest, and anything unset, stays neutral.
  const parts = sorted.map((d, i) => ({ ...d, share: `${shares[i]}%`, cls: d.label === 'Not set' || slot >= 4 ? 's0' : `s${++slot}` }))
  return (
    <div className="in-split">
      <h3>{label}</h3>
      <div className="in-segments" role="img" aria-label={`${label}: ${parts.map(p => `${p.label} ${unit(p.value)}, ${p.share}`).join('; ')}`}>
        {parts.filter(p => p.value).map(p => <i key={p.label} className={p.cls} data-dim={(on !== null && on !== p.label) || undefined} style={{ flexGrow: p.value }} title={`${p.label}: ${unit(p.value)}, ${p.share}`} onPointerEnter={() => setOn(p.label)} onPointerLeave={() => setOn(null)}>{p.value / total > 0.1 ? p.share : ''}</i>)}
      </div>
      <ul className="in-legend">{parts.map(p => <li key={p.label} data-dim={(on !== null && on !== p.label) || undefined}><i className={p.cls} />{p.label}<em>{unit(p.value)}</em></li>)}</ul>
    </div>
  )
}

// ---------------------------------------------------------------------- view

export function InsightsView() {
  const doc = useApp(s => s.doc)
  return doc ? <Insight key={doc.id} /> : null
}

function Insight() {
  const doc = useDeferredValue(useApp(s => s.doc)!)
  const layout = usePlanLayout(doc)
  const data = useMemo(() => (layout ? insights(doc, layout) : null), [doc.elements, doc.characters, doc.sessions, doc.goals, doc.smart, layout])
  const [measure, setMeasure] = useState<'pages' | 'words' | 'minutes'>('pages')
  const [everyone, setEveryone] = useState(false)
  if (!data) return <section className="pl in" aria-label="Script insights"><Empty title="Nothing to measure yet">The script could not be paginated. Go back to the script and try again.</Empty></section>
  const t = data.totals
  const history = data.sessions
  const spoken = t.dialogueWords + t.actionWords ? t.dialogueWords / (t.dialogueWords + t.actionWords) : 0
  const avg = data.sceneLengths.length ? data.sceneLengths.reduce((n, s) => n + s.eighths, 0) / data.sceneLengths.length : 0
  const longest = data.sceneLengths.reduce<Insights['sceneLengths'][number] | null>((m, s) => (!m || s.eighths > m.eighths ? s : m), null)
  const goal = measure === 'pages' ? doc.goals.dailyPages : measure === 'words' ? doc.goals.dailyWords : doc.goals.dailyMinutes
  const day = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00`).toLocaleDateString(undefined, o)
  const hour = Math.floor(t.runtimeMinutes / 60), minute = t.runtimeMinutes % 60
  const tiles: { label: string; value: ReactNode; note?: string }[] = [
    { label: 'Pages', value: t.pages, note: doc.goals.targetPages ? `of ${doc.goals.targetPages} planned` : undefined },
    { label: 'Running time', value: hour ? <>{hour}<small>h</small> {minute}<small>m</small></> : <>{minute}<small>min</small></>, note: 'at a minute a page' },
    { label: 'Scenes', value: t.scenes, note: t.scenes ? `${eighthsLabel(avg)} pages on average` : undefined },
    { label: 'Words', value: compact(t.words), note: plural(t.speeches, 'speech', 'speeches') },
    { label: 'Characters', value: t.characters, note: data.topSpeakers[0] ? `${named(data.topSpeakers[0].name)} leads` : undefined },
    { label: 'Dialogue', value: pct(spoken), note: 'of words on the page' },
  ]
  const hasGender = data.gender.some(g => g.label !== 'Not set'), hasRoles = data.roles.some(g => g.label !== 'Not set')

  return (
    <section className="pl in" aria-label="Script insights" tabIndex={-1}>
      <div className="in-page">
        <dl className="in-tiles">{tiles.map(x => <div key={x.label}><dt>{x.label}</dt><dd>{x.value}</dd>{x.note && <span>{x.note}</span>}</div>)}</dl>
        {!t.words ? <div className="in-panel" data-wide><Empty title="The numbers start with a scene">Write or import a few pages and this view fills in with rhythm, balance and cast.</Empty></div> : <>
          <Panel wide title="Scene rhythm" note={longest ? `Each bar is a scene. The longest is scene ${longest.number}, at ${eighthsLabel(longest.eighths)} pages.` : ''}
            table={{ columns: ['Scene', 'Heading', 'Page', 'Length', 'Dialogue'], rows: data.sceneLengths.map(s => [s.number, s.heading, s.page, eighthsLabel(s.eighths), pct(s.dialogueShare)]) }}>
            <Columns label="Scene lengths" ticks={nice(Math.max(...data.sceneLengths.map(s => s.eighths), 1) / 8).map(v => v * 8)} unit={v => String(v / 8)} reference={data.sceneLengths.length > 2 ? { value: avg, label: `Average ${eighthsLabel(avg)}` } : undefined}
              open={i => jumpToElement(data.sceneLengths[i].elementId)}
              data={data.sceneLengths.map(s => ({ key: s.elementId, axis: s.number, parts: [{ value: s.eighths, cls: 's1' }], say: `Scene ${s.number}, ${s.heading}, ${eighthsLabel(s.eighths)} pages`,
                tip: <><b>{eighthsLabel(s.eighths)} pages</b><span>Scene {s.number}. {s.heading}</span><span>Page {s.page}, {pct(s.dialogueShare)} dialogue</span></> }))} />
          </Panel>
          <Panel wide title="Dialogue and action" note="Printed lines on every page."
            table={{ columns: ['Page', 'Dialogue lines', 'Action lines'], rows: data.pageBalance.map(p => [p.page, p.dialogue, p.action]) }}>
            <Legend items={[{ label: 'Dialogue', cls: 's1' }, { label: 'Action', cls: 's2' }]} />
            <Columns label="Dialogue and action by page" height={170} ticks={nice(Math.max(...data.pageBalance.map(p => p.dialogue + p.action), 1), 2)} unit={String}
              data={data.pageBalance.map((p, i) => ({ key: `${p.page}-${i}`, axis: p.page, parts: [{ value: p.dialogue, cls: 's1' }, { value: p.action, cls: 's2' }], say: `Page ${p.page}: ${p.dialogue} dialogue lines, ${p.action} action lines`,
                tip: <><b>Page {p.page}</b><span><i className="s1" />{plural(p.dialogue, 'line')} of dialogue</span><span><i className="s2" />{plural(p.action, 'line')} of action</span></> }))} />
          </Panel>
          {data.presence.characters.length > 0 && <Panel wide title="Who is on screen" note="A stronger mark means more words in that scene."
            table={{ columns: ['Character', ...data.presence.scenes.map(s => s.number)], rows: data.presence.characters.slice(0, 24).map((c, r) => [named(c), ...data.presence.matrix[r].map(v => (v < 0 ? 'silent' : v || ''))]) }}>
            <Presence p={data.presence} all={everyone} />
            {data.presence.characters.length > 10 && <button type="button" className="pl-btn in-more" onClick={() => setEveryone(!everyone)}>{everyone ? 'Show the top ten' : `Show ${Math.min(24, data.presence.characters.length)} characters`}</button>}
          </Panel>}
          {layout && <Arc doc={doc} layout={layout} />}
          {data.topSpeakers.length > 0 && <Panel title="Speaking share" note="Share of all the words spoken."
            table={{ columns: ['Character', 'Words', 'Speeches', 'Scenes', 'Share'], rows: data.topSpeakers.map(s => [named(s.name), s.words, s.speeches, s.scenes, pct(s.share)]) }}>
            <Rows label="Speaking share" data={data.topSpeakers.slice(0, 8).map(s => ({ key: s.name, name: named(s.name), value: s.words, shown: pct(s.share), say: `${named(s.name)}, ${pct(s.share)}, ${plural(s.words, 'word')} in ${plural(s.speeches, 'speech', 'speeches')}`,
              tip: <><b>{named(s.name)}</b><span>{plural(s.words, 'word')} in {plural(s.speeches, 'speech', 'speeches')}</span><span>{plural(s.scenes, 'scene')}</span></> }))} />
          </Panel>}
          {data.interactions.length > 0 && <Panel title="Who talks to whom" note="Thicker arcs trade more lines."
            table={{ columns: ['Pair', 'Exchanges', 'Scenes'], rows: data.interactions.slice(0, 60).map(p => [`${named(p.a)} and ${named(p.b)}`, p.exchanges, p.scenes]) }}>
            <Arcs data={data.interactions} />
          </Panel>}
          <Panel wide={!hasGender && !hasRoles} title="Where and when" note="Scenes by setting and time of day." table={{ columns: ['', 'Scenes'], rows: [...data.settings, ...data.times].map(s => [s.label, s.value]) }}>
            <div className="in-splits"><Split label="Setting" data={data.settings} order={['INT', 'EXT']} unit={n => plural(n, 'scene')} />
            <Split label="Time of day" data={data.times} order={['Day', 'Night']} unit={n => plural(n, 'scene')} /></div>
          </Panel>
          {(hasGender || hasRoles) && <Panel title="Whose voices" note="Words spoken, from your character profiles." table={{ columns: ['', 'Words'], rows: [...(hasGender ? data.gender : []), ...(hasRoles ? data.roles : [])].map(s => [s.label, s.value]) }}>
            {hasGender && <Split label="Gender" data={data.gender} unit={n => plural(n, 'word')} />}
            {hasRoles && <Split label="Role" data={data.roles} unit={n => plural(n, 'word')} />}
          </Panel>}
        </>}
        <Panel wide title="Writing days" note={history.activeDays ? <>{history.streak ? <><strong>{plural(history.streak, 'day')}</strong> in a row. </> : 'No streak right now. '}Best streak {plural(history.bestStreak, 'day')}, {plural(history.activeDays, 'day')} written in all.</> : 'Your last 30 days appear here once you start writing.'}
          table={{ columns: ['Date', 'Pages', 'Words', 'Minutes', 'Goal met'], rows: [...history.days].reverse().map(d => [day(d.date, { dateStyle: 'medium' }), Math.round(d.pages * 10) / 10, d.words, Math.round(d.minutes), d.goalMet ? 'Yes' : '']) }}>
          <Segmented label="Measure" value={measure} onChange={setMeasure} options={[{ id: 'pages', label: 'Pages' }, { id: 'words', label: 'Words' }, { id: 'minutes', label: 'Minutes' }]} />
          <Columns label={`${measure} written over the last 30 days`} height={160} ticks={nice(Math.max(goal * 1.15, measure === 'pages' ? 1 : 10, ...history.days.map(d => d[measure])))} unit={compact} reference={goal ? { value: goal, label: `Daily goal ${compact(goal)}` } : undefined}
            data={history.days.map(d => {
              const v = Math.round(d[measure] * 10) / 10, amount = plural(v, measure.slice(0, -1))
              return { key: d.date, axis: day(d.date, { month: 'short', day: 'numeric' }), parts: [{ value: v, cls: 's1' }], say: `${day(d.date, { dateStyle: 'medium' })}: ${amount}${d.goalMet ? ', goal met' : ''}`,
                tip: <><b>{amount}</b><span>{day(d.date, { weekday: 'long', month: 'long', day: 'numeric' })}</span>{d.goalMet && <span>Goal met</span>}</> }
            })} />
        </Panel>
      </div>
    </section>
  )
}

export default InsightsView
