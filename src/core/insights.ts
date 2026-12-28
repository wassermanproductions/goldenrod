/** Numbers behind the Script Insights charts. */
import { layoutScript, type Layout } from './layout'
import { printing, liveTextOf, type DaySession, type ScriptDocument } from './model'
import { analyzeScenes, characterStats, countWords, speechesOf, type SceneData } from './reports'
import { characterName } from './smart'

export interface Share { label: string; value: number }
export interface Insights {
  totals: { pages: number; scenes: number; words: number; dialogueWords: number; actionWords: number; speeches: number; characters: number; runtimeMinutes: number }
  sceneLengths: { elementId: string; number: string; heading: string; eighths: number; page: string; color?: string; dialogueShare: number }[]
  /** Printed lines per page. */
  pageBalance: { page: string; dialogue: number; action: number }[]
  /** Words spoken by each character in each scene; -1 = present but silent, 0 = absent. */
  presence: { characters: string[]; scenes: { elementId: string; number: string; heading: string }[]; matrix: number[][] }
  topSpeakers: { name: string; words: number; speeches: number; share: number; scenes: number; color?: string }[]
  /** Pairs who answer one another, busiest first. */
  interactions: { a: string; b: string; exchanges: number; scenes: number }[]
  /** Average scene length across ten equal stretches of the script, in eighths. */
  pacing: { from: number; to: number; scenes: number; averageEighths: number; dialogueShare: number }[]
  gender: Share[]
  roles: Share[]
  settings: Share[]
  times: Share[]
  sessions: SessionHistory
}
export interface SessionHistory {
  /** Oldest first, ending today. */
  days: { date: string; words: number; pages: number; minutes: number; goalMet: boolean }[]
  streak: number
  bestStreak: number
  totalWords: number
  totalPages: number
  totalMinutes: number
  activeDays: number
}

const pad = (n: number) => String(n).padStart(2, '0')
/** Local calendar date, YYYY-MM-DD. */
export const dayKey = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
/** Calendar arithmetic at noon, so daylight saving never skips or repeats a day. */
export const daysBefore = (d: Date, n: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() - n, 12)

export function sessionHistory(doc: Pick<ScriptDocument, 'sessions' | 'goals'>, today = new Date(), span = 30): SessionHistory {
  const byDay = new Map<string, DaySession>()
  for (const s of doc.sessions) {
    const k = s.date.slice(0, 10)
    const d = byDay.get(k)
    byDay.set(k, d ? { date: k, words: d.words + s.words, pages: d.pages + s.pages, minutes: d.minutes + s.minutes } : { ...s, date: k })
  }
  const wrote = (k: string) => { const s = byDay.get(k); return !!s && (s.words > 0 || s.pages > 0 || s.minutes > 0) }
  const g = doc.goals
  const met = (s?: DaySession) => !!s && (g.dailyPages > 0 || g.dailyWords > 0 || g.dailyMinutes > 0) &&
    (g.dailyPages <= 0 || s.pages >= g.dailyPages) && (g.dailyWords <= 0 || s.words >= g.dailyWords) && (g.dailyMinutes <= 0 || s.minutes >= g.dailyMinutes)
  // A streak survives until the end of today: nothing written yet this morning does not break it.
  let streak = 0
  for (let i = wrote(dayKey(today)) ? 0 : 1; wrote(dayKey(daysBefore(today, i))); i++) streak++
  let bestStreak = 0
  for (const k of byDay.keys()) {
    const [y, m, d] = k.split('-').map(Number)
    const day = new Date(y, m - 1, d, 12)
    if (!wrote(k) || wrote(dayKey(daysBefore(day, 1)))) continue
    let n = 0
    while (wrote(dayKey(daysBefore(day, -n)))) n++
    bestStreak = Math.max(bestStreak, n)
  }
  const all = [...byDay.values()]
  return {
    days: Array.from({ length: span }, (_, i) => {
      const date = dayKey(daysBefore(today, span - 1 - i))
      const s = byDay.get(date)
      return { date, words: s?.words ?? 0, pages: s?.pages ?? 0, minutes: s?.minutes ?? 0, goalMet: met(s) }
    }),
    streak, bestStreak,
    totalWords: all.reduce((n, s) => n + s.words, 0), totalPages: Math.round(all.reduce((n, s) => n + s.pages, 0) * 100) / 100,
    totalMinutes: all.reduce((n, s) => n + s.minutes, 0), activeDays: all.filter(s => wrote(s.date)).length,
  }
}

const tally = (items: string[]): Share[] => {
  const m = new Map<string, number>()
  for (const i of items) m.set(i, (m.get(i) ?? 0) + 1)
  return [...m].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value)
}

export interface ArcScene { elementId: string; number: string; heading: string; page: string; /** Speeches in the scene. */ lines: number; words: number; /** Named or tagged there without a line. */ silent: boolean; beat: string }
/** Everyone an arc can be written for: the cast, saved profiles, and anyone who already has a beat. */
export function arcCharacters(doc: ScriptDocument, layout: Layout = layoutScript(doc), scenes = analyzeScenes(doc, layout)): string[] {
  const names = characterStats(doc, layout, scenes.filter(s => !s.omitted)).map(c => c.name)
  for (const p of doc.characters) names.push(characterName(p.name))
  for (const s of scenes) names.push(...Object.keys(s.element.scene?.arcBeats ?? {}))
  return [...new Set(names)].filter(Boolean)
}
/** One character through every scene, in order. */
export function characterArc(doc: ScriptDocument, name: string, layout: Layout = layoutScript(doc), scenes = analyzeScenes(doc, layout)): ArcScene[] {
  return scenes.filter(s => !s.omitted).map(s => {
    const mine = s.speeches.filter(x => x.name === name)
    return { elementId: s.element.id, number: s.number, heading: s.heading, page: s.page, lines: mine.length, words: mine.reduce((n, x) => n + x.words, 0),
      silent: !mine.length && (s.silent.includes(name) || s.cast.includes(name)), beat: s.element.scene?.arcBeats?.[name] ?? '' }
  })
}

