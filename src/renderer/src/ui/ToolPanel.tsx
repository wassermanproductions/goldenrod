/** The spelling check and the thesaurus: panels beside the script, so the words stay in view. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SpellingState } from '@core/bridge'
import { PART_NAMES, wantsParticiple } from '@core/inflect'
import { ELEMENT_LABELS } from '@core/model'
import { matchCase, matchQuotes, occurrences, scan, skipsFor, type Miss } from '@core/spelling'
import type { Meaning, Thesaurus } from '@core/thesaurus'
import { useApp, type WordSpot } from '../state/store'
import { useDerived } from '../state/derived'
import { linesOf } from '../state/actions'
import { ask, dictionaryWorks, ignoreWord, known, learn, onDictionary, replaceWith, stopIgnoring, suggestions, thesaurus } from '../state/words'
import { Icon } from '../icons'
import { Button, Empty, Field, IconButton, Input, plural, Resizer, Search, Segmented } from './common'
import { ErrorBoundary } from './ErrorBoundary'

const app = () => useApp.getState()
/** The word a panel is showing, where the cursor goes when it closes. */
let shown: { elementId: string; from: number; to: number } | null = null
function show(at: typeof shown) { shown = at; app().editor?.markWord(at) }

function closeTool() {
  const ed = app().editor
  if (shown) ed?.selectWord(shown.elementId, shown.from, shown.to)
  app().set({ tool: null })
  ed?.focus()
}

export function ToolPanel() {
  const tool = useApp(s => s.tool!)
  const width = useApp(s => s.prefs.inspectorWidth)
  const setPrefs = useApp(s => s.setPrefs)
  const title = tool.id === 'spelling' ? 'Check spelling' : 'Thesaurus'
  const close = closeTool
  return <aside className="g-panel g-tool" data-side="right" style={{ width }} aria-label={title}
    onKeyDown={e => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); close() } }}>
    <Resizer label={`${title} width`} value={width} min={260} max={460} side={-1} reset={296} style={{ left: -5 }}
      onChange={(inspectorWidth, done) => done ? setPrefs({ inspectorWidth }) : useApp.setState(s => ({ prefs: { ...s.prefs, inspectorWidth } }))} />
    <header className="g-tool-head"><h2 className="g-grow">{title}</h2><IconButton s="sm" icon="close" label="Close" onClick={close} /></header>
    <ErrorBoundary name={title.toLowerCase()} resetKey={tool.id}>{tool.id === 'spelling' ? <Spelling at={tool.at} /> : <Synonyms key={tool.at} word={tool.word ?? null} />}</ErrorBoundary>
  </aside>
}

/* ── Spelling ──────────────────────────────────────────────────────────── */

type Scope = 'selection' | 'scene' | 'script'
/** Places passed over with Ignore, for as long as the app is open. */
const passed = new Set<string>()
/** Each miss with a name that survives edits around it: the second "teh" in a line stays the second. */
function named(misses: Miss[]): (Miss & { id: string })[] {
  const n = new Map<string, number>()
  return misses.map(m => { const k = `${m.elementId}|${m.key}`, i = n.get(k) ?? 0; n.set(k, i + 1); return { ...m, id: `${k}|${i}` } })
}
interface Found { now: (Miss & { id: string }) | null; left: number; busy: boolean }

