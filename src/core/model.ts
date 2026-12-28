/**
 * The Goldenrod document model. Pure data: no DOM, no Node. Everything the app
 * saves, exports, paginates or reports on is described here.
 */

export const SCHEMA_VERSION = 1

export type ElementType =
  | 'scene' | 'action' | 'character' | 'parenthetical' | 'dialogue'
  | 'transition' | 'shot' | 'general' | 'act' | 'castlist' | 'lyrics' | 'outline'

export const ELEMENT_TYPES: ElementType[] = [
  'general', 'scene', 'action', 'character', 'parenthetical', 'dialogue',
  'transition', 'shot', 'act', 'castlist', 'lyrics', 'outline',
]
/** Elements that take up room on paper. Outline text is only for the writer. */
export const PRINTED_TYPES: ElementType[] = ELEMENT_TYPES.filter(t => t !== 'outline')

/** What a piece of outline text is: a heading, plain text, or a summary or note from another program. */
export type OutlineKind = 1 | 2 | 3 | 'summary' | 'note'
export const OUTLINE_KINDS: OutlineKind[] = [1, 2, 3, 'summary', 'note']

export const ELEMENT_LABELS: Record<ElementType, string> = {
  general: 'General', scene: 'Scene Heading', action: 'Action', character: 'Character',
  parenthetical: 'Parenthetical', dialogue: 'Dialogue', transition: 'Transition',
  shot: 'Shot', act: 'Act / Section', castlist: 'Cast List', lyrics: 'Lyrics', outline: 'Outline Text',
}
export const outlineLabel = (k?: OutlineKind): string => typeof k === 'number' ? `Outline ${k}` : k === 'summary' ? 'Summary' : k === 'note' ? 'Note' : ELEMENT_LABELS.outline

/** A stretch of text sharing the same formatting. */
export interface Run {
  text: string
  b?: boolean
  i?: boolean
  u?: boolean
  s?: boolean
  /** CSS hex colors. */
  color?: string
  highlight?: string
  /** Revision set id that last touched this text (0/undefined = original). */
  rev?: number
  /** ScriptNote id anchored to this text. */
  note?: string
  /** Production tag ids (Tag.id). */
  tags?: string[]
  /** Track changes: inserted or deleted, not yet accepted. */
  change?: { kind: 'ins' | 'del'; author: string; at: string }
}

export interface SceneProps {
  /** Printed scene number, e.g. "12" or "12A". Empty = unnumbered. */
  number?: string
  /** Card / navigator color. */
  color?: string
  title?: string
  summary?: string
  /** An omitted scene keeps its number; its original elements live here. */
  omitted?: ScriptElement[]
  /** Character arc beats, by character name. */
  arcBeats?: Record<string, string>
  /** Non-speaking characters present in the scene. */
  silent?: string[]
}

export interface ScriptElement {
  id: string
  type: ElementType
  runs: Run[]
  align?: 'left' | 'center' | 'right'
  /** Dual dialogue column. Consecutive left elements then right elements form one block. */
  dual?: 'left' | 'right'
  /** Outline text only. Absent for plain outline text. */
  outline?: OutlineKind
  /** Name of the custom element (CustomElement.name) this line belongs to. `type` is then the element it behaves like. */
  custom?: string
  /** Scene headings only. */
  scene?: SceneProps
  /** Alternate versions. `runs` is always the active one; alts[altIndex] mirrors it. */
  alts?: Run[][]
  altIndex?: number
  /** Force a page break before this element. */
  pageBreak?: boolean
  bookmark?: string
  /** Revision set of a wholly deleted paragraph just before this one. */
  revDeleted?: number
}

export interface ElementStyle {
  /** Inches from the left edge of the paper. */
  left: number
  /** Inches from the left edge of the paper to the right edge of the text. */
  right: number
  /** Blank lines before the element. */
  spaceBefore: number
  align: 'left' | 'center' | 'right'
  caps?: boolean
  bold?: boolean
  italic?: boolean
  underline?: boolean
  lineSpacing?: 1 | 1.5 | 2
  startsPage?: boolean
  /** Element created by Return at the end of this one. */
  next: ElementType
  /** Element switched to by Tab on an empty line / at end of a filled one. */
  tab: ElementType
}

