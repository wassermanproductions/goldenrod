import { BrowserWindow, Menu, app, dialog, ipcMain, nativeTheme, screen, session, shell, type IpcMainEvent, type IpcMainInvokeEvent, type MenuItemConstructorOptions } from 'electron'
import { mkdirSync, promises as fs } from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import type { FileKind, FirstScript, LinkedFile, OpenedFile, PdfOptions, RecoveryItem, SharedChange, WindowInfo } from '@core/bridge'
import { COMMANDS } from '@core/commands'
import { E2E, e2eConfirm, e2eDialogPath } from './env'
import { forgetWord, learnWord, retrySpelling, setSpelling, spellStub, spellingState, useSpelling, watchDictionaries, wordItems } from './language'
import { NO_STATE, buildMenu, isCheckable, isChecked } from './menu'
import { printPages, renderPdf } from './pdf'
import { APP_URL, registerScheme, serveRenderer } from './protocol'
import { Backups, JsonFile, Links, PrefsStore, Recents, Recovery, Templates, atomicWrite, digest, digestOf, isRecord, sameFile, settled, soon, type FileLink, type StoredRecovery } from './storage'
import { checkForUpdates } from './updates'
import { KIND_FILTERS, MIN_SIZE, TITLEBAR_HEIGHT, cascade, extOf, externalUrl, fileError, filesFromArgv, fitBounds, isKind, isOpenable, isScriptPath, safeFileName, scriptId, shellTheme, windowLabels, withExtension, type Rect } from './util'
import { ScriptWindow } from './window'

const mac = process.platform === 'darwin'
const win32 = process.platform === 'win32'
const MAX_FILE = 256 * 1024 * 1024

// ---------------------------------------------------------------- start-up

app.setName('Goldenrod')
const userData = process.env.GOLDENROD_USER_DATA ? resolve(process.env.GOLDENROD_USER_DATA) : join(app.getPath('appData'), 'Goldenrod')
mkdirSync(userData, { recursive: true })
app.setPath('userData', userData)
if (win32) app.setAppUserModelId('com.wassermanproductions.goldenrod')
app.enableSandbox()
registerScheme()
if (E2E) {
  // Test windows are transparent and never take focus, yet must keep rendering.
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
  app.commandLine.appendSwitch('disable-renderer-backgrounding')
}

const devUrl = !app.isPackaged && process.env.ELECTRON_RENDERER_URL ? process.env.ELECTRON_RENDERER_URL : null
const rendererRoot = E2E && !app.isPackaged && process.env.GOLDENROD_E2E_RENDERER
  ? resolve(process.env.GOLDENROD_E2E_RENDERER) : join(import.meta.dirname, '../renderer')
const startUrl = (devUrl ?? APP_URL) + (E2E && process.env.GOLDENROD_E2E_QUERY ? `?${process.env.GOLDENROD_E2E_QUERY}` : '')
const trusted = (url: string) => { try { return new URL(url).host === new URL(startUrl).host && new URL(url).protocol === new URL(startUrl).protocol } catch { return false } }

const prefs = new PrefsStore(userData)
const recents = new Recents(userData)
const backups = new Backups(join(userData, 'backups'))
const links = new Links(userData)
/** Where each script was last opened or saved, to tell a copy from a script that moved. */
const homes = new Links(userData, 'homes')
const recovery = new Recovery(join(userData, 'recovery'))
const templates = new Templates(join(userData, 'templates'))
interface WindowState { bounds?: Partial<Rect>; maximized?: boolean; fullscreen?: boolean }
const windowState = new JsonFile<WindowState>(join(userData, 'window.json'), () => ({}), v => (isRecord(v) ? (v as WindowState) : null))

/** Every open window, in the order they were opened. Preferences, recents, backups and links are shared; the rest is per window. */
const windows: ScriptWindow[] = []
let current: ScriptWindow | null = null
let recentPaths: string[] = []
let themePref: unknown
/** Recovery copies from an earlier run that nobody has opened or discarded yet. */
const leftovers = new Set<string>()

const byRecent = () => [...windows].sort((a, b) => b.at - a.at)
function share(change: SharedChange, except?: ScriptWindow): void {
  for (const w of windows) if (w !== except && !w.gone) w.win.webContents.send('gr:shared', change)
}
let turn = 0
/** The menu, its marks and its commands follow the window in front. */
function inFront(w: ScriptWindow | null): void {
  if (w) w.at = ++turn
  current = w
  refreshMenu()
}
function bring(w: ScriptWindow): void {
  if (w !== current) inFront(w)
  if (E2E || w.gone) return
  if (w.win.isMinimized()) w.win.restore()
  w.win.show()
  w.win.focus()
}

// ---------------------------------------------------------------- which window a script goes to

/** Runs one at a time, so two requests can never pick the same window or open one file twice. */
let line: Promise<unknown> = Promise.resolve()
function inLine<T>(task: () => Promise<T>): Promise<T> {
  const run = line.then(task)
  line = run.catch(e => console.error(e))
  return run
}
/** The window whose script is saved in this file. */
async function ownerOf(path: string): Promise<ScriptWindow | null> {
  for (const w of byRecent()) if (w.path && await sameFile(w.path, path)) return w
  return null
}
/** The window that has this file open, counting one still on its way in and an import nobody has saved yet. */
async function holderOf(path: string, asker?: ScriptWindow): Promise<ScriptWindow | null> {
  const owner = await ownerOf(path)
  if (owner) return owner
  for (const w of byRecent()) if (w !== asker && w.reserved && await sameFile(w.reserved, path)) return w
  if (extOf(path) !== 'fdx') return null
  for (const w of byRecent()) {
    const link = !w.path && w.docId && w.known.has(w.docId) ? await links.get(w.docId) : null
    // Once someone has changed the file, opening it means wanting to see their version.
    if (link && await sameFile(link.path, path) && await digestOf(path).catch(() => null) === link.hash) return w
  }
  return null
}
const pathOnly = (path: string): FirstScript => ({ json: null, path, dirty: false, from: null, recovered: false, waiting: 0 })
/** Open a file in the window in front when that is free, and in a window of its own otherwise. */
function openPath(path: string, { alone = false, waiting = 0 } = {}): Promise<void> {
  return inLine(async () => {
    const open = await holderOf(path)
    if (open) return bring(open)
    const free = alone ? undefined : byRecent().find(w => w.fresh && !w.reserved && !w.dead)
    if (free) {
      free.grants.add(path)
      free.reserved = path
      free.deliver('gr:open-path', path)
      bring(free)
    } else await createWindow({ ...pathOnly(path), waiting }, path)
  })
}

