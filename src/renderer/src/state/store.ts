/**
 * App state. The store owns the whole document. While the script editor is
 * mounted it streams its content in through `syncFromEditor`; every other
 * surface changes the document through `update`, which the editor picks up by
 * watching `externalRev` and applies as one undoable transaction.
 */
import { create } from 'zustand'
import type { LinkedFile } from '@core/bridge'
import type { DaySession, ScriptDocument, ScriptElement, ElementType, OutlineKind } from '@core/model'
import { newDocument } from '@core/model'
import type { Layout } from '@core/layout'
import { markStructure } from './revise'

export type View = 'script' | 'cards' | 'board' | 'outline' | 'stats'
export type Theme = 'light' | 'dark' | 'midnight'
export type NavTab = 'scenes' | 'characters' | 'notes' | 'tags' | 'marks'
export type DialogId =
  | 'templates' | 'export' | 'history' | 'goto' | 'palette' | 'elements' | 'headers' | 'titlePage'
  | 'smart' | 'macros' | 'renameCharacter' | 'reports' | 'compare' | 'goals' | 'readAloud' | 'sceneNumbers'
  | 'revisions' | 'shortcuts' | 'about' | 'settings' | 'tag' | 'names' | 'saveTemplate' | 'insertScript'
/** Panels that work beside the script instead of over it. */
export type ToolId = 'spelling' | 'thesaurus'

export interface Prefs {
  theme: Theme
  accent: string
  zoom: number
  /** `auto` shrinks the page when the window has no room for it, `fit` always fills the width, `fixed` stays as chosen. */
  zoomMode: 'auto' | 'fit' | 'fixed'
  mode: 'pages' | 'draft'
  typewriter: boolean
  /** Leave script note marks out of the page. The notes themselves stay in the navigator. */
  hideNotes: boolean
  /** Show outline text among the lines of the script. It never prints either way. */
  outlineText: boolean
  navigator: boolean
  inspector: boolean
  navTab: NavTab
  spellcheck: boolean
  /** Dictionaries to check with; empty follows the system. Not used on a Mac, where the system decides. */
  spellLanguages: string[]
  autocomplete: boolean
  /** Kinds of suggestion the writer has turned off. */
  suggestOff: string[]
  /** In a conversation, Return on an empty cue takes the other speaker. */
  guessSpeaker: boolean
  tabAfterName: 'parenthetical' | 'extension'
  smartQuotes: boolean
  autoCapitalize: boolean
  autosaveSeconds: number
  author: string
  checkUpdates: boolean
  paperInDark: boolean
  seenWelcome: boolean
  defaultPaper: 'letter' | 'a4'
  /** Saved template that New Script starts from. Empty for the standard screenplay. */
  defaultTemplate: string
  navWidth: number
  inspectorWidth: number
  /** Share of the width given to the first pane in split view. */
  splitRatio: number
  highlightColor: string
  /** Writing activity across every script, for the streak on the Home screen. */
  activity: DaySession[]
}
export const DEFAULT_PREFS: Prefs = {
  theme: 'dark', accent: '#e0a526', zoom: 1, zoomMode: 'auto', mode: 'pages', typewriter: false, hideNotes: false, outlineText: true, navigator: true, inspector: false,
  navTab: 'scenes', spellcheck: true, spellLanguages: [], autocomplete: true, suggestOff: [], guessSpeaker: true, tabAfterName: 'parenthetical', smartQuotes: false, autoCapitalize: true,
  autosaveSeconds: 20, author: '', checkUpdates: true, paperInDark: false, seenWelcome: false, defaultPaper: 'letter', defaultTemplate: '',
  navWidth: 280, inspectorWidth: 296, splitRatio: 0.55, highlightColor: '#ffe27a', activity: [],
}

/** How one window is laid out. A change stays in that window and is where the next new one starts; every other setting changes everywhere at once. */
export const WINDOW_PREFS: ReadonlySet<keyof Prefs> = new Set(['zoom', 'zoomMode', 'mode', 'typewriter', 'navigator', 'inspector', 'navTab', 'navWidth', 'inspectorWidth', 'splitRatio'])

