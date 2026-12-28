import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { ButtonHTMLAttributes, CSSProperties, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'
import { Icon } from '../icons'
import { keysFor } from '../keys'
import { draft } from '../state/drafts'
import { useApp } from '../state/store'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')
export const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`

/** Tooltip + accessible name + shortcut for a control. */
export const tip = (label: string, command?: string) => ({
  'data-tip': label, 'data-keys': command ? keysFor(command) : undefined, 'aria-label': label,
})

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { v?: 'primary' | 'quiet' | 'danger'; s?: 'sm'; icon?: string; ref?: React.Ref<HTMLButtonElement> }
export function Button({ v, s, icon, children, className, ...rest }: BtnProps) {
  return <button type="button" className={cx('g-btn', className)} data-v={v} data-s={s} {...rest}>{icon && <Icon name={icon} />}{children}</button>
}

type IbProps = ButtonHTMLAttributes<HTMLButtonElement> & { icon?: string; label: string; command?: string; s?: 'sm'; ref?: React.Ref<HTMLButtonElement> }
export function IconButton({ icon, label, command, s, children, className, ...rest }: IbProps) {
  return <button type="button" className={cx('g-ib', className)} data-s={s} {...tip(label, command)} {...rest}>{icon && <Icon name={icon} />}{children}</button>
}

export function Field({ label, hint, children, style }: { label: string; hint?: ReactNode; children: ReactNode; style?: CSSProperties }) {
  return <label className="g-field" style={style}><span className="g-label">{label}</span>{children}{hint && <span className="g-hint">{hint}</span>}</label>
}
export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement> & { ref?: React.Ref<HTMLInputElement> }) =>
  <input className={cx('g-input', className)} spellCheck={false} {...p} />
export const Textarea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea className={cx('g-textarea', className)} {...p} />
export function Select<T extends string>({ options, value, onChange, ...p }: Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value'> & {
  options: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void }) {
  return <select className="g-select" value={value} onChange={e => onChange(e.target.value as T)} {...p}>
    {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
  </select>
}

/** Number input that lets you type freely and commits a clamped value. */
export function NumberInput({ value, onChange, min = 0, max = 1e6, step = 1, ...p }: Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & {
  value: number; onChange: (n: number) => void; min?: number; max?: number; step?: number }) {
  const [text, setText] = useState<string | null>(null)
  const commit = (s: string) => {
    const n = parseFloat(s)
    if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)))
  }
  return <input className="g-input" type="number" min={min} max={max} step={step} value={text ?? String(value)}
    onChange={e => { setText(e.target.value); const n = parseFloat(e.target.value); if (Number.isFinite(n) && n >= min && n <= max) onChange(n) }}
    onBlur={e => { if (text !== null) commit(e.target.value); setText(null) }} {...p} />
}

/**
 * Text input that commits on blur or Return, so a rename is one undo step. Longer text also commits in pauses.
 * Escape cancels a rename (a field that opened by itself) and otherwise keeps the words and returns to the script.
 */
export function CommitInput({ value, onCommit, multiline, draft: keep = true, ...p }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value'> & { value: string; onCommit: (v: string) => void; multiline?: boolean; /** False when a commit makes something new, which half a name should not. */ draft?: boolean }) {
  const [text, setText] = useState(value)
  const commitRef = useRef(onCommit); commitRef.current = onCommit
  const held = useRef({ live: value, last: value, timer: 0 }).current
  useEffect(() => {
    held.last = value
    // A commit in a pause may come back trimmed; the space just typed stays.
    if (value.trim() === held.live.trim()) return
    setText(value); held.live = value
  }, [value])
  const [commit] = useState(() => () => {
    clearTimeout(held.timer); draft.drop(commit)
    if (held.live !== held.last) { held.last = held.live; commitRef.current(held.live) }
  })
  useEffect(() => commit, [])
  const props = {
    ...p, value: text,
    onChange: (e: { target: { value: string } }) => {
      setText(e.target.value); held.live = e.target.value
      if (keep) draft.hold(commit)
      if (multiline) { clearTimeout(held.timer); held.timer = window.setTimeout(commit, 1000) }
    },
    onBlur: () => { commit(); if (held.live !== value) setText(held.live) },
    onKeyDown: (e: React.KeyboardEvent<any>) => {
      if (e.key === 'Enter' && (!multiline || e.metaKey || e.ctrlKey)) { e.preventDefault(); e.stopPropagation(); e.currentTarget.blur() }
      else if (e.key === 'Escape') {
        e.stopPropagation()
        const t = e.currentTarget as HTMLElement
        if (p.autoFocus) { setText(value); held.live = value; requestAnimationFrame(() => t.blur()); return }
        t.blur()
        if (!t.closest('[role=dialog]')) useApp.getState().editor?.focus()
      }
    },
  }
  return multiline ? <Textarea {...(props as any)} /> : <Input {...(props as any)} />
}

export function Toggle({ label, hint, checked, onChange, disabled }: { label: ReactNode; hint?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={checked} className="g-switch" disabled={disabled} onClick={() => onChange(!checked)}>
    <span>{label}{hint && <span className="g-hint" style={{ display: 'block' }}>{hint}</span>}</span><span className="g-switch-track" />
  </button>
}
export function Check({ label, checked, onChange, disabled }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return <label className="g-check"><input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} /><span>{label}</span></label>
}

/** Arrow-key movement between the enabled buttons of a group. */
export function rove(e: React.KeyboardEvent<HTMLElement>) {
  const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
  if (!dir) return
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled)')]
  const at = items.indexOf(document.activeElement as HTMLElement)
  if (at < 0) return
  e.preventDefault(); e.stopPropagation()
  const next = items[(at + dir + items.length) % items.length]
  next.focus()
  if (next.getAttribute('role') !== 'menuitem') next.click()
}
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, ReactNode])[]; onChange: (v: T) => void; label: string }) {
  return <div className="g-seg" role="radiogroup" aria-label={label} onKeyDown={rove}>
    {options.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={v === value} tabIndex={v === value ? 0 : -1} onClick={() => onChange(v)}>{l}</button>)}
  </div>
}

export const PALETTE: readonly (readonly [string, string])[] = [
  ['#e0a526', 'Goldenrod'], ['#e5714e', 'Salmon'], ['#c9405f', 'Cherry'], ['#e07aa8', 'Pink'], ['#8f74d8', 'Violet'],
  ['#4a86e0', 'Blue'], ['#2ba39b', 'Teal'], ['#5aa552', 'Green'], ['#a8804e', 'Tan'], ['#b9b2a2', 'White'],
]
export const HIGHLIGHTS: readonly (readonly [string, string])[] = [
  ['#ffe27a', 'Yellow'], ['#b9ecb0', 'Green'], ['#a9dcf7', 'Blue'], ['#f7bfd8', 'Pink'], ['#ffcb9a', 'Orange'], ['#d6c4f5', 'Lilac'],
]
export function Swatches({ value, onChange, colors = PALETTE, none, custom = true, label = 'Color' }: { value?: string; onChange: (c: string | undefined) => void; colors?: readonly (readonly [string, string])[]; none?: string; custom?: boolean; label?: string }) {
  return <div className="g-swatches" role="group" aria-label={label}>
    {none && <button type="button" className="g-swatch" data-none aria-label={none} data-tip={none} aria-pressed={!value} onClick={() => onChange(undefined)} />}
    {colors.map(([c, n]) => <button key={c} type="button" className="g-swatch" style={{ background: c }} aria-label={n} data-tip={n}
      aria-pressed={value?.toLowerCase() === c.toLowerCase()} onClick={() => onChange(c)} />)}
    {custom && <label className="g-swatch" data-custom data-tip="Custom color"><input type="color" aria-label="Custom color" value={/^#[0-9a-f]{6}$/i.test(value ?? '') ? value : '#e0a526'} onChange={e => onChange(e.target.value)} /></label>}
  </div>
}

export function Empty({ icon, title, children, action }: { icon?: string; title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="g-empty">{icon && <Icon name={icon} size={28} strokeWidth={1} />}<strong>{title}</strong>{children && <p>{children}</p>}{action}</div>
}
export function Search({ value, onChange, placeholder, ...p }: { value: string; onChange: (v: string) => void; placeholder: string; ref?: React.Ref<HTMLInputElement> } & Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'>) {
  return <span className="g-search"><Icon name="search" />
    <Input type="text" role="searchbox" aria-label={placeholder} placeholder={placeholder} value={value} onChange={e => onChange(e.target.value)}
      onKeyDown={e => { if (e.key === 'Escape' && value) { e.stopPropagation(); onChange('') } }} {...p} /></span>
}

export function Tabs<T extends string>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string }) {
  return <div className="g-tabs" role="tablist" aria-label={label} onKeyDown={rove}>
    {options.map(([v, l]) => <button key={v} type="button" role="tab" aria-selected={v === value} tabIndex={v === value ? 0 : -1} onClick={() => onChange(v)}>{l}</button>)}
  </div>
}

export function DataTable({ columns, rows, onRow }: { columns: string[]; rows: (string | number)[][]; onRow?: (index: number) => void }) {
  const [sort, setSort] = useState<{ col: number; dir: 1 | -1 } | null>(null)
  const numeric = columns.map((_, c) => rows.length > 0 && rows.every(r => typeof r[c] === 'number' || r[c] === ''))
  const order = rows.map((_, i) => i)
  if (sort) order.sort((a, b) => {
    const x = rows[a][sort.col] ?? '', y = rows[b][sort.col] ?? ''
    return sort.dir * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true }))
  })
  return <table className="g-table">
    <thead><tr>{columns.map((c, i) => <th key={i} data-num={numeric[i] || undefined} aria-sort={sort?.col === i ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => setSort(s => s?.col === i ? (s.dir === 1 ? { col: i, dir: -1 } : null) : { col: i, dir: 1 })}>{c}
        {sort?.col === i && <Icon name={sort.dir === 1 ? 'chevronUp' : 'chevronDown'} size={12} />}</button></th>)}</tr></thead>
    <tbody>{order.map(i => <tr key={i} onDoubleClick={onRow && (() => onRow(i))}>{columns.map((_, c) => <td key={c} data-num={numeric[c] || undefined}>{rows[i][c]}</td>)}</tr>)}</tbody>
  </table>
}

/** Drag handle for panel edges. Arrow keys work too. */
export function Resizer({ value, onChange, min, max, side, label, style, reset }: { value: number; onChange: (n: number, done: boolean) => void; min: number; max: number; side: 1 | -1; label: string; style?: CSSProperties; reset: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const clamp = (n: number) => Math.min(max, Math.max(min, n))
  return <div ref={ref} className="g-resize" role="separator" aria-orientation="vertical" aria-label={label} tabIndex={0} style={style}
    aria-valuenow={Math.round(value)} aria-valuemin={min} aria-valuemax={max}
    onDoubleClick={() => onChange(reset, true)}
    onKeyDown={e => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { e.preventDefault(); onChange(clamp(value + d * side * 16), true) } }}
    onPointerDown={e => {
      if (e.button) return
      e.preventDefault()
      const x0 = e.clientX, v0 = value, node = ref.current!
      node.setPointerCapture(e.pointerId); node.dataset.drag = ''
      let last = v0
      const move = (m: PointerEvent) => { last = clamp(v0 + (m.clientX - x0) * side); onChange(last, false) }
      const up = () => { delete node.dataset.drag; node.removeEventListener('pointermove', move); node.removeEventListener('pointerup', up); node.removeEventListener('pointercancel', up); if (last !== v0) onChange(last, true) }
      node.addEventListener('pointermove', move); node.addEventListener('pointerup', up); node.addEventListener('pointercancel', up)
    }} />
}

/** One tooltip for the whole app, driven by data-tip attributes. */
export function TooltipHost() {
  const [t, setT] = useState<{ text: string; keys?: string; rect: DOMRect } | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let timer = 0, current: Element | null = null, warmUntil = 0
    const hide = () => { clearTimeout(timer); if (current) warmUntil = Date.now() + 300; current = null; setT(null) }
    const show = (target: EventTarget | null, delay: number) => {
      const node = (target as Element | null)?.closest?.('[data-tip]') ?? null
      if (node === current) return
      hide()
      if (!node) return
      current = node
      timer = window.setTimeout(() => {
        if (!node.isConnected || node.getAttribute('data-open') === 'true') return
        // Repeats what is already on screen unless some of it is cut off.
        if (node.hasAttribute('data-tip-cut') && ![node, ...node.querySelectorAll('span')].some(n => n.scrollWidth > n.clientWidth && getComputedStyle(n).textOverflow === 'ellipsis')) return
        setT({ text: node.getAttribute('data-tip')!, keys: node.getAttribute('data-keys') ?? undefined, rect: node.getBoundingClientRect() })
      }, Date.now() < warmUntil ? 60 : delay)
    }
    const over = (e: PointerEvent) => show(e.target, 550)
    const focus = (e: FocusEvent) => { const n = e.target as Element; if (n.matches?.(':focus-visible') && !n.closest('.g-menu')) show(e.target, 300) }
    addEventListener('pointerover', over); addEventListener('focusin', focus)
    addEventListener('pointerdown', hide, true); addEventListener('keydown', hide, true); addEventListener('wheel', hide, { passive: true }); addEventListener('blur', hide)
    return () => { clearTimeout(timer); removeEventListener('pointerover', over); removeEventListener('focusin', focus); removeEventListener('pointerdown', hide, true); removeEventListener('keydown', hide, true); removeEventListener('wheel', hide); removeEventListener('blur', hide) }
  }, [])
  useLayoutEffect(() => {
    const n = ref.current
    if (!t || !n) return
    const w = n.offsetWidth, h = n.offsetHeight
    n.style.left = Math.max(6, Math.min(innerWidth - w - 6, t.rect.left + t.rect.width / 2 - w / 2)) + 'px'
    n.style.top = (t.rect.bottom + h + 12 > innerHeight ? t.rect.top - h - 6 : t.rect.bottom + 6) + 'px'
  }, [t])
  return t && <div ref={ref} className="g-tip" role="presentation"><span>{t.text}</span>{t.keys && <span>{t.keys}</span>}</div>
}

export { useId }
