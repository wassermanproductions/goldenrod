import { useMemo, useRef, useState } from 'react'
import { COMMANDS } from '@core/commands'
import { ELEMENT_LABELS, liveTextOf } from '@core/model'
import { useApp } from '../state/store'
import { useDerived } from '../state/derived'
import { jumpTo, nextLineOf } from '../state/actions'
import { canRun, isEditorCommand, labelOf, runCommand } from '../commands'
import { formatKeys } from '../keys'
import { Empty, Input } from '../ui/common'
import { Icon } from '../icons'
import { closeDialog, Dialog } from './Dialog'

/** Higher is better, 0 is no match. Word starts and runs of letters count most. */
export function fuzzy(query: string, text: string): number {
  const q = query.toLowerCase().replace(/\s+/g, ''), t = text.toLowerCase()
  if (!q) return 1
  const whole = t.indexOf(query.toLowerCase().trim())
  if (whole >= 0) return 1000 - whole - t.length / 100 + (whole === 0 || /\W/.test(t[whole - 1]) ? 200 : 0)
  let score = 0, at = 0, run = 0
  for (const c of q) {
    const i = t.indexOf(c, at)
    if (i < 0) return 0
    run = i === at && i > 0 ? run + 1 : 0
    score += (i === 0 || /[\s./(-]/.test(t[i - 1]) ? 12 : 1) + run * 4 - Math.min(6, i - at)
    at = i + 1
  }
  return score > q.length * 2 ? score : 0
}
interface Item { key: string; label: string; hint: string; keys?: string; icon: string; run: () => void; boost?: number }

function Picker({ items, placeholder, label, empty, first = [] }: { items: (q: string) => Item[]; placeholder: string; label: string; empty: string; first?: Item[] }) {
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const list = useMemo(() => (q.trim() ? items(q.trim()) : first.length ? first : items('')).slice(0, 60), [q, items, first])
  const box = useRef<HTMLDivElement>(null)
  const go = (i: Item | undefined) => { if (i) { closeDialog(); setTimeout(i.run) } }
  const move = (n: number) => { const i = (n + list.length) % Math.max(1, list.length); setAt(i); box.current?.children[i]?.scrollIntoView({ block: 'nearest' }) }
  return <Dialog bare label={label} width={620}>
    <div style={{ padding: 12, borderBottom: '1px solid var(--hair)' }}>
      <Input data-autofocus role="combobox" aria-expanded="true" aria-controls="g-pick" aria-activedescendant={list[at] ? `g-pick-${at}` : undefined} aria-label={label} placeholder={placeholder} value={q} style={{ height: 38, fontSize: 15 }}
        onChange={e => { setQ(e.target.value); setAt(0); if (box.current) box.current.scrollTop = 0 }}
        onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); move(at + 1) } else if (e.key === 'ArrowUp') { e.preventDefault(); move(at - 1) } else if (e.key === 'Enter') { e.preventDefault(); go(list[at]) } }} />
    </div>
    <div id="g-pick" ref={box} role="listbox" aria-label={label} style={{ overflow: 'auto', padding: 6, maxHeight: 'min(430px, 60vh)' }}>
      {list.map((i, n) => <div key={i.key} id={`g-pick-${n}`} role="option" aria-selected={n === at} className="g-item" onPointerMove={() => setAt(n)} onClick={() => go(i)}>
        <Icon name={i.icon} style={{ color: 'var(--muted)', flex: 'none' }} /><span className="g-ellipsis g-grow">{i.label}</span><span className="g-hint g-ellipsis" style={{ flex: '0 1 auto' }}>{i.hint}</span>{i.keys && <kbd className="g-kbd">{i.keys}</kbd>}</div>)}
      {!list.length && <Empty icon="search" title={empty} />}
    </div>
  </Dialog>
}

export function PaletteDialog() {
  const doc = useApp(s => s.doc)
  const { scenes, characters } = useDerived()
  const all = useMemo<Item[]>(() => [
    ...COMMANDS.filter(c => c.id !== 'edit.palette' && canRun(c.id)).map(c => ({ key: c.id, label: labelOf(c), hint: c.sub ? `${c.menu}, ${c.sub}` : c.menu, keys: c.keys && formatKeys(c.keys), icon: isEditorCommand(c.id) ? 'edit' : 'command', boost: 5, run: () => runCommand(c.id) })),
    ...(doc ? scenes.map(s => ({ key: s.element.id, label: `${s.number}. ${s.heading || 'Untitled scene'}`, hint: `Page ${s.page}`, icon: 'scenes', run: () => jumpTo(s.element.id) })) : []),
    ...(doc ? characters.map(c => ({ key: 'c' + c.name, label: c.name, hint: c.speeches === 1 ? '1 line' : `${c.speeches} lines`, icon: 'person', run: () => nextLineOf(c.name) })) : []),
  ], [doc, scenes, characters])
  const items = useMemo(() => (q: string) => all.map(i => ({ i, s: fuzzy(q, i.label) + (i.boost ?? 0) * (fuzzy(q, i.label) ? 1 : 0) })).filter(x => x.s > 0).sort((a, b) => b.s - a.s).map(x => x.i), [all])
  return <Picker label="Command palette" placeholder="Search commands, scenes and characters" empty="Nothing matches" items={items} />
}

export function GotoDialog() {
  const { scenes, layout } = useDerived()
  const elements = useApp(s => s.doc!.elements)
  const items = useMemo(() => (q: string): Item[] => {
    const page = /^(?:p(?:age)?\.?\s*)?(\d+[a-z]*)$/i.exec(q)?.[1].toUpperCase()
    const pages: Item[] = []
    const hit = page && layout?.pages.find(p => p.label.toUpperCase() === page)
    if (hit) {
      const line = hit.lines.find(l => l.kind === 'text' && l.elementId)
      if (line) pages.push({ key: 'page', label: `Page ${hit.label}`, hint: '', icon: 'page', run: () => jumpTo(line.elementId!, { from: line.from, to: line.from }) })
    }
    const exact = scenes.filter(s => s.number.toUpperCase() === q.toUpperCase())
    const rest = scenes.filter(s => !exact.includes(s)).map(s => ({ s, n: fuzzy(q, `${s.heading} ${s.element.scene?.title ?? ''}`) })).filter(x => x.n > 0).sort((a, b) => (q ? b.n - a.n : 0)).map(x => x.s)
    const marks = q ? elements.filter(e => (e.bookmark || e.type === 'act') && fuzzy(q, `${e.bookmark ?? ''} ${liveTextOf(e)}`) > 100).map(e => ({ key: 'm' + e.id, label: e.bookmark || liveTextOf(e), hint: e.bookmark ? 'Bookmark' : ELEMENT_LABELS.act, icon: 'bookmark', run: () => jumpTo(e.id) })) : []
    const scene = (s: (typeof scenes)[number]): Item => ({ key: s.element.id, label: `${s.number}. ${s.heading || 'Untitled scene'}`, hint: `Page ${s.page}`, icon: 'scenes', run: () => jumpTo(s.element.id) })
    return /^p/i.test(q) ? [...pages, ...rest.map(scene), ...marks] : [...exact.map(scene), ...pages, ...marks, ...rest.map(scene)]
  }, [scenes, layout, elements])
  return <Picker label="Go to" placeholder="Scene number, page (p12) or words from a heading" empty="No scene or page matches" items={items} />
}
