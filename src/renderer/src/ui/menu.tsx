/** One menu for dropdowns and context menus. Call openMenu from an event handler. */
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { create } from 'zustand'
import { Icon } from '../icons'

export type MenuItem =
  | { label: string; icon?: string; dot?: string; hint?: string; checked?: boolean; danger?: boolean; disabled?: boolean; run: () => void }
  | { label: string; icon?: string; sub: MenuItem[] }
  | { sep: true } | { head: string } | { node: (close: () => void) => ReactNode } | false | null | undefined
interface MenuState { items: MenuItem[]; x: number; y: number; anchor: HTMLElement | null; above: number; back: HTMLElement | null }
const useMenu = create<{ menu: MenuState | null }>(() => ({ menu: null }))

export function openMenu(at: { clientX: number; clientY: number } | HTMLElement, items: MenuItem[]) {
  const back = document.activeElement as HTMLElement | null
  if (at instanceof HTMLElement) {
    if (useMenu.getState().menu?.anchor === at) return closeMenu()
    const r = at.getBoundingClientRect()
    useMenu.setState({ menu: { items, x: r.left, y: r.bottom + 4, above: r.top - 4, anchor: at, back } })
  } else useMenu.setState({ menu: { items, x: at.clientX, y: at.clientY, above: at.clientY, anchor: null, back } })
}
export function closeMenu() {
  const m = useMenu.getState().menu
  if (!m) return
  useMenu.setState({ menu: null })
  if (m.back?.isConnected) m.back.focus({ preventScroll: true })
}

export function MenuHost() {
  const menu = useMenu(s => s.menu)
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const n = ref.current
    if (!menu || !n) return
    const w = n.offsetWidth, h = n.offsetHeight
    n.style.left = Math.max(8, Math.min(menu.x, innerWidth - w - 8)) + 'px'
    n.style.top = Math.max(8, menu.y + h > innerHeight - 8 ? (menu.above - h > 8 ? menu.above - h : innerHeight - h - 8) : menu.y) + 'px'
    if (menu.anchor) menu.anchor.dataset.open = 'true'
    const checked = n.querySelector<HTMLElement>('[aria-checked="true"]') ?? n.querySelector<HTMLElement>('button:not(:disabled)')
    ;(checked ?? n).focus({ preventScroll: true })
    return () => { if (menu.anchor) delete menu.anchor.dataset.open }
  }, [menu])
  useEffect(() => {
    if (!menu) return
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node) && !menu.anchor?.contains(e.target as Node)) useMenu.setState({ menu: null }) }
    const gone = () => useMenu.setState({ menu: null })
    addEventListener('pointerdown', down, true); addEventListener('resize', gone); addEventListener('blur', gone)
    return () => { removeEventListener('pointerdown', down, true); removeEventListener('resize', gone); removeEventListener('blur', gone) }
  }, [menu])
  if (!menu) return null
  return <MenuList items={menu.items} level={0} listRef={ref} onEscape={closeMenu} />
}