/** An element that came with an imported script, such as "Text Message": a name and a look of its own. */
export interface CustomElement { name: string; type: ElementType; style: ElementStyle }

export interface PageLayout {
  width: number
  height: number
  top: number
  bottom: number
  /** Inches from top to the header baseline. */
  header: number
  footer: number
  /** Break action/dialogue only at sentence ends. */
  breakAtSentences: boolean
  /** Text lines per inch. 6 is standard. */
  linesPerInch: number
}

export interface HeaderFooter {
  /** Tokens: {page} {title} {revision} {date} {scene} {draft} */
  left: string
  center: string
  right: string
  visible: boolean
  onFirstPage: boolean
}

export interface MoreContd {
  dialogueMore: boolean
  moreText: string
  dialogueContd: boolean
  contdText: string
  /** Add (CONT'D) when a character speaks again after action. */
  autoCharacterContd: boolean
  sceneContinued: boolean
  sceneBottomText: string
  sceneTopText: string
}

export interface SceneNumbering {
  enabled: boolean
  left: boolean
  right: boolean
  /** Once locked, new scenes take A/B numbers instead of renumbering. */
  locked: boolean
  start: number
}

export interface RevisionSet {
  id: number
  name: string
  /** Text color on screen. */
  color: string
  /** Paper color. */
  page: string
  mark: string
  date: string
}

/** Paper colors in standard industry order. */
export const REVISION_PRESETS: Omit<RevisionSet, 'date'>[] = [
  { id: 1, name: 'Blue', color: '#1f6fd6', page: '#cfe3fb', mark: '*' },
  { id: 2, name: 'Pink', color: '#d1408a', page: '#fbd3e3', mark: '*' },
  { id: 3, name: 'Yellow', color: '#a88300', page: '#fdf5b0', mark: '*' },
  { id: 4, name: 'Green', color: '#23894b', page: '#cdeccf', mark: '*' },
  { id: 5, name: 'Goldenrod', color: '#b87a06', page: '#f6d77f', mark: '*' },
  { id: 6, name: 'Buff', color: '#9c6b3c', page: '#f1ddbd', mark: '*' },
  { id: 7, name: 'Salmon', color: '#d25a3c', page: '#fcc7b5', mark: '*' },
  { id: 8, name: 'Cherry', color: '#b81f3d', page: '#f7a8b4', mark: '*' },
  { id: 9, name: 'Tan', color: '#80603c', page: '#dcc7a5', mark: '*' },
  { id: 10, name: '2nd Blue', color: '#1f6fd6', page: '#cfe3fb', mark: '*' },
  { id: 11, name: '2nd Pink', color: '#d1408a', page: '#fbd3e3', mark: '*' },
  { id: 12, name: '2nd Yellow', color: '#a88300', page: '#fdf5b0', mark: '*' },
]

export interface RevisionState {
  /** Set applied to new typing while mode is on. */
  active: number
  mode: boolean
  sets: RevisionSet[]
  showMarks: boolean
  showColors: boolean
  /** Print and export revised pages on their paper color. */
  showPageColor: boolean
}

/** A page frozen by Lock Pages. Text at/after the anchor belongs to it until the next anchor. */
export interface LockedPage {
  label: string
  /** Element that opens the page, and the character offset inside it. */
  elementId: string
  offset: number
}

export interface TitlePageField {
  title: string
  /** Episode number, name or both, one to a line. */
  episode: string
  credit: string
  author: string
  basedOn: string
  draft: string
  date: string
  contact: string
  copyright: string
  notes: string
  /** Any other credits, such as "Directed by", printed below the author. */
  extra: string
  visible: boolean
}

export interface ScriptNote {
  id: string
  title: string
  text: string
  category: string
  color: string
  author: string
  createdAt: string
  updatedAt: string
  resolved: boolean
  /** Unanchored notes belong to the whole script. */
  general?: boolean
}

export interface TagCategory { id: string; name: string; color: string }
/** One production item, e.g. Prop "brass key". Runs refer to it by id. */
export interface Tag { id: string; categoryId: string; label: string; notes?: string }

export interface Beat {
  id: string
  title: string
  text: string
  color: string
  x: number
  y: number
  w: number
  h: number
  /** Data URL. */
  image?: string
  /** Planned page this beat should land on. */
  page?: number
  /** Scene heading element this beat is linked to. */
  sceneId?: string
}
export interface FlowLine { id: string; from: string; to: string; label?: string; color?: string }

