/** Dialog frame: focus trap, Escape, Return for the primary button, focus restore. */
import { useId, useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { IconButton } from '../ui/common'
import { useApp } from '../state/store'

export const closeDialog = () => useApp.getState().set({ dialog: null })
const FOCUSABLE = 'button:not(:disabled):not([tabindex="-1"]), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]'

export function Dialog({ title, about, width = 560, height, footer, children, flush, onClose = closeDialog, bare, label }: {
  title?: string; about?: ReactNode; width?: number; height?: number; footer?: ReactNode; children: ReactNode; flush?: boolean; onClose?: () => void; bare?: boolean; label?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const id = useId()
  const closeRef = useRef(onClose); closeRef.current = onClose
  // Before paint, so the first key pressed can never land in the script behind.
  useLayoutEffect(() => {
    const back = document.activeElement as HTMLElement | null
    const root = ref.current!
    if (!root.contains(document.activeElement)) {
      const first = root.querySelector<HTMLElement>('[autofocus], [data-autofocus]') ?? root.querySelector<HTMLElement>('.g-dbody input:not([type=color]):not([type=checkbox]), .g-dbody textarea') ?? root
      first.focus({ preventScroll: true })
    }
    return () => { setTimeout(() => {
      const now = document.activeElement
      if ((now && now !== document.body) || document.querySelector('.g-dialog')) return
      if (back?.isConnected && back !== document.body) back.focus({ preventScroll: true })
      else useApp.getState().editor?.focus()
    }) }
  }, [])
  // A button that removes its own row takes the focus with it. Keep it here, or Escape and Tab stop working.
  useLayoutEffect(() => { const now = document.activeElement; if (!now || now === document.body) ref.current!.focus({ preventScroll: true }) })
  return <div className="g-scrim" onPointerDown={e => { if (e.target === e.currentTarget) { e.preventDefault(); closeRef.current() } }}>
    <div ref={ref} className="g-dialog" role="dialog" aria-modal="true" aria-labelledby={title ? id : undefined} aria-label={title ? undefined : label} tabIndex={-1}
      style={{ maxWidth: width, height }} onKeyDown={e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return closeRef.current() }
        if (e.key === 'Enter' && !e.defaultPrevented && !e.nativeEvent.isComposing) {
          const t = e.target as HTMLElement
          if (!/^(BUTTON|A|TEXTAREA)$/.test(t.tagName) && !t.isContentEditable) {
            const primary = ref.current!.querySelector<HTMLButtonElement>('.g-dfoot .g-btn[data-v="primary"]:not(:disabled)')
            if (primary) { e.preventDefault(); if (t instanceof HTMLInputElement) { t.blur(); t.focus() } primary.click() }
          }
        }
        if (e.key === 'Tab') {
          const list = [...ref.current!.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(n => n.offsetParent !== null)
          if (!list.length) return
          const first = list[0], last = list[list.length - 1], now = document.activeElement
          if (e.shiftKey ? now === first || now === ref.current : now === last) { e.preventDefault(); (e.shiftKey ? last : first).focus() }
        }
      }}>
      {!bare && <header className="g-dhead"><div className="g-grow"><h2 id={id}>{title}</h2>{about && <p>{about}</p>}</div><IconButton icon="close" label="Close" onClick={() => closeRef.current()} /></header>}
      {bare ? children : <div className="g-dbody" data-flush={flush || undefined}>{children}</div>}
      {footer && <footer className="g-dfoot">{footer}</footer>}
    </div>
  </div>
}
