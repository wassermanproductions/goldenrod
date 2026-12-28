/** Starting a script from a template, and saving one's own. */
import { useCallback, useEffect, useState } from 'react'
import type { TemplateItem } from '@core/bridge'
import { uid } from '@core/model'
import { TEMPLATES, TEMPLATE_GROUPS, templateFromDocument } from '@core/templates'
import { useApp } from '../state/store'
import { exportTemplate, fromSaved, fromTemplate, importTemplate, start } from '../files'
import { Button, Check, CommitInput, Empty, Field, Input, Search } from '../ui/common'
import { Sheet } from '../ui/Home'
import { closeDialog, Dialog } from './Dialog'

function useSaved() {
  const [list, setList] = useState<TemplateItem[]>([])
  const refresh = useCallback(() => window.goldenrod.templates().then(setList, () => setList([])), [])
  useEffect(() => { void refresh() }, [refresh])
  return [list, refresh] as const
}
const failed = (e: unknown) => useApp.getState().toast(e instanceof Error ? e.message : String(e), 'error')
const savedOn = (at: string) => { const d = new Date(at); return Number.isNaN(+d) ? '' : `Saved ${d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}` }

export function TemplatesDialog() {
  const [q, setQ] = useState('')
  const [id, setId] = useState('screenplay')
  const [saved, refresh] = useSaved()
  const preferred = useApp(s => s.prefs.defaultTemplate), setPrefs = useApp(s => s.setPrefs)
  const t = q.trim().toLowerCase()
  const mine = saved.filter(x => !t || `${x.name} my templates`.toLowerCase().includes(t))
  const groups = TEMPLATE_GROUPS.map(g => ({ g, list: TEMPLATES.filter(x => x.group === g && (!t || `${x.name} ${x.blurb} ${g}`.toLowerCase().includes(t))) })).filter(x => x.list.length)
  const flat = groups.flatMap(g => g.list)
  const own = mine.find(x => x.id === id) ?? (flat.length ? undefined : mine[0])
  const chosen = own ? undefined : flat.find(x => x.id === id) ?? flat[0]
  const make = (which = own?.id ?? chosen?.id) => {
    if (!which) return
    const s = saved.find(x => x.id === which)
    closeDialog(); void start(() => (s ? fromSaved(s) : fromTemplate(which)))
  }
  const card = (key: string, name: string, blurb: string, sheet: React.ReactNode) => <button key={key} type="button" className="g-tpl" aria-pressed={(own ?? chosen)?.id === key} onClick={() => setId(key)} onDoubleClick={() => make(key)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); make(key) } }}>
    <span style={{ display: 'grid', gridTemplateColumns: '64px minmax(0,1fr)', gap: 10 }}>{sheet}<span><b style={{ display: 'block', overflowWrap: 'anywhere' }}>{name}</b><span className="g-hint" style={{ fontSize: 11.5, lineHeight: 1.35, display: 'block', marginTop: 2 }}>{blurb}</span></span></span>
  </button>
  const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(168px, 1fr))', gap: 16 }
  const rename = async (x: TemplateItem, name: string) => {
    if (!name.trim() || name.trim() === x.name) return
    try { await window.goldenrod.saveTemplate({ id: x.id, name: name.trim(), json: x.json }); await refresh() } catch (e) { failed(e) }
  }
  const remove = async (x: TemplateItem) => {
    const n = await window.goldenrod.confirm({ message: `Delete the template “${x.name}”?`, detail: 'Scripts already made from it are not affected. This cannot be undone.', buttons: ['Delete', 'Keep'], cancelId: 1 })
    if (n !== 0) return
    try { await window.goldenrod.deleteTemplate(x.id); if (preferred === x.id) setPrefs({ defaultTemplate: '' }); setId('screenplay'); await refresh() } catch (e) { failed(e) }
  }
  const bring = async () => { const x = await importTemplate(); if (x) { await refresh(); setQ(''); setId(x.id) } }
  return <Dialog title="New from template" width={880} height={660} footer={<><span className="g-grow">{own ? own.name : chosen?.blurb}</span><Button onClick={closeDialog}>Cancel</Button><Button v="primary" disabled={!own && !chosen} onClick={() => make()}>Create script</Button></>}>
    <div style={{ position: 'sticky', top: -4, background: 'var(--panel)', padding: '4px 0 12px', zIndex: 2, display: 'flex' }}><Search value={q} onChange={setQ} placeholder="Find a template" /></div>
    {(mine.length > 0 || !t) && <section className="g-sect" style={{ borderTop: 0, paddingTop: 0 }}><div className="g-row" style={{ marginBottom: 10 }}><h3 className="g-grow" style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>My templates</h3><Button s="sm" v="quiet" icon="import" onClick={() => void bring()}>Import a template…</Button></div>
      {mine.length ? <div style={grid}>{mine.map(x => card(x.id, x.name, x.id === preferred ? 'Used for new scripts' : savedOn(x.at), <Sheet json={x.json} />))}</div>
        : <p className="g-hint">Set up a script the way you like it, then choose File, Save as Template… to start others from it.</p>}
      {own && <div className="g-row g-wrap" role="group" aria-label={`Template ${own.name}`} style={{ gap: 8, marginTop: 14 }}>
        <span style={{ width: 220 }}><CommitInput key={own.id} aria-label="Template name" maxLength={120} value={own.name} onCommit={v => void rename(own, v)} /></span>
        <Check label="Use for new scripts" checked={preferred === own.id} onChange={on => setPrefs({ defaultTemplate: on ? own.id : '' })} />
        <span className="g-grow" /><Button s="sm" onClick={() => void exportTemplate(own)}>Export…</Button><Button s="sm" v="danger" onClick={() => void remove(own)}>Delete…</Button></div>}
    </section>}
    {!groups.length && !mine.length && <Empty icon="search" title="No templates match" />}
    {groups.map(({ g, list }) => <section key={g} className="g-sect" style={{ borderTop: 0, paddingTop: 0 }}><h3>{g}</h3>
      <div style={grid}>{list.map(x => card(x.id, x.name, x.blurb, <Sheet id={x.id} />))}</div></section>)}
  </Dialog>
}

