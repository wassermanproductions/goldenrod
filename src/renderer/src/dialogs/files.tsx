import { useEffect, useMemo, useState } from 'react'
import type { BackupItem } from '@core/bridge'
import { normalizeDocument, uid, type ScriptDocument, type Snapshot } from '@core/model'
import { TEMPLATES, TEMPLATE_GROUPS } from '@core/templates'
import { EXPORTS, type ExportFormat } from '@core/formats/index'
import { revisedPages } from '@core/revisions'
import { useApp } from '../state/store'
import { useDerived, wordsIn } from '../state/derived'
import { exportPdf, exportScript, fromTemplate, parseFile, printScript, start, type PdfChoices } from '../files'
import { Button, Check, CommitInput, Empty, Field, IconButton, Input, NumberInput, plural, Search, Segmented, Select } from '../ui/common'
import { ago, Sheet } from '../ui/Home'
import { closeDialog, Dialog } from './Dialog'

export function TemplatesDialog() {
  const [q, setQ] = useState('')
  const [id, setId] = useState('screenplay')
  const t = q.trim().toLowerCase()
  const groups = TEMPLATE_GROUPS.map(g => ({ g, list: TEMPLATES.filter(x => x.group === g && (!t || `${x.name} ${x.blurb} ${g}`.toLowerCase().includes(t))) })).filter(x => x.list.length)
  const flat = groups.flatMap(g => g.list)
  const chosen = flat.find(x => x.id === id) ?? flat[0]
  const make = (which = chosen?.id) => { if (which) { closeDialog(); void start(() => fromTemplate(which)) } }
  return <Dialog title="New from template" width={880} height={660} footer={<><span className="g-grow">{chosen?.blurb}</span><Button onClick={closeDialog}>Cancel</Button><Button v="primary" disabled={!chosen} onClick={() => make()}>Create script</Button></>}>
    <div style={{ position: 'sticky', top: -4, background: 'var(--panel)', padding: '4px 0 12px', zIndex: 2, display: 'flex' }}><Search value={q} onChange={setQ} placeholder="Find a template" /></div>
    {!groups.length && <Empty icon="search" title="No templates match" />}
    {groups.map(({ g, list }) => <section key={g} className="g-sect" style={{ borderTop: 0, paddingTop: 0 }}><h3>{g}</h3>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(168px, 1fr))', gap: 16 }}>
        {list.map(x => <button key={x.id} type="button" className="g-tpl" aria-pressed={chosen?.id === x.id} onClick={() => setId(x.id)} onDoubleClick={() => make(x.id)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); make(x.id) } }}>
          <span style={{ display: 'grid', gridTemplateColumns: '64px minmax(0,1fr)', gap: 10 }}><Sheet id={x.id} /><span><b style={{ display: 'block' }}>{x.name}</b><span className="g-hint" style={{ fontSize: 11.5, lineHeight: 1.35, display: 'block', marginTop: 2 }}>{x.blurb}</span></span></span>
        </button>)}
      </div></section>)}
  </Dialog>
}

