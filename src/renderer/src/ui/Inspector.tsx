import { useMemo, useState } from 'react'
import { liveTextOf } from '@core/model'
import { characterName } from '@core/smart'
import { eighthsLabel } from '@core/reports'
import { useApp } from '../state/store'
import { useDerived } from '../state/derived'
import { linesOf, anchorOf, jumpTo, setScene, toggleOmit } from '../state/actions'
import { Icon } from '../icons'
import { Button, CommitInput, Empty, Field, IconButton, Resizer, Swatches } from './common'
import { openMenu } from './menu'
import { NoteCard } from './nav/Notes'
import { ProfileForm } from './nav/Characters'
import { ErrorBoundary } from './ErrorBoundary'

export function Inspector() {
  const width = useApp(s => s.prefs.inspectorWidth)
  const setPrefs = useApp(s => s.setPrefs)
  return <aside className="g-panel" data-side="right" style={{ width }} aria-label="Inspector">
    <Resizer label="Inspector width" value={width} min={240} max={460} side={-1} reset={296} style={{ left: -5 }}
      onChange={(inspectorWidth, done) => done ? setPrefs({ inspectorWidth }) : useApp.setState(s => ({ prefs: { ...s.prefs, inspectorWidth } }))} />
    <ErrorBoundary name="inspector"><Content /></ErrorBoundary>
  </aside>
}
function Content() {
  const sel = useApp(s => s.selection)
  const note = useApp(s => s.doc!.notes.find(n => n.id === sel.noteId))
  const el = useApp(s => (sel.elementId ? s.doc!.elements.find(e => e.id === sel.elementId) : undefined))
  const speaker = useApp(s => {
    if (!sel.elementId || !['character', 'parenthetical', 'dialogue', 'lyrics'].includes(sel.type ?? '')) return ''
    const list = s.doc!.elements
    for (let i = list.findIndex(e => e.id === sel.elementId); i >= 0; i--) { if (list[i].type === 'character') return characterName(liveTextOf(list[i])); if (list[i].type === 'scene' || list[i].type === 'act') break }
    return ''
  })
  const [closed, setClosed] = useState<string | null>(null)
  return <div className="g-scroll">
    {note && <section className="g-insp" style={{ borderBottom: '1px solid var(--hair)' }}><h2>Note</h2><NoteCard bare note={note} open={closed !== note.id} onOpen={v => setClosed(v ? null : note.id)} /></section>}
    {speaker && <CharacterSection key={speaker} name={speaker} />}
    <SceneSection key={sel.sceneId} id={sel.sceneId} />
    {el && <RevisionSection />}
  </div>
}
function CharacterSection({ name }: { name: string }) {
  const c = useDerived(s => s.characters.find(x => x.name === name))
  return <section className="g-insp" style={{ borderBottom: '1px solid var(--hair)' }}>
    <h2>{name}</h2>
    {c && <dl className="g-facts"><dt>Lines</dt><dd>{c.speeches}</dd><dt>Words</dt><dd>{c.words}</dd><dt>Longest</dt><dd>{c.longest} words</dd><dt>Scenes</dt><dd>{c.scenes.join(', ')}</dd><dt>Pages</dt><dd>{c.firstPage === c.lastPage ? c.firstPage : `${c.firstPage} to ${c.lastPage}`}</dd></dl>}
    <ProfileForm name={name} />
  </section>
}
function RevisionSection() {
  const sets = useApp(s => s.doc!.revisions.sets)
  const id = useApp(s => { const e = s.doc!.elements.find(x => x.id === s.selection.elementId); return Math.max(0, ...(e?.runs.map(r => r.rev ?? 0) ?? [])) })
  const set = sets.find(s => s.id === id)
  return set ? <section className="g-insp" style={{ borderTop: '1px solid var(--hair)' }}><div className="g-row"><i className="g-dot" style={{ background: set.color }} />Revised in {set.name}{set.date && `, ${set.date}`}</div></section> : null
}
function SceneSection({ id }: { id: string | null }) {
  const scene = useDerived(s => s.scenes.find(x => x.element.id === id))
  const props = useApp(s => s.doc!.elements.find(e => e.id === id)?.scene)
  const tags = useApp(s => s.doc!.tags), cats = useApp(s => s.doc!.tagCategories), profiles = useApp(s => s.doc!.characters)
  const elements = useApp(s => s.doc!.elements)
  const people = useDerived(s => s.characters)
  const used = useMemo(() => { if (!id) return []; const ids = new Set(linesOf(elements, id).flatMap(e => e.runs.flatMap(r => r.tags ?? []))); return tags.filter(t => ids.has(t.id)) }, [elements, id, tags])
  if (!scene || !props || !id) return <Empty icon="scenes" title="No scene selected">Put the cursor in a scene to see its card, cast and tags.</Empty>
  const cast = [...scene.cast, ...scene.silent]
  const setSilent = (list: string[]) => setScene(id, { silent: list.length ? list : undefined })
  const others = [...new Set([...people.map(p => p.name), ...profiles.map(p => p.name)])].filter(n => !cast.includes(n)).sort()
  return <section className="g-insp">
    <div><h2>{scene.heading || 'Untitled scene'}</h2>
      <p className="g-muted" style={{ marginTop: 3 }}>{scene.omitted ? 'Omitted' : `Page ${scene.page}, ${eighthsLabel(scene.eighths)} ${scene.eighths > 8 ? 'pages' : 'page'}`}</p></div>
    <div className="g-grid2" style={{ gridTemplateColumns: '84px minmax(0,1fr)' }}>
      <Field label="Number"><CommitInput className="g-num" value={props.number ?? ''} placeholder={scene.number} onCommit={v => setScene(id, { number: v.trim() || undefined })} /></Field>
      <Field label="Card title"><CommitInput value={props.title ?? ''} onCommit={v => setScene(id, { title: v.trim() || undefined })} /></Field>
    </div>
    <Field label="Summary"><CommitInput multiline spellCheck style={{ minHeight: 84 }} value={props.summary ?? ''} placeholder="What changes in this scene?" onCommit={v => setScene(id, { summary: v.trim() || undefined })} /></Field>
    <div className="g-field"><span className="g-label">Colour</span><Swatches value={props.color} none="No colour" onChange={color => setScene(id, { color }, 'scenecolor' + id)} /></div>
    <div className="g-field">
      <div className="g-row"><span className="g-label g-grow">Cast and arcs</span><IconButton s="sm" icon="plus" label="Add a silent character" aria-haspopup="menu" onClick={e => openMenu(e.currentTarget, others.length ? [{ head: 'Present without lines' }, ...others.map(n => ({ label: n, run: () => setSilent([...scene.silent, n]) }))] : [{ head: 'Everyone is already here' }])} /></div>
      {!cast.length && <span className="g-hint">No one speaks in this scene.</span>}
      {cast.map(n => <div key={n} style={{ padding: '4px 0' }}>
        <div className="g-row" style={{ minHeight: 24 }}><i className="g-dot" style={{ background: profiles.find(p => p.name === n)?.color ?? 'var(--hair-strong)' }} /><span className="g-grow g-ellipsis">{n}</span>
          {scene.silent.includes(n) && <><span className="g-hint">Silent</span><IconButton s="sm" icon="close" label={`Remove ${n}`} onClick={() => setSilent(scene.silent.filter(x => x !== n))} /></>}</div>
        <CommitInput multiline style={{ minHeight: 32, height: 32 }} aria-label={`${n}’s arc in this scene`} placeholder="Arc beat" value={props.arcBeats?.[n] ?? ''} onCommit={v => { const arcBeats = { ...props.arcBeats }; if (v.trim()) arcBeats[n] = v.trim(); else delete arcBeats[n]; setScene(id, { arcBeats }) }} />
      </div>)}
    </div>
    <div className="g-field"><span className="g-label">Tags</span>
      {used.length ? <div className="g-chips">{used.map(t => <button key={t.id} type="button" className="g-chip" data-tip={cats.find(c => c.id === t.categoryId)?.name} onClick={() => { const a = anchorOf({ ...useApp.getState().doc!, elements: elements.slice(scene.start, scene.end) }, r => !!r.tags?.includes(t.id)); if (a) jumpTo(a.elementId, a) }}><i className="g-dot" style={{ background: cats.find(c => c.id === t.categoryId)?.color }} /><span className="g-ellipsis">{t.label}</span></button>)}</div>
        : <span className="g-hint">Nothing tagged in this scene.</span>}</div>
    <div><Button s="sm" onClick={() => toggleOmit([id])}><Icon name="eye" size={14} />{scene.omitted ? 'Restore scene' : 'Omit scene'}</Button></div>
  </section>
}