/** Files the system asks for before the app has started. */
let early: string[] | null = []
function openFromSystem(path: string): void {
  if (!isOpenable(path)) return
  if (early) early.push(path); else void openPath(path)
}
// Must be registered before the app is ready: macOS sends these during launch.
app.on('open-file', (e, path) => { e.preventDefault(); openFromSystem(path) })

if (!app.requestSingleInstanceLock()) app.exit(0)
app.on('second-instance', (_e, argv, cwd) => {
  const files = filesFromArgv(argv, cwd)
  for (const f of files) openFromSystem(f)
  if (files.length || early) return
  if (current?.fresh) bring(current); else void inLine(() => createWindow())
})

// ---------------------------------------------------------------- menu, recents, theme

function listWindows(): WindowInfo[] {
  const labels = windowLabels(windows.map(w => ({ title: w.docId ? w.title : 'Home Screen', file: w.path && basename(w.path) })))
  return windows.map((w, i) => ({ id: w.id, label: labels[i]!, current: w === current }))
}
let shape = ''
/** Marks change in place. The menu is only built again when a name or a list in it changes. */
function refreshMenu(): void {
  const state = current?.menu ?? NO_STATE
  const list = listWindows()
  const next = JSON.stringify([recentPaths, list.map(w => [w.id, w.label]), state.labels])
  if (next !== shape || !Menu.getApplicationMenu()) {
    shape = next
    Menu.setApplicationMenu(Menu.buildFromTemplate(buildMenu({
      platform: process.platform, dev: !app.isPackaged, recents: recentPaths, state, windows: list, command,
      showWindow: id => { const w = windows.find(w => w.id === id); if (w) bring(w) },
      openRecent: (path, alone) => void openPath(path, { alone }),
      clearRecents: () => void clearRecents(),
    })))
    return
  }
  const menu = Menu.getApplicationMenu()!
  for (const c of COMMANDS) {
    const item = menu.getMenuItemById(c.id)
    if (!item) continue
    if (isCheckable(c)) item.checked = isChecked(c.id, state)
    const on = !state.disabled.includes(c.id)
    if (item.enabled !== on) item.enabled = on
  }
  for (const w of list) { const item = menu.getMenuItemById(`window:${w.id}`); if (item) item.checked = w.current }
}
function nextWindow(from = current): void {
  const next = windows[(windows.indexOf(from!) + 1) % windows.length]
  if (next) bring(next)
}
function command(id: string): void {
  if (id === 'file.newWindow') return void inLine(() => createWindow())
  if (id === 'window.next') return nextWindow()
  if (current) return current.deliver('gr:command', id)
  // On a Mac the menu outlives the last window.
  if (id !== 'file.close') void inLine(async () => { if (!current) await createWindow(); current!.deliver('gr:command', id) })
}
async function loadRecents(): Promise<void> {
  recentPaths = (await recents.list()).map(r => r.path)
  refreshMenu()
  share({ recents: true })
}
async function noteRecent(path: string): Promise<void> {
  // A list that could not be written, perhaps locked for a moment, is still right for as long as the app runs.
  await recents.add(path).catch(e => console.error('Could not update recent files', e))
  if (!E2E) app.addRecentDocument(path)
  await loadRecents().catch(e => console.error(e))
}
async function clearRecents(): Promise<void> {
  await recents.clear()
  if (!E2E) app.clearRecentDocuments()
  await loadRecents()
}

function applyTheme(): void {
  const t = shellTheme(themePref, nativeTheme.shouldUseDarkColors)
  const source = themePref === 'system' || themePref === 'auto' ? 'system' : t.source
  if (nativeTheme.themeSource !== source) nativeTheme.themeSource = source
  for (const { win, gone } of windows) {
    if (gone) continue
    win.setBackgroundColor(t.background)
    if (win32) win.setTitleBarOverlay({ color: t.bar, symbolColor: t.symbol, height: TITLEBAR_HEIGHT })
  }
}
// ---------------------------------------------------------------- window

