/** One place that carries out every command, whether it came from the menu, a key, a button or the palette. */
import type { MenuMarks } from '@core/bridge'
import { COMMANDS, type CommandDef } from '@core/commands'
import { sampleScript } from '@core/sample'
import type { DialogId, ToolId, View, WordSpot } from './state/store'
import { useApp } from './state/store'
import { setRevisionMode, toggleLockPages, toggleOmit, withEditor, newNote, deleteNote } from './state/actions'
import { chooseInsert, closeScript, exportBack, newBlank, openDialog, IMPORT_KINDS, save, start } from './files'
import { askForArc } from './state/arc'
import { matches } from './keys'
import { closeMenu } from './ui/menu'

const app = () => useApp.getState()
export const REPO = 'https://github.com/wassermanproductions/goldenrod'
export const SUPPORT = 'https://ko-fi.com/samwasserman'
const DIALOGS: Record<string, [DialogId, unknown?]> = {
  'file.newTemplate': ['templates'], 'file.history': ['history'], 'file.saveTemplate': ['saveTemplate'], 'file.export': ['export'], 'file.exportPdf': ['export', { format: 'pdf' }],
  'file.print': ['export', { format: 'pdf', print: true }], 'edit.goto': ['goto'], 'edit.palette': ['palette'], 'fmt.elements': ['elements'], 'fmt.headers': ['headers'],
  'ins.titlePage': ['titlePage'], 'tools.smart': ['smart'], 'tools.macros': ['macros'], 'tools.renameCharacter': ['renameCharacter'],
  'tools.reports': ['reports'], 'tools.compare': ['compare'], 'tools.goals': ['goals'], 'tools.readAloud': ['readAloud'], 'prod.sceneNumbers': ['sceneNumbers'],
  'prod.revisions': ['revisions'], 'help.shortcuts': ['shortcuts'], 'app.about': ['about'], 'app.settings': ['settings'], 'ins.tag': ['tag'], 'tools.names': ['names'],
}
/** Usable with no script open. */
const ANYWHERE = new Set(['file.new', 'file.newWindow', 'window.next', 'file.newTemplate', 'file.open', 'file.home', 'file.close', 'file.import', 'edit.palette', 'edit.undo', 'edit.redo', 'help.shortcuts', 'help.sample',
  'help.website', 'help.support', 'help.updates', 'app.about', 'app.settings', 'view.theme.light', 'view.theme.dark', 'view.theme.midnight', 'view.zoomIn', 'view.zoomOut', 'view.zoomReset', 'view.zoomFit'])
export const isEditorCommand = (id: string) => (id.startsWith('el.') || id.startsWith('fmt.') || id.startsWith('ins.') || id === 'edit.selectScene' || id === 'prod.markRevised' || id === 'prod.clearRevised') && !DIALOGS[id]
export const canRun = (id: string) => ANYWHERE.has(id) || (!!app().doc && (id !== 'file.exportBack' || !!app().linked))
/** What a command is called right now. */
export const labelOf = (c: CommandDef) => (c.id === 'file.exportBack' && app().linked ? `Export Back to ${app().linked!.name}` : c.label)

const textField = (): HTMLInputElement | HTMLTextAreaElement | null => {
  const n = document.activeElement
  return n instanceof HTMLTextAreaElement || (n instanceof HTMLInputElement && !/^(checkbox|radio|range|color|button)$/.test(n.type)) ? n : null
}
function history(id: 'edit.undo' | 'edit.redo') {
  const s = app()
  if (textField()) { document.execCommand(id === 'edit.undo' ? 'undo' : 'redo'); return }
  if (!s.doc || s.dialog) return
  const inScript = s.view === 'script' ? !s.split || !document.activeElement?.closest('[data-pane="2"]') || s.split === 'script'
    : s.split === 'script' && !!document.activeElement?.closest('[data-pane="2"]')
  if (inScript && s.editor) { const { editor } = s; s.travelWith(id === 'edit.undo', () => editor.run(id)) }
  else if (id === 'edit.undo') s.undoDoc()
  else s.redoDoc()
}
function show(view: View) {
  const { split, view: was, set } = app()
  // Picking the view that is already beside this one swaps the two.
  set({ view, split: split === view ? was : split })
  if (view === 'script' && was !== 'script') {
    const { elementId } = app().selection
    withEditor(ed => { if (elementId) ed.scrollTo(elementId); ed.focus() })
  }
}
/** A zoom chosen by hand holds even where lines run off the side. One that fits keeps making room for panels. */
export function zoomTo(n: number) {
  const zoom = Math.round(Math.min(2.5, Math.max(0.5, n)) * 100) / 100
  app().setPrefs({ zoom, zoomMode: zoom <= app().zoomed.limit ? 'auto' : 'fixed' })
}

