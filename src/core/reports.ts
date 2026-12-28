/** Production and writing reports. Every report is a plain table the UI, print and CSV export share. */
import { formatEighths as eighthsLabel, layoutScript, sceneLengths, type Layout } from './layout'
import { printing, liveTextOf, type ScriptDocument, type ScriptElement } from './model'
import { sceneEnd } from './numbering'
import { characterName, parseHeading, type ParsedHeading } from './smart'

export interface ReportColumn { key: string; label: string; align?: 'left' | 'center' | 'right'; /** Relative width. */ width?: number }
export type ReportRow = Record<string, string | number>
export interface Report {
  id: string
  title: string
  subtitle: string
  columns: ReportColumn[]
  /** Cells by column key. A row may also carry `elementId`, the element to jump to. */
  rows: ReportRow[]
  summary: { label: string; value: string }[]
}

export const countWords = (s: string): number => s.match(/[\p{L}\p{N}]+(?:['\u2019.,-][\p{L}\p{N}]+)*/gu)?.length ?? 0

/** 11 gives "1 3/8". */
export { eighthsLabel }
export function runtimeLabel(minutes: number): string {
  const m = Math.max(0, Math.round(minutes))
  return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`
}

export interface Speech { name: string; cue: ScriptElement; index: number; text: string; words: number; parentheticals: string[]; dual: boolean }
export interface SceneData {
  index: number
  element: ScriptElement
  /** Printed number, or running order when the scene is unnumbered. */
  number: string
  heading: string
  parsed: ParsedHeading
  setting: 'INT' | 'EXT' | 'INT/EXT' | 'OTHER'
  timeOfDay: 'DAY' | 'NIGHT' | 'OTHER'
  /** Element range, `end` exclusive. */
  start: number
  end: number
  page: string
  pageIndex: number
  eighths: number
  omitted: boolean
  speeches: Speech[]
  /** Speaking characters in order of first line. */
  cast: string[]
  silent: string[]
  dialogueWords: number
  actionWords: number
}

export function settingOf(h: ParsedHeading): SceneData['setting'] {
  const i = h.intro.includes('INT') || h.intro === 'I/E.' || h.intro === 'E/I.'
  const e = h.intro.includes('EXT') || h.intro === 'I/E.' || h.intro === 'E/I.' || h.intro === 'EST.'
  return i && e ? 'INT/EXT' : i ? 'INT' : e ? 'EXT' : 'OTHER'
}
export function dayPart(time: string): SceneData['timeOfDay'] {
  if (/\b(NIGHT|MIDNIGHT|EVENING|DUSK|NIGHTFALL|TWILIGHT)\b/.test(time)) return 'NIGHT'
  if (/\b(DAY|MORNING|AFTERNOON|DAWN|NOON|MIDDAY|SUNRISE|SUNSET|DAYBREAK|HOUR)\b/.test(time)) return 'DAY'
  const clock = time.match(/^(\d{1,2})(?:[:.]\d{2})?\s*([AP])/)
  if (clock) { const h = +clock[1] % 12 + (clock[2] === 'P' ? 12 : 0); return h >= 6 && h < 19 ? 'DAY' : 'NIGHT' }
  return 'OTHER'
}

/** Every speech in the script: a cue plus the dialogue that belongs to it. */
export function speechesOf(elements: ScriptElement[]): Speech[] {
  const out: Speech[] = []
  let cur: Speech | null = null
  elements.forEach((e, index) => {
    if (e.type === 'outline') return
    if (e.type === 'character') {
      const name = characterName(liveTextOf(e))
      cur = name ? { name, cue: e, index, text: '', words: 0, parentheticals: [], dual: !!e.dual } : null
      if (cur) out.push(cur)
    } else if (cur && (e.type === 'dialogue' || e.type === 'lyrics')) {
      const t = liveTextOf(e).trim()
      if (t) { cur.text += (cur.text ? ' ' : '') + t; cur.words += countWords(t) }
    } else if (cur && e.type === 'parenthetical') cur.parentheticals.push(liveTextOf(e).trim())
    else cur = null
  })
  return out
}

const SPOKEN = new Set(['dialogue', 'lyrics'])

/** Script broken into scenes with cast, words and length. `layout` may be a cached one. */
export function analyzeScenes(doc: ScriptDocument, layout: Layout = layoutScript(doc)): SceneData[] {
  const starts: number[] = []
  doc.elements.forEach((e, i) => { if (e.type === 'scene') starts.push(i) })
  const lengths = sceneLengths(doc, layout)
  const speeches = speechesOf(doc.elements)
  let s = 0
  let lastTime: SceneData['timeOfDay'] = 'OTHER'
  return starts.map((start, index) => {
    const element = doc.elements[start]
    const end = sceneEnd(doc.elements, start)
    while (s < speeches.length && speeches[s].index < start) s++
    const mine: Speech[] = []
    while (s < speeches.length && speeches[s].index < end) mine.push(speeches[s++])
    const heading = liveTextOf(element).trim().toUpperCase()
    const parsed = parseHeading(heading, doc.smart.times)
    let timeOfDay = dayPart(parsed.time)
    // CONTINUOUS and MOMENTS LATER keep the light of the scene before.
    if (timeOfDay === 'OTHER' && /CONTINUOUS|SAME|MOMENTS? LATER/.test(parsed.time)) timeOfDay = lastTime
    lastTime = timeOfDay
    let dialogueWords = 0
    let actionWords = 0
    for (let i = start; i < end; i++) {
      const e = doc.elements[i]
      if (SPOKEN.has(e.type)) dialogueWords += countWords(liveTextOf(e))
      else if (e.type === 'action' || e.type === 'shot' || e.type === 'general') actionWords += countWords(liveTextOf(e))
    }
    const cast = [...new Set(mine.map(m => m.name))]
    const omitted = !!element.scene?.omitted
    return {
      index, element, number: element.scene?.number || String(doc.numbering.start + index), heading, parsed,
      setting: settingOf(parsed), timeOfDay, start, end,
      page: layout.pageOf.get(element.id) ?? '', pageIndex: layout.pageIndexOf.get(element.id) ?? 0,
      eighths: omitted ? 0 : lengths.get(element.id) ?? 1,
      omitted, speeches: mine, cast,
      silent: omitted ? [] : [...new Set((element.scene?.silent ?? []).map(characterName))].filter(n => n && !cast.includes(n)),
      dialogueWords, actionWords,
    }
  })
}

const col = (key: string, label: string, width = 1, align: ReportColumn['align'] = 'left'): ReportColumn => ({ key, label, width, align })
const num = (key: string, label: string, width = 0.7) => col(key, label, width, 'right')
const title = (doc: ScriptDocument) => doc.titlePage.title || doc.title
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)
const pct = (n: number, of: number) => of ? Math.round(n / of * 100) + '%' : '0%'
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const pageCount = (doc: ScriptDocument, layout: Layout) => printing(doc.elements).some(e => liveTextOf(e).trim()) ? layout.pages.length : 0

export interface SceneReportOptions { /** Add card color, title and arc beats. */ cards?: boolean }
export function sceneReport(doc: ScriptDocument, layout: Layout = layoutScript(doc), opts: SceneReportOptions = {}): Report {
  const scenes = analyzeScenes(doc, layout)
  const live = scenes.filter(s => !s.omitted)
  return {
    id: 'scenes', title: 'Scene Report', subtitle: title(doc),
    columns: [num('number', 'No.', 0.5), col('heading', 'Scene', 3), num('page', 'Page', 0.5), num('length', 'Length'),
      col('cast', 'Cast', 2.2), col('summary', 'Summary', 3),
      ...(opts.cards ? [col('cardTitle', 'Card title', 1.5), col('color', 'Color'), col('arcs', 'Character arcs', 2.5)] : [])],
    rows: scenes.map(s => ({
      number: s.number, heading: s.omitted ? 'OMITTED' : s.heading || '(untitled scene)', page: s.page, length: eighthsLabel(s.eighths),
      cast: [...s.cast, ...s.silent.map(n => n + ' (silent)')].join(', '), summary: s.element.scene?.summary ?? '',
      ...(opts.cards ? { cardTitle: s.element.scene?.title ?? '', color: s.element.scene?.color ?? '',
        arcs: Object.entries(s.element.scene?.arcBeats ?? {}).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('; ') } : {}),
      elementId: s.element.id,
    })),
    summary: [
      { label: 'Scenes', value: String(live.length) },
      ...(live.length < scenes.length ? [{ label: 'Omitted', value: String(scenes.length - live.length) }] : []),
      { label: 'Average length', value: live.length ? eighthsLabel(Math.max(1, Math.round(sum(live.map(s => s.eighths)) / live.length))) : '0' },
      { label: 'Longest', value: live.length ? eighthsLabel(Math.max(...live.map(s => s.eighths))) : '0' },
      { label: 'Speaking roles', value: String(new Set(live.flatMap(s => s.cast)).size) },
    ],
  }
}

export function locationReport(doc: ScriptDocument, layout: Layout = layoutScript(doc)): Report {
  const scenes = analyzeScenes(doc, layout).filter(s => !s.omitted)
  const groups = new Map<string, SceneData[]>()
  for (const s of scenes) {
    const k = s.parsed.location || '(no location)'
    groups.set(k, [...groups.get(k) ?? [], s])
  }
  const uniq = (a: string[]) => [...new Set(a.filter(Boolean))].join(', ')
  const rows = [...groups].map(([location, g]) => ({
    location, setting: uniq(g.map(s => s.setting === 'OTHER' ? '' : s.setting)), sublocations: uniq(g.map(s => s.parsed.sublocation)),
    times: uniq(g.map(s => s.parsed.time)), day: g.filter(s => s.timeOfDay === 'DAY').length, night: g.filter(s => s.timeOfDay === 'NIGHT').length,
    count: g.length, length: eighthsLabel(sum(g.map(s => s.eighths))), eighths: sum(g.map(s => s.eighths)),
    pages: uniq(g.map(s => s.page)), scenes: g.map(s => s.number).join(', '), cast: uniq(g.flatMap(s => s.cast)), elementId: g[0].element.id,
  })).sort((a, b) => b.eighths - a.eighths || a.location.localeCompare(b.location))
  return {
    id: 'locations', title: 'Location Report', subtitle: title(doc),
    columns: [col('location', 'Location', 2.2), col('setting', 'INT/EXT', 0.8), col('sublocations', 'Areas', 1.8), num('day', 'Day', 0.5), num('night', 'Night', 0.5),
      num('count', 'Scenes', 0.6), num('length', 'Length'), col('pages', 'Pages', 1), col('scenes', 'Scene nos.', 1.3), col('cast', 'Cast', 2)],
    rows,
    summary: [{ label: 'Locations', value: String(rows.length) },
      { label: 'Interior scenes', value: String(scenes.filter(s => s.setting === 'INT').length) },
      { label: 'Exterior scenes', value: String(scenes.filter(s => s.setting === 'EXT').length) },
      { label: 'Day / night', value: `${scenes.filter(s => s.timeOfDay === 'DAY').length} / ${scenes.filter(s => s.timeOfDay === 'NIGHT').length}` }],
  }
}

export interface CharacterStats {
  name: string
  speeches: number
  words: number
  /** Words in the longest single speech. */
  longest: number
  /** Numbers of scenes the character is in, speaking or silent. */
  scenes: string[]
  speakingScenes: number
  firstPage: string
  lastPage: string
  /** Shared-scene counts, most first. */
  with: { name: string; scenes: number }[]
  firstCue: string
}
export function characterStats(doc: ScriptDocument, layout: Layout = layoutScript(doc), scenes = analyzeScenes(doc, layout).filter(s => !s.omitted)): CharacterStats[] {
  const map = new Map<string, CharacterStats & { peers: Map<string, number> }>()
  const get = (name: string) => {
    let c = map.get(name)
    if (!c) map.set(name, c = { name, speeches: 0, words: 0, longest: 0, scenes: [], speakingScenes: 0, firstPage: '', lastPage: '', with: [], firstCue: '', peers: new Map() })
    return c
  }
  for (const s of speechesOf(doc.elements)) {
    const c = get(s.name)
    const page = layout.pageOf.get(s.cue.id) ?? ''
    if (!c.speeches) { c.firstPage = page; c.firstCue = s.cue.id }
    c.lastPage = page
    c.speeches++; c.words += s.words; c.longest = Math.max(c.longest, s.words)
  }
  for (const s of scenes) {
    const present = [...s.cast, ...s.silent]
    for (const n of present) {
      const c = get(n)
      c.scenes.push(s.number)
      if (s.cast.includes(n)) c.speakingScenes++
      for (const o of present) if (o !== n) c.peers.set(o, (c.peers.get(o) ?? 0) + 1)
    }
  }
  return [...map.values()].map(({ peers, ...c }) => ({ ...c, with: [...peers].map(([name, n]) => ({ name, scenes: n })).sort((a, b) => b.scenes - a.scenes || a.name.localeCompare(b.name)) }))
    .sort((a, b) => b.words - a.words || b.speeches - a.speeches || a.name.localeCompare(b.name))
}

export function characterReport(doc: ScriptDocument, layout: Layout = layoutScript(doc)): Report {
  const stats = characterStats(doc, layout)
  const total = sum(stats.map(c => c.words))
  const profile = new Map(doc.characters.map(p => [characterName(p.name), p]))
  return {
    id: 'characters', title: 'Character Report', subtitle: title(doc),
    columns: [col('name', 'Character', 1.5), col('role', 'Role', 1.2), num('speeches', 'Speeches'), num('words', 'Words'), num('share', 'Share', 0.6), num('average', 'Words / speech', 0.8),
      num('sceneCount', 'Scenes', 0.6), num('firstPage', 'First pg', 0.6), num('lastPage', 'Last pg', 0.6), col('with', 'Shares scenes with', 2.5)],
    rows: stats.map(c => ({ name: c.name, role: profile.get(c.name)?.role ?? '', speeches: c.speeches, words: c.words, share: pct(c.words, total),
      average: c.speeches ? Math.round(c.words / c.speeches) : 0, sceneCount: c.scenes.length, firstPage: c.firstPage, lastPage: c.lastPage,
      with: c.with.map(w => `${w.name} (${w.scenes})`).join(', '), elementId: c.firstCue })),
    summary: [{ label: 'Characters', value: String(stats.length) }, { label: 'Speaking', value: String(stats.filter(c => c.speeches).length) },
      { label: 'Dialogue words', value: total.toLocaleString('en-US') }, { label: 'Speeches', value: String(sum(stats.map(c => c.speeches))) }],
  }
}

export function castReport(doc: ScriptDocument, layout: Layout = layoutScript(doc)): Report {
  const scenes = analyzeScenes(doc, layout).filter(s => !s.omitted)
  return {
    id: 'cast', title: 'Cast by Scene', subtitle: title(doc),
    columns: [num('number', 'No.', 0.5), col('heading', 'Scene', 3), num('page', 'Page', 0.5), col('speaking', 'Speaking', 3), col('silent', 'Non-speaking', 2), num('count', 'Total', 0.5)],
    rows: scenes.map(s => ({ number: s.number, heading: s.heading, page: s.page, speaking: s.cast.join(', '), silent: s.silent.join(', '), count: s.cast.length + s.silent.length, elementId: s.element.id })),
    summary: [{ label: 'Scenes', value: String(scenes.length) }, { label: 'Cast', value: String(new Set(scenes.flatMap(s => [...s.cast, ...s.silent])).size) },
      { label: 'Largest scene', value: plural(Math.max(0, ...scenes.map(s => s.cast.length + s.silent.length)), 'character') }],
  }
}

const sceneFinder = (scenes: SceneData[]) => (index: number): SceneData | undefined => {
  let lo = 0, hi = scenes.length - 1, hit = -1
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (scenes[mid].start <= index) { hit = mid; lo = mid + 1 } else hi = mid - 1 }
  return scenes[hit] && index < scenes[hit].end ? scenes[hit] : undefined
}

export interface DialogueReportOptions { /** Include the line spoken just before, as a cue. */ context?: boolean }
/** Every line one character speaks: sides for an actor, or a voice check for the writer. */
export function dialogueReport(doc: ScriptDocument, character: string, layout: Layout = layoutScript(doc), opts: DialogueReportOptions = {}): Report {
  const name = characterName(character)
  const sceneAt = sceneFinder(analyzeScenes(doc, layout))
  const all = speechesOf(doc.elements)
  const rows: ReportRow[] = []
  all.forEach((s, i) => {
    if (s.name !== name) return
    const scene = sceneAt(s.index)
    const before = all[i - 1]
    const cue = before && before.name !== name && sceneAt(before.index) === scene ? `${before.name}: ${before.text}` : ''
    rows.push({ line: rows.length + 1, scene: scene?.number ?? '', heading: scene?.heading ?? '', page: layout.pageOf.get(s.cue.id) ?? '',
      ...(opts.context ? { cue } : {}), direction: s.parentheticals.join(' '), dialogue: s.text, words: s.words, elementId: s.cue.id })
  })
  const words = sum(rows.map(r => r.words as number))
  return {
    id: 'dialogue', title: `Dialogue: ${name}`, subtitle: title(doc),
    columns: [num('line', '#', 0.4), num('scene', 'Scene', 0.5), num('page', 'Page', 0.5), ...(opts.context ? [col('cue', 'Cue', 2.5)] : []),
      col('direction', 'Direction', 1.2), col('dialogue', 'Line', 5), num('words', 'Words', 0.5)],
    rows,
    summary: [{ label: 'Lines', value: String(rows.length) }, { label: 'Words', value: String(words) },
      { label: 'Words / line', value: String(rows.length ? Math.round(words / rows.length) : 0) }],
  }
}

export function notesReport(doc: ScriptDocument, layout: Layout = layoutScript(doc)): Report {
  const sceneAt = sceneFinder(analyzeScenes(doc, layout))
  const anchors = new Map<string, { index: number; text: string }>()
  doc.elements.forEach((e, index) => e.runs.forEach(r => {
    if (!r.note || r.change?.kind === 'del') return
    const a = anchors.get(r.note)
    if (!a) anchors.set(r.note, { index, text: r.text })
    else a.text += (a.index === index ? '' : ' ') + r.text
  }))
  const at = (id: string) => anchors.get(id)?.index ?? Infinity
  const rows = [...doc.notes].sort((a, b) => at(a.id) === at(b.id) ? 0 : at(a.id) - at(b.id)).map(n => {
    const a = anchors.get(n.id)
    const scene = a && sceneAt(a.index)
    return { page: a ? layout.pageOf.get(doc.elements[a.index].id) ?? '' : '', scene: scene?.number ?? (n.general ? 'Script' : ''), category: n.category, title: n.title, text: n.text,
      anchor: a?.text.trim() ?? '', author: n.author, date: n.updatedAt.slice(0, 10), status: n.resolved ? 'Resolved' : 'Open', elementId: a ? doc.elements[a.index].id : '' }
  })
  return {
    id: 'notes', title: 'ScriptNotes Report', subtitle: title(doc),
    columns: [num('page', 'Page', 0.5), num('scene', 'Scene', 0.6), col('category', 'Category', 1), col('title', 'Note', 1.5), col('text', 'Text', 3.5), col('anchor', 'Refers to', 2),
      col('author', 'Author', 1), col('date', 'Date', 0.8), col('status', 'Status', 0.8)],
    rows,
    summary: [{ label: 'Notes', value: String(rows.length) }, { label: 'Open', value: String(doc.notes.filter(n => !n.resolved).length) },
      { label: 'Resolved', value: String(doc.notes.filter(n => n.resolved).length) }],
  }
}

interface TagUse { uses: number; scenes: SceneData[]; first: string }
function tagUses(doc: ScriptDocument, scenes: SceneData[]): Map<string, TagUse> {
  const sceneAt = sceneFinder(scenes)
  const uses = new Map<string, TagUse>()
  doc.elements.forEach((e, i) => {
    const here = new Set(e.runs.flatMap(r => r.change?.kind === 'del' ? [] : r.tags ?? []))
    for (const id of here) {
      let u = uses.get(id)
      if (!u) uses.set(id, u = { uses: 0, scenes: [], first: e.id })
      u.uses++
      const s = sceneAt(i)
      if (s && !u.scenes.includes(s)) u.scenes.push(s)
    }
  })
  return uses
}

export function tagsReport(doc: ScriptDocument, layout: Layout = layoutScript(doc), opts: { by?: 'category' | 'scene' } = {}): Report {
  const by = opts.by ?? 'category'
  const scenes = analyzeScenes(doc, layout)
  const uses = tagUses(doc, scenes)
  const order = new Map(doc.tagCategories.map((c, i) => [c.id, i]))
  const catName = (id: string) => doc.tagCategories.find(c => c.id === id)?.name ?? 'Uncategorised'
  const tags = [...doc.tags].sort((a, b) => (order.get(a.categoryId) ?? 99) - (order.get(b.categoryId) ?? 99) || a.label.localeCompare(b.label))
  const summary = [{ label: 'Items', value: String(tags.length) }, { label: 'Categories used', value: String(new Set(tags.map(t => t.categoryId)).size) },
    { label: 'Scenes tagged', value: String(scenes.filter(s => tags.some(t => uses.get(t.id)?.scenes.includes(s))).length) }]
  if (by === 'scene') return {
    id: 'tags-scene', title: 'Production Tags by Scene', subtitle: title(doc),
    columns: [num('number', 'No.', 0.5), col('heading', 'Scene', 2.5), num('page', 'Page', 0.5), col('category', 'Category', 1.3), col('items', 'Items', 4)],
    rows: scenes.flatMap(s => doc.tagCategories.flatMap(c => {
      const items = tags.filter(t => t.categoryId === c.id && uses.get(t.id)?.scenes.includes(s)).map(t => t.label)
      return items.length ? [{ number: s.number, heading: s.heading, page: s.page, category: c.name, items: items.join(', '), elementId: s.element.id }] : []
    })),
    summary,
  }
  return {
    id: 'tags', title: 'Production Tags', subtitle: title(doc),
    columns: [col('category', 'Category', 1.4), col('item', 'Item', 2), num('uses', 'Uses', 0.5), col('scenes', 'Scenes', 1.3), col('pages', 'Pages', 1), col('notes', 'Notes', 2.5)],
    rows: tags.map(t => {
      const u = uses.get(t.id)
      return { category: catName(t.categoryId), item: t.label, uses: u?.uses ?? 0, scenes: u?.scenes.map(s => s.number).join(', ') ?? '',
        pages: [...new Set(u?.scenes.map(s => s.page))].join(', '), notes: t.notes ?? '', elementId: u?.first ?? '' }
    }),
    summary,
  }
}

/** One row per scene with everything a department needs: length, synopsis, cast, tagged items, open notes. */
export function scriptReport(doc: ScriptDocument, layout: Layout = layoutScript(doc)): Report {
  const scenes = analyzeScenes(doc, layout).filter(s => !s.omitted)
  const uses = tagUses(doc, scenes)
  const cats = doc.tagCategories.filter(c => doc.tags.some(t => t.categoryId === c.id && uses.has(t.id)))
  const notes = new Map(doc.notes.map(n => [n.id, n]))
  const total = sum(scenes.map(s => s.eighths))
  return {
    id: 'script', title: 'Script Breakdown', subtitle: title(doc),
    columns: [num('number', 'No.', 0.5), col('setting', 'I/E', 0.6), col('location', 'Set', 2), col('time', 'Time', 0.8), num('page', 'Page', 0.5), num('length', 'Length', 0.6),
      col('summary', 'Synopsis', 3), col('cast', 'Cast', 2), ...cats.map(c => col('tag:' + c.id, c.name, 1.3)), col('notes', 'Open notes', 1.5)],
    rows: scenes.map(s => {
      const ids = new Set(doc.elements.slice(s.start, s.end).flatMap(e => e.runs.flatMap(r => r.note ? [r.note] : [])))
      return {
        number: s.number, setting: s.setting === 'OTHER' ? '' : s.setting, location: [s.parsed.location, s.parsed.sublocation].filter(Boolean).join(' - '), time: s.parsed.time,
        page: s.page, length: eighthsLabel(s.eighths), summary: s.element.scene?.summary ?? '', cast: [...s.cast, ...s.silent].join(', '),
        ...Object.fromEntries(cats.map(c => ['tag:' + c.id, doc.tags.filter(t => t.categoryId === c.id && uses.get(t.id)?.scenes.includes(s)).map(t => t.label).join(', ')])),
        notes: [...ids].map(id => notes.get(id)).filter(n => n && !n.resolved).map(n => n!.title || n!.text).join('; '), elementId: s.element.id,
      }
    }),
    summary: [{ label: 'Scenes', value: String(scenes.length) }, { label: 'Scene total', value: eighthsLabel(total) + ' pages' }, { label: 'Tagged items', value: String(doc.tags.length) }],
  }
}

export function statistics(doc: ScriptDocument, layout: Layout = layoutScript(doc)): Report {
  const scenes = analyzeScenes(doc, layout).filter(s => !s.omitted)
  const pages = pageCount(doc, layout)
  const byType = new Map<string, number>()
  const words = { dialogue: 0, action: 0, all: 0 }
  let elements = 0
  for (const e of printing(doc.elements)) {
    const t = liveTextOf(e)
    if (!t.trim()) continue
    elements++
    byType.set(e.type, (byType.get(e.type) ?? 0) + 1)
    const w = countWords(t)
    words.all += w
    if (SPOKEN.has(e.type)) words.dialogue += w
    else if (e.type === 'action' || e.type === 'shot' || e.type === 'general') words.action += w
  }
  const stats = characterStats(doc, layout, scenes)
  const speeches = sum(stats.map(c => c.speeches))
  const told = words.dialogue + words.action
  const count = (f: (s: SceneData) => boolean) => scenes.filter(f).length
  const row = (group: string, metric: string, value: string | number): ReportRow => ({ group, metric, value })
  const n = (v: number) => v.toLocaleString('en-US')
  return {
    id: 'statistics', title: 'Script Statistics', subtitle: title(doc),
    columns: [col('group', 'Group', 1.2), col('metric', 'Measure', 2.5), num('value', 'Value', 1.2)],
    rows: [
      row('Length', 'Pages', pages), row('Length', 'Estimated running time', runtimeLabel(pages && Math.max(1, layout.eighths / 8))), row('Length', 'Words', n(words.all)), row('Length', 'Elements', n(elements)),
      row('Length', 'Words per page', pages ? Math.round(words.all / pages) : 0),
      row('Scenes', 'Scenes', scenes.length), row('Scenes', 'Average length', scenes.length ? eighthsLabel(Math.max(1, Math.round(sum(scenes.map(s => s.eighths)) / scenes.length))) : '0'),
      row('Scenes', 'Interior', count(s => s.setting === 'INT')), row('Scenes', 'Exterior', count(s => s.setting === 'EXT')), row('Scenes', 'Interior / exterior', count(s => s.setting === 'INT/EXT')),
      row('Scenes', 'Day', count(s => s.timeOfDay === 'DAY')), row('Scenes', 'Night', count(s => s.timeOfDay === 'NIGHT')), row('Scenes', 'Locations', new Set(scenes.map(s => s.parsed.location).filter(Boolean)).size),
      row('Balance', 'Dialogue', pct(words.dialogue, told)), row('Balance', 'Action', told ? 100 - Math.round(words.dialogue / told * 100) + '%' : '0%'),
      row('Balance', 'Dialogue words', n(words.dialogue)), row('Balance', 'Action words', n(words.action)),
      row('Dialogue', 'Speaking characters', stats.filter(c => c.speeches).length), row('Dialogue', 'Speeches', speeches),
      row('Dialogue', 'Words per speech', speeches ? Math.round(words.dialogue / speeches) : 0), row('Dialogue', 'Longest speech (words)', Math.max(0, ...stats.map(c => c.longest))),
      ...[...byType].map(([t, v]) => row('Elements', t[0].toUpperCase() + t.slice(1), v)),
    ],
    summary: [{ label: 'Pages', value: String(pages) }, { label: 'Running time', value: runtimeLabel(pages && Math.max(1, layout.eighths / 8)) }, { label: 'Words', value: n(words.all) },
      { label: 'Scenes', value: String(scenes.length) }, { label: 'Dialogue', value: pct(words.dialogue, told) }],
  }
}

/** RFC 4180 CSV. Text a spreadsheet would run as a formula is prefixed with an apostrophe. */
export function reportToCsv(report: Pick<Report, 'columns' | 'rows'>): string {
  const cell = (v: string | number | undefined): string => {
    let s = v === undefined ? '' : String(v)
    if (typeof v === 'string' && /^\s*[=+\-@\uff1d\uff0b\uff0d\uff20]|^[\t\r\n]/.test(s)) s = "'" + s
    return /[",\r\n]/.test(s) || s !== s.trim() ? '"' + s.replace(/"/g, '""') + '"' : s
  }
  return [report.columns.map(c => cell(c.label)), ...report.rows.map(r => report.columns.map(c => cell(r[c.key])))].map(r => r.join(',')).join('\r\n') + '\r\n'
}