export interface OutlineLane { id: string; name: string; color: string }
export interface OutlineItem {
  id: string
  laneId: string
  title: string
  text: string
  color: string
  /** Position on the page ruler. */
  start: number
  end: number
  beatId?: string
}

export interface CharacterProfile {
  name: string
  color?: string
  /** Highlight this character's dialogue. */
  highlight?: boolean
  voice?: string
  age?: string
  gender?: string
  role?: string
  want?: string
  need?: string
  notes?: string
}

export interface Macro { id: string; trigger: string; text: string; element?: ElementType }

export interface SmartLists {
  characters: string[]
  locations: string[]
  times: string[]
  intros: string[]
  transitions: string[]
  extensions: string[]
}

export interface DaySession { date: string; words: number; pages: number; minutes: number }
export interface Goals {
  dailyPages: number
  dailyWords: number
  dailyMinutes: number
  targetPages: number
  deadline?: string
}

export interface Watermark { text: string; opacity: number; enabled: boolean }

export interface Snapshot { id: string; name: string; at: string; elements: ScriptElement[] }

export interface ScriptDocument {
  schema: number
  id: string
  title: string
  template: string
  createdAt: string
  updatedAt: string
  elements: ScriptElement[]
  titlePage: TitlePageField
  styles: Record<ElementType, ElementStyle>
  customElements: CustomElement[]
  page: PageLayout
  header: HeaderFooter
  footer: HeaderFooter
  mores: MoreContd
  numbering: SceneNumbering
  revisions: RevisionState
  lockedPages: LockedPage[]
  notes: ScriptNote[]
  tagCategories: TagCategory[]
  tags: Tag[]
  beats: Beat[]
  flowLines: FlowLine[]
  lanes: OutlineLane[]
  outline: OutlineItem[]
  characters: CharacterProfile[]
  macros: Macro[]
  smart: SmartLists
  /** Entries the writer never wants suggested, though the script uses them. */
  unsuggested?: string[]
  /** Words the spelling check leaves alone in this script. */
  ignoredWords: string[]
  goals: Goals
  sessions: DaySession[]
  watermark: Watermark
  trackChanges: boolean
  author: string
  snapshots: Snapshot[]
}

let counter = 0
/** Short unique id, safe in every runtime. */
export function uid(prefix = ''): string {
  counter = (counter + 1) % 46656
  return prefix + Date.now().toString(36) + counter.toString(36).padStart(3, '0') +
    Math.floor(Math.random() * 46656).toString(36).padStart(3, '0')
}

/** What the script is called, on one line. */
export const titleOf = (doc: Pick<ScriptDocument, 'title' | 'titlePage'>): string => (doc.titlePage.title.trim() || doc.title).replace(/\s+/g, ' ').trim()
/** The look of a line: that of its custom element if it has one, else of its type. */
export const styleOf = (doc: Pick<ScriptDocument, 'styles' | 'customElements'>, e: { type: ElementType; custom?: string | null }): ElementStyle =>
  (e.custom ? doc.customElements.find(c => c.name === e.custom && c.type === e.type)?.style : undefined) ?? doc.styles[e.type]
/** What the writer knows a line as. */
export const elementLabel = (e: Pick<ScriptElement, 'type' | 'outline' | 'custom'>): string => e.custom ?? (e.type === 'outline' ? outlineLabel(e.outline) : ELEMENT_LABELS[e.type])

const printed = new WeakMap<ScriptElement[], ScriptElement[]>()
/** The script without its outline text: what is paginated, printed, counted and read aloud. The same array when there is none. */
export function printing(elements: ScriptElement[]): ScriptElement[] {
  let hit = printed.get(elements)
  if (!hit) printed.set(elements, hit = elements.some(e => e.type === 'outline') ? elements.filter(e => e.type !== 'outline') : elements)
  return hit
}
/** Outline text never sits inside a side-by-side block; it waits until the block ends. */
export function outlineAfterDual(elements: ScriptElement[]): ScriptElement[] {
  if (!elements.some((e, i) => e.type === 'outline' && (e.dual || (elements[i - 1]?.dual && elements.slice(i).find(x => x.type !== 'outline')?.dual)))) return elements
  const out: ScriptElement[] = []
  let held: ScriptElement[] = []
  elements.forEach(e => {
    if (e.type === 'outline') { const { dual: _, ...rest } = e; if (out[out.length - 1]?.dual) held.push(rest); else out.push(rest); return }
    // Held text goes in where a block ends, or where one block follows straight on another.
    const last = out[out.length - 1]
    if (held.length && (!e.dual || (last?.dual === 'right' && e.dual === 'left'))) { out.push(...held); held = [] }
    out.push(e)
  })
  return [...out, ...held]
}