export function insights(doc: ScriptDocument, layout: Layout = layoutScript(doc), today = new Date()): Insights {
  const scenes = analyzeScenes(doc, layout).filter(s => !s.omitted)
  const stats = characterStats(doc, layout, scenes)
  const profiles = new Map(doc.characters.map(p => [characterName(p.name), p]))
  const totalWords = stats.reduce((n, c) => n + c.words, 0)
  let words = 0, dialogueWords = 0, actionWords = 0
  for (const e of printing(doc.elements)) {
    const n = countWords(liveTextOf(e))
    words += n
    if (e.type === 'dialogue' || e.type === 'lyrics') dialogueWords += n
    else if (e.type === 'action' || e.type === 'shot' || e.type === 'general') actionWords += n
  }
  const shareOf = (s: Pick<SceneData, 'dialogueWords' | 'actionWords'>) => s.dialogueWords + s.actionWords ? s.dialogueWords / (s.dialogueWords + s.actionWords) : 0

  const pairs = new Map<string, { a: string; b: string; exchanges: number; scenes: Set<number> }>()
  for (const s of scenes) for (let i = 1; i < s.speeches.length; i++) {
    const [a, b] = [s.speeches[i - 1].name, s.speeches[i].name].sort()
    if (a === b) continue
    const k = a + '\0' + b
    const p = pairs.get(k) ?? { a, b, exchanges: 0, scenes: new Set<number>() }
    p.exchanges++; p.scenes.add(s.index)
    pairs.set(k, p)
  }

  const matrix = stats.map(c => scenes.map(s => {
    const n = s.speeches.reduce((t, x) => t + (x.name === c.name ? x.words : 0), 0)
    return n || (s.silent.includes(c.name) || s.cast.includes(c.name) ? -1 : 0)
  }))

  // Ten stretches by position in the running length, so a long scene counts where it starts.
  const length = scenes.reduce((n, s) => n + s.eighths, 0)
  const buckets = Array.from({ length: 10 }, () => [] as SceneData[])
  let run = 0
  for (const s of scenes) { buckets[Math.min(9, Math.floor(run / Math.max(1, length) * 10))].push(s); run += s.eighths }

  const spokenBy = (key: 'gender' | 'role'): Share[] => {
    const m = new Map<string, number>()
    for (const c of stats) if (c.words) {
      const label = profiles.get(c.name)?.[key]?.trim() || 'Not set'
      m.set(label, (m.get(label) ?? 0) + c.words)
    }
    // Profiles nobody filled in go last, whatever their size.
    return [...m].map(([label, value]) => ({ label, value })).sort((a, b) => Number(a.label === 'Not set') - Number(b.label === 'Not set') || b.value - a.value)
  }

  return {
    totals: { pages: words ? layout.pages.length : 0, scenes: scenes.length, words, dialogueWords, actionWords, speeches: speechesOf(doc.elements).length,
      characters: stats.length, runtimeMinutes: words ? Math.max(1, Math.round(layout.eighths / 8)) : 0 },
    sceneLengths: scenes.map(s => ({ elementId: s.element.id, number: s.number, heading: s.heading, eighths: s.eighths, page: s.page, color: s.element.scene?.color, dialogueShare: shareOf(s) })),
    pageBalance: layout.pages.map(p => {
      let dialogue = 0, action = 0
      for (const l of p.lines) if (l.kind === 'text') {
        if (l.elementType === 'character' || l.elementType === 'dialogue' || l.elementType === 'parenthetical' || l.elementType === 'lyrics') dialogue++
        else if (l.elementType) action++
      }
      return { page: p.label, dialogue, action }
    }),
    presence: { characters: stats.map(c => c.name), scenes: scenes.map(s => ({ elementId: s.element.id, number: s.number, heading: s.heading })), matrix },
    topSpeakers: stats.filter(c => c.speeches).slice(0, 12).map(c => ({ name: c.name, words: c.words, speeches: c.speeches, share: totalWords ? c.words / totalWords : 0, scenes: c.scenes.length, color: profiles.get(c.name)?.color })),
    interactions: [...pairs.values()].map(p => ({ ...p, scenes: p.scenes.size })).sort((a, b) => b.exchanges - a.exchanges || a.a.localeCompare(b.a)),
    pacing: buckets.map((b, i) => ({ from: i * 10, to: (i + 1) * 10, scenes: b.length, averageEighths: b.length ? b.reduce((n, s) => n + s.eighths, 0) / b.length : 0,
      dialogueShare: shareOf({ dialogueWords: b.reduce((n, s) => n + s.dialogueWords, 0), actionWords: b.reduce((n, s) => n + s.actionWords, 0) }) })),
    gender: spokenBy('gender'), roles: spokenBy('role'),
    settings: tally(scenes.map(s => s.setting === 'OTHER' ? 'Not set' : s.setting)),
    times: tally(scenes.map(s => s.timeOfDay === 'DAY' ? 'Day' : s.timeOfDay === 'NIGHT' ? 'Night' : 'Other')),
    sessions: sessionHistory(doc, today),
  }
}
