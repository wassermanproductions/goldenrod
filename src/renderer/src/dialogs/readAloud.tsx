/** Table read: speaks the script with a voice for each character and follows along on the page. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { printing, liveTextOf, type ScriptElement } from '@core/model'
import { characterName } from '@core/smart'
import { useApp } from '../state/store'
import { useDerived } from '../state/derived'
import { setProfile } from '../state/actions'
import { Button, Check, Empty, Field, IconButton, Select } from '../ui/common'
import { Dialog } from './Dialog'

interface Line { id: string; who: string | null; text: string; type: ScriptElement['type'] }
const speakable = (s: string) => s.replace(/\bINT\.\s*\/\s*EXT\.?/gi, 'Interior, exterior,').replace(/\bINT\./gi, 'Interior,').replace(/\bEXT\./gi, 'Exterior,').replace(/\(V\.?O\.?\)/gi, '').replace(/\(O\.?[SC]\.?\)/gi, '').replace(/\(CONT'?D\)/gi, '')
/** Long passages are cut at sentence ends; some speech engines stop after about fifteen seconds. */
const NOVELTY = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|fred|good news|hysterical|jester|junior|kathy|organ|pipe organ|princess|ralph|superstar|trinoids|whisper|wobble|zarvox|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley)\b/i

