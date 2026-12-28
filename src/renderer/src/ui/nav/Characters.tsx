import { useMemo, useState } from 'react'
import { useApp } from '../../state/store'
import { useDerived } from '../../state/derived'
import { nextLineOf, setProfile } from '../../state/actions'
import { characterName } from '@core/smart'
import { runCommand } from '../../commands'
import { Icon } from '../../icons'
import { Button, CommitInput, Empty, Field, IconButton, plural, Search, Swatches, Toggle } from '../common'
import { openMenu } from '../menu'

export const ROLES = ['', 'Lead', 'Supporting', 'Day player', 'Background']
export function ProfileForm({ name }: { name: string }) {
  const p = useApp(s => s.doc!.characters.find(c => c.name === name)) ?? { name }
  const put = (k: 'age' | 'gender' | 'role' | 'want' | 'need' | 'notes') => (v: string) => setProfile(name, { [k]: v || undefined })
  return <div className="g-stack">
    <Toggle label="Highlight dialogue" checked={!!p.highlight} onChange={highlight => setProfile(name, { highlight, color: p.color ?? '#4a86e0' })} />
    <Swatches value={p.color} none="No color" onChange={color => setProfile(name, color ? { color } : { color, highlight: false }, 'charcolor' + name)} />
    <div className="g-grid2">
      <Field label="Age"><CommitInput value={p.age ?? ''} onCommit={put('age')} /></Field>
      <Field label="Gender"><CommitInput value={p.gender ?? ''} onCommit={put('gender')} /></Field>
    </div>
    <Field label="Role"><CommitInput list="g-roles" value={p.role ?? ''} placeholder="Lead, supporting, day player" onCommit={put('role')} /><datalist id="g-roles">{ROLES.slice(1).map(r => <option key={r} value={r} />)}</datalist></Field>
    <Field label="Wants"><CommitInput multiline value={p.want ?? ''} onCommit={put('want')} /></Field>
    <Field label="Needs"><CommitInput multiline value={p.need ?? ''} onCommit={put('need')} /></Field>
    <Field label="Notes"><CommitInput multiline value={p.notes ?? ''} onCommit={put('notes')} /></Field>
  </div>
}

