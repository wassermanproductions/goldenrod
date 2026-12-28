/** Goes through tracked changes or format check results one at a time, with the script still in reach. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { checkFormat, fixAll } from '@core/check'
import { useApp } from '../state/store'
import { useDerived } from '../state/derived'
import { asRevised } from '../dialogs/importDraft'
import { runCommand } from '../commands'
import { Icon } from '../icons'
import { Button, IconButton, plural, Toggle } from './common'
import { ago } from './Home'

interface Item {
  id: string
  elementId: string
  text: string
  hint: string
  tone: string
  spot: { change: string } | { line: string }
  icon?: string
  struck?: boolean
  /** Shown on the Fix button. Missing when only the writer can put it right. */
  fix?: string
}
type Kind = 'changes' | 'check'
/** Rows drawn on each side of the current one when the list is open. */
const AROUND = 100
const TONE = { error: ['Problem', 'var(--danger)'], warning: ['Check', 'var(--accent-text)'], info: ['Suggestion', 'var(--muted)'] } as const

function read(kind: Kind): Item[] {
  const { doc, editor } = useApp.getState()
  if (!doc) return []
  if (kind === 'check') return checkFormat(doc).map(i => ({ id: i.id, elementId: i.elementId, text: i.message, hint: TONE[i.severity][0], tone: TONE[i.severity][1],
    spot: { line: i.elementId }, icon: i.severity === 'info' ? 'info' : 'warning', fix: i.fix && (i.fixLabel ?? 'Fix') }))
  return (editor?.changes() ?? []).map(c => ({ id: c.id, elementId: c.elementId, text: c.text.trim() ? c.text.slice(0, 220) : 'Line break or space', spot: { change: c.id },
    hint: `${c.kind === 'ins' ? 'Added' : 'Deleted'}${c.author && ` by ${c.author}`}, ${ago(c.at).toLowerCase()}`, tone: c.kind === 'ins' ? 'var(--ok)' : 'var(--danger)', struck: c.kind === 'del' }))
}

