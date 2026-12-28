/** Writing sessions: words, pages and active minutes per day, stored in the script and summed for the Home screen. */
import type { DaySession, ScriptDocument } from '@core/model'
import { dayKey } from '@core/insights'
import { useApp } from './store'
import { useDerived, wordsIn } from './derived'

const IDLE = 120_000
const TICK = 10_000
const origin = new WeakMap<ScriptDocument, ScriptDocument>()
/** The document as it was before session bookkeeping touched it, so bookkeeping never counts as an edit. */
export function rootOf(doc: ScriptDocument | null): ScriptDocument | null {
  let d = doc
  while (d) { const o = origin.get(d); if (!o) return d; d = o }
  return null
}

let id = '', day = '', baseWords = 0, basePages = 0, lastWords = 0, lastPages = 0, lastRev = 0, activeMs = 0, lastActivity = 0
let start: DaySession = { date: '', words: 0, pages: 0, minutes: 0 }
let pushed: DaySession = { ...start }

const pagesNow = () => (useDerived.getState().layout?.eighths ?? 0) / 8
function begin(doc: ScriptDocument) {
  day = dayKey(new Date()); id = doc.id
  const found = doc.sessions.find(s => s.date.slice(0, 10) === day)
  start = found ? { ...found } : { date: day, words: 0, pages: 0, minutes: 0 }
  pushed = { ...start }
  baseWords = lastWords = wordsIn(doc); basePages = lastPages = pagesNow()
  lastRev = useApp.getState().externalRev; activeMs = 0
}
/** Today's writing in the open script. */
export function today(): DaySession {
  return {
    date: day,
    words: Math.max(0, start.words + lastWords - baseWords),
    pages: Math.max(0, Math.round((start.pages + lastPages - basePages) * 8) / 8),
    minutes: start.minutes + Math.floor(activeMs / 60_000),
  }
}
export function todayOf(doc: ScriptDocument): DaySession {
  const k = dayKey(new Date())
  return doc.sessions.find(s => s.date.slice(0, 10) === k) ?? { date: k, words: 0, pages: 0, minutes: 0 }
}

function record() {
  const { doc } = useApp.getState()
  if (!doc || doc.id !== id) return
  const t = today()
  const old = doc.sessions.find(s => s.date.slice(0, 10) === day)
  if (!old && !t.words && !t.minutes && !t.pages) return
  if (old && old.words === t.words && old.pages === t.pages && old.minutes === t.minutes) return
  const next = { ...doc, sessions: [...doc.sessions.filter(s => s !== old), t] }
  origin.set(next, doc)
  useApp.setState({ doc: next })
}
/** Add what is new since the last call to the all-scripts history. */
export function pushActivity() {
  if (!id) return
  const t = today()
  const d = { words: t.words - pushed.words, pages: t.pages - pushed.pages, minutes: t.minutes - pushed.minutes }
  if (!d.words && !d.pages && !d.minutes) return
  pushed = { ...t }
  const { prefs, setPrefs } = useApp.getState()
  const list = prefs.activity ?? []
  const had = list.find(a => a.date === day) ?? { date: day, words: 0, pages: 0, minutes: 0 }
  setPrefs({ activity: [...list.filter(a => a.date !== day), {
    date: day, words: Math.max(0, had.words + d.words), pages: Math.max(0, had.pages + d.pages), minutes: Math.max(0, had.minutes + d.minutes) }].slice(-400) })
}

export function startSessions(): () => void {
  const active = () => { lastActivity = Date.now() }
  addEventListener('keydown', active, true); addEventListener('pointerdown', active, true); addEventListener('wheel', active, { passive: true })
  const offDerived = useDerived.subscribe(() => {
    const { doc, externalRev } = useApp.getState()
    if (!doc) return
    if (doc.id !== id) return begin(doc)
    if (dayKey(new Date()) !== day) { pushActivity(); return begin(doc) }
    const words = wordsIn(doc), pages = pagesNow()
    // Snapshots, imports and moved scenes are not writing.
    if (externalRev !== lastRev) { baseWords += words - lastWords; basePages += pages - lastPages; lastRev = externalRev }
    lastWords = words; lastPages = pages
    record()
  })
  const offApp = useApp.subscribe((s, p) => { if (p.doc && !s.doc) { pushActivity(); id = '' } })
  let n = 0
  const timer = setInterval(() => {
    if (!useApp.getState().doc) return
    if (Date.now() - lastActivity < IDLE && document.hasFocus()) { activeMs += TICK; record() }
    if (++n % 6 === 0) pushActivity()
  }, TICK)
  return () => { offDerived(); offApp(); clearInterval(timer); removeEventListener('keydown', active, true); removeEventListener('pointerdown', active, true); removeEventListener('wheel', active) }
}
