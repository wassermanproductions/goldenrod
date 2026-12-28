/**
 * App state. The store owns the whole document. While the script editor is
 * mounted it streams its content in through `syncFromEditor`; every other
 * surface changes the document through `update`, which the editor picks up by
 * watching `externalRev` and applies as one undoable transaction.
 */
import { create } from 'zustand'
import type { ScriptDocument, ScriptElement, ElementType } from '@core/model'
import { newDocument } from '@core/model'
import type { Layout } from '@core/layout'

export type View = 'script' | 'cards' | 'board' | 'outline' | 'stats'
export type Theme = 'light' | 'dark' | 'midnight'
export type NavTab = 'scenes' | 'characters' | 'notes' | 'tags' | 'marks'
export type DialogId =
  | 'templates' | 'export' | 'history' | 'goto' | 'palette' | 'elements' | 'headers' | 'titlePage' | 'check'
  | 'smart' | 'macros' | 'renameCharacter' | 'reports' | 'compare' | 'goals' | 'readAloud' | 'sceneNumbers'
  | 'revisions' | 'reviewChanges' | 'shortcuts' | 'about' | 'settings' | 'tag'

export interface Prefs {
  theme: Theme
  accent: string
  zoom: number
  mode: 'pages' | 'draft'
  typewriter: boolean
  navigator: boolean
  inspector: boolean
  navTab: NavTab
  spellcheck: boolean
  autocomplete: boolean
  smartQuotes: boolean
  autoCapitalize: boolean
  autosaveSeconds: number
  author: string
  checkUpdates: boolean
  paperInDark: boolean
  seenWelcome: boolean
  defaultPaper: 'letter' | 'a4'
}
export const DEFAULT_PREFS: Prefs = {
  theme: 'dark', accent: '#e0a526', zoom: 1, mode: 'pages', typewriter: false, navigator: true, inspector: false,
  navTab: 'scenes', spellcheck: true, autocomplete: true, smartQuotes: false, autoCapitalize: true,
  autosaveSeconds: 20, author: '', checkUpdates: true, paperInDark: false, seenWelcome: false, defaultPaper: 'letter',
}

export interface Selection {
  elementId: string | null
  type: ElementType | null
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
  /** Track changes. */
  changes(): { id: string; kind: 'ins' | 'del'; author: string; at: string; text: string; elementId: string }[]
  resolveChange(id: string | 'all', accept: boolean): void
  /** Flush pending edits into the store right now (before save/export). */
  flush(): void
}
export interface FindQuery { text: string; matchCase: boolean; wholeWord: boolean; regex: boolean; types: ElementType[] | null }
export interface FindResult { count: number; index: number; error?: string }

export interface AppState {
  /** null shows the Home screen. */
  doc: ScriptDocument | null
  path: string | null
  dirty: boolean
  externalRev: number
  layout: Layout | null
  view: View
  split: View | null
  focus: boolean
  dialog: { id: DialogId; arg?: any } | null
  findOpen: boolean
  selection: Selection
  editor: EditorHandle | null
  prefs: Prefs
  toasts: { id: number; text: string; kind: 'info' | 'error' | 'success'; action?: { label: string; run: () => void } }[]
  sprint: { endsAt: number; startedWords: number; minutes: number } | null
  undoStack: ScriptDocument[]
  redoStack: ScriptDocument[]

  load(doc: ScriptDocument, path: string | null, opts?: { dirty?: boolean }): void
  closeDoc(): void
  markSaved(path: string): void
  /** Editor → store. Does not bump externalRev. */
  syncFromEditor(elements: ScriptElement[]): void
  setLayout(layout: Layout): void
  /** Everything else → store. Return the changed document (never mutate). Coalesces undo steps that share `key` within 1s. */
  update(fn: (doc: ScriptDocument) => ScriptDocument, opts?: { undo?: boolean; key?: string }): void
  /** Undo/redo for board, outline, cards and dialogs. The script view uses the editor's own history. */
  undoDoc(): void
  redoDoc(): void
  set(patch: Partial<Pick<AppState, 'view' | 'split' | 'focus' | 'dialog' | 'findOpen' | 'selection' | 'editor' | 'sprint'>>): void
  setPrefs(patch: Partial<Prefs>): void
  toast(text: string, kind?: 'info' | 'error' | 'success', action?: { label: string; run: () => void }): void
  dismissToast(id: number): void
}

const EMPTY_SELECTION: Selection = { elementId: null, type: null, sceneId: null, text: '', empty: true,
  marks: { b: false, i: false, u: false, s: false }, page: '1', noteId: null }
let toastId = 0
let lastKey = ''
let lastAt = 0
const fresh = { undoStack: [], redoStack: [], layout: null, selection: EMPTY_SELECTION, dialog: null, findOpen: false, sprint: null, split: null, focus: false }

export const useApp = create<AppState>((set, get) => ({
  doc: null, path: null, dirty: false, externalRev: 0, view: 'script', editor: null, prefs: DEFAULT_PREFS, toasts: [], ...fresh,

  load: (doc, path, opts) => { lastKey = ''; set(s => ({ ...fresh, doc, path, dirty: opts?.dirty ?? false, view: 'script', externalRev: s.externalRev + 1 })) },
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
    const after = fn(before)
    if (after === before) return
    const now = Date.now()
    const coalesce = !!opts.key && opts.key === lastKey && now - lastAt < 1000
    lastKey = opts.key ?? ''; lastAt = now
    set(st => ({
      doc: { ...after, updatedAt: new Date().toISOString() }, dirty: true,
      externalRev: after.elements !== before.elements || after.styles !== before.styles || after.page !== before.page ? st.externalRev + 1 : st.externalRev,
      undoStack: opts.undo === false || coalesce ? st.undoStack : [...st.undoStack.slice(-79), before],
      redoStack: opts.undo === false ? st.redoStack : [],
    }))
  },
  undoDoc: () => set(s => {
    const prev = s.undoStack[s.undoStack.length - 1]
    if (!prev || !s.doc) return s
    lastKey = ''
    return { doc: prev, dirty: true, undoStack: s.undoStack.slice(0, -1), redoStack: [...s.redoStack, s.doc], externalRev: s.externalRev + 1 }
  }),
  redoDoc: () => set(s => {
    const next = s.redoStack[s.redoStack.length - 1]
    if (!next || !s.doc) return s
    lastKey = ''
    return { doc: next, dirty: true, redoStack: s.redoStack.slice(0, -1), undoStack: [...s.undoStack, s.doc], externalRev: s.externalRev + 1 }
  }),
  set: patch => set(patch),
  setPrefs: patch => {
    const prefs = { ...get().prefs, ...patch }
    set({ prefs })
    void window.goldenrod?.setPrefs(prefs)
  },
  toast: (text, kind = 'info', action) => {
    const id = ++toastId
    set(s => ({ toasts: [...s.toasts.slice(-3), { id, text, kind, action }] }))
    setTimeout(() => get().dismissToast(id), kind === 'error' ? 9000 : 4500)
  },
  dismissToast: id => set(s => ({ toasts: s.toasts.filter(t => t.id !== id) })),
}))

export const freshDocument = () => newDocument({ author: useApp.getState().prefs.author })
