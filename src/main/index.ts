import { BrowserWindow, Menu, app, dialog, ipcMain, nativeTheme, screen, session, shell, type IpcMainEvent, type IpcMainInvokeEvent, type MenuItemConstructorOptions } from 'electron'
import { createHash } from 'node:crypto'
import { mkdirSync, promises as fs } from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import type { FileKind, OpenedFile, PdfOptions } from '@core/bridge'
import { COMMANDS } from '@core/commands'
import { E2E, e2eConfirm, e2eDialogPath } from './env'
import { Grants } from './grants'
import { buildMenu, isCheckable, isChecked, type MenuState } from './menu'
import { printPages, renderPdf } from './pdf'
import { APP_URL, registerScheme, serveRenderer } from './protocol'
import { Backups, DiskVersions, JsonFile, PrefsStore, Recents, Recovery, atomicWrite, isRecord, settled } from './storage'
import { checkForUpdates } from './updates'
import { KIND_FILTERS, MIN_SIZE, TITLEBAR_HEIGHT, extOf, externalUrl, fileError, filesFromArgv, fitBounds, isKind, isOpenable, isScriptPath, safeFileName, shellTheme, spellLanguages, withExtension, type Rect } from './util'

const mac = process.platform === 'darwin'
const windows = process.platform === 'win32'
const MAX_FILE = 256 * 1024 * 1024

// ---------------------------------------------------------------- start-up

app.setName('Goldenrod')
const userData = process.env.GOLDENROD_USER_DATA ? resolve(process.env.GOLDENROD_USER_DATA) : join(app.getPath('appData'), 'Goldenrod')
mkdirSync(userData, { recursive: true })
app.setPath('userData', userData)
if (windows) app.setAppUserModelId('com.wassermanproductions.goldenrod')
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
const startUrl = devUrl ?? APP_URL
const trusted = (url: string) => { try { return new URL(url).host === new URL(startUrl).host && new URL(url).protocol === new URL(startUrl).protocol } catch { return false } }

const grants = new Grants()
const prefs = new PrefsStore(userData)
const recents = new Recents(userData)
const backups = new Backups(join(userData, 'backups'))
const versions = new DiskVersions()
const recovery = new Recovery(join(userData, 'recovery'))
interface WindowState { bounds?: Partial<Rect>; maximized?: boolean; fullscreen?: boolean }
const windowState = new JsonFile<WindowState>(join(userData, 'window.json'), () => ({}), v => (isRecord(v) ? (v as WindowState) : null))

let win: BrowserWindow | null = null
let menuState: MenuState = { checked: {}, element: null }
let recentPaths: string[] = []
let documentPath: string | null = null
let themePref: unknown

// ---------------------------------------------------------------- messages to the renderer

let rendererReady = false
let queue: Array<[channel: 'gr:command' | 'gr:open-path', value: string]> = []
/** Deliver now, or hold until the renderer calls ready(). */
function deliver(channel: 'gr:command' | 'gr:open-path', value: string): void {
  if (win && rendererReady) { win.webContents.send(channel, value); return }
  queue.push([channel, value])
  if (!win && app.isReady()) void createWindow()
}
function focusWindow(): void {
  if (!win || E2E) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}
function openFromSystem(path: string): void {
  if (!isOpenable(path)) return
  grants.add(path)
  deliver('gr:open-path', path)
  focusWindow()
}

// Must be registered before the app is ready: macOS sends these during launch.
app.on('open-file', (e, path) => { e.preventDefault(); openFromSystem(path) })

if (!app.requestSingleInstanceLock()) app.exit(0)
app.on('second-instance', (_e, argv, cwd) => {
  if (!win) void createWindow()
  focusWindow()
  for (const f of filesFromArgv(argv, cwd)) openFromSystem(f)
})

// ---------------------------------------------------------------- menu, recents, theme

function refreshMenu(): void {
  Menu.setApplicationMenu(Menu.buildFromTemplate(buildMenu({
    platform: process.platform, dev: !app.isPackaged, recents: recentPaths, state: menuState,
    command: id => deliver('gr:command', id),
    openRecent: path => { grants.add(path); deliver('gr:open-path', path); focusWindow() },
    clearRecents: () => void clearRecents(),
  })))
}
async function loadRecents(): Promise<void> {
  recentPaths = (await recents.list()).map(r => r.path)
  refreshMenu()
}
async function noteRecent(path: string): Promise<void> {
  try {
    await recents.add(path)
    if (!E2E) app.addRecentDocument(path)
    await loadRecents()
  } catch (e) { console.error('Could not update recent files', e) }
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
  if (!win || win.isDestroyed()) return
  win.setBackgroundColor(t.background)
  if (windows) win.setTitleBarOverlay({ color: t.bar, symbolColor: t.symbol, height: TITLEBAR_HEIGHT })
}
function applySpelling(on: boolean): void {
  const s = session.defaultSession
  s.setSpellCheckerEnabled(on)
  if (on && !mac) {
    // macOS follows the system languages on its own.
    const langs = spellLanguages(app.getPreferredSystemLanguages(), s.availableSpellCheckerLanguages)
    if (langs.length) s.setSpellCheckerLanguages(langs)
  }
}