export const textOf = (el: { runs: Run[] }): string => el.runs.map(r => r.text).join('')

/** Text as it reads with tracked deletions removed. */
export const liveTextOf = (el: { runs: Run[] }): string =>
  el.runs.filter(r => r.change?.kind !== 'del').map(r => r.text).join('')

export function el(type: ElementType, text = '', extra: Partial<ScriptElement> = {}): ScriptElement {
  return { id: uid('e'), type, runs: text ? [{ text }] : [], ...extra }
}

const S = (left: number, right: number, spaceBefore: number, next: ElementType, tab: ElementType,
  extra: Partial<ElementStyle> = {}): ElementStyle => ({ left, right, spaceBefore, align: 'left', next, tab, ...extra })

export const screenplayStyles = (): Record<ElementType, ElementStyle> => ({
  general: S(1.5, 7.5, 1, 'general', 'action'),
  scene: S(1.5, 7.5, 2, 'action', 'character', { caps: true }),
  action: S(1.5, 7.5, 1, 'action', 'character'),
  character: S(3.5, 7.25, 1, 'dialogue', 'parenthetical', { caps: true }),
  parenthetical: S(3.0, 5.5, 0, 'dialogue', 'dialogue'),
  dialogue: S(2.5, 6.0, 0, 'action', 'parenthetical'),
  transition: S(5.5, 7.5, 1, 'scene', 'action', { caps: true, align: 'right' }),
  shot: S(1.5, 7.5, 1, 'action', 'character', { caps: true }),
  act: S(1.5, 7.5, 2, 'scene', 'action', { caps: true, align: 'center', underline: true }),
  castlist: S(1.5, 7.5, 0, 'action', 'action', { caps: true }),
  lyrics: S(2.5, 6.0, 0, 'lyrics', 'dialogue', { italic: true }),
  outline: S(1.5, 7.5, 1, 'outline', 'action'),
})

export const DEFAULT_TAG_CATEGORIES: TagCategory[] = [
  ['cast', 'Cast Members', '#3b82f6'], ['background', 'Background Actors', '#22c55e'],
  ['stunts', 'Stunts', '#f97316'], ['vehicles', 'Vehicles', '#ec4899'],
  ['props', 'Props', '#a855f7'], ['camera', 'Camera', '#14b8a6'],
  ['sfx', 'Special Effects', '#ef4444'], ['vfx', 'Visual Effects', '#6366f1'],
  ['wardrobe', 'Wardrobe', '#eab308'], ['makeup', 'Makeup / Hair', '#f472b6'],
  ['animals', 'Animals', '#84cc16'], ['music', 'Music', '#06b6d4'],
  ['sound', 'Sound', '#0ea5e9'], ['setdressing', 'Set Dressing', '#8b5e34'],
  ['greenery', 'Greenery', '#16a34a'], ['equipment', 'Special Equipment', '#64748b'],
  ['security', 'Security', '#78716c'], ['notes', 'Production Notes', '#d97706'],
].map(([id, name, color]) => ({ id, name, color }))