/** One level of a menu. Submenus open on hover, click, Return or the right arrow. */
function MenuList({ items: all, level, listRef, onEscape, label }: { items: MenuItem[]; level: number; listRef: React.RefObject<HTMLDivElement | null>; onEscape: () => void; label?: string }) {
  const [open, setOpen] = useState<{ i: number; keyboard: boolean } | null>(null)
  const timer = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  const items = all.filter(Boolean) as Exclude<MenuItem, false | null | undefined>[]
  const icons = items.some(i => 'label' in i && (i.icon || ('run' in i && (i.dot || i.checked !== undefined))))
  const own = () => [...listRef.current!.children].flatMap(n => (n instanceof HTMLElement && n.matches('button:not(:disabled)') ? [n] : n instanceof HTMLElement && !n.matches('[role=menu]') ? [...n.querySelectorAll<HTMLElement>('button:not(:disabled)')] : []))
  const hover = (i: number | null) => { clearTimeout(timer.current); timer.current = window.setTimeout(() => setOpen(i === null ? null : { i, keyboard: false }), 120) }
  return <div ref={listRef} className="g-menu" role="menu" aria-label={label} tabIndex={-1} onKeyDown={e => {
    e.stopPropagation()
    if (e.key === 'Tab') { e.preventDefault(); return closeMenu() }
    if (e.key === 'Escape' || (e.key === 'ArrowLeft' && level)) { e.preventDefault(); return onEscape() }
    const list = own(), at = list.indexOf(document.activeElement as HTMLElement)
    const go = (i: number) => { e.preventDefault(); setOpen(null); list[(i + list.length) % list.length]?.focus() }
    if (e.key === 'ArrowDown') go(at + 1)
    else if (e.key === 'ArrowUp') go(at < 0 ? -1 : at - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(-1)
    else if (e.key === 'ArrowRight' && (document.activeElement as HTMLElement | null)?.dataset.sub) { e.preventDefault(); setOpen({ i: +(document.activeElement as HTMLElement).dataset.sub!, keyboard: true }) }
    else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && e.key !== ' ') [...list.slice(at + 1), ...list.slice(0, at + 1)].find(b => b.textContent?.trim().toLowerCase().startsWith(e.key.toLowerCase()))?.focus()
  }}>
    {items.map((it, i) => {
      if ('sep' in it) return <div key={i} className="g-msep" role="separator" />
      if ('head' in it) return <div key={i} className="g-mhead">{it.head}</div>
      if ('node' in it) return <Fragment key={i}>{it.node(closeMenu)}</Fragment>
      if ('sub' in it) return <Fragment key={i}>
        <button type="button" className="g-mi" role="menuitem" aria-haspopup="menu" aria-expanded={open?.i === i} data-sub={String(i)} data-open={open?.i === i || undefined}
          onPointerEnter={e => { e.currentTarget.focus({ preventScroll: true }); hover(i) }} onClick={e => setOpen({ i, keyboard: e.detail === 0 })}>
          {icons && (it.icon ? <Icon name={it.icon} /> : <span className="g-mi-slot" />)}<span className="g-ellipsis">{it.label}</span><Icon name="chevronRight" size={12} style={{ marginLeft: 'auto' }} /></button>
        {open?.i === i && <SubMenu item={it} level={level + 1} keyboard={open.keyboard} parent={listRef} index={i} close={() => { setOpen(null); listRef.current?.querySelector<HTMLElement>(`:scope > [data-sub="${i}"]`)?.focus() }} />}
      </Fragment>
      return <button key={i} type="button" className="g-mi" role={it.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={it.checked} disabled={it.disabled}
        data-danger={it.danger || undefined} onPointerEnter={e => { e.currentTarget.focus({ preventScroll: true }); hover(null) }} onClick={() => { closeMenu(); it.run() }}>
        {icons && (it.icon || it.checked ? <Icon name={it.icon ?? 'check'} /> : <span className="g-mi-slot">{it.dot && <i className="g-dot" style={{ background: it.dot }} />}</span>)}
        <span className="g-ellipsis">{it.label}</span>{it.hint && <small>{it.hint}</small>}
      </button>
    })}
  </div>
}
function SubMenu({ item, level, keyboard, parent, index, close }: { item: { label: string; sub: MenuItem[] }; level: number; keyboard: boolean; parent: React.RefObject<HTMLDivElement | null>; index: number; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const n = ref.current!, host = parent.current!, row = host.querySelector(`:scope > [data-sub="${index}"]`)!.getBoundingClientRect(), box = host.getBoundingClientRect()
    n.style.left = (box.right + n.offsetWidth > innerWidth - 8 ? Math.max(8, box.left - n.offsetWidth + 2) : box.right - 3) + 'px'
    n.style.top = Math.max(8, Math.min(row.top - 6, innerHeight - n.offsetHeight - 8)) + 'px'
  }, [index])
  useEffect(() => { if (keyboard) ref.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus() }, [keyboard, index])
  return <MenuList items={item.sub} level={level} listRef={ref} onEscape={close} label={item.label} />
}
