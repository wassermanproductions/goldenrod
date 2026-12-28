/**
 * One script, one editing state, any number of views. The controller owns the
 * EditorState (and with it the undo history), keeps the store in step, runs
 * pagination, and publishes the EditorHandle.
 */
import { EditorState, TextSelection, type Command, type Transaction } from 'prosemirror-state'
import { history, redo, undo } from 'prosemirror-history'
import { dropCursor } from 'prosemirror-dropcursor'
import type { MarkType } from 'prosemirror-model'
import { ELEMENT_TYPES, elementLabel, type ElementType, type OutlineKind, type ScriptDocument, type ScriptElement } from '@core/model'
import { layoutScript, type Layout } from '@core/layout'
import { renumberScenes } from '@core/numbering'
import { useApp, type EditorHandle, type FindQuery, type FindResult, type Selection } from '../state/store'
import { M, schema, lineAttrs } from './schema'
import { docToElements, elementsToDoc, indexDoc, nodeToLive } from './convert'
import { externalTransaction } from './diff'
import { META, here, lineAt, ownStep, type EditorEnv } from './lines'
import * as edit from './edit'
import { clearRevised, listChanges, markRevised, resolveChanges, trackTransaction, trackedDelete } from './changes'
import { normalizePlugin, capitalize } from './normalize'
import { hideOutline, inOutline, outlineHidden, outlinePlugin, outlineRoom } from './outline'
import { buildDecorations, focusPlugin, layoutKey, layoutPlugin, type ChipActions } from './decorations'
import { clearFindTr, findKey, findPlugin, findTr, isEmptyQuery, replaceTr, revealMatch, type Match } from './find'
import { placeOf, spotPlugin, spotTr, type SpotTarget } from './spot'
import { rangeOf, replaceWords, selectWord, spans, wordAt, wordKey, wordPlugin } from './words'
import { skipsFor } from '@core/spelling'
import { cssInputs, editorCss, metricsFor, PX, type Metrics } from './metrics'
import type { ScriptView } from './view'

const app = () => useApp.getState()
const same = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((x, i) => x === b[i])

/** Parts of the document that pagination or the paper depend on, besides the elements. */
const paperInputs = (d: ScriptDocument) => [d.styles, d.customElements, d.page, d.mores, d.numbering, d.revisions, d.lockedPages, d.header, d.footer,
  d.characters, d.notes, d.titlePage, d.title, d.watermark, d.ignoredWords]

export class Controller {
  state: EditorState
  readonly views = new Set<ScriptView>()
  active: ScriptView | null = null
  metrics: Metrics
  adjust: number[] = []
  readonly env: EditorEnv
  /** Where the last right-click landed. */
  clicked: number | null = null
  /** Milliseconds, for the performance harness. */
  readonly stats = { layout: 0, decorate: 0, sync: 0, layouts: 0 }
  private pushed: ScriptElement[]
  private rev: number
  private frame = 0
  private syncDue = false
  private selectionDue = false
  private layoutTimer = 0
  private layoutDue = false
  private painted: { doc: ScriptDocument; layout: Layout } | null = null
  private scenes = ''
  private css = document.createElement('style')
  private cssKey: unknown[] = []
  private off: (() => void) | null = null
  private corrections = 0
  /** Views that have not been drawn yet. */
  private arriving = new Set<ScriptView>()

  constructor(readonly session: number) {
    const doc = app().doc!
    this.pushed = doc.elements
    this.rev = app().externalRev
    this.metrics = metricsFor(doc, this.zoom())
    this.env = {
      doc: () => app().doc ?? doc,
      prefs: () => app().prefs,
      author: () => app().doc?.author || app().prefs.author || 'Me',
      composing: () => !!this.active?.view.composing,
    }
    const first = elementsToDoc(doc.elements)
    this.state = EditorState.create({
      doc: first, schema,
      selection: TextSelection.atStart(first),
      plugins: [history({ depth: 400, newGroupDelay: 600 }), normalizePlugin(this.env), layoutPlugin(), findPlugin(), spotPlugin(), wordPlugin(), outlinePlugin(!app().prefs.outlineText), focusPlugin(() => app().focus), dropCursor({ class: 'gr-drop', color: false, width: 2 })],
    })
  }

  /* ── Views ─────────────────────────────────────────────────────────── */

