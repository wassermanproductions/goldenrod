/** Pieces shared by the four planning views. */
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type TextareaHTMLAttributes } from 'react'
import { createPortal } from 'react-dom'
import type { ScriptDocument } from '@core/model'
import type { Layout } from '@core/layout'
import { positionsOf } from '@core/planning'
import { draft as held } from '../state/drafts'
import { useApp } from '../state/store'
import { freshLayout } from '../state/derived'
import { Icon } from '../icons'
import { isMac } from '../keys'
import './board.css'

export { Icon, isMac }
export { freshLayout as layoutNow } from '../state/derived'
export { jumpTo as jumpToElement } from '../state/actions'

/** Card stock. Named for the revision papers a script office keeps on the shelf. */
export const STOCK: { name: string; hex: string }[] = [
  { name: 'White', hex: '#b9b2a2' }, { name: 'Goldenrod', hex: '#e0a526' }, { name: 'Salmon', hex: '#e5714e' },
  { name: 'Cherry', hex: '#c9405f' }, { name: 'Pink', hex: '#e07aa8' }, { name: 'Violet', hex: '#8f74d8' },
  { name: 'Blue', hex: '#4a86e0' }, { name: 'Teal', hex: '#2ba39b' }, { name: 'Green', hex: '#5aa552' }, { name: 'Tan', hex: '#a8804e' },
]
export const stockName = (hex?: string): string => STOCK.find(s => s.hex === hex?.toLowerCase())?.name ?? 'Custom'
/** Color for a card, chip or dot. White stock stays plain paper. */
export const tint = (hex?: string): CSSProperties =>
  (!hex || hex === STOCK[0].hex ? { '--c': STOCK[0].hex, '--mix': '5%' } : { '--c': hex }) as unknown as CSSProperties
/** Floats above everything. The views are containers, which would trap fixed positioning. */
export const Portal = ({ children }: { children: ReactNode }) => createPortal(<div className="pl-portal">{children}</div>, document.body)

export const modKey = (e: { metaKey: boolean; ctrlKey: boolean }): boolean => (isMac ? e.metaKey : e.ctrlKey)
export const MOD = isMac ? '⌘' : 'Ctrl+'

export const isTyping = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))

// ------------------------------------------------------------------ layout

/** Real pagination. The mounted editor keeps the store's copy fresh; without it we paginate here. */
export function usePlanLayout(doc: ScriptDocument): Layout | null {
  const live = useApp(s => (s.editor ? s.layout : null))
  const slow = useDeferredValue(doc)
  return useMemo(() => live ?? freshLayout(slow), [live, slow])
}
export const usePositions = (layout: Layout | null) => useMemo(() => (layout ? positionsOf(layout) : new Map<string, number>()), [layout])

// ------------------------------------------- dragging beats between views

export interface BeatDropTarget {
  /** Preview at a screen position. False when the pointer is not over the target. */
  over(x: number, y: number, beatIds: string[]): boolean
  drop(x: number, y: number, beatIds: string[]): boolean
  leave(): void
}
const targets = new Set<BeatDropTarget>()
export const beatDrag = {
  register(t: BeatDropTarget) { targets.add(t); return () => { targets.delete(t) } },
  over: (x: number, y: number, ids: string[]) => {
    let hit = false
    for (const t of targets) { if (!hit && t.over(x, y, ids)) hit = true; else t.leave() }
    return hit
  },
  drop: (x: number, y: number, ids: string[]) => { for (const t of targets) if (t.drop(x, y, ids)) return true; return false },
  leave: () => targets.forEach(t => t.leave()),
}

// ---------------------------------------------------------------- controls

export function useSize<T extends HTMLElement>(): [React.RefObject<T | null>, { w: number; h: number }] {
  const ref = useRef<T | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const css = getComputedStyle(el)
    setSize({ w: el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight), h: el.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom) })
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, size]
}

/**
 * A text field that keeps its own draft and commits shortly after typing
 * stops, on blur, and when it goes away, so typing never waits on pagination.
 */