export interface Selection {
  elementId: string | null
  type: ElementType | null
  /** What the writer calls this element, such as Dialogue or Outline 1. */
  label: string
  outline: OutlineKind | null
  /** Scene heading that contains the cursor. */
  sceneId: string | null
  text: string
  empty: boolean
  marks: { b: boolean; i: boolean; u: boolean; s: boolean }
  page: string
  noteId: string | null
}

/** Imperative API published by the mounted script editor. */
export interface EditorHandle {
  focus(): void
  /** Run any `edit.* el.* fmt.* ins.* prod.markRevised prod.clearRevised` command. False if it did not apply. */
  run(id: string, arg?: unknown): boolean
  scrollTo(elementId: string, opts?: { select?: boolean; from?: number; to?: number }): void
  find(q: FindQuery): FindResult
  findStep(dir: 1 | -1): FindResult
  replace(text: string, all: boolean): number
  clearFind(): void
  /** Attach / remove a note or tag on the current selection. */
  addNote(noteId: string): boolean
  removeNote(noteId: string): void
  addTag(tagId: string): boolean
  removeTag(tagId: string): void
  /** The word under the cursor, the few words selected, or the word last right-clicked. */
  wordAt(clicked?: boolean): WordSpot | null
  /** Draw attention to a word and bring it into view. Null clears it. */
  markWord(at: Omit<WordSpot, 'text' | 'before'> | null): void
  /** Replace words in one undo step. Returns how many were still there to replace. */
  replaceWords(edits: WordEdit[]): number
  selectWord(elementId: string, from: number, to: number): void
  /** Remember the selection, which then follows edits. False lets go of it. */
  holdSelection(on: boolean): void
  /** What the held selection covers now: a stretch of each element. */
  heldSelection(): Map<string, [number, number]> | null
  /** Track changes. */
  changes(): { id: string; kind: 'ins' | 'del'; author: string; at: string; text: string; elementId: string }[]
  resolveChange(id: string | 'all', accept: boolean): void
  /** Outline one change or line for the review bar, and scroll to it or put the cursor there. */
  spot(target: { change: string } | { line: string } | null, how?: 'mark' | 'show' | 'select'): void
  /** Flush pending edits into the store right now (before save/export). */
  flush(): void
}
/** A word in an element's live text. `before` is what comes just ahead of it. */
export interface WordSpot { elementId: string; from: number; to: number; text: string; before: string }
export interface WordEdit { elementId: string; from: number; to: number; was: string; text: string }
export type FindFormat = 'bold' | 'italic' | 'underline' | 'highlight' | 'revised' | 'note'
/** `formats` narrows a search to words that have all of them. With no text, each stretch that has them is a match. */
export interface FindQuery { text: string; matchCase: boolean; wholeWord: boolean; regex: boolean; types: ElementType[] | null; formats?: FindFormat[] | null }
export interface FindResult { count: number; index: number; error?: string }

/** One undoable change: the document fields it touched, before and after. */
export interface HistoryStep { before: Partial<ScriptDocument>; after: Partial<ScriptDocument>; /** Text and lists changed as one: undoing the text in the editor takes the rest back too. */ whole?: boolean }

export interface AppState {
  /** null shows the Home screen. */
  doc: ScriptDocument | null
  path: string | null
  dirty: boolean
  externalRev: number
  /** Counts the scripts opened in this window. Unlike the script's id, it stays the same through Save As. */
  session: number
  layout: Layout | null
  view: View
  split: View | null
  focus: boolean
  dialog: { id: DialogId; arg?: any } | null
  findOpen: boolean
  /** The review bar beside the script: tracked changes or the format check. */
  review: 'changes' | 'check' | null
  /** The tool panel that is open. Asking for the same one again raises `at`, so it starts afresh. */
  tool: { id: ToolId; at: number; word?: WordSpot | null } | null
  selection: Selection
  editor: EditorHandle | null
  prefs: Prefs
  /** The zoom the script is drawn at, and the largest at which its lines fit. */
  zoomed: { shown: number; limit: number }
  toasts: { id: number; text: string; kind: 'info' | 'error' | 'success'; action?: { label: string; run: () => void }; keep?: boolean }[]
  sprint: { endsAt: number; startedWords: number; minutes: number } | null
  undoStack: HistoryStep[]
  redoStack: HistoryStep[]
  /** A write is in flight. */
  saving: boolean
  /** Why the last save failed. Cleared by the next one that works. */
  saveError: string | null
  /** Name of the file an unsaved import came from. */
  importedFrom: string | null
  /** The .fdx this script came from and can be exported back to. */
  linked: LinkedFile | null