/** Call through inLine. `path` is a file the new window may touch. */
async function createWindow(first: FirstScript | null = null, path: string | null = null): Promise<ScriptWindow> {
  const saved = await windowState.get()
  const beside = current && !current.gone ? current.win : null
  const primary = screen.getPrimaryDisplay()
  const areas = [primary, ...screen.getAllDisplays().filter(d => d.id !== primary.id)].map(d => d.workArea)
  const t = shellTheme(themePref, nativeTheme.shouldUseDarkColors)
  const win = new BrowserWindow({
    ...(beside
      ? cascade(beside.getNormalBounds(), screen.getDisplayMatching(beside.getNormalBounds()).workArea, windows.filter(w => !w.gone).map(w => w.win.getNormalBounds()))
      : fitBounds(isRecord(saved.bounds) ? saved.bounds : null, areas)),
    minWidth: MIN_SIZE.width, minHeight: MIN_SIZE.height,
    show: false, title: 'Goldenrod', backgroundColor: t.background,
    ...(mac ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 16, y: Math.round((TITLEBAR_HEIGHT - 14) / 2) } } : {}),
    ...(win32 ? { titleBarStyle: 'hidden' as const, titleBarOverlay: { color: t.bar, symbolColor: t.symbol, height: TITLEBAR_HEIGHT } } : {}),
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, spellcheck: true,
      ...(E2E ? { backgroundThrottling: false } : {}),
    },
  })
  // The Window menu lists scripts itself, the same way on every system.
  if (mac) win.excludedFromShownWindowsMenu = true
  const w = new ScriptWindow(win)
  w.first = first
  w.fresh = !first
  w.reserved = path
  if (path) w.grants.add(path)
  windows.push(w)
  inFront(w)

  let shown = false
  const reveal = () => {
    if (shown || win.isDestroyed()) return
    shown = true
    if (E2E && process.env.GOLDENROD_E2E_VISIBLE !== '1') { win.setOpacity(0); win.setIgnoreMouseEvents(true); win.showInactive(); return }
    // Only the first window takes up the whole screen again. The next ones are opened to sit beside it.
    if (saved.maximized && !beside) win.maximize()
    win.show()
    if (saved.fullscreen && !beside) win.setFullScreen(true)
  }
  win.once('ready-to-show', reveal)
  // Never leave the person without a window if the first paint does not arrive.
  setTimeout(reveal, 8000)

  let timer: NodeJS.Timeout | undefined
  const remember = () => {
    clearTimeout(timer)
    if (win.isDestroyed() || !shown) return
    windowState.set({ bounds: win.getNormalBounds(), maximized: win.isMaximized(), fullscreen: win.isFullScreen() }).catch(e => console.error(e))
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(remember, 600) }
  win.on('resize', later)
  win.on('move', later)
  win.on('focus', () => { if (current !== w) inFront(w) })
  win.on('close', e => {
    // Of several windows, the place to come back to is the last one moved or the last one left.
    if (windows.length === 1) remember()
    if (w.mayClose()) return
    e.preventDefault()
    void w.ask(false).then(ok => {
      if (!ok || win.isDestroyed()) return
      if (w.forced) return win.destroy()
      w.allowed = true
      win.close()
    })
  })
  win.on('closed', () => {
    clearTimeout(timer)
    w.acked()
    windows.splice(windows.indexOf(w), 1)
    const key = w.agreed && !w.dead && w.docId && w.recovery.get(w.docId)
    if (key) void recovery.clear(key).catch(e => console.error(e))
    // The window crashed, hung or was closed by force: its copies wait on the Home screen, and nothing else may write over them.
    else if (!w.agreed || w.dead) {
      for (const k of w.recovery.values()) leftovers.add(k)
      share({ recovery: true })
    }
    if (current === w) inFront(byRecent()[0] ?? null); else refreshMenu()
  })
  win.on('page-title-updated', e => e.preventDefault())

  const wc = win.webContents
  wc.on('did-start-navigation', d => { if (d.isMainFrame && !d.isSameDocument) w.pageLeft() })
  wc.on('render-process-gone', (_e, d) => { if (d.reason !== 'clean-exit') void crashed(w) })
  wc.on('context-menu', (_e, p) => void contextMenu(win, p))
  if (win32) altMenu(win)

  void wc.loadURL(startUrl).catch(e => { if (!win.isDestroyed()) console.error('Could not load the window', e) })
  return w
}

/** Windows hides the menu bar behind the custom title bar, so Alt and F10 open it as a popup. */
function altMenu(w: BrowserWindow): void {
  let alone = false
  w.webContents.on('before-input-event', (_e, i) => {
    if (i.type === 'keyDown') {
      if (i.key === 'F10' && !i.shift && !i.control && !i.alt) Menu.getApplicationMenu()?.popup({ window: w, x: 8, y: TITLEBAR_HEIGHT })
      alone = i.key === 'Alt' && !i.control && !i.shift && !i.meta
    } else if (i.type === 'keyUp' && i.key === 'Alt' && alone) {
      alone = false
      Menu.getApplicationMenu()?.popup({ window: w, x: 8, y: TITLEBAR_HEIGHT })
    }
  })
  w.webContents.on('before-mouse-event', () => { alone = false })
}

async function contextMenu(w: BrowserWindow, p: Electron.ContextMenuParams): Promise<void> {
  const wc = w.webContents
  const items: MenuItemConstructorOptions[] = []
  const sep = () => { if (items.length) items.push({ type: 'separator' }) }
  for (const group of await wordItems(wc, p)) { sep(); items.push(...group) }
  if (w.isDestroyed()) return
  const text = p.selectionText.trim()
  if (mac && text) {
    sep()
    items.push({ label: `Look Up “${text.length > 24 ? `${text.slice(0, 24)}…` : text}”`, click: () => wc.showDefinitionForSelection() })
  }
  if (p.isEditable) {
    sep()
    items.push({ role: 'cut', enabled: p.editFlags.canCut }, { role: 'copy', enabled: p.editFlags.canCopy }, { role: 'paste', enabled: p.editFlags.canPaste },
      { role: 'pasteAndMatchStyle', label: 'Paste and Match Style', enabled: p.editFlags.canPaste }, { type: 'separator' }, { role: 'selectAll', enabled: p.editFlags.canSelectAll })
  } else if (text) { sep(); items.push({ role: 'copy' }) }
  if (items.length) Menu.buildFromTemplate(items).popup({ window: w })
}