export function SaveTemplateDialog() {
  const doc = useApp(s => s.doc!), setPrefs = useApp(s => s.setPrefs), preferred = useApp(s => s.prefs.defaultTemplate)
  const [saved] = useSaved()
  const [name, setName] = useState(() => (/^untitled/i.test(doc.title) ? '' : doc.title)), [text, setText] = useState(false), [use, setUse] = useState(false)
  const same = saved.find(x => x.name.toLowerCase() === name.trim().toLowerCase())
  const save = async () => {
    const s = useApp.getState()
    s.editor?.flush()
    try {
      const item = { id: same?.id ?? uid('t'), name: name.trim(), json: JSON.stringify(templateFromDocument(useApp.getState().doc!, { text })) }
      await window.goldenrod.saveTemplate(item)
      if (use) setPrefs({ defaultTemplate: item.id })
      closeDialog()
      s.toast(`Saved the template “${item.name}”.`, 'success', { label: 'Show templates', run: () => useApp.getState().set({ dialog: { id: 'templates' } }) })
    } catch (e) { failed(e) }
  }
  return <Dialog title="Save as template" about="Start other scripts with the same setup." footer={<><span className="g-grow" /><Button onClick={closeDialog}>Cancel</Button><Button v="primary" disabled={!name.trim()} onClick={() => void save()}>{same ? 'Replace template' : 'Save template'}</Button></>}>
    <div className="g-stack">
      <Field label="Name" hint={same ? 'You already have a template with this name. Saving replaces it.' : undefined}><Input data-autofocus maxLength={120} value={name} placeholder="My screenplay setup" onChange={e => setName(e.target.value)} /></Field>
      <p className="g-hint">Keeps the element styles, page layout, headers and footers, scene numbering, word lists, macros, tag categories and title page.</p>
      <Check label="Include the script’s text as starter text" checked={text} onChange={setText} />
      <Check label="Use for new scripts" checked={use || (!!same && same.id === preferred)} onChange={setUse} disabled={!!same && same.id === preferred} />
      <p className="g-hint">Notes, snapshots, revision marks and locked pages are never included.</p>
    </div>
  </Dialog>
}
