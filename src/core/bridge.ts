/** The only surface the renderer may use to reach the desktop. Implemented in src/preload. */
export type FileKind = 'goldenrod' | 'fdx' | 'fdr' | 'fountain' | 'txt' | 'pdf' | 'html' | 'rtf' | 'docx' | 'csv' | 'json' | 'image'

export type { DaySession } from './model'
import type { DaySession } from './model'

export interface OpenedFile { path: string; name: string; ext: string; bytes: Uint8Array; /** A copy, made outside the app, of a script that is still where it was. */ twin?: boolean }
export interface RecentFile { path: string; name: string; at: string; exists: boolean }
export interface RecoveryItem { id: string; title: string; path: string | null; at: string; json: string }
/** `ok` is false while a chosen folder cannot be used; backups then go to the app's own folder. */
export interface BackupFolder { path: string; chosen: boolean; ok: boolean }
/** A template the writer saved. `json` is a script document. */
export interface TemplateItem { id: string; name: string; at: string; json: string }
export interface BackupItem { file: string; at: string; size: number }
export interface PdfOptions { width: number; height: number; outline: boolean }
/** A script handed to another window. With nothing given, the new window shows the Home screen. */
export interface WindowRequest {
  json: string; docId: string; path: string | null; dirty: boolean
  /** Name of the file it was imported from. */
  from: string | null
  /** The .fdx it was imported from, to export back to. */
  source: string | null
}
/** What a new window starts with: a whole script, or a path to read. */
export interface FirstScript { json: string | null; path: string | null; dirty: boolean; from: string | null; recovered: boolean; /** Unsaved scripts from last time that are waiting on the Home screen. */ waiting: number }
export interface WindowInfo { id: number; label: string; current: boolean }
/** The .fdx a script came from. */
export interface LinkedFile { path: string; name: string }
export interface MenuMarks {
  checked: Record<string, boolean>; element: string | null
  /** Commands that cannot run now, and commands whose name depends on the script. */
  disabled?: string[]; labels?: Record<string, string>
}
/** Something every window shares has changed. */
export interface SharedChange { prefs?: object; recents?: boolean; recovery?: boolean }
export interface UpdateInfo { current: string; latest: string | null; url: string; available: boolean }
/** Which dictionaries check the spelling. */
export interface SpellingState {
  /** The system checks with its own languages, which the app cannot choose. */
  system: boolean
  languages: string[]
  /** The languages follow the system because none were picked. */
  automatic: boolean
  available: string[]
  status: Record<string, 'ready' | 'loading' | 'failed'>
}
export interface SpellingBridge {
  /** For each word, whether it is spelled right. Answers at once, so ask for a few at a time. */
  check(words: string[]): boolean[]
  suggest(word: string): string[]
  /** Keep the checker running during a check, even with underlines switched off. */
  use(on: boolean): Promise<SpellingState>
  state(): Promise<SpellingState>
  retry(): Promise<void>
  learn(word: string): Promise<boolean>
  forget(word: string): Promise<boolean>
  onChange(fn: (state: SpellingState) => void): () => void
}
/** What the right-click menu offers for the word under the pointer. */
/** `groups` is null while the word list is still being read. */
export interface ContextWord { word: string; groups: { title: string; words: string[] }[] | null }
export type ContextPick = 'synonym' | 'fix' | 'thesaurus' | 'ignore' | 'spelling' | 'learned'