// ---------------------------------------------------------------- closing

async function crashed(w: ScriptWindow): Promise<void> {
  const quitting = reviewing
  w.crashed()
  if (quitting) return
  const last = windows.length === 1
  const choice = E2E ? e2eConfirm(2, 0) : (await dialog.showMessageBox(w.win, {
    type: 'error', message: `The window with “${w.title}” stopped working.`,
    detail: 'Reopen it to continue: recent work is kept in crash recovery.' + (last ? '' : ' Your other scripts are not affected.'),
    buttons: ['Reopen', last ? 'Quit' : 'Close Window'], defaultId: 0, cancelId: 0, noLink: true,
  })).response
  if (w.gone) return
  if (choice === 1) { if (last) app.quit(); else w.win.destroy(); return }
  const key = w.docId && w.recovery.get(w.docId), copy = key ? await recovery.find(key) : null
  w.first = copy ? { json: copy.json, path: w.path, dirty: true, from: null, recovered: true, waiting: 0 } : w.path ? pathOnly(w.path) : null
  if (w.path) { w.reserved = w.path; w.path = null }
  w.revived()
  w.win.webContents.reload()
}

let reviewing = false
let mayQuit = false
/**
 * Ask about each unsaved script in turn. Nothing closes until every one is settled, so Cancel leaves everything as it was.
 * With several windows a second, silent round catches anything written while a later question was open.
 */
async function review(): Promise<void> {
  if (reviewing) return
  reviewing = true
  let ok = true
  try {
    for (const again of windows.length > 1 ? [false, true] : [false]) {
      const asked = new Set<ScriptWindow>()
      const next = () => { const left = byRecent().filter(w => !asked.has(w)); return left.find(w => w.dirty) ?? left[0] }
      for (let w = next(); ok && w; w = next()) {
        asked.add(w)
        if (w.dirty && !again) bring(w)
        ok = await w.ask(true, again)
        if (ok && w.forced && !w.gone) w.win.destroy()
      }
    }
  } finally { reviewing = false }
  if (!ok) {
    for (const w of windows) if (w.dead) void crashed(w)
    return
  }
  mayQuit = true
  for (const w of windows) w.allowed = true
  // Not in this turn: Electron ignores quit() until the cancelled one has unwound.
  setImmediate(() => app.quit())
}

// ---------------------------------------------------------------- requests from the renderer

const bad = (what: string): never => { throw new Error(`Invalid ${what}.`) }
const text = (v: unknown, what: string, max = 4096): string => (typeof v === 'string' && v.length <= max ? v : bad(what))
const nonEmpty = (v: unknown, what: string, max = 512): string => text(v, what, max) || bad(what)
const absolute = (v: unknown): string => { const p = nonEmpty(v, 'path', 32_767); return isAbsolute(p) && !p.includes('\0') ? p : bad('path') }
const record = (v: unknown, what: string): Record<string, unknown> => (isRecord(v) ? v : bad(what))
function pdfOptions(v: unknown): PdfOptions {
  const o = record(v, 'page options')
  const inches = (n: unknown) => (typeof n === 'number' && n >= 1 && n <= 50 ? n : bad('page size (inches expected)'))
  return { width: inches(o.width), height: inches(o.height), outline: o.outline === true }
}
/** A path the person chose earlier in this window, through a dialog, a drop or the system. Recent files may be opened, too. */
async function granted(w: ScriptWindow, v: unknown, action: 'open' | 'save'): Promise<string> {
  const path = absolute(v)
  if (w.grants.has(path)) return path
  if (action === 'open' && await recents.has(path) && !await ownerOf(path)) { w.grants.add(path); return path }
  throw new Error(`Goldenrod does not have permission to ${action} “${basename(path)}”. Choose it with ${action === 'open' ? 'Open' : 'Save As'}.`)
}
/** A script open in another window is never written over from this one. */
async function notElsewhere(w: ScriptWindow, path: string): Promise<void> {
  const owner = await ownerOf(path)
  if (owner && owner !== w) throw new Error(`“${basename(path)}” is open in another window. Close it there first, or choose another name.`)
}

/** The start of a file, or nothing when it cannot be read. */
async function head(path: string): Promise<string> {
  const f = await fs.open(path).catch(() => null)
  if (!f) return ''
  try { const { buffer, bytesRead } = await f.read(Buffer.alloc(2048), 0, 2048, 0); return buffer.toString('utf8', 0, bytesRead) } catch { return '' } finally { await f.close() }
}
async function readFile(w: ScriptWindow, path: string): Promise<OpenedFile> {
  try {
    const st = await fs.stat(path)
    if (st.isDirectory()) throw Object.assign(new Error('Is a directory'), { code: 'EISDIR' })
    if (st.size > MAX_FILE) throw new Error('The file is larger than 256 MB.')
    // Looking at the open script's own file, to compare it, must not hide that someone changed it.
    const own = path === w.path
    if (!own) await w.versions.note(path)
    const bytes = new Uint8Array(await fs.readFile(path))
    if (!own) w.versions.holds(path, digest(bytes))
    const ext = extOf(path)
    if (ext === 'fdx') w.read.set(path, digest(bytes))
    const id = ext === 'goldenrod' ? scriptId(new TextDecoder().decode(bytes.subarray(0, 2048))) : null
    if (id) w.known.add(id)
    if (isScriptPath(path)) await noteRecent(path)
    // The same script found in a second place, with the first still there, is a copy. If the first is gone, it moved.
    const home = id ? (await homes.get(id))?.path : null
    // A drive that is asleep must not hold up opening; then nothing is concluded.
    const other = home && home !== path ? await soon(sameFile(home, path).then(async same => (same ? '' : head(home))), 1500).catch(() => null) : ''
    const twin = !!other && scriptId(other) === id
    if (id && !twin && other !== null && home !== path) await homes.set(id, { path, hash: '', confirmed: false }).catch(e => console.error(e))
    return { path, name: basename(path), ext, bytes, ...(twin ? { twin } : {}) }
  } catch (e) { throw fileError(e, 'open', path) }
}