  attach(v: ScriptView) {
    if (!this.views.size) {
      document.head.append(this.css)
      this.off = useApp.subscribe((s, p) => this.onStore(s, p))
      this.pullStore()
      this.refreshCss()
      app().set({ editor: this.handle })
      this.syncOutline()
    }
    this.views.add(v)
    this.resized.observe(v.root)
    this.arriving.add(v)
    this.active ??= v
    this.painted = null
    this.scheduleLayout(true)
    this.selectionDue = true
    this.schedule()
  }
  detach(v: ScriptView) {
    this.flush()
    this.views.delete(v)
    this.resized.unobserve(v.root)
    this.arriving.delete(v)
    if (this.active === v) this.active = [...this.views][0] ?? null
    if (this.views.size) return
    cancelAnimationFrame(this.frame); clearTimeout(this.layoutTimer)
    this.frame = this.layoutTimer = 0
    this.off?.(); this.off = null
    this.css.remove()
    if (app().editor === this.handle) app().set({ editor: null })
  }

  dispatch = (tr: Transaction, from?: ScriptView): void => {
    if (from && tr.selectionSet) this.active = from
    if (this.env.doc().trackChanges) trackTransaction(tr, this.env.author())
    const old = this.state
    this.state = old.apply(tr)
    // The view being typed in goes first; it reads the DOM the browser just changed.
    if (this.active) this.active.update(this.state)
    for (const v of this.views) if (v !== this.active) v.update(this.state)
    if (!old.selection.eq(this.state.selection) && outlineHidden(this.state) && inOutline(this.state)) app().setPrefs({ outlineText: true })
    if (old.doc !== this.state.doc) { this.syncDue = true; this.corrections = 0 }
    if (old.doc !== this.state.doc || !old.selection.eq(this.state.selection) || old.storedMarks !== this.state.storedMarks) this.selectionDue = true
    if (this.syncDue || this.selectionDue) this.schedule()
  }
  exec(cmd: Command): boolean {
    // A selection made an instant ago may not have been read from the page yet.
    this.settle()
    return cmd(this.state, this.dispatch)
  }
  private settle() {
    const v = this.active?.view
    if (v && !v.composing && v.hasFocus()) (v as unknown as { domObserver: { flush(): void } }).domObserver.flush()
  }

  /* ── Store ─────────────────────────────────────────────────────────── */

  private schedule() { this.frame ||= requestAnimationFrame(() => { this.frame = 0; this.tick() }) }
  private tick() {
    if (this.syncDue) this.sync()
    if (this.layoutDue && !this.layoutTimer) this.runLayout()
    if (this.selectionDue) this.publishSelection()
  }
  private sync() {
    this.syncDue = false
    const s = app()
    if (!s.doc || s.session !== this.session) return
    const t = performance.now()
    const elements = docToElements(this.state.doc)
    if (!same(elements, this.pushed)) {
      this.pushed = elements
      s.syncFromEditor(elements)
      this.stats.sync = performance.now() - t
      this.scheduleLayout()
    }
  }
  flush = () => {
    if (this.syncDue) this.sync()
    // Commands act on the scene and text the cursor is in now, not where it was a frame ago.
    if (this.selectionDue) this.publishSelection()
  }

