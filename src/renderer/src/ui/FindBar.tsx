import { useEffect, useRef, useState } from 'react'
import { ELEMENT_LABELS, type ElementType } from '@core/model'
import { useApp, type FindFormat, type FindQuery, type FindResult } from '../state/store'
import { ELEMENT_ORDER } from './Toolbar'
import { Button, IconButton, Input, plural } from './common'
import { openMenu } from './menu'

const kept: { q: FindQuery; replace: string } = { q: { text: '', matchCase: false, wholeWord: false, regex: false, types: null, formats: null }, replace: '' }
const FORMATS: [FindFormat, string][] = [['bold', 'Bold'], ['italic', 'Italic'], ['underline', 'Underlined'], ['highlight', 'Highlighted'], ['revised', 'Revised'], ['note', 'With a note']]

export function FindBar() {
  const editor = useApp(s => s.editor)
  const elements = useApp(s => s.doc!.elements)
  const [q, setQ] = useState<FindQuery>(() => {
    const picked = useApp.getState().selection.text
    return picked && picked.length < 120 && !picked.includes('\n') ? { ...kept.q, text: picked, regex: false } : kept.q
  })
  const [replace, setReplace] = useState(kept.replace)
  const [result, setResult] = useState<FindResult | null>(null)
  const input = useRef<HTMLInputElement>(null)
  kept.q = q; kept.replace = replace
  const put = (p: Partial<FindQuery>) => setQ(s => ({ ...s, ...p }))
  // Reads the latest query, because the refresh after an edit runs late.
  const run = () => setResult(kept.q.text || kept.q.formats?.length ? editor?.find(kept.q) ?? null : (editor?.clearFind(), null))
  useEffect(run, [q, editor])
  useEffect(() => { const t = setTimeout(run, 250); return () => clearTimeout(t) }, [elements])
  useEffect(() => {
    const again = () => { input.current?.focus(); input.current?.select() }
    again()
    addEventListener('goldenrod:find', again)
    return () => { removeEventListener('goldenrod:find', again); useApp.getState().editor?.clearFind() }
  }, [])
  const close = () => { useApp.getState().set({ findOpen: false }); useApp.getState().editor?.focus() }
  const step = (d: 1 | -1) => { const r = editor?.findStep(d); if (r) setResult(r) }
  const put1 = (all: boolean) => {
    const n = editor?.replace(replace, all) ?? 0
    if (all) useApp.getState().toast(n ? `Replaced ${plural(n, 'match', 'matches')}` : 'Nothing to replace')
    editor?.flush(); run()
    // With nothing left to replace the buttons switch off, so the keyboard goes back to the search box.
    if (all) input.current?.focus()
  }
  const flag = (k: 'matchCase' | 'wholeWord' | 'regex', text: string, label: string) => <IconButton s="sm" label={label} aria-pressed={q[k]} onClick={() => put({ [k]: !q[k] })}><span style={{ font: '600 12px var(--font-ui)' }}>{text}</span></IconButton>
  const status = !q.text && !q.formats?.length ? '' : result?.error ? 'Pattern not valid' : !result?.count ? 'No matches' : result.index > 0 ? `${result.index} of ${result.count.toLocaleString()}` : plural(result.count, 'match', 'matches')
  const label = q.types ? (q.types.length === 1 ? ELEMENT_LABELS[q.types[0]] : `${q.types.length} elements`) : 'Everywhere'
  const pick = (t: ElementType) => put({ types: q.types?.includes(t) ? (q.types.length > 1 ? q.types.filter(x => x !== t) : null) : [...(q.types ?? []), t] })
  const format = (f: FindFormat) => { const now = q.formats ?? [], next = now.includes(f) ? now.filter(x => x !== f) : [...now, f]; put({ formats: next.length ? next : null }) }
  const formats = q.formats ? FORMATS.filter(([f]) => q.formats!.includes(f)).map(f => f[1]).join(', ') : 'Any format'
  return <div className="g-find" role="search" aria-label="Find and replace" onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() } }}>
    <div className="g-find-field"><Input ref={input} aria-label="Find" placeholder="Find" value={q.text} onChange={e => put({ text: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1) } }} />
      <span className="g-find-n" role="status" style={result?.error ? { color: 'var(--danger)' } : undefined}>{status}</span></div>
    <IconButton s="sm" icon="chevronUp" label="Previous match" command="edit.findPrev" disabled={!result?.count} onClick={() => step(-1)} /><IconButton s="sm" icon="chevronDown" label="Next match" command="edit.findNext" disabled={!result?.count} onClick={() => step(1)} />
    {flag('matchCase', 'Aa', 'Match case')}{flag('wholeWord', 'W', 'Whole words')}{flag('regex', '.*', 'Pattern (regular expression)')}
    <Button s="sm" v="quiet" aria-haspopup="menu" onClick={e => openMenu(e.currentTarget, [{ label: 'Everywhere', checked: !q.types, run: () => put({ types: null }) }, { sep: true }, ...ELEMENT_ORDER.map(t => ({ label: ELEMENT_LABELS[t], checked: !!q.types?.includes(t), run: () => pick(t) }))])}>{label}</Button>
    <Button s="sm" v="quiet" aria-haspopup="menu" aria-label={`Format: ${formats}`} data-tip="Find words by how they are marked" style={q.formats ? { color: 'var(--accent-text)' } : undefined} onClick={e => openMenu(e.currentTarget, [{ label: 'Any format', checked: !q.formats, run: () => put({ formats: null }) }, { sep: true }, ...FORMATS.map(([f, name]) => ({ label: name, checked: !!q.formats?.includes(f), run: () => format(f) }))])}>{formats}</Button>
    <div className="g-find-field"><Input aria-label="Replace with" placeholder="Replace with" value={replace} onChange={e => setReplace(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); put1(false) } }} /></div>
    <Button s="sm" disabled={!result?.count} onClick={() => put1(false)}>Replace</Button><Button s="sm" disabled={!result?.count} onClick={() => put1(true)}>All</Button>
    <span className="g-grow" /><IconButton s="sm" icon="close" label="Close" onClick={close} />
  </div>
}
