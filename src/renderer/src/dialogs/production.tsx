import { useMemo, useState } from 'react'
import { clearRevisions, revisedPages, startRevision } from '@core/revisions'
import { clearSceneNumbers, renumberScenes } from '@core/numbering'
import { REVISION_PRESETS, type RevisionState } from '@core/model'
import { useApp } from '../state/store'
import { useDerived } from '../state/derived'
import { setRevisionMode, toggleLockPages } from '../state/actions'
import { runCommand } from '../commands'
import { Button, Check, Empty, Input, NumberInput, plural, Swatches, Toggle } from '../ui/common'
import { openMenu } from '../ui/menu'
import { closeDialog, Dialog } from './Dialog'

export function SceneNumbersDialog() {
  const doc = useApp(s => s.doc!)
  const [n, setN] = useState(doc.numbering)
  const apply = () => {
    useApp.getState().update(d => {
      const next = { ...d, numbering: n }
      return { ...next, elements: n.enabled ? renumberScenes(next) : n.locked ? d.elements : clearSceneNumbers(d.elements) }
    })
    closeDialog()
  }
  const preview = useMemo(() => renumberScenes({ ...doc, numbering: { ...n, enabled: true } }).filter(e => e.type === 'scene').slice(0, 5), [doc, n])
  const heads = useDerived(s => s.scenes)
  return <Dialog title="Scene numbers" width={560} footer={<><span className="g-grow" /><Button onClick={closeDialog}>Cancel</Button><Button v="primary" onClick={apply}>Apply</Button></>}>
    <Toggle label="Number scenes" checked={n.enabled} onChange={enabled => setN(s => ({ ...s, enabled }))} />
    <div style={{ opacity: n.enabled ? 1 : 0.5 }}>
      <div className="g-row" style={{ gap: 20, margin: '8px 0' }}><Check label="Left margin" disabled={!n.enabled} checked={n.left} onChange={left => setN(s => ({ ...s, left }))} /><Check label="Right margin" disabled={!n.enabled} checked={n.right} onChange={right => setN(s => ({ ...s, right }))} /><span className="g-grow" /><span className="g-label">Start at</span><div style={{ width: 80 }}><NumberInput aria-label="Start at" disabled={!n.enabled || n.locked} value={n.start} min={1} max={9999} onChange={v => setN(s => ({ ...s, start: Math.round(v) }))} /></div></div>
      <Toggle label="Lock numbers" hint="For scripts already with the crew. A new scene after 12 becomes 12A, and nothing else changes." disabled={!n.enabled} checked={n.locked} onChange={locked => setN(s => ({ ...s, locked }))} />
      {n.enabled && preview.length > 0 && <div style={{ marginTop: 14, padding: '12px 16px', background: 'var(--field)', border: '1px solid var(--hair)', borderRadius: 9, font: '13px/1.9 var(--font-script)' }}>{preview.map((e, i) => <div key={e.id} style={{ display: 'grid', gridTemplateColumns: '44px minmax(0,1fr) 44px' }}><span>{n.left && e.scene?.number}</span><span className="g-ellipsis">{heads[i]?.heading || 'UNTITLED SCENE'}</span><span style={{ textAlign: 'right' }}>{n.right && e.scene?.number}</span></div>)}</div>}
    </div>
  </Dialog>
}