/** Copies of .fdx files are kept apart, so frequent script backups never push them out. */
const backupId = (docId: string, file: string) => (extOf(file) === 'fdx' ? `fdx-${docId}` : docId)

/** True when a window has the script in this recovery copy open now. */
const recoveryInUse = (key: string, except?: ScriptWindow) => windows.some(w => w !== except && w.docId && w.recovery.get(w.docId) === key)
/** Two copies of one script share an id, so the second gets a recovery copy of its own. */
function recoveryKey(w: ScriptWindow, docId: string): string {
  const had = w.recovery.get(docId)
  if (had) return had
  let key = docId
  for (let n = 2; leftovers.has(key) || recoveryInUse(key, w); n++) key = `${docId}.${n}`
  w.recovery.set(docId, key)
  return key
}
/** The file a recovery copy belongs to, unless another window has it open by now. */
const recoveryPath = async (item: StoredRecovery) => (item.path && !await ownerOf(item.path) ? item.path : null)
/** Hand a recovery copy to a window. */
function giveRecovery(w: ScriptWindow, item: StoredRecovery, path: string | null): void {
  leftovers.delete(item.key)
  w.recovery.set(item.id, item.key)
  w.known.add(item.id)
  // Until the page answers, this keeps the copy from being offered a second time.
  w.docId = item.id
  if (path) w.grants.add(path)
  // Saving asks first when the file is no longer the one this work began from.
  const file = path ?? (item.path === w.path ? w.path : null)
  if (file) w.versions.expect(file, item.disk)
  share({ recovery: true }, w)
}
async function takeRecovery(id: unknown): Promise<StoredRecovery | null> {
  const key = nonEmpty(id, 'recovery copy')
  return recoveryInUse(key) ? null : recovery.find(key)
}

const linked = (link: FileLink | null): LinkedFile | null => link && { path: link.path, name: basename(link.path) }
/** Ask with a native prompt over this window. */
async function choose(w: ScriptWindow, message: string, detail: string, buttons: string[]): Promise<number> {
  const cancelId = buttons.length - 1
  if (E2E) return e2eConfirm(buttons.length, cancelId)
  return (await dialog.showMessageBox(w.win, { type: 'warning', message, detail, buttons, defaultId: 0, cancelId, noLink: true })).response
}

let lastFolder: string | null = null

