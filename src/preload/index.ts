import { contextBridge, ipcRenderer, webFrame, webUtils } from 'electron'
import type { ContextPick, ContextWord, GoldenrodBridge, SharedChange, SpellingState } from '../core/bridge'

type Reply = { ok: true; value: unknown } | { ok: false; error: string }
/** Failures come back as data so the renderer sees a clean message without Electron's prefix. */
async function call<T>(name: string, ...args: unknown[]): Promise<T> {
  const r = (await ipcRenderer.invoke(`gr:${name}`, ...args)) as Reply
  if (!r.ok) throw new Error(r.error)
  return r.value as T
}
const tell = (name: string, ...args: unknown[]) => ipcRenderer.send(`gr:${name}`, ...args)

function listeners<A extends unknown[]>() {
  const set = new Set<(...a: A) => void>()
  return {
    set,
    on(fn: (...a: A) => void) { set.add(fn); return () => { set.delete(fn) } },
    emit(...a: A) { for (const fn of [...set]) { try { fn(...a) } catch (e) { console.error(e) } } },
  }
}
const command = listeners<[string]>()
const openPath = listeners<[string]>()
const closing = listeners<[boolean]>()
const shared = listeners<[SharedChange]>()
ipcRenderer.on('gr:command', (_e, id: string) => command.emit(id))
ipcRenderer.on('gr:open-path', (_e, path: string) => openPath.emit(path))
ipcRenderer.on('gr:shared', (_e, change: SharedChange) => shared.emit(change))
ipcRenderer.on('gr:close-request', (_e, again: boolean) => {
  // Tells main the page is alive, and whether anything will answer.
  tell('closeAck', closing.set.size > 0)
  closing.emit(again === true)
})

const spelling = listeners<[SpellingState]>()
ipcRenderer.on('gr:spelling', (_e, s: SpellingState) => spelling.emit(s))
const picked = listeners<[ContextPick, string]>()
ipcRenderer.on('gr:context-pick', (_e, action: ContextPick, value: string) => picked.emit(action, value))
let describe: (() => Promise<ContextWord | null>) | null = null
ipcRenderer.on('gr:context', async (_e, id: number) => { tell('contextWord', id, await describe?.().catch(() => null) ?? null) })

const info = ipcRenderer.sendSync('gr:info') as { version: string; platform: GoldenrodBridge['platform']; words: { wrong: Record<string, string[]>; offline?: boolean } | null }
/** A made-up dictionary in tests, the system's or Chromium's otherwise. */
const misspelled = (w: string) => (info.words ? !info.words.offline && (w === 'zqxvkjw' || Object.hasOwn(info.words.wrong, w)) : webFrame.isWordMisspelled(w))

const bridge: GoldenrodBridge = {
  platform: info.platform,
  version: info.version,
  open: kinds => call('open', kinds),
  readPath: path => call('readPath', path),
  pathForFile: file => {
    const path = webUtils.getPathForFile(file)
    // Only a real dropped file has a path, so this is the person's own choice.
    if (path) tell('dropped', path)
    return path
  },
  saveDialog: (name, kind) => call('saveDialog', name, kind),
  write: (path, data, opts) => call('write', path, data, opts),
  recents: () => call('recents'),
  clearRecents: () => call('clearRecents'),
  recoverySave: item => call('recoverySave', item),
  recoveryClear: (id, own) => call('recoveryClear', id, own),
  recoveryList: () => call('recoveryList'),
  recoveryClaim: id => call('recoveryClaim', id),
  recoveryWindow: id => call('recoveryWindow', id),
  templates: () => call('templates'),
  saveTemplate: item => call('saveTemplate', item),
  deleteTemplate: id => call('deleteTemplate', id),
  backups: docId => call('backups', docId),
  readBackup: (docId, file) => call('readBackup', docId, file),
  backupFolder: () => call('backupFolder'),
  chooseBackupFolder: () => call('chooseBackupFolder'),
  resetBackupFolder: () => call('resetBackupFolder'),
  openBackupFolder: () => call('openBackupFolder'),
  toPdf: (html, opts) => call('toPdf', html, opts),
  print: (html, opts) => call('print', html, opts),
  getPrefs: () => call('getPrefs'),
  setPrefs: prefs => call('setPrefs', prefs),
  addActivity: day => call('addActivity', day),
  newWindow: script => call('newWindow', script),
  first: () => call('first'),
  showIfOpen: path => call('showIfOpen', path),
  windows: () => call('windows'),
  showWindow: id => tell('showWindow', id),
  linkFile: (docId, from) => call('linkFile', docId, from),
  linkedFile: docId => call('linkedFile', docId),
  exportBack: (docId, data, leftOut) => call('exportBack', docId, data, leftOut),
  setWindow: state => tell('setWindow', state),
  setMenuState: state => tell('setMenuState', state),
  confirm: opts => call('confirm', opts),
  openExternal: url => call('openExternal', url),
  revealPath: path => call('revealPath', path),
  checkForUpdates: () => call('checkForUpdates'),
  spelling: {
    check: words => words.map(w => !misspelled(w)),
    suggest: word => (info.words ? info.words.wrong[word] ?? [] : webFrame.getWordSuggestions(word)),
    use: on => call('spellingUse', on),
    state: () => call('spellingState'),
    retry: () => call('spellingRetry'),
    learn: word => call('learnWord', word),
    forget: word => call('forgetWord', word),
    onChange: fn => spelling.on(fn),
  },
  onContext: fn => { describe = fn; return () => { if (describe === fn) describe = null } },
  onContextPick: fn => picked.on(fn),
  onCommand: fn => command.on(fn),
  onOpenPath: fn => openPath.on(fn),
  onShared: fn => shared.on(fn),
  onCloseRequest: fn => closing.on(fn),
  allowClose: ok => tell('allowClose', ok),
  ready: () => tell('ready'),
}
contextBridge.exposeInMainWorld('goldenrod', bridge)
