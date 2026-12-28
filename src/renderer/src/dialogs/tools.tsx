import { Fragment, useMemo, useState } from 'react'
import { checkFormat, fixAll, type Issue } from '@core/check'
import { ELEMENT_LABELS, liveTextOf, uid, type ElementType, type Macro, type ScriptDocument, type SmartLists } from '@core/model'
import { characterName, collectSmart } from '@core/smart'
import { useApp } from '../state/store'
import { useDerived } from '../state/derived'
import { jumpTo, withEditor } from '../state/actions'
import { ELEMENT_ORDER } from '../ui/Toolbar'
import { Button, Check, Empty, Field, IconButton, Input, plural, Select } from '../ui/common'
import { Icon } from '../icons'
import { closeDialog, Dialog } from './Dialog'
import { asRevised } from './importDraft'

/** How many of one kind of issue are listed before the rest are folded away. */
const FEW = 4
export function CheckDialog() {
  const [open, setOpen] = useState<string[]>([])
  const doc = useApp(s => s.doc!)
  const update = useApp(s => s.update)
  const pageOf = useDerived(s => s.layout?.pageOf)
  const [ignored, setIgnored] = useState<string[]>([])
  const issues = useMemo(() => checkFormat(doc).filter(i => !ignored.includes(i.id)), [doc, ignored])
  const fixable = issues.filter(i => i.fix)
  const rules = useMemo(() => [...new Set(issues.map(i => i.rule))].map(rule => [rule, issues.filter(i => i.rule === rule)] as const), [issues])
  const jump = (i: Issue) => { closeDialog(); setTimeout(() => jumpTo(i.elementId)) }
  const name = { error: 'Problem', warning: 'Check', info: 'Suggestion' }
  return <Dialog title="Format check" about={issues.length ? `${plural(issues.length, 'thing')} to look at.` : undefined} width={680} footer={<><span className="g-grow">{fixable.length ? `${fixable.length} can be fixed for you` : ''}</span>
    {fixable.length > 0 ? <Button v="primary" onClick={() => { update(d => asRevised(d, fixAll(d, fixable.map(i => i.id)))); useApp.getState().toast(`Fixed ${plural(fixable.length, 'issue')}`, 'success') }}>Fix all</Button> : <Button v="primary" onClick={closeDialog}>Done</Button>}</>}>
    {!issues.length ? <Empty icon="check" title="The format looks right">Headings, cues, dialogue and spacing all follow the standard.</Empty>
      : <ul className="g-list">{rules.map(([rule, list]) => <Fragment key={rule}>{(open.includes(rule) || list.length <= FEW + 1 ? list : list.slice(0, FEW)).map(i => <li key={i.id}>
        <Icon name={i.severity === 'info' ? 'info' : 'warning'} aria-label={name[i.severity]} style={{ flex: 'none', color: i.severity === 'error' ? 'var(--danger)' : i.severity === 'warning' ? 'var(--accent-text)' : 'var(--muted)' }} />
        <button type="button" className="g-grow" data-tip="Go to this line" onClick={() => jump(i)}>{i.message}<span className="g-hint" style={{ display: 'block' }}>{pageOf?.get(i.elementId) ? `Page ${pageOf.get(i.elementId)}` : ''}</span></button>
        {i.fix && <Button s="sm" onClick={() => update(d => asRevised(d, i.fix!(d)))}>{i.fixLabel ?? 'Fix'}</Button>}<IconButton s="sm" icon="close" label="Ignore" onClick={() => setIgnored(l => [...l, i.id])} /></li>)}
        {list.length > FEW + 1 && !open.includes(rule) && <li><button type="button" className="g-grow g-muted" onClick={() => setOpen(o => [...o, rule])}>Show {list.length - FEW} more like this</button></li>}</Fragment>)}</ul>}
  </Dialog>
}