export function Field({ value, onCommit, delay = 250, single, onDone, ...rest }: {
  value: string; onCommit: (v: string) => void; delay?: number; single?: boolean; onDone?: () => void
} & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'>) {
  const [draft, setDraft] = useState(value)
  const live = useRef({ draft: value, saved: value, onCommit })
  live.current.onCommit = onCommit
  const timer = useRef(0)
  const [flush] = useState(() => () => {
    window.clearTimeout(timer.current); held.drop(flush)
    const l = live.current
    if (l.draft !== l.saved) { l.saved = l.draft; l.onCommit(l.draft) }
  })
  useEffect(() => {
    if (value === live.current.saved) return
    live.current.saved = live.current.draft = value
    setDraft(value)
  }, [value])
  useEffect(() => flush, [])
  return (
    <textarea rows={1} spellCheck {...rest} value={draft}
      onChange={e => {
        const v = single ? e.target.value.replace(/\n/g, ' ') : e.target.value
        live.current.draft = v
        setDraft(v); held.hold(flush)
        window.clearTimeout(timer.current)
        timer.current = window.setTimeout(flush, delay)
      }}
      onBlur={e => { flush(); rest.onBlur?.(e) }}
      onKeyDown={e => {
        if (e.key === 'Escape' || (e.key === 'Enter' && !e.nativeEvent.isComposing && (single ? !e.shiftKey : modKey(e)))) {
          e.preventDefault(); e.stopPropagation(); flush()
          if (onDone) onDone(); else e.currentTarget.blur()
          return
        }
        rest.onKeyDown?.(e)
        if (!modKey(e)) e.stopPropagation()
      }} />
  )
}

/** A number box that commits on Enter or blur; empty means "not set". */
export function NumberField({ value, onCommit, label, min = 1, max = 999, step = 1, placeholder = '–' }: {
  value: number | undefined; onCommit: (v: number | undefined) => void; label: string; min?: number; max?: number; step?: number; placeholder?: string
}) {
  const shown = value === undefined ? '' : String(Math.round(value * 1000) / 1000)
  const [draft, setDraft] = useState<string | null>(null)
  const now = useRef<() => void>(() => {})
  const [commit] = useState(() => () => now.current())
  now.current = () => {
    held.drop(commit)
    if (draft === null) return
    const n = parseFloat(draft)
    const next = draft.trim() === '' || Number.isNaN(n) ? undefined : Math.min(max, Math.max(min, n))
    setDraft(null)
    if (next !== value) onCommit(next)
  }
  return (
    <input className="pl-num" type="number" inputMode="decimal" aria-label={label} min={min} max={max} step={step} placeholder={placeholder}
      value={draft ?? shown} onChange={e => { setDraft(e.target.value); held.hold(commit) }} onBlur={commit}
      onKeyDown={e => {
        if (e.key === 'Enter') { commit(); e.currentTarget.select() }
        if (e.key === 'Escape') { held.drop(commit); setDraft(null); e.currentTarget.blur() }
        if (!modKey(e)) e.stopPropagation()
      }} />
  )
}

export function Btn({ icon, label, children, on, danger, ...rest }: {
  icon?: ReactNode; label: string; children?: ReactNode; on?: boolean; danger?: boolean
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className="pl-btn" data-danger={danger || undefined} aria-label={label} aria-pressed={on} title={rest.title ?? label} {...rest}>
      {typeof icon === 'string' ? <Icon name={icon} /> : icon}{children && <span>{children}</span>}
    </button>
  )
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="pl-seg" role="radiogroup" aria-label={label} onKeyDown={e => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
      if (!d) return
      e.preventDefault(); e.stopPropagation()
      const i = (options.findIndex(o => o.id === value) + d + options.length) % options.length
      onChange(options[i].id);
      (e.currentTarget.children[i] as HTMLElement).focus()
    }}>
      {options.map(o => <button key={o.id} type="button" role="radio" aria-checked={o.id === value} tabIndex={o.id === value ? 0 : -1} onClick={() => onChange(o.id)}>{o.label}</button>)}
    </div>
  )
}