export function runCommand(id: string, arg?: unknown): void {
  const s = app()
  if (!canRun(id)) return
  if (id === 'edit.undo' || id === 'edit.redo') return history(id)
  if (s.dialog && (isEditorCommand(id) || id.startsWith('edit.find') || id === 'file.close')) {
    if (id === 'file.close') s.set({ dialog: null })
    return
  }
  const dialog = DIALOGS[id]
  if (dialog) {
    s.editor?.flush()
    if (id === 'ins.tag' && s.selection.empty) return s.toast('Select the words to tag first.')
    return s.set({ dialog: { id: dialog[0], arg: arg ?? dialog[1] } })
  }
  if (id === 'ins.note') return addNote()
  if (isEditorCommand(id)) return withEditor(ed => { ed.run(id, arg ?? (id === 'fmt.highlight' ? s.prefs.highlightColor : undefined)); if (!textField()) ed.focus() })
  switch (id) {
    case 'file.new': return void newBlank()
    case 'file.newWindow': return void window.goldenrod.newWindow()
    case 'window.next': return window.goldenrod.showWindow(null)
    case 'file.exportBack': return void exportBack()
    case 'file.open': return void openDialog()
    case 'file.home': case 'file.close': return void (id === 'file.home' && !s.doc ? null : closeScript(id === 'file.home'))
    case 'file.save': return void save()
    case 'file.saveAs': return void save({ as: true })
    case 'file.import': return void openDialog(IMPORT_KINDS)
    case 'file.insertScript': return void chooseInsert()
    case 'edit.find':
      if (s.view !== 'script' && s.split !== 'script') s.set({ view: 'script' })
      s.set({ findOpen: true })
      return void dispatchEvent(new Event('goldenrod:find'))
    case 'prod.reviewChanges': case 'tools.reformat':
      if (s.view !== 'script' && s.split !== 'script') s.set({ view: 'script' })
      s.editor?.flush()
      s.set({ dialog: null, review: id === 'tools.reformat' ? 'check' : 'changes' })
      return void dispatchEvent(new Event('goldenrod:review'))
    case 'edit.findNext': case 'edit.findPrev':
      if (!s.findOpen) return runCommand('edit.find')
      return void s.editor?.findStep(id === 'edit.findNext' ? 1 : -1)
    case 'view.script': case 'view.cards': case 'view.board': case 'view.outline': case 'view.stats': return show(id.slice(5) as View)
    case 'tools.arcs': show('stats'); return askForArc(typeof arg === 'string' ? arg : undefined)
    case 'view.split': return s.set({ split: s.split ? null : s.view === 'script' ? 'cards' : 'script' })
    case 'view.splitScript': return s.set(s.view === 'script' && s.split === 'script' ? { split: null } : { view: 'script', split: 'script' })
    case 'view.navigator': if (s.focus) s.set({ focus: false }); return s.setPrefs({ navigator: s.focus || !s.prefs.navigator })
    case 'view.inspector': if (s.focus) s.set({ focus: false }); return s.setPrefs({ inspector: s.focus || !s.prefs.inspector })
    case 'view.pages': return s.setPrefs({ mode: 'pages' })
    case 'view.draft': return s.setPrefs({ mode: 'draft' })
    case 'view.outlineText': return s.setPrefs({ outlineText: !s.prefs.outlineText })
    case 'view.focus': s.set({ focus: !s.focus }); return void requestAnimationFrame(() => app().editor?.focus())
    case 'view.typewriter': return s.setPrefs({ typewriter: !s.prefs.typewriter })
    case 'view.notes': return s.setPrefs({ hideNotes: !s.prefs.hideNotes })
    case 'view.theme.light': return s.setPrefs({ theme: 'light' })
    case 'view.theme.dark': return s.setPrefs({ theme: 'dark' })
    case 'view.theme.midnight': return s.setPrefs({ theme: 'midnight' })
    case 'view.zoomIn': return zoomTo(s.zoomed.shown + 0.1)
    case 'view.zoomOut': return zoomTo(s.zoomed.shown - 0.1)
    case 'view.zoomReset': return zoomTo(1)
    case 'view.zoomFit': return s.prefs.zoomMode === 'fit' ? zoomTo(1) : s.setPrefs({ zoomMode: 'fit' })
    case 'tools.spelling': return openTool('spelling')
    case 'tools.thesaurus': return openTool('thesaurus', arg as WordSpot | undefined)
    case 'prod.omit': return s.selection.sceneId ? toggleOmit([s.selection.sceneId]) : s.toast('Put the cursor in a scene first.')
    case 'prod.revisionMode': return setRevisionMode(!s.doc!.revisions.mode)
    case 'prod.lockPages': return void toggleLockPages()
    case 'prod.trackChanges': return s.update(d => ({ ...d, trackChanges: !d.trackChanges }), { undo: false })
    case 'help.sample': return void start(sampleScript)
    case 'help.website': return void window.goldenrod.openExternal(REPO)
    case 'help.support': return void window.goldenrod.openExternal(SUPPORT)
    case 'help.updates': return void checkUpdates(true)
    default: console.warn('Unknown command', id)
  }
}

