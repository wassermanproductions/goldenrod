/**
 * The Goldenrod document model. Pure data: no DOM, no Node. Everything the app
 * saves, exports, paginates or reports on is described here.
 */

export const SCHEMA_VERSION = 1

export type ElementType =
  | 'scene' | 'action' | 'character' | 'parenthetical' | 'dialogue'
  | 'transition' | 'shot' | 'general' | 'act' | 'castlist' | 'lyrics'

export const ELEMENT_TYPES: ElementType[] = [
  'general', 'scene', 'action', 'character', 'parenthetical', 'dialogue',
  'transition', 'shot', 'act', 'castlist', 'lyrics',
]

export const ELEMENT_LABELS: Record<ElementType, string> = {
  general: 'General', scene: 'Scene Heading', action: 'Action', character: 'Character',
  parenthetical: 'Parenthetical', dialogue: 'Dialogue', transition: 'Transition',
  shot: 'Shot', act: 'Act / Section', castlist: 'Cast List', lyrics: 'Lyrics',
}

/** A stretch of text sharing the same formatting. */
export interface Run {
  text: string
  b?: boolean
  i?: boolean
  u?: boolean
  s?: boolean
  /** CSS hex colours. */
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
  /** Card / navigator colour. */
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
  /** Text colour on screen. */
  color: string
  /** Paper colour. */
  page: string
  mark: string
  date: string
}

/** Paper colours in standard industry order. */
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
  /** Print and export revised pages on their paper colour. */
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
  credit: string
  author: string
  basedOn: string
  draft: string
  date: string
  contact: string
  copyright: string
  notes: string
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
    titlePage: { title: '', credit: 'Written by', author: '', basedOn: '', draft: '', date: '',
      contact: '', copyright: '', notes: '', visible: false },
    styles: screenplayStyles(),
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

/** Fill anything missing or malformed so a file from an older build or another tool opens cleanly. */
export function normalizeDocument(input: unknown): ScriptDocument {
  if (!input || typeof input !== 'object') throw new Error('This file is not a Goldenrod script.')
  const raw = input as Partial<ScriptDocument>
  if (!Array.isArray(raw.elements)) throw new Error('This file is not a Goldenrod script.')
  if (typeof raw.schema === 'number' && raw.schema > SCHEMA_VERSION)
    throw new Error('This script was saved by a newer version of Goldenrod. Please update the app to open it.')
  const base = newDocument()
  const doc: ScriptDocument = { ...base, ...raw, schema: SCHEMA_VERSION }
  for (const k of ['titlePage', 'page', 'header', 'footer', 'mores', 'numbering', 'revisions', 'smart', 'goals', 'watermark'] as const)
    (doc as any)[k] = { ...(base as any)[k], ...((raw as any)[k] ?? {}) }
  const styles = base.styles
  for (const t of ELEMENT_TYPES) styles[t] = { ...styles[t], ...(raw.styles?.[t] ?? {}) }
  doc.styles = styles
  for (const k of ['lockedPages', 'notes', 'tagCategories', 'tags', 'beats', 'flowLines', 'lanes', 'outline', 'characters', 'macros', 'sessions', 'snapshots'] as const)
    if (!Array.isArray(doc[k])) (doc as any)[k] = (base as any)[k]
  const seen = new Set<string>()
  doc.elements = raw.elements.filter(e => e && typeof e === 'object').map(e => {
    const type = ELEMENT_TYPES.includes(e.type) ? e.type : 'action'
    let id = typeof e.id === 'string' && e.id && !seen.has(e.id) ? e.id : uid('e')
    seen.add(id)
    const runs = Array.isArray(e.runs) ? mergeRuns(e.runs.filter(r => r && typeof r.text === 'string')) : []
    const out: ScriptElement = { ...e, id, type, runs }
    if (type === 'scene') out.scene = { ...(e.scene ?? {}) }
    return out
  })
  if (!doc.elements.length) doc.elements = [el('scene', '', { scene: {} })]
  return doc
}