  load(doc: ScriptDocument, path: string | null, opts?: { dirty?: boolean }): void
  closeDoc(): void
  markSaved(path: string): void
  /** Editor → store. Does not bump externalRev. */
  syncFromEditor(elements: ScriptElement[]): void
  setLayout(layout: Layout): void
  /** Everything else → store. Return the changed document (never mutate). Coalesces undo steps that share `key` within 1s. */
  update(fn: (doc: ScriptDocument) => ScriptDocument, opts?: { undo?: boolean; key?: string; whole?: boolean }): void
  /**
   * Undo/redo for board, outline, cards and dialogs. The script view uses the editor's own history.
   * Only the fields a step changed go back, and a step is passed over once something newer has changed
   * them too: undoing a card move must never take back pages typed since.
   */
  undoDoc(): void
  redoDoc(): void
  /** Undo or redo in the script editor, along with whatever else belonged to that same change. */
  travelWith(back: boolean, run: () => void): void
  set(patch: Partial<Pick<AppState, 'view' | 'split' | 'focus' | 'dialog' | 'findOpen' | 'review' | 'tool' | 'selection' | 'editor' | 'sprint'>>): void
  setPrefs(patch: Partial<Prefs>): void
  /** With `keep` it stays until it is answered or dismissed. */
  toast(text: string, kind?: 'info' | 'error' | 'success', action?: { label: string; run: () => void }, keep?: boolean): void
  dismissToast(id: number): void
}

const EMPTY_SELECTION: Selection = { elementId: null, type: null, label: '', outline: null, sceneId: null, text: '', empty: true,
  marks: { b: false, i: false, u: false, s: false }, page: '1', noteId: null }
/** Kept by the app rather than the writer, so never part of a step. */
const BOOKKEEPING = new Set(['updatedAt', 'sessions'])
type Fields = Record<string, unknown>
function stepBetween(before: ScriptDocument, after: ScriptDocument): HistoryStep {
  const a = before as unknown as Fields, b = after as unknown as Fields
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => a[k] !== b[k] && !BOOKKEEPING.has(k))
  const pick = (from: Fields) => Object.fromEntries(keys.map(k => [k, from[k]]))
  return { before: pick(a), after: pick(b) }
}
/** The same script, whatever numbers its scenes were given since. */
function sameElements(a: ScriptElement[], b: ScriptElement[]): boolean {
  const plain = (e: ScriptElement) => JSON.stringify(e, (k, v) => (k === 'number' ? undefined : v))
  return a === b || (a.length === b.length && a.every((e, i) => e === b[i] || plain(e) === plain(b[i])))
}
/** True while the document still holds what `side` says, so replacing it loses nothing. */
const untouched = (doc: ScriptDocument, side: Partial<ScriptDocument>): boolean =>
  Object.entries(side).every(([k, v]) => k === 'elements' ? sameElements(doc.elements, v as ScriptElement[]) : (doc as unknown as Fields)[k] === v)
/** Take the newest step that can be applied without losing anything. */
function travel(doc: ScriptDocument, from: HistoryStep[], to: HistoryStep[], back: boolean) {
  for (let i = from.length - 1; i >= 0; i--) {
    const step = from[i]
    if (!untouched(doc, back ? step.after : step.before)) continue
    return { doc: { ...doc, ...(back ? step.before : step.after), updatedAt: new Date().toISOString() }, from: from.slice(0, i), to: [...to, step] }
  }
  return null
}
let toastId = 0
let lastKey = ''
let lastAt = 0
const fresh = { undoStack: [], redoStack: [], layout: null, selection: EMPTY_SELECTION, dialog: null, findOpen: false, review: null, tool: null, sprint: null, split: null, focus: false,
  saving: false, saveError: null, importedFrom: null, linked: null }