function Spelling({ at }: { at: number }) {
  const elements = useApp(s => s.doc!.elements), ignored = useApp(s => s.doc!.ignoredWords)
  const smart = useApp(s => s.doc!.smart), people = useApp(s => s.doc!.characters)
  const editor = useApp(s => s.editor)
  const [scope, setScope] = useState<Scope>('script')
  const [held, setHeld] = useState(false)
  const [ready, setReady] = useState(false)
  const [state, setState] = useState<SpellingState | null>(null)
  const [found, setFound] = useState<Found>({ now: null, left: 0, busy: true })
  const [typed, setTyped] = useState<{ id?: string; text: string }>({ text: '' })
  const [fixed, setFixed] = useState(0)
  const [again, setAgain] = useState(0)
  const scene = useRef<string | null>(null)
  /** Where to look next: just past the last word dealt with. */
  const next = useRef<{ id: string | null; from: number }>({ id: null, from: 0 })
  const token = useRef(0), focusedFor = useRef(-1), made = useRef<{ id: string; from: number; n: number }[]>([])
  const change = useRef<HTMLButtonElement>(null), input = useRef<HTMLInputElement>(null), body = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let live = true
    const { spelling } = window.goldenrod
    void spelling.use(true).then(s => { if (live) setState(s) })
    const offState = spelling.onChange(setState), offWords = onDictionary(() => setAgain(n => n + 1))
    return () => { live = false; offState(); offWords(); token.current++; void spelling.use(false); const ed = app().editor; ed?.holdSelection(false); show(null) }
  }, [])
  // Opening it, or asking for it again, starts from the cursor and the selection of that moment.
  useEffect(() => {
    if (!editor) return
    const { selection } = app(), several = !selection.empty && /\s/.test(selection.text.trim())
    editor.holdSelection(several)
    const span = editor.heldSelection()
    const spot = editor.wordAt()
    setHeld(several); setScope(several ? 'selection' : 'script')
    scene.current = selection.sceneId
    next.current = several && span ? { id: [...span.keys()][0], from: 0 } : { id: selection.elementId, from: spot?.from ?? 0 }
    setAgain(n => n + 1)
  }, [at, editor])
  useEffect(() => {
    if (ready) return
    const look = () => { if (dictionaryWorks()) { known.clear(); setReady(true) } }
    look()
    const t = setInterval(look, 250)
    return () => clearInterval(t)
  }, [ready, state])

  const run = useCallback(async () => {
    const mine = ++token.current, wanted = () => token.current === mine
    for (;;) {
      const { doc, editor: ed } = app()
      if (!doc) return
      const span = scope === 'selection' ? ed?.heldSelection() : null
      const list = scope === 'scene' && scene.current ? linesOf(doc.elements, scene.current) : span ? doc.elements.filter(e => span.has(e.id)) : doc.elements
      const start = Math.max(0, list.findIndex(e => e.id === next.current.id))
      const r = scan(list, skipsFor(doc), known, start)
      const keep = (m: Miss & { id: string }) => { if (passed.has(m.id)) return false; const s = span?.get(m.elementId); return !s || (m.from >= s[0] && m.to <= s[1]) }
      const behind = (m: Miss) => m.elementId === next.current.id && m.from < next.current.from
      const all = named(r.misses), sure = all.slice(0, r.settled).filter(keep), busy = r.need.length > 0
      const now = sure.find(m => !behind(m)) ?? (busy ? null : sure[0] ?? null)
      setFound({ now, left: all.filter(keep).length, busy })
      if (!busy) return
      await ask(r.need, wanted)
      if (!wanted()) return
    }
  }, [scope])
  useEffect(() => { if (ready && editor) void run() }, [run, ready, editor, elements, ignored, smart, people, again])

  const { now } = found
  const id = now?.id
  const options = useMemo(() => (now ? suggestions(now.text) : []), [id, now?.text])
  const page = useDerived(s => (now ? s.layout?.pageOf.get(now.elementId) : undefined))
  const type = now && elements.find(e => e.id === now.elementId)?.type
  const text = typed.id && typed.id === id ? typed.text : options[0] ?? now?.text ?? ''
  const setText = (t: string) => setTyped({ id, text: t })
  useEffect(() => { show(now) }, [id, now?.from, now?.to, editor])
  // The keyboard goes to what is most likely wanted next, unless the writer is back in the script.
  useEffect(() => {
    const here = document.activeElement
    if (at !== focusedFor.current) focusedFor.current = at
    else if (here && here !== document.body && !body.current?.contains(here)) return
    else if (here === input.current && !id) return
    const to = now ? (options.length ? change.current : input.current) : body.current
    to?.focus({ preventScroll: true })
    if (to === input.current) input.current?.select()
  }, [id, at, ready])

  const past = (m: Miss, by = m.to - m.from) => { next.current = { id: m.elementId, from: m.from + by } }
  const apply = (all: boolean) => {
    const to = text.trim(), ed = app().editor, doc = app().doc
    if (!now || !to || !ed || !doc) return
    ed.flush()
    let hits: Miss[] = [now]
    if (all) {
      const span = scope === 'selection' ? ed.heldSelection() : null
      const list = scope === 'scene' && scene.current ? linesOf(doc.elements, scene.current) : doc.elements
      hits = occurrences(list, now.key).filter(m => { const s = span?.get(m.elementId); return !span || (!!s && m.from >= s[0] && m.to <= s[1]) })
    }
    // Capitals that only came from this word are not wanted in the others.
    const base = matchCase(now.text, to.toLowerCase()) === to ? to.toLowerCase() : to
    const n = ed.replaceWords(hits.map(m => ({ elementId: m.elementId, from: m.from, to: m.to, was: m.text, text: m.text === now.text ? matchQuotes(m.text, to) : matchQuotes(m.text, matchCase(m.text, base)) })))
    if (!n) return setAgain(x => x + 1)
    past(now, to.length)
    made.current.push({ id: now.elementId, from: now.from, n })
    setFixed(x => x + n); setTyped({ text: '' })
    if (all) app().toast(`Changed ${plural(n, 'word')}`)
  }
  const undo = () => {
    const last = made.current.pop()
    if (!last) return
    next.current = last
    app().editor?.run('edit.undo'); app().editor?.flush()
    setFixed(n => n - last.n)
  }

  if (!ready) return <div className="g-tool-body" ref={body} tabIndex={-1}><NoDictionary state={state} /></div>
  const where = now && type ? `${ELEMENT_LABELS[type]}${page ? `, page ${page}` : ''}` : ''
  return <>
    <div className="g-tool-body" ref={body} tabIndex={-1}>
      <Segmented<Scope> label="Where to check" value={scope} onChange={s => { setScope(s); if (s === 'scene') scene.current = app().selection.sceneId ?? scene.current }}
        options={[...(held ? [['selection', 'Selection'] as const] : []), ['scene', 'Scene'], ['script', 'Whole script']]} />
      <p className="g-sr" role="status">{now ? `${now.text} is not in the dictionary. ${where}.` : found.busy ? 'Checking' : 'Spelling check finished'}</p>
      {now ? <>
        <div><p className="g-hint">Not in the dictionary</p><p className="g-tool-word">{now.text}</p><p className="g-hint">{where}</p></div>
        <Field label="Change to"><Input ref={input} value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); apply(false) } }} /></Field>
        {options.length ? <div className="g-chips" role="group" aria-label="Suggestions">{options.map(o => <button key={o} type="button" className="g-chip" aria-pressed={o === text} onClick={() => setText(o)} onDoubleClick={() => { setText(o); requestAnimationFrame(() => change.current?.click()) }}>{o}</button>)}</div>
          : <p className="g-hint">No suggestions. Type the word you meant, or leave it as it is.</p>}
        <div className="g-tool-acts">
          <Button ref={change} v="primary" disabled={!text.trim() || text === now.text} onClick={() => apply(false)}>Change</Button><Button disabled={!text.trim() || text === now.text} onClick={() => apply(true)}>Change all</Button>
          <Button onClick={() => { passed.add(now.id); past(now); setAgain(n => n + 1) }}>Ignore</Button><Button data-tip="Leaves this word alone everywhere in this script" onClick={() => { past(now); ignoreWord(now.text) }}>Ignore all</Button>
        </div>
        <Button v="quiet" icon="plus" style={{ alignSelf: 'flex-start', marginLeft: -8 }} data-tip={state?.system ? 'For every script, and other apps on this Mac' : 'For every script'} onClick={() => { past(now); void learn(now.text) }}>Add to dictionary</Button>
      </> : found.busy ? <p className="g-muted">Checking…</p>
        : <Empty icon="check" title={fixed ? 'All done' : 'No mistakes found'} action={scope === 'script' ? <Button onClick={closeTool}>Done</Button> : <Button onClick={() => setScope('script')}>Check the whole script</Button>}>
          {scope === 'script' ? 'The whole script has been checked.' : scope === 'scene' ? 'This scene has been checked.' : 'The selection has been checked.'} Names and scene headings are left alone.</Empty>}
      {ignored.length > 0 && <details className="g-tool-more"><summary>{plural(ignored.length, 'word')} ignored in this script</summary>
        <div className="g-chips">{ignored.map(w => <button key={w} type="button" className="g-chip" aria-label={`Stop ignoring ${w}`} data-tip="Stop ignoring" onClick={() => stopIgnoring(w)}>{w}<Icon name="close" size={10} /></button>)}</div></details>}
    </div>
    <footer className="g-nav-foot"><span>{now ? `${found.left.toLocaleString()}${found.busy ? '+' : ''} to look at` : ''}</span>{fixed > 0 && <button type="button" onClick={undo}>Undo last change</button>}</footer>
  </>
}

