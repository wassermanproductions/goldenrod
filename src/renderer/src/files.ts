/** Opening, saving, importing, exporting and recovering scripts. */
import type { FileKind, OpenedFile, LinkedFile, RecoveryItem, SharedChange, TemplateItem } from '@core/bridge'
import type { ScriptDocument } from '@core/model'
import { liveTextOf, normalizeDocument, uid } from '@core/model'
import { EXPORTS, exportFile, importFile, setPdfWorker, type ExportFormat } from '@core/formats/index'
import pdfWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs?url'
import { renderPrintHtml, type PrintFonts, type PrintOptions } from '@core/print'
import { layoutScript } from '@core/layout'
import { revisedPages } from '@core/revisions'
import { documentFromTemplate, readTemplateFile, templateById, templateFile } from '@core/templates'
import { settleDrafts } from './state/drafts'
import { WINDOW_PREFS, freshDocument, useApp, type Prefs } from './state/store'
import { pushActivity, rootOf } from './state/session'
import { withEditor } from './state/actions'

const app = () => useApp.getState()
const bridge = () => window.goldenrod
export const IMPORT_KINDS: FileKind[] = ['fdx', 'fdr', 'fountain', 'pdf', 'docx', 'txt', 'json']
setPdfWorker(pdfWorker)
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
export const safeName = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Untitled'
export const baseName = (path: string) => path.split(/[\\/]/).pop() ?? path
const stem = (name: string) => name.replace(/\.[^.]+$/, '')
export const serialize = (doc: ScriptDocument) => JSON.stringify(doc, null, 2) + '\n'

// ---------------------------------------------------------------- saving

let chain: Promise<unknown> = Promise.resolve()
let lastBackup = 0
/** The recovered script in this window, by session. Autosave leaves its file alone until the writer saves it once. */
let recoveredSession = 0
/** Writes run one after another. Resolves false when cancelled or failed; the script then stays marked unsaved. */
export function save(opts: { as?: boolean; auto?: boolean } = {}): Promise<boolean> {
  const run = chain.then(() => saveNow(opts))
  chain = run.catch(() => undefined)
  return run
}
async function saveNow({ as, auto }: { as?: boolean; auto?: boolean }): Promise<boolean> {
  if (!auto) settleDrafts()
  app().editor?.flush()
  const start = app()
  if (!start.doc) return false
  const id = start.doc.id
  let path = as ? null : start.path
  if (auto && (!path || !start.dirty)) return false
  let picked = false
  if (!path) {
    try { path = await bridge().saveDialog(safeName(start.doc.title), 'goldenrod') } catch (e) { failed(e, auto); return false }
    if (!path || app().doc?.id !== id) return false
    picked = true
    app().editor?.flush()
  }
  const before = app().doc!, copy = picked && !!start.path && start.path !== path
  const title = picked && /^untitled/i.test(before.title) ? stem(baseName(path)) : before.title
  // A copy gets its own identity, so the two files never share backups. The open script takes it on once the copy exists.
  const named = { title, ...(copy ? { id: uid('d') } : {}) }
  const doc = copy || title !== before.title ? { ...before, ...named } : before
  useApp.setState({ saving: true })
  const backup = !auto || Date.now() - lastBackup > 600_000
  try {
    const opts = { backup, docId: doc.id }
    // A file picked in the save dialog has been asked about there.
    if (await bridge().write(path, serialize(doc), { ...opts, careful: !picked }) === 'changed') {
      const name = baseName(path)
      if (auto) throw new Error(`Another program changed “${name}”, so automatic saving has stopped. Save to choose which version to keep.`)
      const n = await bridge().confirm({
        message: `“${name}” was changed by another program.`,
        detail: 'Replace it with the script in this window? The other version is kept in Snapshots & Backups. You can also save yours under a new name.',
        buttons: ['Replace', 'Save Mine As…', 'Cancel'], cancelId: 2,
      })
      if (n !== 0) { useApp.setState({ saving: false }); return n === 1 ? saveNow({ as: true }) : false }
      await bridge().write(path, serialize(doc), { ...opts, backup: true, sure: true })
    }
  } catch (e) {
    if (app().doc?.id === id) useApp.setState({ saving: false })
    failed(e, auto)
    return false
  }
  if (backup) lastBackup = Date.now()
  if (app().doc?.id !== id) return true
  app().editor?.flush()
  // Anything typed while the file was being written is not in it, so the script stays unsaved.
  const now = app().doc!, whole = rootOf(now) === rootOf(before)
  if (doc !== before) {
    useApp.setState({ doc: { ...now, ...named } })
    if (copy) {
      forgetRecovery(id)
      if (start.linked) void bridge().linkFile(doc.id, { copyOf: id }).then(l => setLinked(doc.id, l), () => undefined)
    }
  }
  if (!auto) recoveredSession = 0
  if (whole) {
    app().markSaved(path)
    forgetRecovery(doc.id)
  } else useApp.setState({ path, dirty: true })
  useApp.setState({ saving: false, saveError: null, importedFrom: null })
  if (picked) app().toast(`Saved as ${baseName(path)}`, 'success')
  return true
}
function failed(e: unknown, auto?: boolean) {
  const text = message(e)
  const repeat = auto && app().saveError === text
  useApp.setState({ saveError: text, dirty: true })
  if (!repeat) app().toast(text, 'error', /changed “/.test(text) ? { label: 'Save…', run: () => void save() } : { label: 'Save As…', run: () => void save({ as: true }) })
}

