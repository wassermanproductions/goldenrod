import { useEffect, useMemo, useRef, useState } from 'react'
import type { ScriptNote } from '@core/model'
import { useApp } from '../../state/store'
import { useDerived } from '../../state/derived'
import { deleteNote, jumpTo, newNote, noteAnchor, NOTE_CATEGORIES, setNote } from '../../state/actions'
import { runCommand } from '../../commands'
import { keysFor } from '../../keys'
import { Button, CommitInput, cx, Empty, IconButton, plural, Search, Select, Swatches } from '../common'
import { openMenu } from '../menu'

export function NoteCard({ note, open, onOpen, bare }: { note: ScriptNote; open: boolean; onOpen: (v: boolean) => void; bare?: boolean }) {
  const elements = useApp(s => s.doc!.elements)
  const layout = useDerived(s => s.layout)
  const at = useMemo(() => (note.general ? null : noteAnchor(useApp.getState().doc!, note.id)), [elements, note.id, note.general])
  const ref = useRef<HTMLDivElement>(null)
  const categories = [...new Set([...NOTE_CATEGORIES, note.category])].filter(Boolean)
  const page = at && layout?.pageOf.get(at.elementId)
  return <div ref={ref} className={cx(!bare && 'g-card')} data-open={open} data-note={note.id}>
    <div className="g-row" style={{ alignItems: 'flex-start' }}>
      <i className="g-dot" style={{ background: note.color, marginTop: 5 }} />
      <button type="button" className="g-grow" aria-expanded={open} onClick={() => { if (at) jumpTo(at.elementId, at); if (!at || open) onOpen(!open) }} onDoubleClick={() => onOpen(true)}>
        <strong style={{ fontWeight: 600, textDecoration: note.resolved ? 'line-through' : undefined, color: note.resolved ? 'var(--muted)' : undefined, overflowWrap: 'anywhere' }}>{note.title || note.text.split('\n')[0].slice(0, 60) || 'New note'}</strong>
        <span className="g-hint" style={{ display: 'block', fontSize: 11.5 }}>{[note.category, note.general ? 'Whole script' : page ? `Page ${page}` : 'No longer in the text', note.author].filter(Boolean).join(', ')}</span>
      </button>
      <IconButton s="sm" icon="check" label={note.resolved ? 'Reopen' : 'Resolve'} aria-pressed={note.resolved} onClick={() => setNote(note.id, { resolved: !note.resolved })} />
      {!open && <IconButton s="sm" icon="edit" label="Edit note" onClick={() => onOpen(true)} />}
    </div>
    {!open && note.title && note.text && <p style={{ margin: '4px 0 0 17px', color: 'var(--ink-2)', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere' }}>{note.text}</p>}
    {open && <div className="g-stack" style={{ gap: 8, marginTop: 10 }}>
      <CommitInput value={note.title} placeholder="Title" aria-label="Note title" onCommit={title => setNote(note.id, { title })} />
      <CommitInput multiline spellCheck value={note.text} placeholder="Write a note" aria-label="Note text" data-note-text onCommit={text => setNote(note.id, { text })} />
      <Select aria-label="Category" value={note.category} options={categories.map(c => [c, c] as const)} onChange={category => setNote(note.id, { category })} />
      <Swatches value={note.color} custom={false} onChange={c => c && setNote(note.id, { color: c })} />
      <div className="g-row"><Button s="sm" onClick={() => onOpen(false)}>Done</Button><span className="g-grow" /><Button s="sm" v="danger" onClick={() => { deleteNote(note.id); useApp.getState().toast('Note deleted') }}>Delete</Button></div>
    </div>}
  </div>
}

export function NotesTab() {
  const notes = useApp(s => s.doc!.notes)
  const elements = useApp(s => s.doc!.elements)
  const [q, setQ] = useState('')
  const [category, setCategory] = useState('')
  const [state, setState] = useState<'open' | 'resolved' | 'all'>('open')
  const [open, setOpen] = useState<string | null>(null)
  const edit = (id: string) => { setOpen(id); setState(s => (s === 'resolved' ? 'open' : s)); setCategory(''); setQ('')
    requestAnimationFrame(() => requestAnimationFrame(() => { const t = document.querySelector<HTMLElement>(`[data-note="${id}"] [data-note-text]`); t?.scrollIntoView({ block: 'center' }); t?.focus() })) }
  useEffect(() => { const on = (e: Event) => edit((e as CustomEvent<string>).detail); addEventListener('goldenrod:edit-note', on); return () => removeEventListener('goldenrod:edit-note', on) }, [])
  const order = useMemo(() => { const m = new Map<string, number>(); elements.forEach((e, i) => e.runs.forEach(r => { if (r.note && !m.has(r.note)) m.set(r.note, i) })); return m }, [elements])
  const t = q.trim().toLowerCase()
  const list = notes.filter(n => (state === 'all' || n.resolved === (state === 'resolved')) && (!category || n.category === category) && (!t || [n.title, n.text, n.author, n.category].join(' ').toLowerCase().includes(t)))
    .sort((a, b) => (a.general ? -1 : order.get(a.id) ?? 1e9) - (b.general ? -1 : order.get(b.id) ?? 1e9))
  const cats = [...new Set(notes.map(n => n.category))].filter(Boolean)
  return <>
    <div className="g-nav-tools">
      <Search value={q} onChange={setQ} placeholder="Find a note" />
      <IconButton icon="filter" label="Filter notes" aria-haspopup="menu" aria-pressed={!!category || state !== 'open'} onClick={e => openMenu(e.currentTarget, [
        ...([['open', 'Open'], ['resolved', 'Resolved'], ['all', 'All']] as const).map(([k, label]) => ({ label, checked: state === k, run: () => setState(k) })),
        cats.length > 0 && { sep: true }, cats.length > 0 && { label: 'Every category', checked: !category, run: () => setCategory('') }, ...cats.map(c => ({ label: c, checked: category === c, run: () => setCategory(c) }))])} />
      <IconButton icon="plus" label="Note about the whole script" onClick={() => { const n = newNote({ general: true }); useApp.getState().update(d => ({ ...d, notes: [...d.notes, n] })); edit(n.id) }} />
    </div>
    <div className="g-scroll">
      {!list.length ? (notes.length ? <Empty icon="note" title={state === 'open' && !t && !category ? 'All notes resolved' : 'No notes match'} />
        : <Empty icon="note" title="No notes yet" action={<Button s="sm" onClick={() => runCommand('ins.note')}>Add note</Button>}>Select some words and press {keysFor('ins.note')} to leave a note on them.</Empty>)
        : <div className="g-cards">{list.map(n => <NoteCard key={n.id} note={n} open={open === n.id} onOpen={v => setOpen(v ? n.id : null)} />)}</div>}
    </div>
    <div className="g-nav-foot"><span>{plural(notes.filter(n => !n.resolved).length, 'open note')}</span></div>
  </>
}