  /** Apply what other surfaces did to the script. */
  private pullStore() {
    const s = app()
    if (!s.doc || s.session !== this.session) return
    this.rev = s.externalRev
    if (s.doc.elements === this.pushed) return
    const tr = externalTransaction(this.state, s.doc.elements)
    this.pushed = s.doc.elements
    // Typing straight afterwards is a step of its own.
    if (tr) { this.dispatch(tr); this.dispatch(ownStep(this.state.tr)) }
    this.syncDue = false
    const now = docToElements(this.state.doc)
    // Unchanged text keeps the objects it had; only a real difference (a repaired id, say) goes back.
    if (now.length !== s.doc.elements.length || now.some((e, i) => e !== s.doc!.elements[i] && (e.id !== s.doc!.elements[i].id || e.dual !== s.doc!.elements[i].dual))) { this.syncDue = true; this.schedule() }
    else this.pushed = now
  }
  private onStore(s: ReturnType<typeof app>, p: ReturnType<typeof app>) {
    if (!s.doc || s.session !== this.session) return
    if (s.externalRev !== this.rev) { this.pullStore(); this.scheduleLayout(true) }
    if (s.doc !== p.doc && p.doc && s.doc) {
      if (!same(cssInputs(s.doc), cssInputs(p.doc))) this.refreshCss()
      if (!same(paperInputs(s.doc), paperInputs(p.doc))) this.scheduleLayout(true)
    }
    if (s.prefs !== p.prefs) {
      if (s.prefs.zoom !== p.prefs.zoom || s.prefs.zoomMode !== p.prefs.zoomMode || s.prefs.mode !== p.prefs.mode) this.rescale()
      if (s.prefs.spellcheck !== p.prefs.spellcheck) this.paint()
      for (const v of this.views) v.refresh()
      if (s.prefs.outlineText !== p.prefs.outlineText) { this.syncOutline(); this.adjust = []; this.paint() }
    }
    if (s.focus !== p.focus) for (const v of this.views) { v.refresh(); v.view.setProps({}) }
  }
  /** Follow View > Show Outline Text. The cursor never stays in text that is out of sight. */
  private syncOutline() {
    const tr = hideOutline(this.state, !app().prefs.outlineText)
    if (tr) return this.dispatch(tr)
    app().setPrefs({ outlineText: true })
    app().toast('There is only outline text here so far, so it stays in view.')
  }
  private rescale() {
    const keep = [...this.views].map(v => v.hold())
    this.adjust = []; this.refreshCss(); this.paint()
    for (const back of keep) back()
    // Page gaps settle a frame later.
    requestAnimationFrame(() => { for (const back of keep) back() })
  }
  /** Width of the narrowest pane showing the script. */
  private room() { return Math.min(...[...this.views ?? []].map(v => v.root.clientWidth).filter(w => w > 0)) }
  /** The largest zoom at which every line of text fits beside the panels. */
  private limit(): number {
    const { doc } = app(), room = this.room()
    if (!doc || !Number.isFinite(room)) return Infinity
    const { left, right } = doc.styles.action, { enabled, left: l, right: r } = doc.numbering
    return room / ((right - left + (enabled && l ? 0.85 : 0.3) + (enabled && r ? 0.85 : 0.3)) * PX)
  }
  /** The zoom to draw at. The page shrinks to stay readable beside a panel, unless the writer has zoomed in on purpose. */
  private zoom(): number {
    const { prefs, doc } = app(), room = this.room()
    if (prefs.zoomMode === 'fit' && doc && Number.isFinite(room)) return Math.min(2, Math.max(0.5, (room - 32) / (doc.page.width * PX)))
    return prefs.zoomMode === 'fixed' ? prefs.zoom : Math.min(prefs.zoom, Math.max(0.5, this.limit()))
  }
  private tellZoom() {
    const shown = this.metrics.zoom, limit = this.limit(), z = app().zoomed
    if (z.shown !== shown || z.limit !== limit) useApp.setState({ zoomed: { shown, limit } })
  }
  /** A pane changed width. */
  private resized = new ResizeObserver(() => {
    const doc = app().doc
    if (!doc || app().session !== this.session || !this.views.size) return
    if (metricsFor(doc, this.zoom()).zoom !== this.metrics.zoom) this.rescale()
    this.tellZoom()
    if (app().prefs.zoomMode !== 'fixed') for (const v of this.views) v.centerText()
  })
  private refreshCss() {
    const s = app()
    const zoom = this.zoom(), key = [...cssInputs(s.doc!), zoom]
    if (same(key, this.cssKey)) return
    this.cssKey = key
    this.metrics = metricsFor(s.doc!, zoom)
    this.css.textContent = editorCss(s.doc!, this.metrics)
    for (const v of this.views) v.refresh()
    this.tellZoom()
  }

  /* ── Pagination ────────────────────────────────────────────────────── */

