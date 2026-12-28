import type { CSSProperties } from 'react'
import { ELEMENT_LABELS, liveTextOf, outlineLabel, styleOf, type ElementType } from '@core/model'
import { useApp } from '../state/store'
import { runCommand } from '../commands'
import { setRevisionMode, withEditor } from '../state/actions'
import { keysFor } from '../keys'
import { Icon } from '../icons'
import { HIGHLIGHTS, IconButton, PALETTE, Swatches, tip } from './common'
import { openMenu } from './menu'

export const ELEMENT_ORDER: ElementType[] = ['scene', 'action', 'character', 'parenthetical', 'dialogue', 'transition', 'shot', 'act', 'castlist', 'lyrics', 'general']
/** Toolbar buttons must not steal the selection from the script. */
const keep = { onMouseDown: (e: React.MouseEvent) => e.preventDefault() }

export function Toolbar() {
  const type = useApp(s => s.selection.type)
  const label = useApp(s => s.selection.label)
  const outline = useApp(s => s.selection.outline)
  const marks = useApp(s => s.selection.marks)
  const hl = useApp(s => s.prefs.highlightColor)
  const track = useApp(s => s.doc!.trackChanges)
  const revisions = useApp(s => s.doc!.revisions)
  const el = useApp(s => { const id = s.selection.elementId; return id ? s.doc!.elements.find(e => e.id === id) : undefined })
  const inScript = useApp(s => s.view === 'script' || s.split === 'script')
  const set = revisions.sets.find(s => s.id === revisions.active)
  const align = el?.align ?? (el ? styleOf(useApp.getState().doc!, el).align : 'left')
  const off = !inScript || !type
  return <div className="g-toolbar" role="toolbar" aria-label="Formatting">
    <button type="button" className="g-elsel" disabled={off} {...keep} {...tip('Element type')} aria-label={`Element type, ${label || 'none'}`} aria-haspopup="menu"
      onClick={e => openMenu(e.currentTarget, [...ELEMENT_ORDER.map(t => ({ label: ELEMENT_LABELS[t], checked: t === type, hint: keysFor(`el.${t}`), run: () => runCommand(`el.${t}`) })), { sep: true as const },
        ...([1, 2, 3, undefined] as const).map(k => ({ label: outlineLabel(k), checked: type === 'outline' && (k ? outline === k : typeof outline !== 'number'), run: () => runCommand(`el.outline${k ?? ''}`) }))])}>
      <span>{label || 'Element'}</span><Icon name="chevronDown" size={12} />
    </button>
    <i className="g-tsep" />
    {([['b', 'Bold', 'fmt.bold', { fontWeight: 700 }], ['i', 'Italic', 'fmt.italic', { fontStyle: 'italic' }], ['u', 'Underline', 'fmt.underline', { textDecoration: 'underline', textUnderlineOffset: 2 }], ['s', 'Strikethrough', 'fmt.strike', { textDecoration: 'line-through' }]] as [keyof typeof marks, string, string, CSSProperties][])
      .map(([k, l, c, style]) => <IconButton key={k} label={l} command={c} disabled={off} aria-pressed={marks[k]} {...keep} onClick={() => runCommand(c)}><span className="g-glyph" style={style}>{l[0]}</span></IconButton>)}
    <IconButton label="Highlight" command="fmt.highlight" disabled={off} {...keep} onClick={() => runCommand('fmt.highlight', hl)} style={{ paddingRight: 2 }}>
      <span style={{ display: 'grid', justifyItems: 'center' }}><Icon name="highlight" size={15} /><i style={{ width: 14, height: 3, borderRadius: 1, background: hl, marginTop: -2 }} /></span>
    </IconButton>
    <button type="button" className="g-ib" style={{ minWidth: 24, padding: 0 }} disabled={off} {...keep} {...tip('Highlight and text color')} aria-haspopup="menu" onClick={e => openMenu(e.currentTarget, [
      { head: 'Highlight' },
      { node: close => <Swatches label="Highlight color" custom={false} colors={HIGHLIGHTS} value={hl} onChange={c => { if (!c) return; useApp.getState().setPrefs({ highlightColor: c }); close(); runCommand('fmt.highlight', c) }} /> },
      { head: 'Text color' },
      { node: close => <Swatches label="Text color" custom={false} none="Default color" colors={PALETTE.slice(1, 9)} value={undefined} onChange={c => { close(); withEditor(ed => { ed.run('fmt.color', c ?? null); ed.focus() }) }} /> },
      { sep: true }, { label: 'Clear formatting', hint: keysFor('fmt.clear'), run: () => runCommand('fmt.clear') }])}><Icon name="chevronDown" size={11} /></button>
    <i className="g-tsep" />
    <IconButton icon={align === 'center' ? 'alignCenter' : align === 'right' ? 'alignRight' : 'alignLeft'} label="Alignment" disabled={off} {...keep} aria-haspopup="menu" onClick={e => openMenu(e.currentTarget, [
      { label: 'Align left', icon: 'alignLeft', run: () => runCommand('fmt.alignLeft') }, { label: 'Center', icon: 'alignCenter', run: () => runCommand('fmt.alignCenter') }, { label: 'Align right', icon: 'alignRight', run: () => runCommand('fmt.alignRight') }])} />
    <IconButton icon="dual" label="Dual dialogue" command="fmt.dual" disabled={off} aria-pressed={!!el?.dual} {...keep} onClick={() => runCommand('fmt.dual')} />
    <i className="g-tsep" />
    <IconButton icon="note" label="Add note" command="ins.note" disabled={off} {...keep} onClick={() => runCommand('ins.note')} />
    <IconButton icon="tag" label="Tag selected words" command="ins.tag" disabled={off} {...keep} onClick={() => runCommand('ins.tag')} />
    <IconButton icon="bookmark" label="Bookmark" command="ins.bookmark" disabled={off} aria-pressed={!!el?.bookmark} {...keep} onClick={() => runCommand('ins.bookmark')} />
    <IconButton icon="alt" label={el?.alts && el.alts.length > 1 ? `Alternate line, ${(el.altIndex ?? 0) + 1} of ${el.alts.length}` : 'Alternate line'} command="ins.alt" disabled={off} {...keep} onClick={e => {
      if (!el?.alts || el.alts.length < 2) return runCommand('ins.alt')
      openMenu(e.currentTarget, [...el.alts.map((runs, i) => ({ label: liveTextOf({ runs: i === (el.altIndex ?? 0) ? el.runs : runs }).slice(0, 60) || 'Empty line', checked: i === (el.altIndex ?? 0), run: () => pickAlt(el.id, i) })),
        { sep: true as const }, { label: 'Add another version', icon: 'plus', run: () => runCommand('ins.alt') }, { label: 'Delete this version', icon: 'trash', danger: true, run: () => withEditor(ed => { ed.run('alt.delete'); ed.focus() }) }])
    }} />
    <span className="g-grow" />
    <button type="button" className="g-pill" data-on={revisions.mode} style={{ '--pill': set?.color } as CSSProperties} {...tip('Revision mode', 'prod.revisionMode')} aria-label="Revision mode" aria-pressed={revisions.mode} {...keep} onClick={e => openMenu(e.currentTarget, [
      { label: revisions.mode ? 'Stop marking revisions' : 'Mark new writing as revised', icon: 'asterisk', hint: keysFor('prod.revisionMode'), run: () => setRevisionMode(!revisions.mode) },
      revisions.sets.length > 0 && { sep: true }, ...revisions.sets.map(r => ({ label: `${r.name}${r.date ? ', ' + r.date : ''}`, dot: r.color, checked: undefined, hint: r.id === revisions.active ? 'Current' : undefined,
        run: () => useApp.getState().update(d => ({ ...d, revisions: { ...d.revisions, active: r.id } })) })),
      { sep: true }, { label: 'Revisions…', run: () => runCommand('prod.revisions') }])}>
      <i className="g-dot" style={{ background: set?.color ?? 'var(--hair-strong)' }} />{revisions.mode ? `${set?.name ?? 'Revision'} revisions on` : 'Revisions off'}
    </button>
    <button type="button" className="g-pill" style={{ marginLeft: 4 }} data-on={track} aria-pressed={track} {...tip('Track changes', 'prod.trackChanges')} aria-label="Track changes" {...keep} onClick={e => openMenu(e.currentTarget, [
      { label: track ? 'Stop tracking changes' : 'Track changes', icon: 'track', hint: keysFor('prod.trackChanges'), run: () => runCommand('prod.trackChanges') }, { label: 'Review changes…', run: () => runCommand('prod.reviewChanges') }])}>
      <Icon name="track" size={13} />{track ? 'Tracking' : 'Track'}
    </button>
  </div>
}

function pickAlt(id: string, index: number) {
  useApp.getState().update(d => ({ ...d, elements: d.elements.map(e => {
    if (e.id !== id || !e.alts?.[index]) return e
    const alts = e.alts.map((a, i) => (i === (e.altIndex ?? 0) ? e.runs : a))
    return { ...e, alts, altIndex: index, runs: alts[index] }
  }) }))
}