export function chunks(text: string, max = 180): string[] {
  const out: string[] = []
  for (const s of text.match(/[^.!?…]+[.!?…]*["'”’)]*\s*|[.!?…]+/g) ?? [text]) {
    if (out.length && (out[out.length - 1] + s).length <= max) out[out.length - 1] += s
    else if (s.length <= max) out.push(s)
    else for (let rest = s; rest;) { const cut = rest.length <= max ? rest.length : Math.max(rest.lastIndexOf(' ', max), 1) + 1; out.push(rest.slice(0, cut)); rest = rest.slice(cut) }
  }
  return out.map(x => x.trim()).filter(x => /[\p{L}\p{N}]/u.test(x))
}
export function ReadAloudDialog() {
  const doc = useApp(s => s.doc!)
  const people = useDerived(s => s.characters)
  const synth = typeof speechSynthesis === 'undefined' ? null : speechSynthesis
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => synth?.getVoices() ?? [])
  const [rate, setRate] = useState(1)
  const [skipParens, setSkip] = useState(true), [names, setNames] = useState(false), [action, setAction] = useState(true)
  const [state, setState] = useState<'idle' | 'playing' | 'paused'>('idle')
  const [setup, setSetup] = useState(true)
  const lines = useMemo(() => {
    let who: string | null = null
    const out: Line[] = []
    for (const e of printing(doc.elements)) {
      const text = liveTextOf(e).trim()
      if (e.type === 'character') { who = characterName(text); if (names && text) out.push({ id: e.id, who: null, text: who, type: e.type }); continue }
      const spoken = e.type === 'dialogue' || e.type === 'lyrics'
      if (!spoken && e.type !== 'parenthetical') who = null
      if (!text || (e.type === 'parenthetical' && skipParens) || (!spoken && e.type !== 'parenthetical' && !action)) continue
      out.push({ id: e.id, who: spoken ? who : null, text, type: e.type })
    }
    return out
  }, [doc.elements, skipParens, names, action])
  const [at, setAt] = useState(() => { const from = useApp.getState().selection.elementId, i = doc.elements.findIndex(e => e.id === from); const order = new Map(doc.elements.map((e, n) => [e.id, n])); return Math.max(0, lines.findIndex(l => order.get(l.id)! >= i)) })
  const live = useRef({ lines, rate, voices, run: 0 }); live.current = { ...live.current, lines, rate, voices }
  const latest = useRef(at); latest.current = at
  useEffect(() => { if (!synth) return; const f = () => setVoices(synth.getVoices()); f(); synth.addEventListener?.('voiceschanged', f); return () => { synth.removeEventListener?.('voiceschanged', f); live.current.run++; synth.cancel() } }, [])
  const usable = voices.filter(v => v.lang.toLowerCase().startsWith((navigator.language || 'en').slice(0, 2).toLowerCase()))
  const list = usable.length ? usable : voices
  // Joke and robot voices can still be chosen, but are never handed out.
  const natural = list.filter(v => !NOVELTY.test(v.name))
  const cast = natural.length ? natural : list
  const voiceOf = (who: string | null): SpeechSynthesisVoice | undefined => {
    const d = useApp.getState().doc!, named = who ? d.characters.find(c => c.name === who)?.voice : localStorage.getItem('narrator-voice')
    const hit = voices.find(v => v.voiceURI === named)
    if (hit) return hit
    if (!who) return cast.find(v => v.default) ?? cast[0]
    return cast[(1 + Math.max(0, people.findIndex(p => p.name === who))) % Math.max(1, cast.length)]
  }
  const play = (from: number) => {
    if (!synth) return
    const run = ++live.current.run
    synth.cancel()
    const next = (i: number) => {
      if (run !== live.current.run) return
      const line = live.current.lines[i]
      if (!line) { setState('idle'); setAt(0); return }
      setAt(i)
      useApp.getState().editor?.scrollTo(line.id, { select: false })
      const parts = chunks(speakable(line.text))
      const say = (n: number) => {
        if (run !== live.current.run) return
        if (n >= parts.length) return void setTimeout(() => next(i + 1), line.type === 'scene' ? 400 : 120)
        const u = new SpeechSynthesisUtterance(parts[n])
        const v = voiceOf(line.who)
        if (v) { u.voice = v; u.lang = v.lang }
        u.rate = live.current.rate
        u.onend = () => say(n + 1)
        u.onerror = e => { if (e.error !== 'interrupted' && e.error !== 'canceled') say(n + 1) }
        synth.speak(u)
      }
      say(0)
    }
    setState('playing'); next(from)
  }
  const pause = () => { synth!.pause(); setState('paused') }
  const resume = () => { synth!.resume(); setState('playing') }
  const stop = () => { live.current.run++; synth?.cancel(); setState('idle') }
  const step = (d: 1 | -1) => { const i = Math.max(0, Math.min(lines.length - 1, latest.current + d)); if (state === 'playing') play(i); else { if (state === 'paused') stop(); setAt(i) } }
  const line = lines[at]
  const options = list.map(v => [v.voiceURI, `${v.name.replace(/\s*\(.*\)$/, '')} (${v.lang})`] as const)
  const [narrator, setNarrator] = useState(localStorage.getItem('narrator-voice') ?? '')
  if (!synth || !lines.length) return <Dialog title="Table read"><Empty icon="speaker" title={synth ? 'Nothing to read yet' : 'Speech is not available on this computer'}>{synth && 'Write a few lines first.'}</Empty></Dialog>
  return <Dialog title="Table read" width={640} footer={<>
    <IconButton icon="chevronLeft" label="Previous line" onClick={() => step(-1)} />
    {state === 'playing' ? <Button v="primary" icon="pause" onClick={pause}>Pause</Button> : <Button v="primary" icon="play" onClick={() => state === 'paused' ? resume() : play(at)}>{state === 'paused' ? 'Resume' : at ? 'Read from here' : 'Read'}</Button>}
    <IconButton icon="stop" label="Stop" disabled={state === 'idle'} onClick={stop} /><IconButton icon="chevronRight" label="Next line" onClick={() => step(1)} /><span className="g-grow" style={{ textAlign: 'right' }}>Line {at + 1} of {lines.length}</span></>}>
    <div aria-live="off" style={{ background: 'var(--field)', border: '1px solid var(--hair)', borderRadius: 10, padding: '18px 24px', height: 168, overflow: 'auto', font: '15px/1.5 var(--font-script)' }}>
      {at > 0 && <p className="g-muted g-ellipsis" style={{ marginBottom: 8 }}>{lines[at - 1].text}</p>}
      {line && <div style={{ textAlign: line.who ? 'center' : undefined, borderRadius: 6, background: state === 'playing' ? 'var(--accent-soft)' : undefined, padding: '4px 8px', margin: '0 -8px' }}>{line.who && <div>{line.who}</div>}<div style={{ textTransform: line.type === 'scene' ? 'uppercase' : undefined }}>{line.text}</div></div>}
      {lines[at + 1] && <p className="g-muted g-ellipsis" style={{ marginTop: 8 }}>{lines[at + 1].text}</p>}
    </div>
    <div className="g-grid2" style={{ margin: '16px 0', alignItems: 'start' }}><Field label={`Speed, ${rate.toFixed(1)}×`}><input type="range" min={0.5} max={2} step={0.1} value={rate} onChange={e => setRate(+e.target.value)} /></Field>
      <div className="g-stack" style={{ gap: 2 }}><Check label="Read scene headings and action" checked={action} onChange={setAction} /><Check label="Say each character’s name" checked={names} onChange={setNames} /><Check label="Skip parentheticals" checked={skipParens} onChange={setSkip} /></div></div>
    <section className="g-sect"><button type="button" className="g-row" aria-expanded={setup} onClick={() => setSetup(!setup)} style={{ fontWeight: 600, minHeight: 32 }}>Voices</button>
      {setup && (options.length ? <div className="g-grid2" style={{ marginTop: 10 }}><Field label="Narrator"><Select value={narrator} options={[['', 'Automatic'], ...options]} onChange={v => { setNarrator(v); if (v) localStorage.setItem('narrator-voice', v); else localStorage.removeItem('narrator-voice') }} /></Field>
        {people.filter(p => p.speeches).map(p => <Field key={p.name} label={p.name}><Select value={doc.characters.find(c => c.name === p.name)?.voice ?? ''} options={[['', `Automatic${voiceOf(p.name) ? `, ${voiceOf(p.name)!.name.replace(/\s*\(.*\)$/, '')}` : ''}`], ...options]} onChange={v => setProfile(p.name, { voice: v || undefined })} /></Field>)}</div> : <p className="g-muted" style={{ marginTop: 8 }}>No voices are installed. Add some in your system’s speech settings.</p>)}</section>
  </Dialog>
}