let opened = 0
/** Tools read the word at the cursor before the keyboard moves to them. */
export function openTool(id: ToolId, word?: WordSpot) {
  if (app().dialog) app().set({ dialog: null })
  withEditor(ed => { ed.flush(); app().set({ tool: { id, at: ++opened, word: word ?? ed.wordAt() } }) })
}

function addNote() {
  withEditor(ed => {
    const note = newNote(), { selection, update, setPrefs } = app()
    if (selection.noteId) { setPrefs({ inspector: true }); return }
    // Remember the anchor before the document changes underneath the editor.
    update(d => ({ ...d, notes: [...d.notes, note] }), { undo: false })
    if (!ed.addNote(note.id)) { deleteNote(note.id); return app().toast('Put the cursor on some text to attach a note.') }
    setPrefs({ navigator: true, navTab: 'notes' })
    if (app().focus) app().set({ focus: false })
    requestAnimationFrame(() => dispatchEvent(new CustomEvent('goldenrod:edit-note', { detail: note.id })))
  })
}

export async function checkUpdates(loud: boolean) {
  try {
    const u = await window.goldenrod.checkForUpdates()
    if (u.available) app().toast(`Goldenrod ${u.latest} is available.`, 'info', { label: 'Get it', run: () => void window.goldenrod.openExternal(u.url) })
    else if (loud) app().toast(u.latest ? `Goldenrod ${u.current} is the latest version.` : 'No update information is available right now.')
  } catch { if (loud) app().toast('Updates could not be checked. Try again when you are online.', 'error') }
}

/** Which commands are ticked in the menu. */
export function menuState(): MenuMarks {
  const s = app(), p = s.prefs, d = s.doc
  return { disabled: s.linked ? [] : ['file.exportBack'], labels: s.linked ? { 'file.exportBack': `Export Back to ${s.linked.name}` } : {}, element: d && s.selection.type ? s.selection.type + (typeof s.selection.outline === 'number' ? s.selection.outline : '') : null, checked: {
    'view.split': !!s.split, 'view.splitScript': s.view === 'script' && s.split === 'script', 'view.navigator': p.navigator && !s.focus, 'view.inspector': p.inspector && !s.focus, 'view.pages': p.mode === 'pages', 'view.draft': p.mode === 'draft',
    'view.outlineText': p.outlineText, 'view.zoomFit': p.zoomMode === 'fit', 'view.focus': s.focus, 'view.typewriter': p.typewriter, 'view.notes': !p.hideNotes, 'view.theme.light': p.theme === 'light', 'view.theme.dark': p.theme === 'dark', 'view.theme.midnight': p.theme === 'midnight',
    'prod.revisionMode': !!d?.revisions.mode, 'prod.lockPages': !!d?.lockedPages.length, 'prod.trackChanges': !!d?.trackChanges,
  } }
}

export function startCommands(browser: boolean): () => void {
  const offs = [window.goldenrod.onCommand(id => { closeMenu(); runCommand(id) })]
  let last = ''
  const sync = () => {
    const state = menuState()
    const key = JSON.stringify(state)
    if (key !== last) { last = key; window.goldenrod.setMenuState(state) }
  }
  sync()
  offs.push(useApp.subscribe(sync))
  if (browser) {
    const down = (e: KeyboardEvent) => {
      const hit = COMMANDS.find(c => c.keys && matches(e, c.keys))
      if (!hit) return
      if ((hit.id === 'edit.undo' || hit.id === 'edit.redo') && textField()) return
      e.preventDefault(); e.stopPropagation()
      runCommand(hit.id)
    }
    addEventListener('keydown', down, true)
    offs.push(() => removeEventListener('keydown', down, true))
  }
  return () => offs.forEach(f => f())
}