// -------------------------------------------------------------- recovery

let recoveryTimer = 0
function forgetRecovery(id: string) {
  clearTimeout(recoveryTimer); recoveryTimer = 0
  void bridge().recoveryClear(id, true).catch(() => undefined)
}
function snapshotRecovery() {
  recoveryTimer = 0
  const { doc, dirty, path } = app()
  if (doc && dirty) void bridge().recoverySave({ id: doc.id, title: doc.title, path, json: JSON.stringify(doc) }).catch(e => console.error('Recovery copy failed', e))
}
/** Bring back unsaved scripts: the first in this window, every other one in a window of its own. */
export async function recover(...items: RecoveryItem[]) {
  for (const [i, { id }] of items.entries()) {
    try {
      if (i || !isFree()) { await bridge().recoveryWindow(id); continue }
      const item = await bridge().recoveryClaim(id)
      if (item) putRecovered(item.json, item.path)
    } catch (e) { app().toast(`This copy could not be opened. ${message(e)}`, 'error') }
  }
}
function putRecovered(json: string, path: string | null) {
  put(normalizeDocument(JSON.parse(json)), path, { dirty: true, recovered: true })
  recoveredSession = app().session
  app().toast('Recovered. Save the script to keep it.', 'success', { label: 'Save', run: () => void save() })
}

// --------------------------------------------------------------- closing

let asking: Promise<boolean> | null = null
/** The script as it was when the writer chose not to save it. */
let letGo: ScriptDocument | null = null
/** True when it is safe to replace or close the current script. While closing, nothing is thrown away until the window is really gone. */
export function guardUnsaved(closing = false, again = false): Promise<boolean> {
  return asking ??= ask(closing, again).finally(() => { asking = null })
}
async function ask(closing: boolean, again: boolean): Promise<boolean> {
  await chain
  settleDrafts(); app().editor?.flush()
  const { doc, dirty } = app()
  if (!doc || !dirty || (again && rootOf(doc) === letGo)) return true
  letGo = null
  const n = await bridge().confirm({
    message: `Save changes to “${doc.title}”?`, detail: 'Your changes will be lost if you don’t save them.',
    buttons: ['Save', 'Don’t Save', 'Cancel'], cancelId: 2,
  })
  if (n === 0) return (await save()) && !app().dirty
  if (n !== 1) return false
  if (closing) letGo = rootOf(app().doc)
  else forgetRecovery(doc.id)
  return true
}
/** Closing a script closes its window. The last one goes back to the Home screen instead, and so does `home`. */
export async function closeScript(home = false) {
  if (!app().doc || (!home && (await bridge().windows()).length > 1)) return window.close()
  if (!(await guardUnsaved())) return
  const id = app().doc?.id
  if (id) forgetRecovery(id)
  app().closeDoc()
}

// --------------------------------------------------------------- opening