const handlers: Record<string, (w: ScriptWindow, ...a: unknown[]) => unknown> = {
  async open(w, kinds) {
    const list = Array.isArray(kinds) && kinds.length && kinds.length <= 20 && kinds.every(isKind) ? (kinds as FileKind[]) : bad('file kinds')
    let path = E2E ? e2eDialogPath() : null
    if (!E2E) {
      const each = list.map(k => KIND_FILTERS[k])
      const r = await dialog.showOpenDialog(w.win, {
        properties: ['openFile'], ...(lastFolder ? { defaultPath: lastFolder } : {}),
        filters: each.length > 1 ? [{ name: 'All Supported Files', extensions: each.flatMap(f => f.extensions) }, ...each] : each,
      })
      path = r.canceled ? null : (r.filePaths[0] ?? null)
    }
    if (!path) return null
    w.grants.add(path)
    lastFolder = dirname(path)
    return readFile(w, path)
  },
  async readPath(w, path) { return readFile(w, await granted(w, path, 'open')) },
  async saveDialog(w, name, kind) {
    const k = isKind(kind) ? kind : bad('file kind')
    const suggested = withExtension(safeFileName(text(name, 'file name')), k)
    if (E2E) {
      const p = e2eDialogPath()
      if (p) { await notElsewhere(w, p); w.grants.add(p) }
      return p
    }
    const folder = w.path ? dirname(w.path) : (lastFolder ?? app.getPath('documents'))
    const r = await dialog.showSaveDialog(w.win, {
      defaultPath: join(folder, suggested), filters: [KIND_FILTERS[k]], properties: ['createDirectory', 'showOverwriteConfirmation'],
    })
    if (r.canceled || !r.filePath) return null
    const path = withExtension(r.filePath, k)
    await notElsewhere(w, path)
    // The system asked about the name that was typed, not the one with the extension added.
    if (path !== r.filePath && await fs.access(path).then(() => true, () => false)) {
      const { response } = await dialog.showMessageBox(w.win, {
        type: 'warning', message: `“${basename(path)}” already exists. Do you want to replace it?`,
        buttons: ['Replace', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
      })
      if (response !== 0) return null
    }
    w.grants.add(path)
    lastFolder = dirname(path)
    return path
  },
  async write(w, p, data, options) {
    const path = await granted(w, p, 'save')
    await notElsewhere(w, path)
    const body = typeof data === 'string' || data instanceof Uint8Array ? data : bad('file contents')
    const o = options === undefined || options === null ? {} : record(options, 'options')
    const docId = o.docId === undefined ? null : nonEmpty(o.docId, 'document id')
    const changed = await w.versions.changed(path)
    if (changed && o.careful === true) return 'changed'
    // Changes another program made to this file are always kept as a backup before they are replaced.
    const keep = o.backup === true || changed
      ? (target: string) => backups.keep(docId ? backupId(docId, target) : `path-${digest(path).slice(0, 24)}`, target)
        .catch(e => {
          console.error('Could not keep a backup', e)
          // A failed backup must not stop an ordinary save, but someone else's version is never lost to one.
          if (o.sure === true) throw new Error('The other version could not be kept as a backup, so nothing was replaced. Save yours under a new name instead.')
        })
      : undefined
    try { await atomicWrite(path, body, keep) } catch (e) { throw fileError(e, 'save', path) }
    await w.versions.note(path, digest(body))
    // An ordinary export over the linked .fdx is ours too, not a change someone else made.
    const link = docId && w.known.has(docId) ? await links.get(docId) : null
    if (link && link.path === path) await links.set(docId!, { ...link, hash: digest(body) })
    // Exports are not documents to come back to; saved scripts are.
    if (extOf(path) === 'goldenrod' || (docId && isScriptPath(path))) await noteRecent(path)
    if (extOf(path) === 'goldenrod' && docId) { w.known.add(docId); await homes.set(docId, { path, hash: '', confirmed: false }).catch(e => console.error(e)) }
    return 'saved'
  },
  recents: () => recents.described(),
  clearRecents: () => clearRecents(),
  async recoverySave(w, item) {
    const o = record(item, 'recovery item')
    const path = typeof o.path === 'string' && o.path ? o.path : null
    const id = nonEmpty(o.id, 'document id')
    // The path is trusted again when it is restored, so only remember one that is trusted now.
    await recovery.save({ id, title: text(o.title, 'title'), path: path && w.grants.has(path) ? path : null, json: text(o.json, 'document', MAX_FILE), disk: path ? w.versions.hashOf(path) : undefined }, new Date(), recoveryKey(w, id))
  },
  async recoveryClear(w, v, own) {
    const id = nonEmpty(v, 'document id'), key = w.recovery.get(id) ?? id
    // Saving a script must not throw away an older unsaved copy of it that still waits on the Home screen.
    if (!w.recovery.has(id) && (own === true || recoveryInUse(id) || (w.docId === id && leftovers.has(id)))) return
    w.recovery.delete(id)
    leftovers.delete(key)
    await recovery.clear(key)
    if (w.docId !== id) share({ recovery: true }, w)
  },
  async recoveryList() {
    return (await recovery.list()).filter(i => !recoveryInUse(i.key)).map(({ key, id: _id, ...i }): RecoveryItem => ({ id: key, ...i }))
  },
  templates: () => templates.list(),
  saveTemplate(_w, item) {
    const o = record(item, 'template')
    return templates.save({ id: nonEmpty(o.id, 'template id'), name: nonEmpty(o.name, 'template name', 200), json: text(o.json, 'template', MAX_FILE) })
  },
  deleteTemplate: (_w, id) => templates.remove(nonEmpty(id, 'template id')),
  recoveryClaim: (w, id) => inLine(async () => {
    const item = await takeRecovery(id)
    if (!item) return null
    const path = await recoveryPath(item)
    giveRecovery(w, item, path)
    return { id: item.key, title: item.title, path, at: item.at, json: item.json } satisfies RecoveryItem
  }),
  recoveryWindow: (_w, id) => inLine(async () => {
    const item = await takeRecovery(id)
    if (!item) return false
    const path = await recoveryPath(item)
    giveRecovery(await createWindow({ json: item.json, path, dirty: true, from: null, recovered: true, waiting: 0 }, path), item, path)
    return true
  }),
  async backups(_w, id) {
    const docId = nonEmpty(id, 'document id')
    return (await Promise.all([docId, `fdx-${docId}`].map(d => backups.list(d)))).flat().sort((a, b) => (a.at < b.at ? 1 : -1))
  },
  readBackup: (_w, id, file) => { const name = nonEmpty(file, 'backup'); return backups.read(backupId(nonEmpty(id, 'document id'), name), name) },
  backupFolder: () => backups.place(),
  async chooseBackupFolder(w) {
    let path = E2E ? e2eDialogPath() : null
    if (!E2E) {
      const r = await dialog.showOpenDialog(w.win, { title: 'Choose a folder for backups', buttonLabel: 'Choose', properties: ['openDirectory', 'createDirectory'] })
      path = r.canceled ? null : (r.filePaths[0] ?? null)
    }
    if (!path) return null
    await backups.choose(path)
    return backups.place()
  },
  async resetBackupFolder() { await backups.choose(null); return backups.place() },
  async openBackupFolder() {
    const path = await backups.shown(), problem = E2E ? '' : await shell.openPath(path)
    if (problem) throw new Error('The backup folder could not be opened.')
  },
  toPdf: (_w, html, o) => renderPdf(text(html, 'pages', MAX_FILE), pdfOptions(o)),
  async print(_w, html, o) {
    const pages = text(html, 'pages', MAX_FILE), options = pdfOptions(o)
    if (!E2E) await printPages(pages, options)
  },
  getPrefs: () => prefs.get(),
  async setPrefs(w, p) {
    const patch = record(p, 'settings')
    if (JSON.stringify(patch).length > 8_000_000) bad('settings')
    const next = await prefs.merge(patch)
    themePref = next.theme
    applyTheme()
    setSpelling(next.spellcheck !== false, next.spellLanguages)
    share({ prefs: patch }, w)
  },
  async addActivity(_w, v) {
    const o = record(v, 'writing day'), n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : bad('writing day'))
    share({ prefs: { activity: await prefs.addActivity({ date: nonEmpty(o.date, 'date', 10), words: n(o.words), pages: n(o.pages), minutes: n(o.minutes) }) } })
  },
  newWindow: (w, v) => inLine(async () => {
    if (v === undefined || v === null) { await createWindow(); return true }
    const o = record(v, 'script'), json = nonEmpty(o.json, 'document', MAX_FILE), docId = nonEmpty(o.docId, 'document id')
    const path = o.path === null ? null : absolute(o.path), source = o.source === null ? null : absolute(o.source)
    if ([path, source].some(p => p && !w.grants.has(p))) bad('path')
    const open = path && await holderOf(path)
    if (open) { bring(open); return true }
    const hash = source && w.read.get(source)
    if (hash) await links.set(docId, { path: source, hash, confirmed: false })
    const next = await createWindow({ json, path, dirty: o.dirty === true, from: o.from === null ? null : text(o.from, 'name'), recovered: false, waiting: 0 }, path)
    // The script moves, and what this window could do with it moves along.
    if (path) { next.versions.copy(path, w.versions); w.grants.remove(path) }
    if (w.known.has(docId)) { next.known.add(docId); if (w.docId !== docId) w.known.delete(docId) }
    if (hash) next.known.add(docId)
    return true
  }),
  first(w) { const f = w.first; w.first = null; return f },
  showIfOpen: (w, p) => inLine(async () => {
    const path = absolute(p)
    if (!w.grants.has(path) && !await recents.has(path)) bad('path')
    const open = await holderOf(path, w)
    if (!open) return null
    if (open !== w) bring(open)
    return open === w ? 'here' : 'elsewhere'
  }),
  windows: () => listWindows(),
  async linkFile(w, id, from) {
    const docId = nonEmpty(id, 'document id'), o = record(from, 'link')
    let link: Omit<FileLink, 'at'> | null = null
    if (typeof o.path === 'string') {
      const hash = w.grants.has(o.path) && w.read.get(o.path)
      link = hash ? { path: o.path, hash, confirmed: false } : null
    } else if (typeof o.copyOf === 'string' && w.known.has(o.copyOf)) link = await links.get(o.copyOf)
    if (!link) return null
    w.known.add(docId)
    await links.set(docId, link)
    return linked(await links.get(docId))
  },
  linkedFile: async (w, id) => (w.known.has(nonEmpty(id, 'document id')) ? linked(await links.get(id as string)) : null),
  /** Everything about replacing the partner's file happens here, so no page can skip the question or the backup. */
  async exportBack(w, id, data, leftOut) {
    const docId = nonEmpty(id, 'document id'), body = nonEmpty(data, 'file contents', MAX_FILE), left = text(leftOut, 'detail', 4000)
    const link = w.known.has(docId) ? await links.get(docId) : null
    if (!link) throw new Error('This script did not come from an .fdx file. Use Export instead.')
    const { path } = link, name = basename(path)
    const now = await digestOf(path).catch(e => { throw fileError(e, 'open', path) })
    if (now === null) {
      if (await choose(w, `“${name}” is no longer in its folder.`, `It was in ${dirname(path)}. You can write a new one there.\n\n${left}`, ['Write New File', 'Cancel']) !== 0) return 'cancelled'
    } else if (now !== link.hash) {
      const n = await choose(w, `“${name}” has changed since you last read or exported it.`,
        `Someone may have worked on it. Replacing it does not bring their changes into your script. Their version is kept in Snapshots & Backups.\n\n${left}`, ['Replace Their Version', 'Open Their Version', 'Cancel'])
      if (n === 1) { void openPath(path, { alone: true }); return 'opened' }
      if (n !== 0) return 'cancelled'
    } else if (!link.confirmed) {
      if (await choose(w, `Replace “${name}” with this version of the script?`, `The version there now is kept in Snapshots & Backups.\n\n${left}`, ['Replace', 'Cancel']) !== 0) return 'cancelled'
    }
    try {
      await atomicWrite(path, body, async target => {
        // The question may have been open for a while.
        if (await digestOf(target) !== now) throw new Error('It changed just now, so it was left alone. Try again.')
        await backups.keep(backupId(docId, path), target).catch(e => {
          console.error(e)
          throw new Error('The version there now could not be backed up, so it was left alone.')
        })
      })
    } catch (e) { throw fileError(e, 'save', path) }
    await links.set(docId, { path, hash: digest(body), confirmed: true })
    await w.versions.note(path)
    return 'written'
  },
  async confirm(w, v) {
    const o = record(v, 'prompt')
    const buttons = Array.isArray(o.buttons) && o.buttons.length > 0 && o.buttons.length <= 6 ? o.buttons.map(b => nonEmpty(b, 'button', 100)) : bad('buttons')
    const last = buttons.length - 1
    const cancelId = Number.isInteger(o.cancelId) && (o.cancelId as number) >= 0 && (o.cancelId as number) <= last ? (o.cancelId as number) : last
    if (E2E) return e2eConfirm(buttons.length, cancelId)
    const r = await dialog.showMessageBox(w.win, {
      type: mac ? 'none' : 'question', message: nonEmpty(o.message, 'message', 2000), ...(o.detail ? { detail: text(o.detail, 'detail', 8000) } : {}),
      buttons: win32 ? buttons.map(b => b.replace(/&/g, '&&')) : buttons, defaultId: 0, cancelId, noLink: true,
    })
    return r.response
  },
  async openExternal(_w, url) {
    const link = externalUrl(url) ?? bad('link')
    if (!E2E) await shell.openExternal(link)
  },
  async revealPath(w, p) {
    const link = w.docId && w.known.has(w.docId) ? await links.get(w.docId) : null
    const path = link && link.path === p ? link.path : await granted(w, p, 'open')
    if (!E2E) shell.showItemInFolder(path)
  },
  checkForUpdates: () => checkForUpdates(),
  spellingState: () => spellingState(),
  spellingRetry: () => retrySpelling(),
  learnWord: (_w, word) => learnWord(nonEmpty(word, 'word', 100)),
  forgetWord: (_w, word) => forgetWord(nonEmpty(word, 'word', 100)),
}