export function newDocument(partial: Partial<ScriptDocument> = {}): ScriptDocument {
  const now = new Date().toISOString()
  return {
    schema: SCHEMA_VERSION,
    id: uid('d'),
    title: 'Untitled Screenplay',
    template: 'screenplay',
    createdAt: now,
    updatedAt: now,
    elements: [el('scene', '', { scene: {} })],
    titlePage: { title: '', episode: '', credit: 'Written by', author: '', basedOn: '', draft: '', date: '',
      contact: '', copyright: '', notes: '', extra: '', visible: false },
    styles: screenplayStyles(),
    customElements: [],
    page: { width: 8.5, height: 11, top: 1, bottom: 1, header: 0.5, footer: 0.5,
      breakAtSentences: true, linesPerInch: 6 },
    header: { left: '', center: '', right: '{page}.', visible: true, onFirstPage: false },
    footer: { left: '', center: '', right: '', visible: false, onFirstPage: false },
    mores: { dialogueMore: true, moreText: '(MORE)', dialogueContd: true, contdText: "(CONT'D)",
      autoCharacterContd: true, sceneContinued: false, sceneBottomText: '(CONTINUED)', sceneTopText: 'CONTINUED:' },
    numbering: { enabled: false, left: true, right: true, locked: false, start: 1 },
    revisions: { active: 1, mode: false, sets: [], showMarks: true, showColors: true, showPageColor: true },
    lockedPages: [],
    notes: [],
    tagCategories: DEFAULT_TAG_CATEGORIES.map(c => ({ ...c })),
    tags: [],
    beats: [],
    flowLines: [],
    lanes: [
      { id: 'acts', name: 'Acts', color: '#e0a526' },
      { id: 'sequences', name: 'Sequences', color: '#5b8def' },
      { id: 'beats', name: 'Beats', color: '#58b58a' },
    ],
    outline: [],
    characters: [],
    macros: [],
    smart: {
      characters: [], locations: [],
      times: ['DAY', 'NIGHT', 'MORNING', 'AFTERNOON', 'EVENING', 'DAWN', 'DUSK', 'LATER', 'CONTINUOUS', 'MOMENTS LATER', 'SAME TIME'],
      intros: ['INT.', 'EXT.', 'INT./EXT.', 'I/E.'],
      transitions: ['CUT TO:', 'DISSOLVE TO:', 'FADE IN:', 'FADE OUT.', 'FADE TO BLACK.', 'SMASH CUT TO:', 'MATCH CUT TO:', 'JUMP CUT TO:', 'INTERCUT WITH:', 'TIME CUT:'],
      extensions: ['(V.O.)', '(O.S.)', '(O.C.)', "(CONT'D)", '(PRE-LAP)', '(FILTERED)', '(ON PHONE)', '(SUBTITLE)'],
    },
    ignoredWords: [],
    goals: { dailyPages: 3, dailyWords: 0, dailyMinutes: 0, targetPages: 110 },
    sessions: [],
    watermark: { text: '', opacity: 0.12, enabled: false },
    trackChanges: false,
    author: '',
    snapshots: [],
    ...partial,
  }
}

/** Merge adjacent runs with identical formatting and drop empty ones. */
export function mergeRuns(runs: Run[]): Run[] {
  const out: Run[] = []
  const key = (r: Run) => JSON.stringify([!!r.b, !!r.i, !!r.u, !!r.s, r.color ?? '', r.highlight ?? '',
    r.rev ?? 0, r.note ?? '', r.tags ?? [], r.change ?? null])
  for (const r of runs) {
    if (!r.text) continue
    const last = out[out.length - 1]
    if (last && key(last) === key(r)) last.text += r.text
    else out.push({ ...r })
  }
  return out
}

type Raw = Record<string, any>
const isRaw = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v)
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const strings = (v: unknown): string[] => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
const within = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** `raw` over `base`, except where a known field has the wrong kind of value. Unknown fields are kept. */
function settings<T extends object>(base: T, raw: unknown): T {
  const out: Raw = { ...base, ...(isRaw(raw) ? raw : {}) }
  for (const [k, d] of Object.entries(base)) {
    const v = out[k]
    if (Array.isArray(d)) { if (!Array.isArray(v)) out[k] = d; else if (d.every(x => typeof x === 'string') && k !== 'sets') out[k] = strings(v) }
    else if (typeof d === 'number' ? !isNum(v) : typeof v !== typeof d) out[k] = d
  }
  return out as T
}
/** Rows of a list, each with its required fields. A row without a usable id gets a new one. */
const rows = <T>(v: unknown, base: Raw): T[] => (Array.isArray(v) ? v : []).filter(isRaw).map(r => {
  const out = settings(base, r)
  if (out.id === '') out.id = uid('x')
  return out as T
})
const LISTS: Record<string, Raw> = {
  lockedPages: { label: '', elementId: '', offset: 0 },
  notes: { id: '', title: '', text: '', category: '', color: '', author: '', createdAt: '', updatedAt: '', resolved: false },
  tagCategories: { id: '', name: '', color: '' }, tags: { id: '', categoryId: '', label: '' },
  beats: { id: '', title: '', text: '', color: '', x: 0, y: 0, w: 232, h: 148 }, flowLines: { id: '', from: '', to: '' },
  lanes: { id: '', name: '', color: '' }, outline: { id: '', laneId: '', title: '', text: '', color: '', start: 0, end: 1 },
  characters: { name: '' }, macros: { id: '', trigger: '', text: '' }, sessions: { date: '', words: 0, pages: 0, minutes: 0 },
}