const FORMATS: { id: string; label: string; blurb: string }[] = [{ id: 'pdf', label: 'PDF', blurb: 'Finished pages for reading, sending and printing.' }, ...EXPORTS]
/** What each format cannot carry, said before the file is sent to anyone. */
const LOSES: Record<string, string> = {
  fdx: 'Snapshots and writing goals stay in your Goldenrod file.',
  fountain: 'Colors, highlights, tags and revision marks are left out.',
  docx: 'Notes, tags and revision marks are left out.',
  rtf: 'Notes, tags and revision marks are left out.',
  txt: 'Words and layout only. Bold, colors, notes and tags are left out.',
  html: 'Notes, tags and revision marks are left out.',
  corkboard: 'Scenes and their cards only. Dialogue and formatting are left out.',
  'csv-dialogue': 'Dialogue only. Action and formatting are left out.',
}
export function ExportDialog({ arg }: { arg?: { format?: string; print?: boolean; pages?: 'revised' } }) {
  const doc = useApp(s => s.doc!)
  const layout = useDerived(s => s.layout)
  const print = !!arg?.print
  const [format, setFormat] = useState(arg?.format ?? 'pdf')
  const [busy, setBusy] = useState(false)
  const hasRev = doc.revisions.sets.length > 0
  const [range, setRange] = useState<'all' | 'range' | 'revised'>(arg?.pages === 'revised' && hasRev ? 'revised' : 'all')
  // Printed numbers, not a count: 9A and 9B do not make the last page higher. A label may cover several, as in 14-16.
  const numbers = useMemo(() => (layout?.pages ?? []).map(p => (p.label.match(/\d+/g) ?? ['0']).map(Number)), [layout])
  const last = Math.max(1, ...numbers.flat())
  const [from, setFrom] = useState(1), [to, setTo] = useState(last)
  const [wm, setWm] = useState(doc.watermark.enabled), [wmText, setWmText] = useState(doc.watermark.text)
  const [o, setO] = useState<PdfChoices>({ titlePage: doc.titlePage.visible, sceneNumbers: doc.numbering.enabled, revisionMarks: hasRev && doc.revisions.showMarks, pageColors: hasRev && doc.revisions.showPageColor, notes: false, theme: 'white', characterHighlights: false, headings: true })
  const opt = (k: keyof PdfChoices, label: string, disabled = false) => <Check label={label} disabled={disabled} checked={!!o[k] && !disabled} onChange={v => setO(s => ({ ...s, [k]: v }))} />
  const sets = doc.revisions.sets
  const [set, setSet] = useState(sets.some(s => s.id === doc.revisions.active) ? doc.revisions.active : 0)
  const revised = useMemo(() => (layout ? revisedPages(layout, set || undefined).length : 0), [layout, set])
  const inRange = numbers.filter(n => n[n.length - 1] >= from && n[0] <= to).length
  const valid = range !== 'range' || inRange > 0
  const go = async () => {
    setBusy(true)
    const choices: PdfChoices = { ...o, pages: range === 'range' ? { from, to } : range, ...(range === 'revised' && set ? { set } : {}), watermark: wm && wmText.trim() ? { text: wmText.trim(), opacity: doc.watermark.opacity } : null }
    const ok = print ? (await printScript(choices), true) : format === 'pdf' ? await exportPdf(choices) : await exportScript(format as ExportFormat)
    setBusy(false)
    if (ok) closeDialog()
  }
  const people = doc.characters.filter(c => c.highlight).length
  const tracked = useMemo(() => doc.elements.some(e => e.runs.some(r => r.change?.kind === 'del')), [doc.elements])
  return <Dialog title={print ? 'Print' : 'Export'} width={print ? 520 : 740} footer={<><span className="g-grow">{format === 'pdf' && range === 'revised' ? plural(revised, 'revised page') : range === 'range' && valid ? plural(inRange, 'page') : ''}</span><Button onClick={closeDialog}>Cancel</Button>
    <Button v="primary" disabled={busy || !valid || (range === 'revised' && !revised && format === 'pdf')} onClick={() => void go()}>{busy ? (print ? 'Preparing' : 'Exporting') : print ? 'Print…' : 'Export…'}</Button></>}>
    <div style={{ display: 'grid', gridTemplateColumns: print ? '1fr' : '260px minmax(0,1fr)', gap: 28 }}>
      {!print && <div role="radiogroup" aria-label="Format">{FORMATS.map(({ id: k, label: name }) => <button key={k} type="button" role="radio" aria-checked={format === k} aria-selected={format === k} className="g-item" data-autofocus={k === format || undefined} onClick={() => setFormat(k)}>{name}</button>)}</div>}
      <div className="g-stack" style={{ gap: 18 }}>
        {!print && <p className="g-muted">{FORMATS.find(f => f.id === format)!.blurb}</p>}
        {format !== 'pdf' && <div className="g-stack" style={{ gap: 6 }}><p>{LOSES[format]}</p>
          {tracked && <p>Text you deleted with tracking on is left out. Added text is included.</p>}
          <p className="g-muted">Your Goldenrod file is not changed.</p></div>}
        {format === 'pdf' && <>
          <div className="g-field"><span className="g-label">Pages</span>
            <Segmented label="Pages" value={range} onChange={setRange} options={[['all', 'All'], ['range', 'Range'], ...(hasRev ? [['revised', 'Revised only'] as const] : [])] as const} />
            {range === 'range' && <div className="g-row" style={{ marginTop: 6 }}><NumberInput aria-label="From page" value={from} min={1} onChange={n => setFrom(Math.round(n))} /><span>to</span><NumberInput aria-label="To page" value={to} min={1} onChange={n => setTo(Math.round(n))} /></div>}
            {range === 'revised' && sets.length > 1 && <div style={{ marginTop: 6 }}><Select aria-label="Revision set" value={String(set)} options={[...sets.map(s => [String(s.id), s.name] as const), ['0', 'Every set']]} onChange={v => setSet(+v)} /></div>}
            {!valid && <span className="g-hint" style={{ color: 'var(--danger)' }}>{from > to ? 'The first page must come before the last.' : `The script ends on page ${last}.`}</span>}</div>
          <div className="g-grid2" style={{ gap: '6px 16px' }}>
            {opt('titlePage', 'Title page')}{opt('sceneNumbers', 'Scene numbers')}
            {opt('revisionMarks', 'Revision marks', !hasRev)}{opt('pageColors', 'Colored revision pages', !hasRev)}
            {opt('notes', 'Notes at the end', !doc.notes.length)}{opt('characterHighlights', 'Character highlights', !people)}
            {opt('structureColors', 'Scene colors')}{!print && opt('headings', 'Scene bookmarks')}
          </div>
          <Field label="Page theme"><Select aria-label="Page theme" value={o.theme ?? 'white'} options={[['white', 'White paper'], ['dark', 'Night'], ['midnight', 'Midnight']]} onChange={theme => setO(s => ({ ...s, theme }))} /></Field>
          <div className="g-stack" style={{ gap: 6 }}><Check label="Watermark" checked={wm} onChange={setWm} />{wm && <Input value={wmText} aria-label="Watermark text" placeholder="Name of the reader" onChange={e => setWmText(e.target.value)} />}</div>
        </>}
      </div>
    </div>
  </Dialog>
}