interface Script { doc: ScriptDocument; path: string | null; dirty: boolean; from?: string | null; /** The .fdx it was read from. */ source?: string | null; recovered?: boolean }
/** Nothing here would be lost or hidden by opening a script: the Home screen, or one nobody has touched. */
export function isFree(): boolean {
  settleDrafts()
  app().editor?.flush()
  const { doc, path, dirty } = app()
  return !doc || (!path && !dirty)
}
/** Use this window when it is free. A script that is open always keeps its window. */
async function place(s: Script, alone = false) {
  if (alone || !isFree()) {
    const { doc, path, dirty, from = null, source = null } = s
    if (await bridge().newWindow({ json: JSON.stringify(doc), docId: doc.id, path, dirty, from, source })) return
    if (!(await guardUnsaved())) return
  }
  put(s.doc, s.path, s)
}
function setLinked(docId: string, linked: LinkedFile | null) { if (app().doc?.id === docId) useApp.setState({ linked }) }
function put(doc: ScriptDocument, path: string | null, opts: Omit<Script, 'doc' | 'path'>) {
  const { from, source } = opts
  app().load(doc, path, { dirty: opts.dirty })
  useApp.setState({ importedFrom: from ?? null })
  void (source ? bridge().linkFile(doc.id, { path: source }) : bridge().linkedFile(doc.id)).then(l => setLinked(doc.id, l), () => undefined)
  if (path && !opts.recovered) void bridge().recoveryList().then(all => {
    const left = all.find(r => r.path === path)
    if (left && app().doc?.id === doc.id) app().toast('There is unsaved work on this script from before a window stopped working.', 'error', { label: 'Open It', run: () => void (async () => {
      // Nothing typed since: this window can show it, and it still belongs to the same file.
      settleDrafts(); app().editor?.flush()
      if (app().doc?.id !== doc.id || app().dirty) return recover(left)
      try { const item = await bridge().recoveryClaim(left.id); if (item) putRecovered(item.json, path) } catch (e) { app().toast(`This copy could not be opened. ${message(e)}`, 'error') }
    })() }, true)
  }, () => undefined)
  if (from) app().toast(`Imported ${from}. Saving makes a Goldenrod script and leaves the original as it is.${doc.numbering.locked ? ' It came with scene numbers, so they are locked.' : ''}${/\.fdx$/i.test(from) ? ' To update the original, use Export Back in the File menu.' : ''}`, 'success')
  lastBackup = 0
  // Start on the script itself. A title page stays above, one scroll away.
  const first = doc.elements[0]?.id
  withEditor(() => requestAnimationFrame(() => {
    if (app().doc?.id !== doc.id || app().dialog) return
    if (first && doc.titlePage.visible) app().editor?.scrollTo(first, { from: 0 })
    if (!app().review) app().editor?.focus()
  }))
}
export async function parseFile(f: Pick<OpenedFile, 'name' | 'ext' | 'bytes'>): Promise<{ doc: ScriptDocument; native: boolean }> {
  const ext = f.ext.replace(/^\./, '').toLowerCase()
  if (ext === 'goldenrod') {
    let raw: unknown
    try { raw = JSON.parse(new TextDecoder().decode(f.bytes)) } catch { throw new Error('The file is damaged or is not a Goldenrod script.') }
    return { doc: normalizeDocument(raw), native: true }
  }
  return { doc: await importFile(f.name, f.bytes), native: false }
}
export async function loadOpened(f: OpenedFile, alone = false) {
  let parsed: Awaited<ReturnType<typeof parseFile>>
  try { parsed = await parseFile(f) } catch (e) { return app().toast(`“${f.name}” could not be opened. ${message(e)}`, 'error') }
  const { native } = parsed
  // A copy made outside the app carries the same id as its original; from here on it has its own.
  const doc = native && f.twin ? { ...parsed.doc, id: uid('d') } : parsed.doc
  try {
    if (native) return await place({ doc, path: f.path || null, dirty: !f.path }, alone)
    const title = /^untitled/i.test(doc.title) || !doc.title ? stem(f.name) : doc.title
    await place({ doc: { ...doc, title }, path: null, dirty: true, from: f.name, source: /^\.?fdx$/i.test(f.ext) && f.path ? f.path : null }, alone)
  } catch (e) { app().toast(message(e), 'error') }
}
/** A file is only ever open once. True when a window has it, which is then in front. */
async function alreadyOpen(path: string): Promise<boolean> {
  const where = await bridge().showIfOpen(path)
  if (where === 'here') app().toast(`“${baseName(path)}” is already open in this window.`)
  return !!where
}
export async function openPath(path: string, alone = false) {
  try { if (!(await alreadyOpen(path))) await loadOpened(await bridge().readPath(path), alone) } catch (e) { app().toast(message(e), 'error') }
}
export async function openDialog(kinds: FileKind[] = ['goldenrod', ...IMPORT_KINDS]) {
  try { const f = await bridge().open(kinds); if (f && !(f.path && await alreadyOpen(f.path))) await loadOpened(f) } catch (e) { app().toast(message(e), 'error') }
}
/** Pick a script to put inside this one. The dialog that follows asks where. */
export async function chooseInsert() {
  try {
    const f = await bridge().open(['goldenrod', ...IMPORT_KINDS])
    if (!f || !app().doc) return
    const { doc } = await parseFile(f)
    if (!doc.elements.some(e => liveTextOf(e).trim())) return app().toast(`“${f.name}” has no text to insert.`)
    app().editor?.flush()
    app().set({ dialog: { id: 'insertScript', arg: { doc, name: stem(f.name) } } })
  } catch (e) { app().toast(`That script could not be read. ${message(e)}`, 'error') }
}
/** Start a script that has no file yet. */
export async function start(make: () => ScriptDocument, dirty = false) {
  try { await place({ doc: make(), path: null, dirty }) } catch (e) { app().toast(`The script could not be created. ${message(e)}`, 'error') }
}
/** Load what this window was opened for, before anything is drawn. */
export async function openFirst() {
  const f = await bridge().first()
  if (!f) return
  try {
    if (!f.json) await openPath(f.path!)
    else if (f.recovered) putRecovered(f.json, f.path)
    else put(normalizeDocument(JSON.parse(f.json)), f.path, f)
  } catch (e) { app().toast(`The script could not be opened. ${message(e)}`, 'error') }
  if (f.waiting) app().toast('Unsaved work from last time is waiting.', 'info', { label: 'Show', run: () => void bridge().newWindow() }, true)
}
/** A template with the writer's name and preferred paper filled in. */
export function fromTemplate(id: string): ScriptDocument {
  const { author, defaultPaper } = app().prefs
  const t = templateById(id === 'screenplay' && defaultPaper === 'a4' ? 'screenplay-a4' : id)
  if (!t) throw new Error('That template is missing.')
  const doc = t.create()
  return { ...doc, author, titlePage: { ...doc.titlePage, author } }
}
/** A template the writer saved. Their own name stays on the title page if the template has none. */
export function fromSaved(t: TemplateItem): ScriptDocument {
  const doc = documentFromTemplate(t.json), { author } = app().prefs
  return { ...doc, author, titlePage: { ...doc.titlePage, author: doc.titlePage.author || author } }
}
export async function newBlank() {
  const id = app().prefs.defaultTemplate
  const saved = id ? (await bridge().templates().catch(() => [])).find(t => t.id === id) : undefined
  if (saved) return start(() => fromSaved(saved))
  return start(() => {
    const doc = freshDocument()
    if (app().prefs.defaultPaper !== 'a4') return doc
    const { page, styles } = fromTemplate('screenplay-a4')
    return { ...doc, page, styles }
  })
}
export async function importTemplate(): Promise<TemplateItem | null> {
  try {
    const f = await bridge().open(['json'])
    if (!f) return null
    const { name, doc } = readTemplateFile(new TextDecoder().decode(f.bytes))
    const taken = new Set((await bridge().templates()).map(t => t.name.toLowerCase()))
    let free = name
    for (let n = 2; taken.has(free.toLowerCase()); n++) free = `${name} ${n}`
    const item = { id: uid('t'), name: free, json: JSON.stringify(doc) }
    await bridge().saveTemplate(item)
    return { ...item, at: new Date().toISOString() }
  } catch (e) { app().toast(message(e), 'error'); return null }
}
export const exportTemplate = (t: TemplateItem) => writeExport(`${t.name} template`, 'json', () => templateFile(t.name, t.json))