export function ReviewBar({ kind }: { kind: Kind }) {
  const editor = useApp(s => s.editor), doc = useApp(s => s.doc!)
  const pageOf = useDerived(s => s.layout?.pageOf)
  const [all, setAll] = useState<Item[]>(() => read(kind))
  const [ignored, setIgnored] = useState<string[]>([])
  const [open, setOpen] = useState(false)
  // The place in the list is kept as well as the item, so the next one takes over when an item goes.
  const [at, setAt] = useState<{ id: string | null; index: number }>(() => {
    const { doc, selection } = useApp.getState()
    const order = new Map(doc!.elements.map((e, i) => [e.id, i])), here = order.get(selection.elementId ?? '') ?? 0
    return { id: null, index: Math.max(0, all.findIndex(i => order.get(i.elementId)! >= here)) }
  })
  const list = useMemo(() => all.filter(i => !ignored.includes(i.id)), [all, ignored])
  const known = at.id ? list.findIndex(i => i.id === at.id) : -1
  const index = known >= 0 ? known : Math.min(at.index, list.length - 1)
  const item = list[index] as Item | undefined
  const root = useRef<HTMLElement>(null), main = useRef<HTMLButtonElement>(null), next = useRef<HTMLButtonElement>(null), done = useRef<HTMLButtonElement>(null)
  const acted = useRef(false)

  const refresh = () => setAll(read(kind))
  // Typing goes on beside the bar, so a long script is only read again once it pauses.
  useEffect(() => { const t = setTimeout(refresh, 250); return () => clearTimeout(t) }, [doc, editor])
  useEffect(() => { setAt(a => (a.id === (item?.id ?? null) && a.index === Math.max(0, index) ? a : { id: item?.id ?? null, index: Math.max(0, index) })) }, [item?.id, index])
  const home = () => [main.current, next.current, done.current].find(b => b && !b.disabled)?.focus({ preventScroll: true })
  // Before paint, so the first key pressed cannot land in the script.
  useLayoutEffect(() => { home(); addEventListener('goldenrod:review', home); return () => removeEventListener('goldenrod:review', home) }, [])
  // Scroll only when the writer moves through the list, never while they are typing somewhere else.
  const shown = useRef('')
  useEffect(() => {
    const show = !!item && shown.current !== item.id && !root.current?.ownerDocument.activeElement?.closest('.ProseMirror')
    shown.current = item?.id ?? ''
    editor?.spot(item?.spot ?? null, show ? 'show' : 'mark')
  }, [editor, item?.id, list])
  // The open list covers part of the page, so make sure the place is still in view.
  useEffect(() => { if (open && item) requestAnimationFrame(() => editor?.spot(item.spot, 'show')) }, [open])
  useEffect(() => () => useApp.getState().editor?.spot(null), [])

  // A button that removes its own item can take the focus with it.
  useLayoutEffect(() => {
    if (!acted.current) return
    acted.current = false
    const now = document.activeElement as HTMLButtonElement | null
    if (!now || now === document.body || now.disabled) home()
  })

  const act = (fn: () => void) => { acted.current = true; fn(); useApp.getState().editor?.flush(); setAt({ id: null, index: Math.max(0, index) }); refresh() }
  const step = (d: 1 | -1) => { if (list.length) { const i = (index + d + list.length) % list.length; setAt({ id: list[i].id, index: i }) } }
  const visit = () => { if (item) editor?.spot(item.spot, 'select'); editor?.focus() }
  const close = () => { visit(); useApp.getState().set({ review: null }) }
  const resolve = (ok: boolean) => item && act(() => editor?.resolveChange(item.id, ok))
  const resolveAll = (ok: boolean) => act(() => editor?.resolveChange('all', ok))
  const fix = (ids: string[], loud = false) => act(() => {
    // Looked up again by name, because the script may have moved on since the list was read.
    useApp.getState().update(d => asRevised(d, loud ? fixAll(d, ids) : checkFormat(d).find(i => i.id === ids[0])?.fix?.(d) ?? d))
    if (loud) useApp.getState().toast(`Fixed ${plural(ids.length, 'issue')}`, 'success')
  })
  const ignore = () => { if (item) { acted.current = true; setIgnored(l => [...l, item.id]); setAt({ id: null, index }) } }
  const fixable = list.filter(i => i.fix)
  const changes = kind === 'changes', name = changes ? 'Review changes' : 'Format check'
  const keys: Record<string, (() => void) | undefined> = {
    ArrowRight: () => step(1), ArrowDown: () => step(1), ArrowLeft: () => step(-1), ArrowUp: () => step(-1),
    ...(changes ? { a: () => resolve(true), r: () => resolve(false) } : { f: item?.fix ? () => fix([item.id]) : undefined, i: ignore }),
  }
  const row = (i: Item) => {
    const page = pageOf?.get(i.elementId)
    return <>{i.icon && <Icon name={i.icon} style={{ color: i.tone }} />}
      <span className="g-ellipsis" style={changes ? { fontFamily: 'var(--font-script)', color: i.tone, textDecoration: i.struck ? 'line-through' : 'underline' } : undefined}>{i.text}</span>
      <span className="g-hint g-ellipsis">{i.hint}{page && `, page ${page}`}</span></>
  }
  const from = Math.max(0, index - AROUND)
  return <section ref={root} className="g-review" aria-label={name} onKeyDown={e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return close() }
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
    const run = keys[e.key.length === 1 ? e.key.toLowerCase() : e.key]
    if (run) { e.preventDefault(); e.stopPropagation(); run() }
  }}>
    <div className="g-review-bar">
      <strong style={{ fontWeight: 600, marginRight: 2 }}>{name}</strong>
      <IconButton s="sm" icon="chevronLeft" label="Previous" data-keys="←" disabled={!list.length} onClick={() => step(-1)} />
      <span className="g-review-n" aria-hidden="true">{list.length ? `${(index + 1).toLocaleString()} of ${list.length.toLocaleString()}` : 'None'}</span>
      <IconButton ref={next} s="sm" icon="chevronRight" label="Next" data-keys="→" disabled={!list.length} onClick={() => step(1)} />
      <span className="g-sr" role="status">{item ? `${index + 1} of ${list.length}. ${item.hint}: ${item.text}` : ''}</span>
      {item ? <button type="button" className="g-review-item" data-tip="Edit here" onClick={visit}>{row(item)}</button>
        : <span className="g-review-item g-muted">{!changes ? (all.length ? 'Nothing else to look at' : 'The format looks right') : `Nothing to review. ${doc.trackChanges ? 'New edits are listed here.' : 'Turn on Track changes to record edits.'}`}</span>}
      {changes ? <>
        {item && <><Button s="sm" data-tip="Reject" data-keys="R" onClick={() => resolve(false)}>Reject</Button><Button ref={main} s="sm" v="primary" data-tip="Accept" data-keys="A" onClick={() => resolve(true)}>Accept</Button>
          <Button s="sm" v="quiet" onClick={() => resolveAll(false)}>Reject all</Button><Button s="sm" v="quiet" onClick={() => resolveAll(true)}>Accept all</Button></>}
        <Toggle label="Track changes" checked={doc.trackChanges} onChange={() => runCommand('prod.trackChanges')} />
      </> : item && <><Button s="sm" data-tip="Ignore" data-keys="I" onClick={ignore}>Ignore</Button>
        <Button ref={main} s="sm" v="primary" data-tip={item.fix ? 'Fix' : 'This one needs your own judgment'} data-keys={item.fix ? 'F' : undefined} disabled={!item.fix} onClick={() => fix([item.id])}>{item.fix ?? 'Fix'}</Button>
        <Button s="sm" v="quiet" disabled={!fixable.length} onClick={() => fix(fixable.map(i => i.id), true)}>Fix all{fixable.length ? ` (${fixable.length.toLocaleString()})` : ''}</Button></>}
      {list.length > 1 && <IconButton s="sm" icon="scenes" label={open ? 'Hide list' : 'Show list'} aria-expanded={open} aria-pressed={open} onClick={() => setOpen(o => !o)} />}
      <IconButton ref={done} s="sm" icon="close" label="Close" data-keys="Esc" onClick={close} />
    </div>
    {open && list.length > 1 && <ul className="g-review-list" aria-label={plural(list.length, changes ? 'change' : 'result')}>
      {from > 0 && <li className="g-hint" style={{ padding: '4px 8px' }}>{from.toLocaleString()} earlier</li>}
      {list.slice(from, index + AROUND + 1).map((i, n) => <li key={i.id}><button type="button" className="g-review-item" aria-current={from + n === index || undefined} ref={from + n === index ? el => el?.scrollIntoView({ block: 'nearest' }) : undefined} onClick={() => setAt({ id: i.id, index: from + n })}>{row(i)}</button></li>)}
      {index + AROUND + 1 < list.length && <li className="g-hint" style={{ padding: '4px 8px' }}>{(list.length - index - AROUND - 1).toLocaleString()} more</li>}
    </ul>}
  </section>
}