/** A button that opens a small floating panel. Closes on outside press, Escape or a pick. */
export function Popover({ button, label, children, className = '', align = 'start', disabled }: {
  disabled?: boolean; button: ReactNode; label: string; children: (close: () => void) => ReactNode; className?: string; align?: 'start' | 'end'
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<CSSProperties>({ visibility: 'hidden' })
  const close = (refocus = true) => { setOpen(false); if (refocus) trigger.current?.focus() }
  useEffect(() => {
    if (!open) return
    const t = trigger.current!.getBoundingClientRect(), p = panel.current!.getBoundingClientRect()
    const x = align === 'end' ? t.right - p.width : t.left
    const below = t.bottom + 6 + p.height < innerHeight - 8
    setAt({ left: Math.max(8, Math.min(x, innerWidth - p.width - 8)), top: below ? t.bottom + 6 : Math.max(8, t.top - p.height - 6) })
    panel.current!.querySelector<HTMLElement>('[aria-checked=true],button,input')?.focus()
    const away = (e: Event) => { if (!root.current?.contains(e.target as Node) && !panel.current?.contains(e.target as Node)) setOpen(false) }
    addEventListener('pointerdown', away, true)
    return () => { removeEventListener('pointerdown', away, true) }
  }, [open, align])
  const onKey = (e: KeyboardEvent) => {
    if (!open) return
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return }
    const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]
    if (d && !isTyping(e.target)) {
      e.preventDefault()
      const all = [...panel.current!.querySelectorAll<HTMLElement>('button:not(:disabled)')]
      all[(all.indexOf(document.activeElement as HTMLElement) + d + all.length) % all.length]?.focus()
    }
    e.stopPropagation()
  }
  return (
    <div className="pl-pop" ref={root} onKeyDown={onKey} onPointerDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
      <button ref={trigger} type="button" className={`pl-btn ${className}`} disabled={disabled} aria-label={label} title={label} aria-haspopup="true" aria-expanded={open} onClick={() => { setAt({ visibility: 'hidden' }); setOpen(!open) }}>{button}</button>
      {open && <Portal><div className="pl-panel" ref={panel} style={at} role="group" aria-label={label}>{children(close)}</div></Portal>}
    </div>
  )
}

export function MenuItem({ icon, children, onPick, danger, disabled, hint }: { icon?: string; children: ReactNode; onPick: () => void; danger?: boolean; disabled?: boolean; hint?: string }) {
  return (
    <button type="button" className="pl-item" data-danger={danger || undefined} disabled={disabled} onClick={onPick}>
      <Icon name={icon ?? ''} /><span>{children}</span>{hint && <kbd>{hint}</kbd>}
    </button>
  )
}

/** Swatches of card stock plus a free color. */
export function StockPicker({ value, onPick }: { value?: string; onPick: (hex: string, done: boolean) => void }) {
  return (
    <div className="pl-stock" role="radiogroup" aria-label="Card color">
      {STOCK.map(s => <button key={s.hex} type="button" role="radio" aria-checked={value?.toLowerCase() === s.hex} aria-label={s.name} title={s.name} data-plain={s === STOCK[0] || undefined} style={tint(s.hex)} onClick={() => onPick(s.hex, true)} />)}
      <label title="Any color" style={tint(value)}><Icon name="plus" size={12} /><input type="color" aria-label="Any color" value={/^#[0-9a-f]{6}$/i.test(value ?? '') ? value : '#e0a526'} onChange={e => onPick(e.target.value, false)} /></label>
    </div>
  )
}
export function ColorButton({ value, onPick, label = 'Color' }: { value?: string; onPick: (hex: string) => void; label?: string }) {
  return <Popover label={label} button={<i className="pl-dot" style={tint(value)} />}>{close => <StockPicker value={value} onPick={(h, done) => { onPick(h); if (done) close() }} />}</Popover>
}

export function Empty({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return <div className="pl-empty"><h2>{title}</h2><p>{children}</p>{action}</div>
}

/** Announce changes that only show visually. */
export function useAnnouncer(): [ReactNode, (msg: string) => void] {
  const [msg, setMsg] = useState('')
  return [<div key="live" className="pl-sr" role="status" aria-live="polite">{msg}</div>, setMsg]
}