// ------------------------------------------------------------- exporting

let fonts: Promise<PrintFonts> | null = null
/** The script font as base64, so print pages need nothing from outside. */
export function embeddedFonts(): Promise<PrintFonts> {
  const read = async (file: string) => {
    const r = await fetch(`/fonts/CourierPrime-${file}.ttf`)
    if (!r.ok) throw new Error('The script font is missing.')
    const bytes = new Uint8Array(await r.arrayBuffer())
    let bin = ''
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(bin)
  }
  fonts ??= Promise.all([read('Regular'), read('Bold'), read('Italic'), read('BoldItalic')])
    .then(([regular, bold, italic, boldItalic]) => ({ regular, bold, italic, boldItalic })).catch(e => { fonts = null; throw e })
  return fonts
}
/** `set` narrows revised pages to those one revision set touched. */
export type PdfChoices = Omit<PrintOptions, 'fonts' | 'layout'> & { set?: number }
export async function printHtml({ set, ...choices }: PdfChoices, doc = app().doc!): Promise<string> {
  let layout: PrintOptions['layout']
  if (set !== undefined && choices.pages === 'revised') {
    layout = layoutScript(doc)
    const wanted = new Set(revisedPages(layout, set))
    layout = { ...layout, pages: layout.pages.map(p => (wanted.has(p) ? p : { ...p, rev: 0 })) }
  }
  return renderPrintHtml(doc, { ...choices, layout, fonts: await embeddedFonts() })
}
/** Ask where, write, and offer to show the file. False when cancelled. */
export async function writeExport(name: string, kind: FileKind, make: () => Promise<string | Uint8Array> | string | Uint8Array): Promise<boolean> {
  try {
    const path = await bridge().saveDialog(safeName(name), kind)
    if (!path) return false
    // Script formats carry the id so they are listed with recent files.
    await bridge().write(path, await make(), kind === 'fdx' || kind === 'fountain' ? { docId: app().doc?.id } : undefined)
    app().toast(`Exported ${baseName(path)}`, 'success', { label: 'Show file', run: () => void bridge().revealPath(path) })
    return true
  } catch (e) { app().toast(message(e), 'error'); return false }
}
export function exportScript(format: ExportFormat) {
  app().editor?.flush()
  const doc = app().doc!
  return writeExport(doc.title, EXPORTS.find(e => e.id === format)!.ext as FileKind, () => exportFile(doc, format))
}
export function exportPdf(choices: PdfChoices, outline = true) {
  app().editor?.flush()
  const doc = app().doc!
  return writeExport(doc.title, 'pdf', async () => bridge().toPdf(await printHtml(choices, doc), { width: doc.page.width, height: doc.page.height, outline }))
}
export async function printScript(choices: PdfChoices) {
  app().editor?.flush()
  const doc = app().doc!
  try { await bridge().print(await printHtml(choices, doc), { width: doc.page.width, height: doc.page.height, outline: false }) } catch (e) { app().toast(`Printing failed. ${message(e)}`, 'error') }
}