/** Fields a row may leave out. One of the wrong kind is dropped, because a bad value would stop an export. */
const OPTIONAL: Record<string, Record<string, 'string' | 'number' | 'boolean'>> = {
  notes: { elementId: 'string', general: 'boolean' }, tags: { notes: 'string' },
  beats: { image: 'string', page: 'number', sceneId: 'string' }, flowLines: { label: 'string', color: 'string' }, outline: { beatId: 'string' },
  characters: { color: 'string', highlight: 'boolean', voice: 'string', age: 'string', gender: 'string', role: 'string', want: 'string', need: 'string', notes: 'string' },
  macros: { element: 'string' },
}
function optional(list: Raw[], kinds: Record<string, string>): Raw[] {
  for (const row of list) for (const [k, kind] of Object.entries(kinds)) if (k in row && (typeof row[k] !== kind || (kind === 'number' && !isNum(row[k])))) delete row[k]
  return list
}

function normalizeRuns(v: unknown): Run[] {
  return mergeRuns((Array.isArray(v) ? v : []).filter(r => isRaw(r) && typeof r.text === 'string').map(r => {
    const out = { ...r }
    for (const k of ['color', 'highlight', 'note']) if (k in out && typeof out[k] !== 'string') delete out[k]
    if ('rev' in out && !isNum(out.rev)) delete out.rev
    if ('tags' in out && !Array.isArray(out.tags)) delete out.tags
    else if (out.tags) out.tags = strings(out.tags)
    if ('change' in out && !(isRaw(out.change) && (out.change.kind === 'ins' || out.change.kind === 'del'))) delete out.change
    return out as Run
  }))
}
function normalizeScene(v: unknown): SceneProps {
  const out: Raw = isRaw(v) ? { ...v } : {}
  if (isNum(out.number)) out.number = String(out.number)
  for (const k of ['number', 'color', 'title', 'summary']) if (k in out && typeof out[k] !== 'string') delete out[k]
  if ('silent' in out) out.silent = strings(out.silent)
  if ('arcBeats' in out) { if (isRaw(out.arcBeats)) out.arcBeats = Object.fromEntries(Object.entries(out.arcBeats).filter(([, t]) => typeof t === 'string')); else delete out.arcBeats }
  if ('omitted' in out) { const list = normalizeElements(out.omitted); if (list.length) out.omitted = list; else delete out.omitted }
  return out
}
function normalizeElements(v: unknown): ScriptElement[] {
  const seen = new Set<string>()
  return outlineAfterDual((Array.isArray(v) ? v : []).filter(isRaw).map(e => {
    const type: ElementType = ELEMENT_TYPES.includes(e.type) ? e.type : 'action'
    const id = typeof e.id === 'string' && e.id && !seen.has(e.id) ? e.id : uid('e')
    seen.add(id)
    const out: Raw = { ...e, id, type, runs: normalizeRuns(e.runs) }
    if ('align' in out && !['left', 'center', 'right'].includes(out.align)) delete out.align
    if ('dual' in out && out.dual !== 'left' && out.dual !== 'right') delete out.dual
    if ('outline' in out && (type !== 'outline' || !OUTLINE_KINDS.includes(out.outline))) delete out.outline
    if ('custom' in out && (typeof out.custom !== 'string' || !out.custom)) delete out.custom
    if ('bookmark' in out && typeof out.bookmark !== 'string') delete out.bookmark
    if ('revDeleted' in out && !isNum(out.revDeleted)) delete out.revDeleted
    if ('alts' in out) {
      const alts = (Array.isArray(e.alts) ? e.alts : []).filter(Array.isArray).map(normalizeRuns)
      if (!alts.length) { delete out.alts; delete out.altIndex } else {
        // The active version mirrors `runs`. When the index is unusable, find it by its text rather than overwrite another version.
        if (!Number.isInteger(e.altIndex) || !alts[e.altIndex]) {
          const text = textOf(out as ScriptElement)
          out.altIndex = alts.findIndex(a => textOf({ runs: a }) === text)
          if (out.altIndex < 0) { alts.unshift(out.runs); out.altIndex = 0 }
        }
        out.alts = alts
      }
    }
    if (type === 'scene' || isRaw(e.scene)) out.scene = normalizeScene(e.scene)
    else delete out.scene
    return out as ScriptElement
  }))
}