export const useApp = create<AppState>((set, get) => ({
  doc: null, path: null, dirty: false, externalRev: 0, session: 0, view: 'script', editor: null, prefs: DEFAULT_PREFS, zoomed: { shown: 1, limit: Infinity }, toasts: [], ...fresh,

  load: (doc, path, opts) => { lastKey = ''; set(s => ({ ...fresh, doc, path, dirty: opts?.dirty ?? false, view: 'script', externalRev: s.externalRev + 1, session: s.session + 1 })) },
  closeDoc: () => set({ ...fresh, doc: null, path: null, dirty: false, view: 'script' }),
  markSaved: path => set({ path, dirty: false }),
  syncFromEditor: elements => set(s => (s.doc && s.doc.elements !== elements
    ? { doc: { ...s.doc, elements, updatedAt: new Date().toISOString() }, dirty: true } : s)),
  setLayout: layout => set({ layout }),
  update: (fn, opts = {}) => {
    const s = get()
    if (!s.doc) return
    s.editor?.flush()
    const before = get().doc!
    const changed = fn(before)
    if (changed === before) return
    const after = markStructure(before, changed)
    const now = Date.now()
    const step: HistoryStep = { ...stepBetween(before, after), ...(opts.whole ? { whole: true } : {}) }
    const top = get().undoStack.at(-1)
    const coalesce = !!opts.key && opts.key === lastKey && now - lastAt < 1000 && opts.undo !== false && !!top &&
      Object.keys(step.before).every(k => !(k in top.after) || (top.after as Fields)[k] === (step.before as Fields)[k])
    lastKey = opts.key ?? ''; lastAt = now
    set(st => ({
      doc: { ...after, updatedAt: new Date().toISOString() }, dirty: true,
      externalRev: after.elements !== before.elements || after.styles !== before.styles || after.page !== before.page ? st.externalRev + 1 : st.externalRev,
      undoStack: opts.undo === false ? st.undoStack
        : coalesce ? [...st.undoStack.slice(0, -1), { before: { ...step.before, ...top!.before }, after: { ...top!.after, ...step.after } }]
          : [...st.undoStack.slice(-79), step],
      redoStack: opts.undo === false ? st.redoStack : [],
    }))
  },
  undoDoc: () => {
    get().editor?.flush()
    set(s => {
      const t = s.doc && travel(s.doc, s.undoStack, s.redoStack, true)
      if (!t) return s
      lastKey = ''
      return { doc: t.doc, dirty: true, undoStack: t.from, redoStack: t.to, externalRev: s.externalRev + 1 }
    })
  },
  redoDoc: () => {
    get().editor?.flush()
    set(s => {
      const t = s.doc && travel(s.doc, s.redoStack, s.undoStack, false)
      if (!t) return s
      lastKey = ''
      return { doc: t.doc, dirty: true, redoStack: t.from, undoStack: t.to, externalRev: s.externalRev + 1 }
    })
  },
  travelWith: (back, run) => {
    get().editor?.flush()
    const s = get(), step = (back ? s.undoStack : s.redoStack).at(-1)
    const ready = !!step?.whole && !!s.doc && untouched(s.doc, back ? step.after : step.before)
    run()
    get().editor?.flush()
    if (!ready) return
    set(now => {
      const { elements, ...rest } = back ? step.before : step.after
      if (!now.doc || !elements || !sameElements(now.doc.elements, elements)) return now
      const from = (back ? now.undoStack : now.redoStack).slice(0, -1), to = [...(back ? now.redoStack : now.undoStack), step]
      return { doc: { ...now.doc, ...rest }, dirty: true, undoStack: back ? from : to, redoStack: back ? to : from }
    })
  },
  // A dialog would open underneath the last message, so passing news steps aside. Errors stay.
  set: patch => set(s => (patch.dialog && !s.dialog ? { ...patch, toasts: s.toasts.filter(t => t.kind === 'error' || t.keep) } : patch)),
  setPrefs: patch => {
    set({ prefs: { ...get().prefs, ...patch } })
    // Only what changed, so windows never undo each other's settings.
    void window.goldenrod?.setPrefs(patch)
  },
  toast: (text, kind = 'info', action, keep) => {
    const id = ++toastId
    set(s => ({ toasts: [...s.toasts.filter((t, i) => t.keep || i === s.toasts.length - 1), { id, text, kind, action, keep }] }))
    if (!keep) setTimeout(() => get().dismissToast(id), kind === 'error' ? 9000 : 4500)
  },
  dismissToast: id => set(s => ({ toasts: s.toasts.filter(t => t.id !== id) })),
}))

export const freshDocument = () => newDocument({ author: useApp.getState().prefs.author })