/** What this script has that its .fdx cannot hold, said before the file is replaced. */
export function leftOutOfFdx(doc: ScriptDocument, saved: boolean): string {
  const goals = doc.goals.dailyPages || doc.goals.dailyWords || doc.goals.dailyMinutes || doc.goals.deadline
  const has = [
    doc.snapshots.length && 'snapshots', (goals || doc.sessions.length) && 'writing goals and history',
    doc.beats.some(b => b.image) && 'pictures on the Beat Board', (doc.flowLines.length || doc.beats.some(b => b.sceneId)) && 'lines and scene links on the Beat Board',
    doc.characters.some(c => c.age || c.gender || c.role || c.want || c.need || c.notes || c.voice) && 'character profiles',
  ].filter((x): x is string => !!x)
  const tracked = doc.elements.some(e => e.runs.some(r => r.change))
  return [
    has.length ? `An .fdx file does not hold everything. Left out of this one: ${has.join(', ')}. ${saved ? 'They stay in your Goldenrod script.' : 'Save a Goldenrod script to keep them.'}`
      : 'An .fdx file does not hold snapshots, writing goals, character profiles or pictures on the Beat Board. This script has none of those.',
    ...(tracked ? ['Tracked changes go in as if accepted: added text is included and deleted text is left out.'] : []),
  ].join(' ')
}
/** Replace the .fdx this script came from. The shell asks, checks for someone else's changes and keeps a backup. */
export async function exportBack() {
  settleDrafts(); app().editor?.flush()
  const { doc, linked, path } = app()
  if (!doc || !linked) return
  try {
    const done = await bridge().exportBack(doc.id, exportFile(doc, 'fdx') as string, leftOutOfFdx(doc, !!path))
    if (done === 'written') app().toast(`Updated ${linked.name}. The version before is in Snapshots & Backups.`, 'success', { label: 'Show file', run: () => void bridge().revealPath(linked.path).catch(e => app().toast(message(e), 'error')) })
  } catch (e) { app().toast(message(e), 'error') }
}

