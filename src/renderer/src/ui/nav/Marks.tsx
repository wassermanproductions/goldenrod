import { useMemo } from 'react'
import { liveTextOf, type ScriptElement } from '@core/model'
import { useApp } from '../../state/store'
import { useDerived } from '../../state/derived'
import { jumpTo, toggleLockPages } from '../../state/actions'
import { keysFor } from '../../keys'
import { Button, Empty, IconButton } from '../common'

export function MarksTab() {
  const elements = useApp(s => s.doc!.elements)
  const locked = useApp(s => s.doc!.lockedPages)
  const pageOf = useDerived(s => s.layout?.pageOf)
  const { marks, acts, breaks } = useMemo(() => ({ marks: elements.filter(e => e.bookmark), acts: elements.filter(e => e.type === 'act' && liveTextOf(e).trim()), breaks: elements.filter(e => e.pageBreak) }), [elements])
  const change = (id: string, patch: Partial<ScriptElement>) => useApp.getState().update(d => ({ ...d, elements: d.elements.map(e => (e.id === id ? { ...e, ...patch } : e)) }))
  const line = (e: ScriptElement, label: string, onDelete?: () => void, what = 'mark') => <div key={e.id} className="g-line">
    <button type="button" className="g-ellipsis" onClick={() => jumpTo(e.id)}>{label}</button><span className="g-hint">{pageOf?.get(e.id) && `p.${pageOf.get(e.id)}`}</span>
    {onDelete && <IconButton s="sm" icon="close" label={`Remove ${what}`} onClick={onDelete} />}
  </div>
  if (!marks.length && !acts.length && !breaks.length && !locked.length) return <Empty icon="bookmark" title="No marks yet" action={<Button s="sm" onClick={() => void toggleLockPages()}>Lock pages</Button>}>Press {keysFor('ins.bookmark')} to bookmark a line. Act breaks and locked pages are listed here too.</Empty>
  return <div className="g-scroll" style={{ paddingBottom: 12 }}>
    {!!marks.length && <><div className="g-group">Bookmarks</div>{marks.map(e => line(e, e.bookmark && e.bookmark !== 'Bookmark' ? e.bookmark : liveTextOf(e).slice(0, 60) || 'Bookmark', () => change(e.id, { bookmark: undefined }), 'bookmark'))}</>}
    {!!acts.length && <><div className="g-group">Acts and sections</div>{acts.map(e => line(e, liveTextOf(e)))}</>}
    {!!breaks.length && <><div className="g-group">Page breaks</div>{breaks.map(e => line(e, liveTextOf(e).slice(0, 60) || 'Empty line', () => change(e.id, { pageBreak: undefined }), 'page break'))}</>}
    <div className="g-group"><span className="g-grow">Locked pages</span><Button s="sm" v="quiet" icon={locked.length ? 'unlock' : 'lock'} onClick={() => void toggleLockPages()}>{locked.length ? 'Unlock' : 'Lock pages'}</Button></div>
    {locked.map(l => { const e = elements.find(x => x.id === l.elementId); return <div key={l.label} className="g-line"><button type="button" className="g-ellipsis" onClick={() => jumpTo(l.elementId, { from: l.offset, to: l.offset })}><span className="g-num" style={{ display: 'inline-block', minWidth: 36 }}>{l.label}</span>{e ? liveTextOf(e).slice(l.offset, l.offset + 60) : ''}</button></div> })}
    {!locked.length && <p className="g-hint" style={{ padding: '2px 12px' }}>Lock pages once the script goes to the crew, so page numbers never shift.</p>}
  </div>
}