export interface GoldenrodBridge {
  platform: 'darwin' | 'win32' | 'linux'
  version: string
  /** Show an open dialog. Null when cancelled. */
  open(kinds: FileKind[]): Promise<OpenedFile | null>
  /** Read a path that came from recents, a drop, or an OS open event. */
  readPath(path: string): Promise<OpenedFile>
  /** Path of a dropped File. */
  pathForFile(file: File): string
  /** Show a save dialog. Null when cancelled. */
  saveDialog(suggestedName: string, kind: FileKind): Promise<string | null>
  /**
   * Atomic write (temp file + rename). `backup` keeps a timestamped copy of what it replaces. Only paths granted by a dialog, recents or an OS open event are writable.
   * With `careful`, a file another program has changed is left alone and the answer is `changed`. `sure` replaces it, but only once its backup exists.
   */
  write(path: string, data: string | Uint8Array, opts?: { backup?: boolean; docId?: string; careful?: boolean; sure?: boolean }): Promise<'saved' | 'changed'>
  recents(): Promise<RecentFile[]>
  clearRecents(): Promise<void>
  /** Crash recovery: the unsaved state of an open document. */
  recoverySave(item: Omit<RecoveryItem, 'at'>): Promise<void>
  /** With `own`, only the copy this window wrote; one that waits from before stays. */
  recoveryClear(id: string, own?: boolean): Promise<void>
  /** Unsaved scripts from last time, except those open in a window now. */
  recoveryList(): Promise<RecoveryItem[]>
  /** Take one over in this window. Null when it is gone. */
  recoveryClaim(id: string): Promise<RecoveryItem | null>
  /** Open one in a window of its own. */
  recoveryWindow(id: string): Promise<boolean>
  templates(): Promise<TemplateItem[]>
  saveTemplate(item: Omit<TemplateItem, 'at'>): Promise<void>
  deleteTemplate(id: string): Promise<void>
  backups(docId: string): Promise<BackupItem[]>
  readBackup(docId: string, file: string): Promise<string>
  backupFolder(): Promise<BackupFolder>
  /** Ask for a folder and check that it can be written to. Null when cancelled. */
  chooseBackupFolder(): Promise<BackupFolder | null>
  resetBackupFolder(): Promise<BackupFolder>
  /** Show the folder in the system's file browser. */
  openBackupFolder(): Promise<void>
  /** Render self-contained print HTML to PDF bytes. */
  toPdf(html: string, opts: PdfOptions): Promise<Uint8Array>
  /** Native print dialog for print HTML. */
  print(html: string, opts: PdfOptions): Promise<void>
  getPrefs<T extends object>(): Promise<Partial<T>>
  setPrefs(prefs: object): Promise<void>
  /** Add to the writing history that every script shares. */
  addActivity(day: DaySession): Promise<void>
  /** Window title, unsaved dot, represented file. `fresh` means opening a script here would replace nothing. */
  setWindow(state: { title: string; dirty: boolean; path: string | null; docId?: string | null; fresh?: boolean }): void
  /** Menu check marks, names and enabled state, keyed by command id. The menu follows the window in front. */
  setMenuState(state: MenuMarks): void
  /** Open another window. False when there can only be one. */
  newWindow(script?: WindowRequest): Promise<boolean>
  /** The script this window was opened for. Answers once. */
  first(): Promise<FirstScript | null>
  /** If a window has this file open, bring it forward and say whether it is this one. */
  showIfOpen(path: string): Promise<'here' | 'elsewhere' | null>
  windows(): Promise<WindowInfo[]>
  /** Bring a window forward. Null means the next one. */
  showWindow(id: number | null): void
  /** Remember the .fdx a script came from: one just read here, or that of the script it is a copy of. */
  linkFile(docId: string, from: { path: string } | { copyOf: string }): Promise<LinkedFile | null>
  linkedFile(docId: string): Promise<LinkedFile | null>
  /** Replace the .fdx a script came from, after asking and keeping a backup. `leftOut` says what the format does not hold. */
  exportBack(docId: string, data: string, leftOut: string): Promise<'written' | 'cancelled' | 'opened'>
  /** Native three-way prompt; index of the pressed button. */
  confirm(opts: { message: string; detail?: string; buttons: string[]; cancelId?: number }): Promise<number>
  openExternal(url: string): Promise<void>
  revealPath(path: string): Promise<void>
  checkForUpdates(): Promise<UpdateInfo>
  spelling: SpellingBridge
  /** The right-click menu is about to open; say what is known about the word. */
  onContext(fn: () => Promise<ContextWord | null>): () => void
  onContextPick(fn: (action: ContextPick, value: string) => void): () => void
  /** Commands from the native menu. Returns an unsubscribe function. */
  onCommand(fn: (id: string) => void): () => void
  onOpenPath(fn: (path: string) => void): () => void
  onShared(fn: (change: SharedChange) => void): () => void
  /** The window wants to close; answer with allowClose. `again` repeats a question answered a moment ago while quitting. */
  onCloseRequest(fn: (again: boolean) => void): () => void
  allowClose(ok: boolean): void
  /** Tell main the renderer is ready to receive open-path events. */
  ready(): void
}
declare global { interface Window { goldenrod: GoldenrodBridge } }