const LISTS: [keyof SmartLists, string, string][] = [
  ['characters', 'Characters', 'Names offered in cues, besides everyone who already speaks.'], ['locations', 'Locations', 'Places offered in scene headings, besides those already used.'], ['times', 'Times of day', 'The end of a scene heading.'],
  ['intros', 'Heading starts', 'The beginning of a scene heading.'], ['transitions', 'Transitions', ''], ['extensions', 'Cue extensions', 'What follows a name, such as (V.O.).'],
]
export function SmartDialog() {
  const doc = useApp(s => s.doc!)
  const [lists, setLists] = useState<SmartLists>(doc.smart)
  const [hidden, setHidden] = useState<string[]>(doc.unsuggested ?? [])
  const [key, setKey] = useState<keyof SmartLists>('characters')
  const [add, setAdd] = useState('')
  const found = useMemo(() => collectSmart(doc), [doc])
  const list = lists[key]
  const learned = [...new Set(found[key])].filter(x => !list.includes(x) && !hidden.includes(x))
  const silenced = hidden.filter(x => found[key].includes(x) || list.includes(x))
  const put = (l: string[]) => setLists(s => ({ ...s, [key]: l }))
  const enter = () => { const v = add.trim().replace(/\s+/g, ' ').toUpperCase(); if (v && !list.includes(v)) put([...list, v]); setAdd('') }
  const [, name, hint] = LISTS.find(l => l[0] === key)!
  return <Dialog title="Autocomplete lists" width={680} height={540} flush footer={<><span className="g-grow" /><Button onClick={closeDialog}>Cancel</Button><Button v="primary" onClick={() => { useApp.getState().update(d => ({ ...d, smart: lists, unsuggested: hidden.length ? hidden : undefined })); closeDialog() }}>Save lists</Button></>}>
    <div className="g-side"><nav aria-label="Lists">{LISTS.map(([k, n]) => <button key={k} type="button" className="g-item" aria-current={k === key} onClick={() => setKey(k)}><span className="g-grow">{n}</span><span className="g-hint">{lists[k].length || ''}</span></button>)}</nav>
      <div className="g-stack">
        <div className="g-row"><Input data-autofocus aria-label={`Add to ${name}`} placeholder="Add an entry" value={add} onChange={e => setAdd(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && add.trim()) { e.preventDefault(); enter() } }} /><Button onClick={enter} disabled={!add.trim()}>Add</Button><Button onClick={() => put([...list].sort((a, b) => a.localeCompare(b)))} disabled={list.length < 2}>Sort</Button></div>
        {hint && <p className="g-hint">{hint}</p>}
        {list.length ? <ul className="g-list">{list.map((x, i) => <li key={x} style={{ minHeight: 36, padding: '3px 6px 3px 14px' }}><span className="g-grow g-num">{x}</span><IconButton s="sm" icon="chevronUp" label={`Move ${x} up`} disabled={!i} onClick={() => { const l = [...list]; [l[i - 1], l[i]] = [l[i], l[i - 1]]; put(l) }} /><IconButton s="sm" icon="close" label={`Remove ${x}`} onClick={() => put(list.filter(y => y !== x))} /></li>)}</ul> : <p className="g-muted">Nothing added yet.</p>}
        {!!learned.length && <div className="g-field"><span className="g-label">Learned from the script</span><ul className="g-list">{learned.slice(0, 200).map(x => <li key={x} style={{ minHeight: 32, padding: '2px 6px 2px 14px' }}><span className="g-grow g-num">{x}</span><Button s="sm" v="quiet" aria-label={`Keep ${x} in the list`} onClick={() => put([...list, x])}>Keep</Button><Button s="sm" v="quiet" aria-label={`Stop suggesting ${x}`} onClick={() => setHidden(h => [...h, x])}>Stop suggesting</Button></li>)}</ul></div>}
        {!!silenced.length && <div className="g-field"><span className="g-label">Never suggested</span><div className="g-chips">{silenced.map(x => <button key={x} type="button" className="g-chip" data-tip="Suggest again" onClick={() => setHidden(h => h.filter(y => y !== x))}><Icon name="plus" size={11} />{x}</button>)}</div></div>}
      </div></div>
  </Dialog>
}

