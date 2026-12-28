import { useMemo, useState } from 'react'
import { uid } from '@core/model'
import { useApp } from '../../state/store'
import { anchorOf, deleteTag, jumpTo, setTag } from '../../state/actions'
import { runCommand } from '../../commands'
import { Button, CommitInput, Empty, IconButton, PALETTE, plural, Search, Swatches } from '../common'
import { openMenu } from '../menu'

export function useTagUses() {
  const elements = useApp(s => s.doc!.elements)
  return useMemo(() => { const m = new Map<string, number>(); for (const e of elements) { const seen = new Set<string>(); for (const r of e.runs) for (const t of r.tags ?? []) if (!seen.has(t)) { seen.add(t); m.set(t, (m.get(t) ?? 0) + 1) } } return m }, [elements])
}
export function TagsTab() {
  const tags = useApp(s => s.doc!.tags)
  const cats = useApp(s => s.doc!.tagCategories)
  const uses = useTagUses()
  const [q, setQ] = useState('')
  const [all, setAll] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const update = useApp(s => s.update)
  const t = q.trim().toLowerCase()
  const groups = cats.map(c => ({ c, tags: tags.filter(x => x.categoryId === c.id && (!t || x.label.toLowerCase().includes(t) || c.name.toLowerCase().includes(t))).sort((a, b) => a.label.localeCompare(b.label)) })).filter(g => g.tags.length || (all && !t))
  const setCat = (id: string, patch: { name?: string; color?: string }) => update(d => ({ ...d, tagCategories: d.tagCategories.map(c => (c.id === id ? { ...c, ...patch } : c)) }), { key: 'cat' + id })
  const jump = (id: string) => { const s = useApp.getState(); const a = anchorOf(s.doc!, r => !!r.tags?.includes(id), s.selection.elementId); if (a) jumpTo(a.elementId, a) }
  return <>
    <div className="g-nav-tools">
      <Search value={q} onChange={setQ} placeholder="Find a tag" />
      <IconButton icon="eye" label={all ? 'Hide empty categories' : 'Show every category'} aria-pressed={all} onClick={() => setAll(!all)} />
      <IconButton icon="plus" label="Add category" onClick={() => { const id = uid('c'); update(d => ({ ...d, tagCategories: [...d.tagCategories, { id, name: 'New category', color: PALETTE[d.tagCategories.length % 9][0] }] })); setAll(true); setQ(''); setEditing(id) }} />
    </div>
    <div className="g-scroll" style={{ paddingBottom: 12 }}>
      {!groups.length && (tags.length ? <Empty icon="search" title="No tags match" /> : <Empty icon="tag" title="Nothing tagged yet" action={<Button s="sm" onClick={() => runCommand('ins.tag')}>Tag selection</Button>}>Select a prop, a vehicle or an extra in the script and tag it for the breakdown.</Empty>)}
      {groups.map(({ c, tags }) => <section key={c.id}>
        <div className="g-group">
          <button type="button" aria-label={`Color of ${c.name}`} data-tip="Change color" style={{ width: 24, height: 24, margin: '-4px -6px', display: 'grid', placeItems: 'center', flex: 'none' }} onClick={e => openMenu(e.currentTarget, [{ node: () => <Swatches value={c.color} onChange={v => { if (v) setCat(c.id, { color: v }) }} /> }])}><i className="g-dot" style={{ background: c.color, width: 11, height: 11 }} /></button>
          {editing === c.id ? <CommitInput autoFocus aria-label="Category name" value={c.name} onFocus={e => e.target.select()} onBlurCapture={() => setTimeout(() => setEditing(null))} onCommit={v => v.trim() && setCat(c.id, { name: v.trim() })} />
            : <span className="g-grow g-ellipsis" onDoubleClick={() => setEditing(c.id)}>{c.name}</span>}
          <span className="g-hint">{tags.length || ''}</span>
          <IconButton s="sm" icon="dots" label={`${c.name} options`} aria-haspopup="menu" onClick={e => openMenu(e.currentTarget, [
            { label: 'Rename', icon: 'edit', run: () => setEditing(c.id) },
            { label: 'Add item', icon: 'plus', run: () => { const id = uid('t'); update(d => ({ ...d, tags: [...d.tags, { id, categoryId: c.id, label: 'New item' }] })); setEditing(id) } },
            { sep: true }, { label: 'Delete category', icon: 'trash', danger: true, disabled: tags.length > 0, hint: tags.length ? 'Not empty' : undefined, run: () => update(d => ({ ...d, tagCategories: d.tagCategories.filter(x => x.id !== c.id) })) }])} />
        </div>
        {tags.map(x => <div key={x.id} className="g-line" style={{ paddingLeft: 22 }}>
          {editing === x.id ? <CommitInput autoFocus aria-label="Tag name" value={x.label} onFocus={e => e.target.select()} onBlurCapture={() => setTimeout(() => setEditing(null))} onCommit={v => v.trim() && setTag(x.id, { label: v.trim() })} />
            : <button type="button" className="g-ellipsis" data-tip={uses.get(x.id) ? 'Go to next use' : undefined} onClick={() => jump(x.id)} onDoubleClick={() => setEditing(x.id)}>{x.label}</button>}
          <span className="g-hint">{uses.get(x.id) ?? 0}</span>
          <IconButton s="sm" icon="dots" label={`${x.label} options`} aria-haspopup="menu" onClick={e => { const at = e.currentTarget; openMenu(at, [
            { label: 'Go to next use', icon: 'chevronRight', disabled: !uses.get(x.id), run: () => jump(x.id) }, { label: 'Rename', icon: 'edit', run: () => setEditing(x.id) },
            { label: 'Move to category…', icon: 'swap', run: () => { setTimeout(() => openMenu(at, [{ head: `Move “${x.label}” to` }, ...cats.map(k => ({ label: k.name, dot: k.color, checked: undefined, run: () => setTag(x.id, { categoryId: k.id }) }))])) } },
            { sep: true }, { label: 'Delete tag', icon: 'trash', danger: true, run: () => deleteTag(x.id) }]) }} />
        </div>)}
        {!tags.length && <p className="g-hint" style={{ padding: '2px 12px 4px 31px' }}>Empty</p>}
      </section>)}
    </div>
    <div className="g-nav-foot"><span>{plural(tags.length, 'tagged item')}</span><button type="button" style={{ color: 'var(--accent-text)' }} onClick={() => runCommand('tools.reports', { report: 'tags' })}>Breakdown report</button></div>
  </>
}
