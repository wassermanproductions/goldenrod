import { useMemo, useState } from 'react'
import { compareScripts, mergeAsRevision, type CompareEntry } from '@core/compare'
import { liveTextOf, type ScriptDocument, type ScriptElement } from '@core/model'
import { startRevision } from '@core/revisions'
import { useApp } from '../state/store'
import { IMPORT_KINDS, parseFile } from '../files'
import { Button, Check, Empty, plural, Select } from '../ui/common'
import { closeDialog, Dialog } from './Dialog'

const PAD: Partial<Record<ScriptElement['type'], [string, string]>> = { character: ['34%', '10%'], dialogue: ['17%', '20%'], parenthetical: ['25%', '30%'], lyrics: ['17%', '20%'], transition: ['60%', '0'] }
function Cell({ e, entry, side }: { e?: ScriptElement; entry: CompareEntry; side: 'a' | 'b' }) {
  const bg = !e ? 'repeating-linear-gradient(135deg, transparent 0 5px, var(--hair) 5px 6px)' : entry.kind === 'removed' ? 'var(--danger-soft)' : entry.kind === 'added' ? 'var(--ok-soft)' : entry.kind === 'moved' ? 'var(--accent-soft)' : undefined
  const [l, r] = (e && PAD[e.type]) ?? ['0', '0']
  return <div style={{ background: bg, padding: '4px 14px', minHeight: 24, overflowWrap: 'anywhere', color: entry.kind === 'same' ? 'var(--ink-2)' : 'var(--ink)' }}>
    {e && <div style={{ paddingLeft: l, paddingRight: r, whiteSpace: 'pre-wrap', textTransform: ['scene', 'character', 'transition', 'shot', 'act'].includes(e.type) ? 'uppercase' : undefined }}>
      {entry.kind === 'changed' && entry.words ? entry.words.filter(w => w.kind === 'same' || w.kind === (side === 'a' ? 'removed' : 'added')).map((w, i) => w.kind === 'same' ? <span key={i}>{w.text}</span> : side === 'a'
        ? <del key={i} style={{ background: 'color-mix(in srgb, var(--danger) 28%, transparent)' }}>{w.text}</del> : <ins key={i} style={{ background: 'color-mix(in srgb, var(--ok) 32%, transparent)', textDecoration: 'none' }}>{w.text}</ins>) : liveTextOf(e) || '\u00a0'}</div>}
  </div>
}
interface Source { name: string; doc: ScriptDocument; older: boolean }
export function CompareDialog({ arg }: { arg?: { snapshot?: string } }) {
  const doc = useApp(s => s.doc!)
  const snap = (id?: string): Source | null => { const s = doc.snapshots.find(x => x.id === id); return s ? { name: s.name, doc: { ...doc, elements: s.elements }, older: true } : null }
  const [src, setSrc] = useState<Source | null>(() => snap(arg?.snapshot))
  const [all, setAll] = useState(false)
  const result = useMemo(() => src && (src.older ? compareScripts(src.doc, doc) : compareScripts(doc, src.doc)), [src, doc])
  const pick = async () => {
    try { const f = await window.goldenrod.open(['goldenrod', ...IMPORT_KINDS]); if (f) setSrc({ name: f.name, doc: (await parseFile(f)).doc, older: false }) } catch (e) { useApp.getState().toast(`That file could not be opened. ${(e as Error).message}`, 'error') }
  }
  const merge = () => {
    let color = ''
    useApp.getState().update(d => { const r = startRevision(d); color = r.revisions.sets.find(s => s.id === r.revisions.active)!.name; return mergeAsRevision(r, src!.doc, r.revisions.active) })
    closeDialog(); useApp.getState().toast(`Imported ${src!.name} as ${color} revisions`, 'success')
  }
  // Unchanged stretches are folded to one line of context on each side.
  const rows = useMemo(() => {
    if (!result) return []
    const e = result.entries, near = (i: number) => [-1, 0, 1].some(d => e[i + d] && e[i + d].kind !== 'same')
    const out: (CompareEntry | number)[] = []
    e.forEach((x, i) => { if (all || near(i)) out.push(x); else if (typeof out[out.length - 1] === 'number') (out[out.length - 1] as number)++; else out.push(1) })
    return out
  }, [result, all])
  const s = result?.summary
  const summary = s && [s.added && `${s.added} added`, s.removed && `${s.removed} removed`, s.changed && `${s.changed} changed`, s.movedScenes.length && `${plural(s.movedScenes.length, 'scene')} moved`].filter(Boolean).join(', ')
  return <Dialog title="Compare scripts" about={src ? undefined : 'See exactly what changed between this script and another version.'} width={src ? 1120 : 620} height={src ? 720 : undefined} flush={!!src}
    footer={src && <><span className="g-grow">{s!.identical ? 'The two versions are identical.' : `${summary}. ${s!.wordsAdded.toLocaleString()} words in, ${s!.wordsRemoved.toLocaleString()} out.`}</span><Button onClick={() => setSrc(null)}>Choose another</Button>{!src.older && <Button v="primary" disabled={s!.identical} data-tip="Replaces this script with the other file and marks every change" onClick={merge}>Import as revision</Button>}</>}>
    {!src ? <div className="g-stack">
      <Empty icon="compare" title="Choose what to compare with" action={<Button v="primary" onClick={() => void pick()}>Choose a file…</Button>}>Any script Goldenrod can open.</Empty>
      {!!doc.snapshots.length && <div className="g-field"><span className="g-label">Or one of your snapshots</span><Select aria-label="Snapshot" value="" options={[['', 'Choose a snapshot'], ...doc.snapshots.map(x => [x.id, x.name] as [string, string])]} onChange={id => setSrc(snap(id))} /></div>}
    </div> : <div style={{ font: '13px/1.45 var(--font-script)' }}>
      <div className="g-two" style={{ height: 'auto', position: 'sticky', top: 0, zIndex: 1, background: 'var(--panel)', borderBottom: '1px solid var(--hair-strong)', font: '600 12px var(--font-ui)' }}>
        <div style={{ padding: '9px 14px' }} className="g-ellipsis">{src.older ? src.name : 'This script'}</div><div style={{ padding: '5px 14px' }} className="g-row"><span className="g-grow g-ellipsis">{src.older ? 'This script' : src.name}</span><span style={{ fontWeight: 400 }}><Check label="Show everything" checked={all} onChange={setAll} /></span></div></div>
      {s!.identical && !all ? <Empty icon="check" title="No differences" /> : rows.map((e, i) => typeof e === 'number' ? <button key={i} type="button" onClick={() => setAll(true)} style={{ display: 'block', width: '100%', textAlign: 'center', padding: 4, color: 'var(--muted)', font: '12px var(--font-ui)', background: 'var(--field)' }}>{plural(e, 'unchanged line')}</button>
        : <div key={i} className="g-two" style={{ height: 'auto', borderBottom: '1px solid var(--hair)' }}><Cell e={e.a} entry={e} side="a" /><div style={{ borderLeft: '1px solid var(--hair)' }}><Cell e={e.b} entry={e} side="b" /></div></div>)}
    </div>}
  </Dialog>
}