export const languageName = (code: string) => { try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code } catch { return code } }
function NoDictionary({ state }: { state: SpellingState | null }) {
  const [slow, setSlow] = useState(false)
  useEffect(() => { const t = setTimeout(() => setSlow(true), 1500); return () => clearTimeout(t) }, [])
  if (!state || (!slow && !state.languages.some(l => state.status[l] === 'failed'))) return <p className="g-muted" role="status">Getting ready…</p>
  if (state.system) return <Empty icon="warning" title="The spelling checker is not answering">It is part of macOS. Look under Keyboard in System Settings, then try again.</Empty>
  const failed = state.languages.some(l => state.status[l] === 'failed'), names = state.languages.map(languageName).join(' and ')
  return <Empty icon={failed ? 'warning' : 'import'} title={failed ? 'The dictionary could not be downloaded' : 'Getting the dictionary'} action={failed && <Button onClick={() => void window.goldenrod.spelling.retry()}>Try again</Button>}>
    {names ? `The ${names} dictionary is downloaded once, the first time it is needed.` : 'Choose a language in Settings, under Spelling.'}{failed ? ' Connect to the internet and try again.' : ''}</Empty>
}

/* ── Thesaurus ─────────────────────────────────────────────────────────── */

const LISTS: [keyof Pick<Meaning, 'same' | 'close' | 'exact' | 'general' | 'opposite'>, string][] = [['same', ''], ['close', 'Close in meaning'], ['exact', 'More exact'], ['general', 'More general'], ['opposite', 'Opposite']]
const FEW = 5