  /** Quick scripts repaginate in the same frame as the keystroke; long ones wait for a pause of at most 60 ms. */
  scheduleLayout(now = false) {
    this.layoutDue = true
    const cost = this.stats.layout + this.stats.decorate
    clearTimeout(this.layoutTimer)
    this.layoutTimer = 0
    if (now || cost < 5) { if (!this.frame) this.schedule() } else this.layoutTimer = window.setTimeout(() => { this.layoutTimer = 0; this.schedule() }, 60)
  }
  runLayout() {
    this.layoutDue = false
    const doc = app().doc
    if (!doc || app().session !== this.session || !this.views.size) return
    if (this.renumber(doc)) return
    const t = performance.now()
    let layout: Layout
    try { layout = layoutScript(doc) } catch (e) { console.error('Could not paginate the script', e); return }
    this.stats.layout = performance.now() - t
    this.stats.layouts++
    this.painted = { doc, layout }
    app().setLayout(layout)
    this.paint()
    for (const v of this.arriving) v.arrive()
    this.arriving.clear()
  }
  /** Scenes added or moved while numbering is on take their number straight away. */
  private renumber(doc: ScriptDocument): boolean {
    if (!doc.numbering.enabled) { this.scenes = ''; return false }
    let key = doc.numbering.locked + '|' + doc.numbering.start
    for (const e of doc.elements) if (e.type === 'scene') key += '|' + e.id + ':' + (e.scene?.number ?? '')
    if (key === this.scenes) return false
    this.scenes = key
    const next = renumberScenes(doc)
    if (next.every((e, i) => e === doc.elements[i])) return false
    const tr = externalTransaction(this.state, next)
    if (!tr) return false
    this.dispatch(tr.setMeta('addToHistory', false))
    // Numbers worked out on opening are not the writer's changes, so there is nothing to save yet.
    const { dirty } = app()
    this.sync()
    if (!dirty) useApp.setState({ dirty: false })
    return true
  }
  paint() {
    if (!this.painted || !this.views.size) return
    const { doc, layout } = this.painted
    const t = performance.now()
    const pages = app().prefs.mode === 'pages'
    const { outlineText } = app().prefs, room = outlineRoom(doc, layout, outlineText)
    const set = buildDecorations(this.state, { doc, layout, metrics: this.metrics, pages, adjust: this.adjust, act: this.chips, outline: { hidden: !outlineText, lead: room.lead }, quiet: app().prefs.spellcheck ? skipsFor(doc) : null })
    this.dispatch(this.state.tr.setMeta(layoutKey, set).setMeta('addToHistory', false))
    for (const v of this.views) v.paint(doc, layout, room)
    this.stats.decorate = performance.now() - t
    if (pages) this.checkDrift(layout)
  }
  /** Struck text and fallback fonts take room pagination does not know about; let those sheets grow to fit. */
  private checkDrift(layout: Layout) {
    if (this.corrections > 3) return
    const v = this.active ?? [...this.views][0]
    const off = v?.drift(layout)
    if (!off) return
    this.corrections++
    this.adjust = off
    this.paint()
  }

  /* ── Selection ─────────────────────────────────────────────────────── */

  publishSelection() {
    this.selectionDue = false
    const { state } = this
    const { $from, $head, from, to, empty } = state.selection
    const l = lineAt($head)
    const { lines } = indexDoc(state.doc)
    let sceneId: string | null = null
    // An act heading ends the scene before it, so it belongs to no scene.
    if (l) for (let i = l.index; i >= 0; i--) {
      const { type, id } = lineAttrs(lines[i].node)
      if (type === 'act') break
      if (type === 'scene') { sceneId = id; break }
    }
    const marks = empty ? state.storedMarks ?? $from.marks() : null
    const has = (m: MarkType) => marks ? !!m.isInSet(marks) : allMarked(state, from, to, m)
    const note = M.note.isInSet($head.marks()) ?? $head.nodeAfter?.marks.find(m => m.type === M.note)
    const next: Selection = {
      elementId: l?.attrs.id ?? null, type: l?.type ?? null, label: l ? elementLabel({ type: l.type, outline: l.attrs.outline ?? undefined, custom: l.attrs.custom ?? undefined }) : '', outline: l?.attrs.outline ?? null, sceneId, empty,
      text: empty ? '' : state.doc.textBetween(from, Math.min(to, from + 20000), '\n'),
      marks: { b: has(M.bold), i: has(M.italic), u: has(M.underline), s: has(M.strike) },
      page: this.pageAt(l?.attrs.id, l ? nodeToLive(l.node, l.offset) : 0), noteId: note?.attrs.id ?? null,
    }
    if (JSON.stringify(next) !== JSON.stringify(app().selection)) app().set({ selection: next })
  }
  private pageAt(id: string | undefined, offset: number): string {
    const layout = app().layout
    if (!layout || !id) return '1'
    // A line typed a moment ago is not on a page yet.
    let page = layout.pageOf.get(id) ?? (app().selection.page || layout.pages[0]?.label || '1')
    for (const b of layout.breaks) if (b.elementId === id && b.offset > 0 && b.offset <= offset) page = b.label
    return page
  }