const signals: Record<string, (w: ScriptWindow, ...a: unknown[]) => void> = {
  dropped(w, path) { if (typeof path === 'string') w.grants.add(path) },
  setWindow(w, v) {
    if (!isRecord(v)) return
    w.path = typeof v.path === 'string' && w.grants.has(v.path) ? v.path : null
    w.title = typeof v.title === 'string' && v.title ? v.title.slice(0, 300) : 'Goldenrod'
    w.dirty = v.dirty === true
    w.docId = typeof v.docId === 'string' && v.docId ? v.docId : null
    w.fresh = v.fresh === true
    w.reserved = null
    w.win.setTitle(!mac && w.dirty ? `• ${w.title}` : w.title)
    if (mac) { w.win.setDocumentEdited(w.dirty); w.win.setRepresentedFilename(w.path ?? '') }
    refreshMenu()
  },
  setMenuState(w, v) {
    if (!isRecord(v)) return
    const checked = isRecord(v.checked) ? Object.fromEntries(Object.entries(v.checked).map(([k, on]) => [k, on === true])) : {}
    const labels = isRecord(v.labels) ? Object.fromEntries(Object.entries(v.labels).filter((e): e is [string, string] => typeof e[1] === 'string').map(([k, l]) => [k, l.slice(0, 200)])) : {}
    w.menu = { checked, element: typeof v.element === 'string' ? v.element : null, labels, disabled: Array.isArray(v.disabled) ? v.disabled.filter(d => typeof d === 'string') : NO_STATE.disabled }
    if (w === current) refreshMenu()
  },
  showWindow(w, id) { const to = windows.find(x => x.id === id); if (to) bring(to); else if (id === null) nextWindow(w) },
  allowClose(w, ok) { w.answer(ok === true) },
  closeAck(w, handled) { w.ack(handled === true) },
  ready(w) { w.pageReady() },
}