function Synonyms({ word }: { word: WordSpot | null }) {
  const [book, setBook] = useState<Thesaurus | null>(null)
  const [problem, setProblem] = useState(false)
  const [target, setTarget] = useState(word)
  const [query, setQuery] = useState(word?.text ?? '')
  const [trail, setTrail] = useState<string[]>([])
  const [pick, setPick] = useState('')
  const [all, setAll] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  useEffect(() => { let live = true; thesaurus().then(b => { if (live) setBook(b) }, () => { if (live) setProblem(true) }); return () => { live = false } }, [])
  useEffect(() => { search.current?.focus(); search.current?.select() }, [])
  useEffect(() => { show(target); return () => show(null) }, [target])
  const tried = useRef<WordSpot[]>([])
  const meanings = useMemo(() => book?.lookup(query, !!target && query === target.text && wantsParticiple(target.before)) ?? [], [book, query, target])
  const near = useMemo(() => (book && query.trim() && !meanings.length ? book.near(query) : []), [book, query, meanings])
  const look = (w: string, keep = true) => { if (keep) setTrail(t => [...t, query]); setQuery(w); setPick(''); setAll(false) }
  const use = (w: string) => {
    if (!target) { void navigator.clipboard.writeText(w); return app().toast(`Copied “${w}”`) }
    const now = replaceWith(target, w)
    if (!now) return app().toast('That word has changed since. Put the cursor on it and open the thesaurus again.')
    tried.current.push(target)
    setTarget(now)
  }
  const undo = () => { const was = tried.current.pop(); app().editor?.run('edit.undo'); app().editor?.flush(); if (was) setTarget(was); search.current?.focus() }
  const list = all ? meanings : meanings.slice(0, FEW)
  return <>
    <div className="g-tool-body" style={{ paddingBottom: 8, flex: 'none' }}><div className="g-row" style={{ gap: 4 }}>{trail.length > 0 && <IconButton icon="chevronLeft" label="Back" onClick={() => { look(trail[trail.length - 1], false); setTrail(t => t.slice(0, -1)) }} />}<Search ref={search} value={query} onChange={q => { setQuery(q); setPick(''); setAll(false) }} placeholder="Look up a word" onKeyDown={() => {}} /></div></div>
    <div className="g-scroll"><div className="g-tool-body" style={{ paddingTop: 0 }}>
      <p className="g-sr" role="status">{book && query ? `${plural(meanings.length, 'meaning')} for ${query}` : ''}</p>
      {problem ? <Empty icon="warning" title="The thesaurus could not be opened">Reinstalling Goldenrod should bring it back.</Empty> : !book ? <p className="g-muted">Opening…</p>
        : !query.trim() ? <Empty icon="search" title="Look up a word">Put the cursor on a word in the script and open the thesaurus, or type one above.</Empty>
          : !meanings.length ? <Empty icon="search" title={`Nothing for “${query.trim()}”`} action={near.length > 0 && <div className="g-chips" style={{ justifyContent: 'center', marginTop: 10 }}>{near.map(w => <button key={w} type="button" className="g-chip" onClick={() => look(w)}>{w}</button>)}</div>}>{near.length ? 'Similar words:' : 'It has English nouns, verbs, adjectives and adverbs. Small words such as “beyond” or “with” are left out.'}</Empty> : null}
      {list.map((m, i) => <section key={i} className="g-sense" aria-label={`${m.lemma}, ${PART_NAMES[m.part]}`}>
        <h3><span>{m.lemma}</span> <small>{PART_NAMES[m.part]}</small></h3><p className="g-hint">{m.gloss}</p>
        {LISTS.map(([k, label]) => m[k].length > 0 && <div key={k} role="group" aria-label={label || 'Same meaning'}>{label && <span className="g-label">{label}</span>}
          <div className="g-chips">{m[k].map(w => <button key={w} type="button" className="g-chip" aria-pressed={pick === w} onClick={() => setPick(w)} onDoubleClick={() => use(w)} onKeyDown={e => { if (e.key === 'Enter' && pick === w) { e.preventDefault(); use(w) } }}>{w}</button>)}</div></div>)}
      </section>)}
      {meanings.length > list.length && <Button v="quiet" onClick={() => setAll(true)}>Show {meanings.length - list.length} more {meanings.length - list.length === 1 ? 'meaning' : 'meanings'}</Button>}
    </div></div>
    <footer className="g-tool-foot">{pick ? <><Button v="primary" className="g-grow" onClick={() => use(pick)}><span className="g-ellipsis">{target ? `Replace with “${matchCase(target.text, pick)}”` : `Copy “${pick}”`}</span></Button><Button onClick={() => look(pick)}>Look up</Button></>
      : <span className="g-hint">{target ? `Pick a word to put in place of “${target.text}”.` : 'Pick a word to copy it.'}</span>}
      {target !== word && <IconButton icon="undo" label="Undo" onClick={undo} />}</footer>
  </>
}