  /* ── Commands ──────────────────────────────────────────────────────── */

  private chips: ChipActions = {
    alt: (id, d) => { this.exec(edit.stepAlt(id, d)) },
    deleteAlt: id => { this.exec(edit.deleteAlt(id)) },
    note: id => this.openNote(id),
    bookmark: id => { this.scrollTo(id, { select: true }); app().setPrefs({ navTab: 'marks', navigator: true }) },
  }
  openNote(id: string) {
    // With the marks out of sight, a click on the words is only a click.
    if (app().prefs.hideNotes) return
    app().set({ selection: { ...app().selection, noteId: id } })
    const { prefs, setPrefs } = app()
    if (prefs.navTab !== 'notes' || !prefs.navigator) setPrefs({ navTab: 'notes', navigator: true })
  }

  run = (id: string, arg?: unknown): boolean => {
    if (id.startsWith('el.')) {
      const outline = id.startsWith('el.outline') ? (+id.slice(10) || null) as OutlineKind | null : null
      const type = (outline ? 'outline' : id.slice(3)) as ElementType
      const done = ELEMENT_TYPES.includes(type) && this.exec(edit.setType(type, { outline }))
      if (!done && type === 'outline') app().toast('Outline text cannot go inside dual dialogue.')
      return done
    }
    const color = typeof arg === 'string' ? arg : null
    switch (id) {
      case 'edit.undo': return this.exec(undo)
      case 'edit.redo': return this.exec(redo)
      case 'edit.selectAll': this.dispatch(this.state.tr.setSelection(TextSelection.between(this.state.doc.resolve(0), this.state.doc.resolve(this.state.doc.content.size)))); return true
      case 'edit.selectScene': return this.exec(edit.selectScene)
      case 'edit.findNext': return this.findStep(1).count > 0
      case 'edit.findPrev': return this.findStep(-1).count > 0
      case 'fmt.bold': return this.exec(edit.toggleSimple(M.bold))
      case 'fmt.italic': return this.exec(edit.toggleSimple(M.italic))
      case 'fmt.underline': return this.exec(edit.toggleSimple(M.underline))
      case 'fmt.strike': return this.exec(edit.toggleSimple(M.strike))
      case 'fmt.highlight': return this.exec(edit.setColorMark(M.highlight, arg === null ? null : color ?? app().prefs.highlightColor))
      case 'fmt.color': return this.exec(edit.setColorMark(M.color, color))
      case 'fmt.clear': return this.exec(edit.clearFormatting)
      case 'fmt.alignLeft': return this.exec(edit.setAlign(this.env, 'left'))
      case 'fmt.alignCenter': return this.exec(edit.setAlign(this.env, 'center'))
      case 'fmt.alignRight': return this.exec(edit.setAlign(this.env, 'right'))
      case 'fmt.dual': return this.exec(edit.toggleDual)
      case 'fmt.toggleCase': return this.exec(edit.toggleCase)
      case 'fmt.pageBreak': return this.exec(edit.togglePageBreak)
      case 'ins.scene': return this.exec(edit.newScene)
      case 'ins.bookmark': return this.exec(edit.toggleBookmark(color ?? undefined))
      case 'ins.alt': return this.exec(edit.addAlt)
      case 'alt.next': case 'alt.prev': { const l = here(this.state); return !!l && this.exec(edit.stepAlt(l.attrs.id, id === 'alt.next' ? 1 : -1)) }
      case 'alt.delete': { const l = here(this.state); return !!l && this.exec(edit.deleteAlt(l.attrs.id)) }
      case 'prod.markRevised': { const tr = markRevised(this.state, app().doc!.revisions.active); if (tr) this.dispatch(tr); return !!tr }
      case 'prod.clearRevised': this.dispatch(clearRevised(this.state)); return true
    }
    return false
  }

  deleteKey(dir: 1 | -1, unit: 'char' | 'word'): boolean {
    if (this.exec(dir < 0 ? edit.backspace : edit.deleteForward)) return true
    if (!this.env.doc().trackChanges) return false
    const tr = trackedDelete(this.state, dir, unit)
    if (tr) { this.dispatch(tr); return true }
    // Nothing live left on this side: step across the struck text instead of touching it.
    const { $from } = this.state.selection
    const edge = dir < 0 ? $from.start() : $from.end()
    if (edge === $from.pos) return true
    this.dispatch(this.state.tr.setSelection(TextSelection.create(this.state.doc, edge)).scrollIntoView())
    return true
  }