export function RevisionsDialog() {
  const doc = useApp(s => s.doc!)
  const layout = useDerived(s => s.layout)
  const r = doc.revisions, update = useApp(s => s.update)
  const put = (p: Partial<RevisionState>) => update(d => ({ ...d, revisions: { ...d.revisions, ...p } }), { key: 'rev' })
  const setOf = (id: number, p: Partial<RevisionState['sets'][number]>) => put({ sets: r.sets.map(s => (s.id === id ? { ...s, ...p } : s)) })
  const pages = useMemo(() => (layout ? new Map(r.sets.map(s => [s.id, revisedPages(layout, s.id).length])) : new Map<number, number>()), [layout, r.sets])
  const next = REVISION_PRESETS[r.sets.reduce((n, s) => Math.max(n, s.id), 0)]
  const clear = async () => {
    if (await window.goldenrod.confirm({ message: 'Clear every revision mark?', detail: 'The text stays as it is now. The colored sets and their marks are removed.', buttons: ['Clear Marks', 'Cancel'], cancelId: 1 }) === 0) update(d => ({ ...clearRevisions(d), revisions: { ...d.revisions, sets: [], mode: false, active: 1 } }))
  }
  return <Dialog title="Revisions" width={760} footer={<><Button v="danger" disabled={!r.sets.length} onClick={() => void clear()}>Clear all marks</Button><span className="g-grow" /><Button disabled={!r.sets.length} onClick={() => useApp.getState().set({ dialog: { id: 'export', arg: { format: 'pdf', pages: 'revised' } } })}>Export revised pages…</Button><Button v="primary" onClick={closeDialog}>Done</Button></>}>
    <Toggle label="Revision mode" hint={r.mode ? 'New writing is colored and marked in the margin.' : 'Turn on to mark everything you change from now on.'} checked={r.mode} onChange={setRevisionMode} />
    <section className="g-sect" style={{ marginTop: 10 }}><div className="g-row" style={{ marginBottom: 10 }}><h3 className="g-h3 g-grow" style={{ margin: 0 }}>Sets</h3><Button s="sm" icon="plus" onClick={() => update(d => startRevision(d))}>{r.sets.length ? 'Start' : 'Start with'} {next?.name ?? 'next set'}</Button>
      <Button s="sm" aria-haspopup="menu" onClick={e => openMenu(e.currentTarget, REVISION_PRESETS.map((p, i) => ({ label: p.name, dot: p.page, hint: r.sets.some(s => s.id === p.id) ? 'Started' : undefined, run: () => update(d => startRevision(d, i)) })))}>Choose color</Button></div>
      {!r.sets.length ? <Empty icon="asterisk" title="No revisions yet">Each set has its own paper color, in the order a production office expects.</Empty> : <ul className="g-list">{r.sets.map(s => <li key={s.id}>
        <button type="button" role="radio" aria-checked={r.active === s.id} aria-label={`Use ${s.name}`} data-tip={r.active === s.id ? 'Current set' : 'Make current'} onClick={() => put({ active: s.id })} style={{ width: 24, height: 30, borderRadius: 3, background: s.page, border: r.active === s.id ? '2px solid var(--accent)' : '1px solid var(--hair-strong)', color: s.color, textAlign: 'center', font: '700 13px/26px var(--font-script)', flex: 'none' }}>{s.mark}</button>
        <Input aria-label="Name" value={s.name} onChange={e => setOf(s.id, { name: e.target.value })} style={{ flex: '1 1 110px', width: 0 }} /><Input type="date" aria-label="Date" value={/^\d{4}-\d\d-\d\d/.test(s.date) ? s.date.slice(0, 10) : ''} onChange={e => setOf(s.id, { date: e.target.value })} style={{ width: 136 }} />
        <Input aria-label="Margin mark" data-tip="Margin mark" maxLength={3} value={s.mark} onChange={e => setOf(s.id, { mark: e.target.value })} style={{ width: 44, textAlign: 'center' }} />
        <button type="button" className="g-swatch" style={{ background: s.color }} aria-label="Text color" data-tip="Text color" onClick={e => openMenu(e.currentTarget, [{ node: () => <Swatches value={s.color} onChange={color => color && setOf(s.id, { color })} /> }])} />
        <span className="g-hint" style={{ width: 62, textAlign: 'right' }}>{plural(pages.get(s.id) ?? 0, 'page')}</span></li>)}</ul>}
    </section>
    <section className="g-sect"><h3>Show</h3><Toggle label="Margin marks" checked={r.showMarks} onChange={showMarks => put({ showMarks })} /><Toggle label="Colored text" checked={r.showColors} onChange={showColors => put({ showColors })} /><Toggle label="Colored pages when printing and exporting" checked={r.showPageColor} onChange={showPageColor => put({ showPageColor })} /></section>
    <section className="g-sect"><div className="g-row"><div className="g-grow"><strong>{doc.lockedPages.length ? 'Pages are locked' : 'Pages are not locked'}</strong><p className="g-hint">{doc.lockedPages.length ? 'New material goes onto A pages, so printed copies stay in order.' : 'Lock them before the first revision goes out.'}</p></div><Button icon={doc.lockedPages.length ? 'unlock' : 'lock'} onClick={() => void toggleLockPages()}>{doc.lockedPages.length ? 'Unlock pages' : 'Lock pages'}</Button></div>
      <div className="g-row" style={{ marginTop: 10 }}><div className="g-grow"><strong>{doc.numbering.enabled ? (doc.numbering.locked ? 'Scene numbers are locked' : 'Scenes are numbered') : 'Scenes are not numbered'}</strong></div><Button onClick={() => runCommand('prod.sceneNumbers')}>Scene numbers…</Button></div></section>
  </Dialog>
}
