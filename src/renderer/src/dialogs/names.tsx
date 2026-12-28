import { useMemo, useState } from 'react'
import { findNames, initial, ORIGINS, type NameFilter } from '@core/names'
import { useApp } from '../state/store'
import { useDerived } from '../state/derived'
import { setProfile } from '../state/actions'
import { Button, Empty, Field, IconButton, Segmented, Select } from '../ui/common'
import { closeDialog, Dialog } from './Dialog'

const LETTERS = [['', 'Any letter'], ...[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(l => [l, l] as const)] as const
/** Kept while the app is open, so coming back carries on from the same list. */
let kept: { f: NameFilter; seed: number } = { f: { kind: 'all', origin: 'all', first: '', last: '', part: 'full' }, seed: Math.floor(Math.random() * 1e6) }

export function NamesDialog() {
  const [{ f, seed }, setState] = useState(kept)
  const speaking = useDerived(s => s.characters), profiles = useApp(s => s.doc!.characters)
  const cast = useMemo(() => [...new Set([...speaking.map(c => c.name), ...profiles.map(c => c.name)])], [speaking, profiles])
  const put = (p: Partial<NameFilter>) => setState(kept = { f: { ...f, ...p }, seed })
  const list = useMemo(() => findNames(f, seed), [f, seed])
  const add = (name: string) => { setProfile(name.toUpperCase(), {}); useApp.getState().toast(`${name} is in People and will be offered in cues`, 'success') }
  const copy = (name: string) => { void navigator.clipboard.writeText(name); useApp.getState().toast(`Copied “${name}”`) }
  return <Dialog title="Find a name" about="For the characters you have not met yet." width={680} height={600}
    footer={<><span className="g-grow">Pairs are made at random. Check a full name for real people before you shoot.</span><Button icon="swap" onClick={() => setState(kept = { f, seed: seed + 1 })}>More names</Button><Button v="primary" onClick={closeDialog}>Done</Button></>}>
    <div className="g-stack">
      <div className="g-row g-wrap" style={{ gap: 12 }}>
        <Segmented<NameFilter['part']> label="Which names" value={f.part} onChange={part => put({ part })} options={[['full', 'Full names'], ['first', 'First'], ['last', 'Last']]} />
        {f.part !== 'last' && <Segmented<NameFilter['kind']> label="First names for" value={f.kind} onChange={kind => put({ kind })} options={[['all', 'Anyone'], ['she', 'Women'], ['he', 'Men'], ['any', 'Either']]} />}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
        <Field label="Origin"><Select value={f.origin} onChange={origin => put({ origin })} options={[['all', 'Every origin'], ...ORIGINS.map(o => [o.id, o.label] as const)]} /></Field>
        {f.part !== 'last' && <Field label="First name starts with"><Select<string> value={f.first} onChange={first => put({ first })} options={LETTERS} /></Field>}
        {f.part !== 'first' && <Field label="Last name starts with"><Select<string> value={f.last} onChange={last => put({ last })} options={LETTERS} /></Field>}
      </div>
      {!list.length ? <Empty icon="search" title="No names fit">Try another letter or origin.</Empty>
        : <ul className="g-names" aria-label="Names">{list.map(({ name, origin }) => {
          const taken = cast.includes(name.toUpperCase()), like = !taken && cast.find(c => initial(c) === initial(name))
          return <li key={name + origin}><span className="g-grow"><strong className="g-ellipsis">{name}</strong><small className="g-hint g-ellipsis">{taken ? 'In this script' : like ? `Same first letter as ${like}` : origin}</small></span>
            <IconButton s="sm" icon="copy" label={`Copy ${name}`} onClick={() => copy(name)} /><IconButton s="sm" icon={taken ? 'check' : 'plus'} label={taken ? `${name} is in People` : `Add ${name} to People`} disabled={taken} onClick={() => add(name)} /></li>
        })}</ul>}
    </div>
  </Dialog>
}