  /** Text that arrived through an input method is tidied once composition ends. */
  afterComposition() {
    const l = here(this.state)
    if (!l || !['scene', 'character', 'transition'].includes(l.type) || !this.env.doc().styles[l.type].caps) return
    const tr = this.state.tr
    capitalize(tr, l.pos)
    if (tr.docChanged) this.dispatch(tr.setMeta(META.noTrack, true).setMeta(META.noRev, true))
  }

  scrollTo = (elementId: string, opts: { select?: boolean; from?: number; to?: number } = {}) => {
    const l = indexDoc(this.state.doc).byId.get(elementId)
    const v = this.active
    if (!l || !v) return
    const size = l.node.content.size
    if (opts.select || opts.from !== undefined) {
      const a = l.pos + 1 + Math.min(size, opts.from ?? 0), b = l.pos + 1 + Math.min(size, opts.to ?? opts.from ?? 0)
      this.dispatch(this.state.tr.setSelection(TextSelection.create(this.state.doc, a, b)))
      this.flush()
    }
    v.reveal(l.pos + 1 + Math.min(size, opts.from ?? 0))
  }

  /* ── Find ──────────────────────────────────────────────────────────── */

  private result(): FindResult { const f = findKey.getState(this.state)!; return { count: f.matches.length, index: f.index + 1 } }
  private freshFind(): Match[] {
    const f = findKey.getState(this.state)!
    if (!f.query) return []
    this.dispatch(findTr(this.state, f.query))
    return findKey.getState(this.state)!.matches
  }
  find = (q: FindQuery): FindResult => {
    try {
      if (isEmptyQuery(q)) { this.clearFind(); return { count: 0, index: 0 } }
      this.dispatch(findTr(this.state, q))
      this.showMatch()
      return this.result()
    } catch (e) {
      this.clearFind()
      return { count: 0, index: 0, error: e instanceof SyntaxError ? e.message.replace(/^Invalid regular expression:\s*/, '') : String(e) }
    }
  }
  findStep = (dir: 1 | -1): FindResult => {
    const f = findKey.getState(this.state)!
    if (!f.query) return { count: 0, index: 0 }
    const { from, to } = this.state.selection
    const probe = findTr(this.state, f.query)
    const { matches } = probe.getMeta(findKey)
    if (!matches.length) { this.dispatch(probe); return { count: 0, index: 0 } }
    let i = dir > 0 ? matches.findIndex((m: Match) => m.from >= to && m.from !== from) : -1
    if (dir > 0 && i < 0) i = 0
    if (dir < 0) { i = matches.length - 1; while (i >= 0 && matches[i].to > from) i--; if (i < 0) i = matches.length - 1 }
    this.dispatch(findTr(this.state, f.query, i))
    this.showMatch()
    return this.result()
  }
  private showMatch() {
    const tr = revealMatch(this.state)
    if (!tr) return
    this.dispatch(tr)
    this.active?.reveal(tr.selection.from)
  }
  replace = (text: string, all: boolean): number => {
    const f = findKey.getState(this.state)!
    if (!f.query) return 0
    const matches = this.freshFind()
    if (!matches.length) return 0
    const { from, to } = this.state.selection
    const hit = all ? matches : matches.filter(m => m.from === from && m.to === to)
    if (!hit.length) { this.findStep(1); return 0 }
    this.dispatch(replaceTr(this.state, f.query, hit, text))
    if (!all) this.dispatch(this.state.tr.setSelection(TextSelection.near(this.state.doc.resolve(Math.min(this.state.doc.content.size, this.state.selection.to)))))
    this.dispatch(findTr(this.state, f.query))
    if (!all) this.showMatch()
    return hit.length
  }
  clearFind = () => { if (findKey.getState(this.state)!.query) this.dispatch(clearFindTr(this.state)) }

  /** Point at one change or line. `show` scrolls to it, `select` also puts the cursor there. */
  spot = (t: SpotTarget | null, how: 'mark' | 'show' | 'select' = 'mark') => {
    const tr = spotTr(this.state, t)
    if (tr) this.dispatch(tr)
    const p = t && how !== 'mark' ? placeOf(this.state.doc, t) : null
    if (!p) return
    const at = p.line ? p.from + 1 : p.from
    if (how === 'select') { this.dispatch(this.state.tr.setSelection(TextSelection.create(this.state.doc, at))); this.flush() }
    this.active?.reveal(at)
  }