export function CharactersTab() {
  const stats = useDerived(s => s.characters)
  const profiles = useApp(s => s.doc!.characters)
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [sort, setSort] = useState<'words' | 'name' | 'order'>('words')
  const [adding, setAdding] = useState(false)
  const list = useMemo(() => {
    const all = [...stats.map((s, i) => ({ name: s.name, speeches: s.speeches, words: s.words, scenes: s.scenes.length, page: s.firstPage, i })),
      ...profiles.filter(p => !stats.some(s => s.name === p.name)).map((p, i) => ({ name: p.name, speeches: 0, words: 0, scenes: 0, page: '', i: 1e4 + i }))]
    all.sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : sort === 'order' ? (parseInt(a.page) || 1e4) - (parseInt(b.page) || 1e4) || a.i - b.i : b.words - a.words))
    return all.filter(c => c.name.toLowerCase().includes(q.trim().toLowerCase()))
  }, [stats, profiles, q, sort])
  const total = stats.reduce((n, s) => n + s.words, 0) || 1
  return <>
    <div className="g-nav-tools">
      <Search value={q} onChange={setQ} placeholder="Find a character" />
      <IconButton icon="filter" label="Sort" aria-haspopup="menu" onClick={e => openMenu(e.currentTarget, ([['words', 'Most dialogue'], ['order', 'First appearance'], ['name', 'Name']] as const).map(([k, label]) => ({ label, checked: sort === k, run: () => setSort(k) })))} />
      <IconButton icon="person" label="Find a name" command="tools.names" onClick={() => runCommand('tools.names')} />
      <IconButton icon="plus" label="Add character" onClick={() => setAdding(true)} />
    </div>
    <div className="g-scroll" style={{ padding: '0 6px 12px' }}>
      {adding && <div style={{ padding: '0 4px 8px' }}><CommitInput autoFocus draft={false} aria-label="New character name" placeholder="Character name" value="" onBlurCapture={() => setTimeout(() => setAdding(false))}
        onCommit={v => { const name = characterName(v); if (name) { setProfile(name, {}); setOpen(name) } }} /></div>}
      {!list.length && !adding && (q ? <Empty icon="search" title="No one by that name" /> : <Empty icon="people" title="No characters yet" action={<Button onClick={() => runCommand('tools.names')}>Find a name</Button>}>Everyone who speaks is listed here, with their lines and scenes.</Empty>)}
      {list.map(c => {
        const p = profiles.find(x => x.name === c.name), on = open === c.name
        return <div key={c.name} style={on ? { background: 'var(--raised)', borderRadius: 9, margin: '4px 0', border: '1px solid var(--hair)' } : undefined}>
          <div className="g-line" style={{ margin: 0, paddingLeft: 8, minHeight: 42 }} onContextMenu={e => { e.preventDefault(); openMenu(e, menu(c.name, () => setOpen(on ? null : c.name))) }}>
            <button type="button" onClick={() => c.speeches ? nextLineOf(c.name) : setOpen(on ? null : c.name)} data-tip={c.speeches ? 'Go to next line' : undefined} style={{ display: 'grid', gridTemplateColumns: '10px minmax(0,1fr)', columnGap: 9, alignItems: 'center' }}>
              <i className="g-dot" style={{ background: p?.color ?? 'transparent', boxShadow: p?.color ? undefined : 'inset 0 0 0 1px var(--hair-strong)' }} />
              <span className="g-ellipsis" style={{ fontWeight: 500 }}>{c.name}</span>
              <span className="g-hint g-ellipsis" style={{ gridColumn: 2, fontSize: 11.5 }}>{c.speeches ? `${plural(c.speeches, 'line')}, ${plural(c.scenes, 'scene')}, ${Math.round(c.words / total * 100)}% of dialogue` : c.scenes ? `Silent, ${plural(c.scenes, 'scene')}` : 'Not in the script yet'}</span>
            </button>
            <IconButton s="sm" icon="highlight" label="Highlight dialogue" aria-pressed={!!p?.highlight} style={p?.highlight ? { opacity: 1 } : undefined} onClick={() => setProfile(c.name, { highlight: !p?.highlight, color: p?.color ?? '#4a86e0' })} />
            <IconButton s="sm" icon={on ? 'chevronUp' : 'chevronDown'} label={on ? 'Close profile' : 'Edit profile'} aria-expanded={on} style={{ opacity: 1 }} onClick={() => setOpen(on ? null : c.name)} />
          </div>
          {on && <div style={{ padding: '4px 12px 14px' }}><ProfileForm name={c.name} />
            <div className="g-row" style={{ marginTop: 12 }}><Button s="sm" icon="edit" onClick={() => runCommand('tools.renameCharacter', { name: c.name })}>Rename</Button>
              <Button s="sm" onClick={() => runCommand('tools.arcs', c.name)}>Arc</Button>
              {!c.speeches && !c.scenes && <Button s="sm" v="danger" onClick={() => { useApp.getState().update(d => ({ ...d, characters: d.characters.filter(x => x.name !== c.name) })); setOpen(null) }}>Remove</Button>}</div></div>}
        </div>
      })}
    </div>
    <div className="g-nav-foot"><span>{plural(list.length, 'character')}</span><span>{plural(stats.reduce((n, s) => n + s.speeches, 0), 'line')}</span></div>
  </>
}
const menu = (name: string, profile: () => void) => [
  { label: 'Next line', icon: 'chevronRight', run: () => nextLineOf(name) }, { label: 'Edit profile', icon: 'person', run: profile },
  { label: 'Rename…', icon: 'edit', run: () => runCommand('tools.renameCharacter', { name }) },
  { label: 'Character arc', icon: 'scenes', run: () => runCommand('tools.arcs', name) },
  { label: 'Dialogue report', icon: 'table', run: () => runCommand('tools.reports', { report: 'dialogue', character: name }) },
]