/** Fill anything missing or malformed so a file from an older build or another tool opens cleanly. */
export function normalizeDocument(input: unknown): ScriptDocument {
  if (!input || typeof input !== 'object') throw new Error('This file is not a Goldenrod script.')
  const raw = input as Partial<ScriptDocument>
  if (!Array.isArray(raw.elements)) throw new Error('This file is not a Goldenrod script.')
  if (typeof raw.schema === 'number' && raw.schema > SCHEMA_VERSION)
    throw new Error('This script was saved by a newer version of Goldenrod. Please update the app to open it.')
  const base = newDocument()
  const doc: ScriptDocument = { ...base, ...raw, schema: SCHEMA_VERSION }
  for (const k of ['id', 'title', 'template', 'createdAt', 'updatedAt', 'author', 'trackChanges'] as const)
    if (typeof doc[k] !== typeof base[k]) (doc as any)[k] = base[k]
  if (!doc.id) doc.id = base.id
  for (const k of ['titlePage', 'page', 'header', 'footer', 'mores', 'numbering', 'revisions', 'smart', 'goals', 'watermark'] as const)
    (doc as any)[k] = settings(base[k], raw[k])
  doc.revisions.sets = rows(doc.revisions.sets, { id: 0, name: '', color: '', page: '', mark: '*', date: '' })
  // Sizes nothing could be printed at would stall pagination.
  const page = doc.page
  page.width = within(page.width, 1, 50); page.height = within(page.height, 1, 50); page.linesPerInch = within(page.linesPerInch, 1, 24)
  if (page.top < 0 || page.bottom < 0 || page.top + page.bottom >= page.height) { page.top = Math.min(1, page.height / 4); page.bottom = page.top }
  const readStyle = (from: ElementStyle, v: unknown): ElementStyle => {
    const s = settings(from, v)
    if (s.right <= s.left || s.left < 0 || s.right > 50) { s.left = from.left; s.right = from.right }
    s.spaceBefore = within(s.spaceBefore, 0, 60)
    if ('lineSpacing' in s && !(isNum(s.lineSpacing) && s.lineSpacing >= 0.5 && s.lineSpacing <= 4)) delete s.lineSpacing
    if (!['left', 'center', 'right'].includes(s.align)) s.align = from.align
    if (!ELEMENT_TYPES.includes(s.next)) s.next = from.next
    if (!ELEMENT_TYPES.includes(s.tab)) s.tab = from.tab
    return s
  }
  for (const t of ELEMENT_TYPES) base.styles[t] = readStyle(base.styles[t], isRaw(raw.styles) ? raw.styles[t] : null)
  doc.styles = base.styles
  doc.customElements = (Array.isArray(raw.customElements) ? raw.customElements as unknown[] : []).filter(isRaw).filter(c => typeof c.name === 'string' && c.name && ELEMENT_TYPES.includes(c.type))
    .map(c => ({ name: c.name, type: c.type, style: readStyle(base.styles[c.type as ElementType], c.style) }))
  for (const [k, shape] of Object.entries(LISTS)) (doc as any)[k] = Array.isArray((raw as Raw)[k]) ? optional(rows((raw as Raw)[k], shape), OPTIONAL[k] ?? {}) : (base as any)[k]
  if (Array.isArray(raw.unsuggested)) doc.unsuggested = raw.unsuggested.filter(x => typeof x === 'string'); else delete doc.unsuggested
  doc.ignoredWords = strings(raw.ignoredWords)
  doc.snapshots = rows<Snapshot>(raw.snapshots, { id: '', name: '', at: '' }).map(s => ({ ...s, elements: normalizeElements(s.elements) }))
  doc.elements = normalizeElements(raw.elements)
  if (!doc.elements.length) doc.elements = [el('scene', '', { scene: {} })]
  return doc
}