export function MacrosDialog() {
  const [list, setList] = useState<Macro[]>(() => useApp.getState().doc!.macros)
  const put = (id: string, p: Partial<Macro>) => setList(l => l.map(m => (m.id === id ? { ...m, ...p } : m)))
  const triggers = list.map(m => m.trigger.trim().toLowerCase())
  const clash = triggers.find((t, i) => t && triggers.indexOf(t) !== i)
  const spaced = triggers.find(t => /\s/.test(t))
  const problem = clash ? `“${clash}” is used twice.` : spaced ? `“${spaced}” has a space in it.` : ''
  const add = (m: Partial<Macro> = {}) => setList(l => [...l, { id: uid('m'), trigger: '', text: '', ...m }])
  return <Dialog title="Shortcuts and autocorrect" about="Type the short form followed by a space and the full text takes its place." width={720}
    footer={<><span className="g-grow" style={problem ? { color: 'var(--danger)' } : undefined}>{problem}</span><Button onClick={closeDialog}>Cancel</Button><Button v="primary" disabled={!!problem} onClick={() => { useApp.getState().update(d => ({ ...d, macros: list.filter(m => m.trigger.trim() && m.text).map(m => ({ ...m, trigger: m.trigger.trim() })) })); closeDialog() }}>Save</Button></>}>
    {!list.length ? <Empty icon="edit" title="No shortcuts yet" action={<div className="g-row"><Button onClick={() => add()}>Add shortcut</Button><Button v="quiet" onClick={() => { add({ trigger: 'cu', text: 'CLOSE ON ', element: 'shot' }); add({ trigger: 'teh', text: 'the' }); add({ trigger: 'ftb', text: 'FADE TO BLACK.', element: 'transition' }) }}>Start with examples</Button></div>}>For names you type all day, stock phrases and your own common typos.</Empty>
      : <div className="g-stack" style={{ gap: 8 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '120px minmax(0,1fr) 170px 28px', gap: 8 }} className="g-label"><span>Short form</span><span>Full text</span><span>Changes the element to</span><span /></div>
        {list.map(m => <div key={m.id} style={{ display: 'grid', gridTemplateColumns: '120px minmax(0,1fr) 170px 28px', gap: 8, alignItems: 'start' }}>
          <Input aria-label="Short form" autoFocus={!m.trigger} value={m.trigger} onChange={e => put(m.id, { trigger: e.target.value })} /><Input aria-label="Full text" value={m.text} onChange={e => put(m.id, { text: e.target.value })} />
          <Select aria-label="Element" value={m.element ?? ''} options={[['', 'No change'], ...ELEMENT_ORDER.map(t => [t, ELEMENT_LABELS[t]] as [ElementType | '', string])]} onChange={v => put(m.id, { element: v || undefined })} /><IconButton icon="trash" label="Remove" onClick={() => setList(l => l.filter(x => x.id !== m.id))} /></div>)}
        <div><Button s="sm" icon="plus" onClick={() => add()}>Add shortcut</Button></div></div>}
  </Dialog>
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Rename a character everywhere it is recorded; `mentions` also changes the name inside other text. */
export function renameCharacter(doc: ScriptDocument, from: string, to: string, mentions: boolean): ScriptDocument {
  const name = to.trim().replace(/\s+/g, ' ')
  const cue = new RegExp(`(^|\\W)${escape(from)}(?=$|\\W)`, 'iu'), any = new RegExp(`(?<![\\p{L}\\p{N}])${escape(from)}(?![\\p{L}\\p{N}])`, 'giu')
  const cased = (hit: string) => (hit === hit.toUpperCase() ? name.toUpperCase() : hit === hit.toLowerCase() ? name.toLowerCase() : name.split(' ').map(w => (w === w.toUpperCase() && w.length > 1 ? w[0] + w.slice(1).toLowerCase() : w)).join(' '))
  const inText = (s: string) => s.replace(any, cased)
  const change = (e: ScriptDocument['elements'][number]): typeof e => {
    const isCue = e.type === 'character' && characterName(liveTextOf(e)) === from
    if (!isCue && !(mentions && e.type !== 'character')) { if (!e.scene) return e }
    const fix = (runs: typeof e.runs): typeof e.runs => {
      const whole = runs.map(r => r.text).join('')
      const next = isCue ? whole.replace(cue, (_, a: string) => a + name.toUpperCase()) : mentions && e.type !== 'character' ? inText(whole) : whole
      if (next === whole) return runs
      // Names split across formatting take the formatting of their first letter.
      if (runs.length === 1) return [{ ...runs[0], text: next }]
      const out = runs.map(r => ({ ...r, text: '' })); let at = 0
      const re = isCue ? cue : any; const hits: [number, number, string][] = []
      if (isCue) { const m = cue.exec(whole); if (m) hits.push([m.index + m[1].length, m.index + m[0].length, name.toUpperCase()]) } else for (const m of whole.matchAll(re)) hits.push([m.index, m.index + m[0].length, cased(m[0])])
      runs.forEach((r, i) => { for (const ch of r.text) { const hit = hits.find(h => at >= h[0] && at < h[1]); if (!hit) out[i].text += ch; else if (at === hit[0]) out[i].text += hit[2]; at += ch.length } })
      return out.filter(r => r.text)
    }
    const scene = e.scene && { ...e.scene, ...(e.scene.silent ? { silent: [...new Set(e.scene.silent.map(s => (characterName(s) === from ? name.toUpperCase() : s)))] } : {}),
      ...(e.scene.arcBeats?.[from] !== undefined ? { arcBeats: Object.fromEntries(Object.entries(e.scene.arcBeats).map(([k, v]) => [k === from ? name.toUpperCase() : k, v])) } : {}),
      ...(e.scene.omitted ? { omitted: e.scene.omitted.map(change) } : {}), ...(mentions && e.scene.summary ? { summary: inText(e.scene.summary) } : {}), ...(mentions && e.scene.title ? { title: inText(e.scene.title) } : {}) }
    return { ...e, runs: fix(e.runs), ...(e.alts ? { alts: e.alts.map(fix) } : {}), ...(scene ? { scene } : {}) }
  }
  const NAME = name.toUpperCase(), old = doc.characters.find(c => c.name === from), into = doc.characters.find(c => c.name === NAME)
  const kept = old ? [{ ...old, ...Object.fromEntries(Object.entries(into ?? {}).filter(([, v]) => v !== undefined && v !== '')), name: NAME }] : []
  return { ...doc, elements: doc.elements.map(change), characters: old ? [...doc.characters.filter(c => c !== old && c !== into), ...kept] : doc.characters,
    smart: { ...doc.smart, characters: [...new Set(doc.smart.characters.map(c => (c === from ? NAME : c)))] },
    beats: mentions ? doc.beats.map(b => ({ ...b, title: inText(b.title), text: inText(b.text) })) : doc.beats, outline: mentions ? doc.outline.map(o => ({ ...o, title: inText(o.title), text: inText(o.text) })) : doc.outline }
}
export function RenameCharacterDialog({ arg }: { arg?: { name?: string } }) {
  const doc = useApp(s => s.doc!)
  const people = useDerived(s => s.characters)
  const names = useMemo(() => [...new Set([...people.map(p => p.name), ...doc.characters.map(c => c.name)])].sort(), [people, doc.characters])
  const [from, setFrom] = useState(arg?.name ?? names[0] ?? '')
  const [to, setTo] = useState('')
  const [mentions, setMentions] = useState(true)
  const NAME = to.trim().replace(/\s+/g, ' ').toUpperCase()
  const count = useMemo(() => ({ cues: doc.elements.filter(e => e.type === 'character' && characterName(liveTextOf(e)) === from).length,
    text: from ? doc.elements.reduce((n, e) => n + (e.type === 'character' ? 0 : [...liveTextOf(e).matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${escape(from)}(?![\\p{L}\\p{N}])`, 'giu'))].length), 0) : 0 }), [doc.elements, from])
  const go = () => { useApp.getState().update(d => asRevised(d, renameCharacter(d, from, to, mentions))); closeDialog(); useApp.getState().toast(`${from} is now ${NAME}`, 'success') }
  if (!names.length) return <Dialog title="Rename character"><Empty icon="person" title="No characters yet">Characters appear here once someone speaks.</Empty></Dialog>
  return <Dialog title="Rename character" width={480} footer={<><span className="g-grow" /><Button onClick={closeDialog}>Cancel</Button><Button v="primary" disabled={!NAME || NAME === from} onClick={go}>{names.includes(NAME) && NAME !== from ? 'Merge' : 'Rename'}</Button></>}>
    <div className="g-stack"><Field label="Character"><Select value={from} options={names.map(n => [n, n] as const)} onChange={setFrom} /></Field>
      <Field label="New name"><Input data-autofocus value={to} onChange={e => setTo(e.target.value)} /></Field>
      <Check label={count.text ? `Also change ${plural(count.text, 'mention')} in action, dialogue and beats` : 'Also change the name in beats and the outline'} checked={mentions} onChange={setMentions} />
      <p className="g-hint">{names.includes(NAME) && NAME !== from ? `${NAME} already exists. The two will become one character.` : `${plural(count.cues, 'cue')} will change.`}</p></div>
  </Dialog>
}

export function TagDialog() {
  const doc = useApp(s => s.doc!)
  const [text] = useState(() => useApp.getState().selection.text.replace(/\s+/g, ' ').trim())
  const [cat, setCat] = useState(() => localStorage.getItem('tag-category') ?? 'props')
  const [label, setLabel] = useState(text.slice(0, 80))
  const category = doc.tagCategories.find(c => c.id === cat) ?? doc.tagCategories[0]
  const same = doc.tags.filter(t => t.categoryId === category?.id)
  const existing = same.find(t => t.label.toLowerCase() === label.trim().toLowerCase())
  const [every, setEvery] = useState(false)
  const others = useMemo(() => (text ? doc.elements.reduce((n, e) => n + [...liveTextOf(e).matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${escape(text)}(?![\\p{L}\\p{N}])`, 'giu'))].length, 0) : 0), [doc.elements, text])
  const go = () => {
    const id = existing?.id ?? uid('t')
    localStorage.setItem('tag-category', category.id)
    closeDialog()
    withEditor(ed => {
      if (!existing) useApp.getState().update(d => ({ ...d, tags: [...d.tags, { id, categoryId: category.id, label: label.trim() }] }), { undo: false })
      const ok = ed.addTag(id)
      if (every && text) useApp.getState().update(d => ({ ...d, elements: tagEverywhere(d.elements, text, id) }))
      if (ok || every) useApp.getState().toast(`Tagged “${label.trim()}” as ${category.name}`, 'success')
      else { if (!existing) useApp.getState().update(d => ({ ...d, tags: d.tags.filter(t => t.id !== id) }), { undo: false }); useApp.getState().toast('Select the words to tag first.') }
    })
  }
  return <Dialog title="Tag selection" about={text ? `“${text.length > 90 ? text.slice(0, 90) + '…' : text}”` : undefined} width={560} footer={<><span className="g-grow">{existing ? 'Adds to an item that is already tagged' : ''}</span><Button onClick={closeDialog}>Cancel</Button><Button v="primary" disabled={!label.trim() || !category} onClick={go}>Tag</Button></>}>
    <div className="g-stack"><Field label="Item"><Input data-autofocus list="g-same" value={label} onFocus={e => e.target.select()} onChange={e => setLabel(e.target.value)} /><datalist id="g-same">{same.map(t => <option key={t.id} value={t.label} />)}</datalist></Field>
      <div className="g-field"><span className="g-label">Category</span><div className="g-chips" role="radiogroup" aria-label="Category">{doc.tagCategories.map(c => <button key={c.id} type="button" role="radio" aria-checked={c.id === category?.id} className="g-chip" style={c.id === category?.id ? { background: 'var(--accent-soft)', borderColor: 'var(--accent)', color: 'var(--ink)' } : undefined} onClick={() => setCat(c.id)}><i className="g-dot" style={{ background: c.color }} />{c.name}</button>)}</div></div>
      {others > 1 && <Check label={`Tag all ${others} uses of these words`} checked={every} onChange={setEvery} />}</div>
  </Dialog>
}
export function tagEverywhere(elements: ScriptDocument['elements'], text: string, id: string): ScriptDocument['elements'] {
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${escape(text)}(?![\\p{L}\\p{N}])`, 'giu')
  return elements.map(e => {
    const whole = e.runs.map(r => r.text).join(''), hits = [...whole.matchAll(re)].map(m => [m.index, m.index + m[0].length] as const)
    if (!hits.length) return e
    let at = 0
    const runs = e.runs.flatMap(r => {
      const start = at, end = (at += r.text.length)
      const cuts = [...new Set([start, end, ...hits.flat().filter(x => x > start && x < end)])].sort((a, b) => a - b)
      return cuts.slice(0, -1).map((c, i) => { const inside = hits.some(h => c >= h[0] && c < h[1]); return { ...r, text: r.text.slice(c - start, cuts[i + 1] - start), ...(inside && !r.tags?.includes(id) ? { tags: [...(r.tags ?? []), id] } : {}) } })
    })
    return { ...e, runs }
  })
}