// ---------------------------------------------------------------- window

let creating: Promise<void> | null = null
function createWindow(): Promise<void> { return (creating ??= openWindow().finally(() => { creating = null })) }

async function openWindow(): Promise<void> {
  if (win) return
  const saved = await windowState.get()
  const primary = screen.getPrimaryDisplay()
  const areas = [primary, ...screen.getAllDisplays().filter(d => d.id !== primary.id)].map(d => d.workArea)
  const t = shellTheme(themePref, nativeTheme.shouldUseDarkColors)
  const w = new BrowserWindow({
    ...fitBounds(isRecord(saved.bounds) ? saved.bounds : null, areas),
    minWidth: MIN_SIZE.width, minHeight: MIN_SIZE.height,
    show: false, title: 'Goldenrod', backgroundColor: t.background,
    ...(mac ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 16, y: Math.round((TITLEBAR_HEIGHT - 14) / 2) } } : {}),
    ...(windows ? { titleBarStyle: 'hidden' as const, titleBarOverlay: { color: t.bar, symbolColor: t.symbol, height: TITLEBAR_HEIGHT } } : {}),
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, spellcheck: true,
      ...(E2E ? { backgroundThrottling: false } : {}),
    },
  })
  win = w
  rendererReady = false
  close.reset()

  let shown = false
  const reveal = () => {
    if (shown || w.isDestroyed()) return
    shown = true
    if (E2E && process.env.GOLDENROD_E2E_VISIBLE !== '1') { w.setOpacity(0); w.setIgnoreMouseEvents(true); w.showInactive(); return }
    if (saved.maximized) w.maximize()
    w.show()
    if (saved.fullscreen) w.setFullScreen(true)
  }
  w.once('ready-to-show', reveal)
  // Never leave the person without a window if the first paint does not arrive.
  setTimeout(reveal, 8000)

  let timer: NodeJS.Timeout | undefined
  const remember = () => {
    clearTimeout(timer)
    if (w.isDestroyed() || !shown) return
    windowState.set({ bounds: w.getNormalBounds(), maximized: w.isMaximized(), fullscreen: w.isFullScreen() }).catch(e => console.error(e))
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(remember, 600) }
  w.on('resize', later)
  w.on('move', later)
  w.on('close', e => {
    remember()
    if (!close.mayClose()) { e.preventDefault(); close.request() }
  })
  w.on('closed', () => {
    clearTimeout(timer)
    close.reset()
    if (win === w) { win = null; rendererReady = false; documentPath = null; menuState = { checked: {}, element: null }; refreshMenu() }
  })
  w.on('page-title-updated', e => e.preventDefault())

  const wc = w.webContents
  wc.on('did-start-navigation', d => { if (d.isMainFrame && !d.isSameDocument) rendererReady = false })
  wc.on('render-process-gone', (_e, d) => { if (d.reason !== 'clean-exit') void close.crashed(w) })
  wc.on('context-menu', (_e, p) => contextMenu(w, p))
  if (windows) altMenu(w)

  await wc.loadURL(startUrl).catch(e => console.error('Could not load the window', e))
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