/** Only our own page, in the top frame of one of our own windows, may talk to the shell. */
function sender(e: IpcMainEvent | IpcMainInvokeEvent): ScriptWindow | null {
  const f = e.senderFrame
  const w = windows.find(w => !w.gone && w.win.webContents === e.sender)
  return w && f && f === e.sender.mainFrame && trusted(f.url) ? w : null
}
for (const [name, fn] of Object.entries(handlers)) {
  ipcMain.handle(`gr:${name}`, async (e, ...args: unknown[]) => {
    try {
      const w = sender(e)
      if (!w) throw new Error('Request refused.')
      return { ok: true, value: await fn(w, ...args) }
    } catch (err) { return { ok: false, error: err instanceof Error ? err.message : String(err) } }
  })
}
for (const [name, fn] of Object.entries(signals)) ipcMain.on(`gr:${name}`, (e, ...args: unknown[]) => { const w = sender(e); if (w) fn(w, ...args) })
ipcMain.handle('gr:spellingUse', (e, on: unknown) => (sender(e) ? { ok: true, value: useSpelling(e.sender, on === true) } : { ok: false, error: 'Request refused.' }))
ipcMain.on('gr:info', e => { e.returnValue = { version: app.getVersion(), platform: mac ? 'darwin' : win32 ? 'win32' : 'linux', words: spellStub } })

// ---------------------------------------------------------------- hardening and lifecycle

app.on('web-contents-created', (_e, wc) => {
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('will-attach-webview', e => e.preventDefault())
  wc.on('will-frame-navigate', e => {
    // Previews may use inline or blob frames; the page itself never goes anywhere else.
    const inner = !e.isMainFrame && (e.url === 'about:srcdoc' || e.url === 'about:blank' || e.url.startsWith('blob:'))
    if (!inner && !(devUrl && trusted(e.url))) e.preventDefault()
  })
})

app.on('before-quit', e => {
  if (mayQuit || !windows.length) return
  e.preventDefault()
  void review()
})
let flushed = false
app.on('will-quit', e => {
  if (flushed) return
  e.preventDefault()
  // Let settings and window position reach the disk.
  void Promise.race([settled(), new Promise(r => setTimeout(r, 3000))]).finally(() => {
    flushed = true
    // Not in this turn: Electron ignores quit() until the cancelled one has unwound.
    setImmediate(() => app.quit())
  })
})
app.on('window-all-closed', () => { if (!mac) app.quit() })
app.on('activate', () => { if (early) return; if (current) bring(current); else void inLine(async () => { if (!current) await createWindow() }) })
nativeTheme.on('updated', () => { if (themePref === 'system' || themePref === 'auto') applyTheme() })

void app.whenReady().then(async () => {
  if (E2E && mac && process.env.GOLDENROD_E2E_VISIBLE !== '1') app.setActivationPolicy('accessory')
  const s = session.defaultSession
  // Copying text is the only permission the app uses.
  s.setPermissionRequestHandler((wc, p, cb) => cb(windows.some(w => w.win.webContents === wc) && p === 'clipboard-sanitized-write'))
  s.setPermissionCheckHandler((_wc, p) => p === 'clipboard-sanitized-write')
  s.setDevicePermissionHandler(() => false)
  if (!devUrl) serveRenderer(rendererRoot)
  const p = await prefs.get()
  themePref = p.theme
  applyTheme()
  watchDictionaries()
  setSpelling(p.spellcheck !== false, p.spellLanguages)
  for (const i of await recovery.list()) leftovers.add(i.key)
  await loadRecents()
  const files = [...early ?? [], ...filesFromArgv(process.argv, process.cwd()).filter(isOpenable)]
  early = null
  if (!files.length) return void inLine(() => createWindow())
  files.forEach((f, i) => void openPath(f, { waiting: i ? 0 : leftovers.size }))
})