  /* ── Notes and tags ────────────────────────────────────────────────── */

  private anchor(mark: MarkType, id: string): boolean {
    let { from, to } = this.state.selection
    const l = here(this.state)
    if (!l) return false
    if (from === to) {
      // No selection: the word at the caret, or else the whole line.
      const a = l.text.slice(0, l.offset).match(/[\p{L}\p{N}'’-]*$/u)![0].length, b = l.text.slice(l.offset).match(/^[\p{L}\p{N}'’-]*/u)![0].length
      from -= a; to += b
      if (from === to) { from = l.start; to = l.end }
    }
    if (from === to) return false
    this.dispatch(this.state.tr.addMark(from, to, mark.create({ id })).setMeta(META.noRev, true))
    this.flush()
    return true
  }
  private unmark(mark: MarkType, id: string) {
    const tr = this.state.tr
    this.state.doc.descendants((n, pos) => { for (const m of n.marks) if (m.type === mark && m.attrs.id === id) tr.removeMark(pos, pos + n.nodeSize, m) })
    // Notes can also sit on alternates that are not showing.
    for (const l of indexDoc(this.state.doc).lines) {
      const a = lineAttrs(l.node)
      if (!a.alts?.some(r => r.some(x => (mark === M.note ? x.note === id : x.tags?.includes(id))))) continue
      tr.setNodeAttribute(l.pos, 'alts', a.alts.map(r => r.map(x => mark === M.note ? { ...x, note: x.note === id ? undefined : x.note } : { ...x, tags: x.tags?.filter(t => t !== id) })))
    }
    if (tr.docChanged) { this.dispatch(tr); this.flush() }
  }

  readonly handle: EditorHandle = {
    focus: () => this.active?.focus(),
    run: this.run,
    scrollTo: this.scrollTo,
    find: this.find, findStep: this.findStep, replace: this.replace, clearFind: this.clearFind,
    addNote: id => this.anchor(M.note, id),
    removeNote: id => this.unmark(M.note, id),
    addTag: id => this.anchor(M.tag, id),
    removeTag: id => this.unmark(M.tag, id),
    wordAt: clicked => { this.settle(); return wordAt(this.state, clicked && this.clicked !== null ? Math.min(this.clicked, this.state.doc.content.size) : undefined) },
    markWord: at => {
      const mark = at && rangeOf(this.state, at.elementId, at.from, at.to)
      if (!mark && !wordKey.getState(this.state)!.mark) return
      this.dispatch(this.state.tr.setMeta(wordKey, { mark }).setMeta('addToHistory', false))
      if (mark) this.active?.revealWord(mark.from, mark.to)
    },
    replaceWords: edits => {
      const { tr, count } = replaceWords(this.state, edits)
      if (count) { this.dispatch(tr); this.flush() }
      return count
    },
    holdSelection: on => {
      const { from, to, empty } = this.state.selection
      this.dispatch(this.state.tr.setMeta(wordKey, { held: on && !empty ? { from, to } : null }).setMeta('addToHistory', false))
    },
    heldSelection: () => { const h = wordKey.getState(this.state)!.held; return h && spans(this.state, h.from, h.to) },
    selectWord: (id, from, to) => { const tr = selectWord(this.state, id, from, to); if (tr) { this.dispatch(tr); this.flush() } },
    changes: () => listChanges(this.state.doc).map(({ from: _f, to: _t, ...c }) => c),
    resolveChange: (id, accept) => {
      const tr = resolveChanges(this.state, id, accept)
      if (tr) { this.dispatch(tr); this.flush() }
    },
    spot: this.spot,
    flush: this.flush,
  }
}

function allMarked(state: EditorState, from: number, to: number, m: MarkType): boolean {
  let all = true, any = false
  state.doc.nodesBetween(from, to, n => { if (!all) return false; if (n.isText) { any = true; if (!m.isInSet(n.marks)) all = false } return true })
  return any && all
}

/** Kept while a script stays open, so the undo history survives a trip to another view. */
let current: Controller | null = null
export function controllerFor(session: number): Controller {
  if (current?.session !== session) current = new Controller(session)
  return current
}
useApp.subscribe(s => { if (current && !current.views.size && (!s.doc || s.session !== current.session)) current = null })