function contextMenu(w: BrowserWindow, p: Electron.ContextMenuParams): void {
  const wc = w.webContents
  const items: MenuItemConstructorOptions[] = []
  const sep = () => { if (items.length) items.push({ type: 'separator' }) }
  if (p.isEditable && p.misspelledWord) {
    items.push(...p.dictionarySuggestions.slice(0, 6).map(s => ({ label: s, click: () => wc.replaceMisspelling(s) })))
    if (!p.dictionarySuggestions.length) items.push({ label: 'No Suggestions', enabled: false })
    sep()
    items.push({ label: 'Add to Dictionary', click: () => { wc.session.addWordToSpellCheckerDictionary(p.misspelledWord) } })
  }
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

/** Asks the renderer before closing, without ever trapping the person in a window that cannot answer. */
const close = {
  allowed: false,
  quitting: false,
  waiting: false,
  dead: false,
  ackTimer: undefined as NodeJS.Timeout | undefined,
  hungDialog: null as AbortController | null,

  reset() { this.allowed = this.waiting = this.dead = false; this.acked() },
  mayClose() { return this.allowed || this.dead },
  request() {
    if (!win) return
    this.waiting = true
    win.webContents.send('gr:close-request')
    if (this.ackTimer || this.hungDialog) return
    this.ackTimer = setTimeout(() => { this.ackTimer = undefined; void this.hung() }, 4000)
  },
  acked() { clearTimeout(this.ackTimer); this.ackTimer = undefined; this.hungDialog?.abort(); this.hungDialog = null },
  /** The page is alive. `handled` is false when nothing in it listens for close requests, e.g. it failed to start. */
  ack(handled: boolean) { this.acked(); if (!handled) this.answer(true) },
  answer(ok: boolean) {
    if (!this.waiting) return
    this.waiting = false
    this.acked()
    if (!ok) { this.quitting = false; return }
    this.allowed = true
    this.finish()
  },
  finish() { if (this.quitting) app.quit(); else win?.close() },
  async hung() {
    const w = win
    if (!w || w.isDestroyed()) return
    const abort = (this.hungDialog = new AbortController())
    const choice = E2E ? e2eConfirm(2, 0) : (await dialog.showMessageBox(w, {
      type: 'warning', message: 'Goldenrod is not responding.',
      detail: 'You can wait for it to finish, or close it now. Recent work is kept in crash recovery and offered the next time you open the app.',
      buttons: ['Wait', 'Close Anyway'], defaultId: 0, cancelId: 0, noLink: true, signal: abort.signal,
    })).response
    if (this.hungDialog === abort) this.hungDialog = null
    if (abort.signal.aborted) return
    if (choice === 1) { this.allowed = true; const q = this.quitting; w.destroy(); if (q) app.quit() } else this.quitting = false
  },
  async crashed(w: BrowserWindow) {
    this.dead = true
    rendererReady = false
    this.acked()
    if (this.waiting || this.quitting) { this.finish(); return }
    const choice = E2E ? e2eConfirm(2, 0) : (await dialog.showMessageBox(w, {
      type: 'error', message: 'Goldenrod ran into a problem.',
      detail: 'The window stopped working. Reopen it to continue: recent work is kept in crash recovery.',
      buttons: ['Reopen', 'Quit'], defaultId: 0, cancelId: 0, noLink: true,
    })).response
    if (w.isDestroyed()) return
    if (choice === 1) { app.quit(); return }
    this.dead = false
    w.webContents.reload()
  },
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
/** A path the person chose earlier, through a dialog, a drop, the system or the recent list. */
async function granted(v: unknown, action: 'open' | 'save'): Promise<string> {
  const path = absolute(v)
  if (!grants.has(path)) {
    if (!(await recents.has(path))) throw new Error(`Goldenrod does not have permission to ${action} “${basename(path)}”. Choose it with ${action === 'open' ? 'Open' : 'Save As'}.`)
    grants.add(path)
  }
  return path
}

async function readFile(path: string): Promise<OpenedFile> {
  try {
    const st = await fs.stat(path)
    if (st.isDirectory()) throw Object.assign(new Error('Is a directory'), { code: 'EISDIR' })
    if (st.size > MAX_FILE) throw new Error('The file is larger than 256 MB.')
    await versions.note(path)
    const bytes = new Uint8Array(await fs.readFile(path))
    if (isScriptPath(path)) await noteRecent(path)
    return { path, name: basename(path), ext: extOf(path), bytes }
  } catch (e) { throw fileError(e, 'open', path) }
}

let lastFolder: string | null = null
const sheet = () => win ?? undefined!

const handlers: Record<string, (...a: unknown[]) => unknown> = {
  async open(kinds) {
    const list = Array.isArray(kinds) && kinds.length && kinds.length <= 20 && kinds.every(isKind) ? (kinds as FileKind[]) : bad('file kinds')
    let path = E2E ? e2eDialogPath() : null
    if (!E2E) {
      const each = list.map(k => KIND_FILTERS[k])
      const r = await dialog.showOpenDialog(sheet(), {
        properties: ['openFile'], ...(lastFolder ? { defaultPath: lastFolder } : {}),
        filters: each.length > 1 ? [{ name: 'All Supported Files', extensions: each.flatMap(f => f.extensions) }, ...each] : each,
      })
      path = r.canceled ? null : (r.filePaths[0] ?? null)
    }
    if (!path) return null
    grants.add(path)
    lastFolder = dirname(path)
    return readFile(path)
  },
  async readPath(path) { return readFile(await granted(path, 'open')) },
  async saveDialog(name, kind) {
    const k = isKind(kind) ? kind : bad('file kind')
    const suggested = withExtension(safeFileName(text(name, 'file name')), k)
    if (E2E) {
      const p = e2eDialogPath()
      if (p) grants.add(p)
      return p
    }
    const folder = documentPath ? dirname(documentPath) : (lastFolder ?? app.getPath('documents'))
    const r = await dialog.showSaveDialog(sheet(), {
      defaultPath: join(folder, suggested), filters: [KIND_FILTERS[k]], properties: ['createDirectory', 'showOverwriteConfirmation'],
    })
    if (r.canceled || !r.filePath) return null
    const path = withExtension(r.filePath, k)
    // The system asked about the name that was typed, not the one with the extension added.
    if (path !== r.filePath && await fs.access(path).then(() => true, () => false)) {
      const { response } = await dialog.showMessageBox(sheet(), {
        type: 'warning', message: `“${basename(path)}” already exists. Do you want to replace it?`,
        buttons: ['Replace', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
      })
      if (response !== 0) return null
    }
    grants.add(path)
    lastFolder = dirname(path)
    return path
  },
  async write(p, data, options) {
    const path = await granted(p, 'save')
    const body = typeof data === 'string' || data instanceof Uint8Array ? data : bad('file contents')
    const o = options === undefined || options === null ? {} : record(options, 'options')
    const docId = o.docId === undefined ? null : nonEmpty(o.docId, 'document id')
    // Changes another program made to this file are always kept as a backup before they are replaced.
    const keep = o.backup === true || await versions.changed(path)
      ? (target: string) => backups.keep(docId ?? `path-${createHash('sha256').update(path).digest('hex').slice(0, 24)}`, target)
        // A failed backup must not stop the save itself.
        .catch(e => console.error('Could not keep a backup', e))
      : undefined
    try { await atomicWrite(path, body, keep) } catch (e) { throw fileError(e, 'save', path) }
    await versions.note(path)
    // Exports are not documents to come back to; saved scripts are.
    if (extOf(path) === 'goldenrod' || (docId && isScriptPath(path))) await noteRecent(path)
  },
  recents: () => recents.described(),
  clearRecents: () => clearRecents(),
  async recoverySave(item) {
    const o = record(item, 'recovery item')
    const path = typeof o.path === 'string' && o.path ? o.path : null
    // The path is trusted again when it is restored, so only remember one that is trusted now.
    const known = path !== null && (grants.has(path) || await recents.has(path))
    await recovery.save({ id: nonEmpty(o.id, 'document id'), title: text(o.title, 'title'), path: known ? path : null, json: text(o.json, 'document', MAX_FILE) })
  },
  recoveryClear: id => recovery.clear(nonEmpty(id, 'document id')),
  async recoveryList() {
    const items = await recovery.list()
    for (const i of items) if (i.path) grants.add(i.path)
    return items
  },
  backups: id => backups.list(nonEmpty(id, 'document id')),
  readBackup: (id, file) => backups.read(nonEmpty(id, 'document id'), nonEmpty(file, 'backup')),
  backupFolder: () => backups.place(),
  async chooseBackupFolder() {
    let path = E2E ? e2eDialogPath() : null
    if (!E2E) {
      const r = await dialog.showOpenDialog(sheet(), { title: 'Choose a folder for backups', buttonLabel: 'Choose', properties: ['openDirectory', 'createDirectory'] })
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
  toPdf: (html, o) => renderPdf(text(html, 'pages', MAX_FILE), pdfOptions(o)),
  async print(html, o) {
    const pages = text(html, 'pages', MAX_FILE), options = pdfOptions(o)
    if (!E2E) await printPages(pages, options)
  },
  getPrefs: () => prefs.get(),
  async setPrefs(p) {
    const patch = record(p, 'settings')
    if (JSON.stringify(patch).length > 8_000_000) bad('settings')
    const next = await prefs.merge(patch)
    themePref = next.theme
    applyTheme()
    applySpelling(next.spellcheck !== false)
  },
  async confirm(v) {
    const o = record(v, 'prompt')
    const buttons = Array.isArray(o.buttons) && o.buttons.length > 0 && o.buttons.length <= 6 ? o.buttons.map(b => nonEmpty(b, 'button', 100)) : bad('buttons')
    const last = buttons.length - 1
    const cancelId = Number.isInteger(o.cancelId) && (o.cancelId as number) >= 0 && (o.cancelId as number) <= last ? (o.cancelId as number) : last
    if (E2E) return e2eConfirm(buttons.length, cancelId)
    const r = await dialog.showMessageBox(sheet(), {
      type: mac ? 'none' : 'question', message: nonEmpty(o.message, 'message', 2000), ...(o.detail ? { detail: text(o.detail, 'detail', 8000) } : {}),
      buttons: windows ? buttons.map(b => b.replace(/&/g, '&&')) : buttons, defaultId: 0, cancelId, noLink: true,
    })
    return r.response
  },
  async openExternal(url) {
    const link = externalUrl(url) ?? bad('link')
    if (!E2E) await shell.openExternal(link)
  },
  async revealPath(p) {
    const path = await granted(p, 'open')
    if (!E2E) shell.showItemInFolder(path)
  },
  checkForUpdates: () => checkForUpdates(),
}

const signals: Record<string, (...a: unknown[]) => void> = {
  dropped(path) { if (typeof path === 'string') grants.add(path) },
  setWindow(v) {
    if (!win || !isRecord(v)) return
    const path = typeof v.path === 'string' && grants.has(v.path) ? v.path : null
    documentPath = path
    const title = typeof v.title === 'string' && v.title ? v.title.slice(0, 300) : 'Goldenrod'
    win.setTitle(!mac && v.dirty === true ? `• ${title}` : title)
    if (mac) { win.setDocumentEdited(v.dirty === true); win.setRepresentedFilename(path ?? '') }
  },
  setMenuState(v) {
    if (!isRecord(v)) return
    const checked = isRecord(v.checked) ? Object.fromEntries(Object.entries(v.checked).map(([k, on]) => [k, on === true])) : {}
    menuState = { checked, element: typeof v.element === 'string' ? v.element : null }
    const menu = Menu.getApplicationMenu()
    for (const c of COMMANDS) {
      if (!isCheckable(c)) continue
      const item = menu?.getMenuItemById(c.id)
      if (item) item.checked = isChecked(c.id, menuState)
    }
  },
  allowClose(ok) { close.answer(ok === true) },
  closeAck(handled) { if (close.waiting) close.ack(handled === true) },
  ready() {
    rendererReady = true
    const pending = queue
    queue = []
    for (const [channel, value] of pending) win?.webContents.send(channel, value)
  },
}

/** Only our own page, in the top frame of our own window, may talk to the shell. */
function fromApp(e: IpcMainEvent | IpcMainInvokeEvent): boolean {
  const f = e.senderFrame
  return !!win && !win.isDestroyed() && e.sender === win.webContents && !!f && f === e.sender.mainFrame && trusted(f.url)
}
for (const [name, fn] of Object.entries(handlers)) {
  ipcMain.handle(`gr:${name}`, async (e, ...args: unknown[]) => {
    try {
      if (!fromApp(e)) throw new Error('Request refused.')
      return { ok: true, value: await fn(...args) }
    } catch (err) { return { ok: false, error: err instanceof Error ? err.message : String(err) } }
  })
}
for (const [name, fn] of Object.entries(signals)) ipcMain.on(`gr:${name}`, (e, ...args: unknown[]) => { if (fromApp(e)) fn(...args) })
ipcMain.on('gr:info', e => { e.returnValue = { version: app.getVersion(), platform: mac ? 'darwin' : windows ? 'win32' : 'linux' } })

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

app.on('before-quit', () => { close.quitting = true })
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
app.on('activate', () => { if (!win) void createWindow(); else if (!E2E) win.show() })
nativeTheme.on('updated', () => { if (themePref === 'system' || themePref === 'auto') applyTheme() })

void app.whenReady().then(async () => {
  if (E2E && mac && process.env.GOLDENROD_E2E_VISIBLE !== '1') app.setActivationPolicy('accessory')
  const s = session.defaultSession
  // Copying text is the only permission the app uses.
  s.setPermissionRequestHandler((wc, p, cb) => cb(wc === win?.webContents && p === 'clipboard-sanitized-write'))
  s.setPermissionCheckHandler((_wc, p) => p === 'clipboard-sanitized-write')
  s.setDevicePermissionHandler(() => false)
  if (!devUrl) serveRenderer(rendererRoot)
  const p = await prefs.get()
  themePref = p.theme
  applyTheme()
  applySpelling(p.spellcheck !== false)
  for (const f of filesFromArgv(process.argv, process.cwd())) openFromSystem(f)
  await loadRecents()
  await createWindow()
})
