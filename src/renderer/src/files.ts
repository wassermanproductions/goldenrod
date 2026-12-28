/** Opening, saving, importing, exporting and recovering scripts. */
import type { FileKind, OpenedFile, RecoveryItem, TemplateItem } from '@core/bridge'
import type { ScriptDocument } from '@core/model'
import { liveTextOf, normalizeDocument, uid } from '@core/model'
import { EXPORTS, exportFile, importFile, setPdfWorker, type ExportFormat } from '@core/formats/index'
import pdfWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs?url'
import { renderPrintHtml, type PrintFonts, type PrintOptions } from '@core/print'
import { layoutScript } from '@core/layout'
import { revisedPages } from '@core/revisions'
import { documentFromTemplate, readTemplateFile, templateById, templateFile } from '@core/templates'
import { freshDocument, useApp } from './state/store'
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
/** Writes run one after another. Resolves false when cancelled or failed; the script then stays marked unsaved. */
export function save(opts: { as?: boolean; auto?: boolean } = {}): Promise<boolean> {
  const run = chain.then(() => saveNow(opts))
  chain = run.catch(() => undefined)
  return run
}
async function saveNow({ as, auto }: { as?: boolean; auto?: boolean }): Promise<boolean> {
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
  let doc = app().doc!
  if (picked) {
    const copy = !!start.path && start.path !== path
    const title = /^untitled/i.test(doc.title) ? stem(baseName(path)) : doc.title
    // A copy gets its own identity, so the two files never share backups.
    if (copy || title !== doc.title) {
      doc = { ...doc, title, ...(copy ? { id: uid('d') } : {}) }
      useApp.setState({ doc, dirty: true })
      if (copy) void bridge().recoveryClear(id)
    }
  }
  useApp.setState({ saving: true })
  const backup = !auto || Date.now() - lastBackup > 600_000
  try {
    await bridge().write(path, serialize(doc), { backup, docId: doc.id })
  } catch (e) {
    if (app().doc?.id === doc.id) useApp.setState({ saving: false })
    failed(e, auto)
    return false
  }
  if (backup) lastBackup = Date.now()
  if (app().doc?.id !== doc.id) return true
  app().editor?.flush()
  // Anything typed while the file was being written is not in it, so the script stays unsaved.
  if (rootOf(app().doc) === rootOf(doc)) {
    app().markSaved(path)
    forgetRecovery(doc.id)
  } else useApp.setState({ path })
  useApp.setState({ saving: false, saveError: null, importedFrom: null })
  if (picked) app().toast(`Saved as ${baseName(path)}`, 'success')
  return true
}
function failed(e: unknown, auto?: boolean) {
  const text = message(e)
  const repeat = auto && app().saveError === text
  useApp.setState({ saveError: text, dirty: true })
  if (!repeat) app().toast(text, 'error', { label: 'Save As…', run: () => void save({ as: true }) })
}

// -------------------------------------------------------------- recovery

let recoveryTimer = 0
function forgetRecovery(id: string) {
  clearTimeout(recoveryTimer); recoveryTimer = 0
  void bridge().recoveryClear(id).catch(() => undefined)
}
function snapshotRecovery() {
  recoveryTimer = 0
  const { doc, dirty, path } = app()
  if (doc && dirty) void bridge().recoverySave({ id: doc.id, title: doc.title, path, json: JSON.stringify(doc) }).catch(e => console.error('Recovery copy failed', e))
}
export async function recover(item: RecoveryItem) {
  try {
    const doc = normalizeDocument(JSON.parse(item.json))
    if (!(await guardUnsaved())) return
    app().load(doc, item.path, { dirty: true })
    app().toast('Recovered. Save the script to keep it.', 'success', { label: 'Save', run: () => void save() })
  } catch (e) { app().toast(`This copy could not be opened. ${message(e)}`, 'error') }
}

// --------------------------------------------------------------- closing

let asking: Promise<boolean> | null = null
/** True when it is safe to replace or close the current script. */
export function guardUnsaved(): Promise<boolean> {
  return asking ??= ask().finally(() => { asking = null })
}
async function ask(): Promise<boolean> {
  await chain
  app().editor?.flush()
  const { doc, dirty } = app()
  if (!doc || !dirty) return true
  const n = await bridge().confirm({
    message: `Save changes to “${doc.title}”?`, detail: 'Your changes will be lost if you don’t save them.',
    buttons: ['Save', 'Don’t Save', 'Cancel'], cancelId: 2,
  })
  if (n === 0) return (await save()) && !app().dirty
  if (n !== 1) return false
  forgetRecovery(doc.id)
  return true
}
export async function closeScript() {
  if (!app().doc) return window.close()
  if (!(await guardUnsaved())) return
  const id = app().doc?.id
  app().closeDoc()
  if (id) forgetRecovery(id)
}