const sameElements = (doc: ScriptDocument, s: Snapshot): ScriptDocument => ({ ...doc, elements: structuredClone(s.elements) })
export function HistoryDialog() {
  const doc = useApp(s => s.doc!)
  const update = useApp(s => s.update), toast = useApp(s => s.toast)
  const [name, setName] = useState('')
  const [backups, setBackups] = useState<BackupItem[] | null>(null)
  useEffect(() => { let on = true; window.goldenrod.backups(doc.id).then(b => { if (on) setBackups([...b].sort((x, y) => y.at.localeCompare(x.at))) }, () => { if (on) setBackups([]) }); return () => { on = false } }, [doc.id])
  const add = (label: string) => update(d => ({ ...d, snapshots: [{ id: uid('s'), name: label, at: new Date().toISOString(), elements: d.elements }, ...d.snapshots] }), { undo: false })
  const create = () => { add(name.trim() || `Snapshot ${doc.snapshots.length + 1}`); setName(''); toast('Snapshot saved in this script', 'success') }
  const restore = (s: Snapshot) => {
    // The version being replaced is kept too, so a restore can always be taken back.
    update(d => ({ ...sameElements(d, s), snapshots: [{ id: uid('s'), name: `Before restoring “${s.name}”`, at: new Date().toISOString(), elements: d.elements }, ...d.snapshots] }))
    closeDialog(); toast(`Restored “${s.name}”. The previous version is kept as a snapshot.`, 'success')
  }
  const remove = async (s: Snapshot) => {
    if (await window.goldenrod.confirm({ message: `Delete the snapshot “${s.name}”?`, detail: 'This cannot be undone.', buttons: ['Delete', 'Cancel'], cancelId: 1 }) === 0) update(d => ({ ...d, snapshots: d.snapshots.filter(x => x.id !== s.id) }), { undo: false })
  }
  const openBackup = async (b: BackupItem) => {
    try {
      const text = await window.goldenrod.readBackup(doc.id, b.file)
      const old = isFdx(b) ? (await parseFile({ name: `${doc.title}.fdx`, ext: 'fdx', bytes: new TextEncoder().encode(text) })).doc : normalizeDocument(JSON.parse(text))
      closeDialog()
      await start(() => ({ ...old, id: uid('d'), title: `${old.title} (${new Date(b.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })})` }), true)
    } catch (e) { toast(`This backup could not be opened. ${(e as Error).message}`, 'error') }
  }
  return <Dialog title="Snapshots and backups" about="Snapshots travel inside the script file. Backups are kept on this computer each time you save." width={700}>
    <form className="g-row" onSubmit={e => { e.preventDefault(); create() }}><Input data-autofocus value={name} aria-label="Snapshot name" placeholder="Name this version, for example “Draft two”" onChange={e => setName(e.target.value)} /><Button type="submit" v="primary">Take snapshot</Button></form>
    <section className="g-sect" style={{ borderTop: 0 }}><h3>Snapshots</h3>
      {!doc.snapshots.length ? <Empty icon="history" title="No snapshots yet">Take one before a big change. You can compare it or go back at any time.</Empty> : <ul className="g-list">{doc.snapshots.map(s => <li key={s.id}>
        <div className="g-grow"><CommitInput aria-label="Snapshot name" value={s.name} style={{ border: 0, background: 'none', padding: 0, height: 22, fontWeight: 600 }} onCommit={v => v.trim() && update(d => ({ ...d, snapshots: d.snapshots.map(x => (x.id === s.id ? { ...x, name: v.trim() } : x)) }), { undo: false })} />
          <span className="g-hint">{ago(s.at)}, {plural(wordsIn(sameWords(s)), 'word')}</span></div>
        <Button s="sm" onClick={() => useApp.getState().set({ dialog: { id: 'compare', arg: { snapshot: s.id } } })}>Compare</Button><Button s="sm" onClick={() => restore(s)}>Restore</Button><IconButton icon="trash" label={`Delete ${s.name}`} onClick={() => void remove(s)} /></li>)}</ul>}
    </section>
    <section className="g-sect"><h3>Automatic backups</h3>
      {backups && !backups.length && <p className="g-muted">{useApp.getState().path ? 'The next save adds the first one.' : 'Save the script to start keeping backups.'}</p>}
      {!!backups?.length && <ul className="g-list">{backups.map(b => <li key={b.file}><span className="g-grow">{new Date(b.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span><span className="g-hint">{isFdx(b) && '.fdx before it was replaced, '}{Math.max(1, Math.round(b.size / 1024)).toLocaleString()} KB</span><Button s="sm" onClick={() => void openBackup(b)}>Open as copy</Button></li>)}</ul>}
    </section>
  </Dialog>
}
const isFdx = (b: BackupItem) => /\.fdx$/i.test(b.file)
const sameWords = (s: Snapshot) => ({ elements: s.elements }) as ScriptDocument