// ---------------------------------------------------------------- wiring

/** Another window changed something they share. How a window is laid out stays its own. */
function takeShared({ prefs }: SharedChange) {
  if (!prefs) return
  const ours = Object.fromEntries(Object.entries(prefs).filter(([k]) => !WINDOW_PREFS.has(k as keyof Prefs)))
  useApp.setState(s => ({ prefs: { ...s.prefs, ...ours } }))
}
export function startFiles(): () => void {
  const offs: (() => void)[] = []
  let autosaveAt = 0
  offs.push(useApp.subscribe((s, p) => {
    if (s.doc && s.dirty && s.doc !== p.doc) {
      if (!recoveryTimer) recoveryTimer = window.setTimeout(snapshotRecovery, 5000)
      if (!p.dirty) autosaveAt = Date.now()
    }
    if (s.doc?.title !== p.doc?.title || s.dirty !== p.dirty || s.path !== p.path || s.doc?.id !== p.doc?.id) tellWindow()
  }))
  const tellWindow = () => { const s = app(); bridge().setWindow({ title: s.doc ? s.doc.title : 'Goldenrod', dirty: !!s.doc && s.dirty, path: s.path, docId: s.doc?.id ?? null, fresh: !s.doc || (!s.path && !s.dirty) }) }
  tellWindow()
  // A script handed over by another window may arrive unsaved.
  if (app().doc && app().dirty) recoveryTimer = window.setTimeout(snapshotRecovery, 1000)
  const timer = setInterval(() => {
    const s = app(), every = s.prefs.autosaveSeconds
    // Nothing is written while the writer is being asked, or after the answer was not to save.
    if (asking || (letGo && rootOf(s.doc) === letGo)) return
    if (recoveredSession === s.session) return
    if (!s.doc || !s.path || !s.dirty || s.saving || !every || Date.now() - autosaveAt < every * 1000) return
    autosaveAt = Date.now()
    void save({ auto: true })
  }, 1000)
  offs.push(() => clearInterval(timer))
  offs.push(bridge().onOpenPath(path => void openPath(path).finally(tellWindow)))
  offs.push(bridge().onShared(takeShared))
  offs.push(bridge().onCloseRequest(again => {
    guardUnsaved(true, again).then(ok => { if (ok) pushActivity(); bridge().allowClose(ok) }, () => bridge().allowClose(false))
  }))
  const files = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files') && !e.dataTransfer.items[0]?.type.startsWith('image/')
  const over = (e: DragEvent) => { if (!e.dataTransfer?.types.includes('Files')) return; if (!e.defaultPrevented) { e.preventDefault(); e.dataTransfer.dropEffect = files(e) ? 'copy' : 'none' } document.documentElement.toggleAttribute('data-dropping', files(e)) }
  const leave = (e: DragEvent) => { if (!e.relatedTarget) document.documentElement.removeAttribute('data-dropping') }
  const drop = async (e: DragEvent) => {
    document.documentElement.removeAttribute('data-dropping')
    const [f, ...more] = e.dataTransfer?.files ?? []
    if (!f || e.defaultPrevented) return
    e.preventDefault()
    if (f.type.startsWith('image/')) return
    const paths = [f, ...more].slice(0, 20).map(x => bridge().pathForFile(x)).filter(Boolean)
    for (const p of paths) await openPath(p)
    if (paths.length) return
    await loadOpened({ path: '', name: f.name, ext: f.name.split('.').pop() ?? '', bytes: new Uint8Array(await f.arrayBuffer()) })
  }
  addEventListener('dragover', over); addEventListener('dragleave', leave); addEventListener('drop', drop)
  offs.push(() => { removeEventListener('dragover', over); removeEventListener('dragleave', leave); removeEventListener('drop', drop) })
  return () => offs.forEach(f => f())
}