// --------------------------------------------------------------- opening

function put(doc: ScriptDocument, path: string | null, opts?: { dirty?: boolean; from?: string }) {
  app().load(doc, path, { dirty: opts?.dirty })
  useApp.setState({ importedFrom: opts?.from ?? null })
  lastBackup = 0
  // Start on the script itself. A title page stays above, one scroll away.
  const first = doc.elements[0]?.id
  withEditor(() => requestAnimationFrame(() => {
    if (app().doc?.id !== doc.id || app().dialog) return
    if (first && doc.titlePage.visible) app().editor?.scrollTo(first, { from: 0 })
    app().editor?.focus()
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
export async function loadOpened(f: OpenedFile) {
  let parsed: Awaited<ReturnType<typeof parseFile>>
  try { parsed = await parseFile(f) } catch (e) { return app().toast(`“${f.name}” could not be opened. ${message(e)}`, 'error') }
  if (!(await guardUnsaved())) return
  const { doc, native } = parsed
  if (native) return put(doc, f.path || null, { dirty: !f.path })
  put({ ...doc, title: /^untitled/i.test(doc.title) || !doc.title ? stem(f.name) : doc.title }, null, { dirty: true, from: f.name })
  app().toast(`Imported ${f.name}. Saving makes a Goldenrod script and leaves the original as it is.`, 'success')
}
export async function openPath(path: string) {
  let f: OpenedFile
  try { f = await bridge().readPath(path) } catch (e) { return app().toast(message(e), 'error') }
  await loadOpened(f)
}
export async function openDialog(kinds: FileKind[] = ['goldenrod', ...IMPORT_KINDS]) {
  try { const f = await bridge().open(kinds); if (f) await loadOpened(f) } catch (e) { app().toast(message(e), 'error') }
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
  if (!(await guardUnsaved())) return
  try { put(make(), null, { dirty }) } catch (e) { app().toast(`The script could not be created. ${message(e)}`, 'error') }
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

// ---------------------------------------------------------------- wiring

export function startFiles(): () => void {
  const offs: (() => void)[] = []
  let autosaveAt = 0
  offs.push(useApp.subscribe((s, p) => {
    if (s.doc && s.dirty && s.doc !== p.doc) {
      if (!recoveryTimer) recoveryTimer = window.setTimeout(snapshotRecovery, 5000)
      if (!p.dirty) autosaveAt = Date.now()
    }
    if (s.doc?.title !== p.doc?.title || s.dirty !== p.dirty || s.path !== p.path || !!s.doc !== !!p.doc) tellWindow()
  }))
  const tellWindow = () => { const s = app(); bridge().setWindow({ title: s.doc ? s.doc.title : 'Goldenrod', dirty: !!s.doc && s.dirty, path: s.path }) }
  tellWindow()
  const timer = setInterval(() => {
    const s = app(), every = s.prefs.autosaveSeconds
    if (!s.doc || !s.path || !s.dirty || s.saving || !every || Date.now() - autosaveAt < every * 1000) return
    autosaveAt = Date.now()
    void save({ auto: true })
  }, 1000)
  offs.push(() => clearInterval(timer))
  offs.push(bridge().onOpenPath(path => void openPath(path)))
  offs.push(bridge().onCloseRequest(() => {
    guardUnsaved().then(ok => { if (ok) pushActivity(); bridge().allowClose(ok) }, () => bridge().allowClose(false))
  }))
  const files = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files') && !e.dataTransfer.items[0]?.type.startsWith('image/')
  const over = (e: DragEvent) => { if (!e.dataTransfer?.types.includes('Files')) return; if (!e.defaultPrevented) { e.preventDefault(); e.dataTransfer.dropEffect = files(e) ? 'copy' : 'none' } document.documentElement.toggleAttribute('data-dropping', files(e)) }
  const leave = (e: DragEvent) => { if (!e.relatedTarget) document.documentElement.removeAttribute('data-dropping') }
  const drop = async (e: DragEvent) => {
    document.documentElement.removeAttribute('data-dropping')
    const f = e.dataTransfer?.files[0]
    if (!f || e.defaultPrevented) return
    e.preventDefault()
    if (f.type.startsWith('image/')) return
    const path = bridge().pathForFile(f)
    if (path) return openPath(path)
    await loadOpened({ path: '', name: f.name, ext: f.name.split('.').pop() ?? '', bytes: new Uint8Array(await f.arrayBuffer()) })
  }
  addEventListener('dragover', over); addEventListener('dragleave', leave); addEventListener('drop', drop)
  offs.push(() => { removeEventListener('dragover', over); removeEventListener('dragleave', leave); removeEventListener('drop', drop) })
  return () => offs.forEach(f => f())
}
