/** One on-screen editor: the ProseMirror view, its paper, keyboard, popups, scrolling. */
import { EditorView } from 'prosemirror-view'
import { TextSelection, type EditorState } from 'prosemirror-state'
import { DOMSerializer, type Slice } from 'prosemirror-model'
import { COMMANDS } from '@core/commands'
import { elementLabel, type ElementType, type OutlineKind, type ScriptDocument } from '@core/model'
import type { Layout } from '@core/layout'
import { isTimeOfDay, parseHeading, suggest, type Suggestion } from '@core/smart'
import { useApp } from '../state/store'
import { schema } from './schema'
import { indexDoc } from './convert'
import { closeHistory } from 'prosemirror-history'
import { here, ownStep } from './lines'
import * as edit from './edit'
import { expandMacro, typeText } from './input'
import { MIME, adopt, classify, cleanMarks, freshIds, htmlToLines, pasteElements, pasteSlice, plainText, readSlice, textToElements } from './clipboard'
import { Popup, type PopupItem } from './popup'
import { Sheets } from './sheets'
import type { OutlineRoom } from './outline'
import { COL, PX } from './metrics'
import type { Controller } from './controller'

const isMac = /Mac/.test(navigator.platform)
const app = () => useApp.getState()

/** Commands the editor answers itself, so shortcuts work with or without a native menu. */
const KEYS = COMMANDS.filter(c => c.keys && /^(el\.|fmt\.|ins\.(scene|bookmark|alt)$|edit\.(undo|redo|selectScene)$)/.test(c.id) && !/^fmt\.(elements|headers)$/.test(c.id))
  .map(c => { const p = c.keys!.split('+'); return { id: c.id, key: p[p.length - 1], shift: p.includes('Shift'), alt: p.includes('Alt') } })
const CODES: Record<string, string> = { '\\': 'Backslash', '=': 'Equal', '-': 'Minus', '/': 'Slash' }
export function commandForKey(e: KeyboardEvent): string | null {
  const mod = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey
  if (!mod) return null
  if (!isMac && !e.shiftKey && !e.altKey && e.code === 'KeyY') return 'edit.redo'
  for (const k of KEYS) {
    if (k.shift !== e.shiftKey || k.alt !== e.altKey) continue
    if (k.key === 'Return' ? e.key === 'Enter' : /^[A-Z]$/.test(k.key) ? (e.key.length === 1 && /[a-z]/i.test(e.key) ? e.key.toUpperCase() === k.key : e.code === 'Key' + k.key)
      : /^\d$/.test(k.key) ? e.code === 'Digit' + k.key : e.code === CODES[k.key]) return k.id
  }
  return null
}

const PICKS: { type: ElementType; key: string; outline?: OutlineKind }[] = [
  { type: 'scene', key: 'S' }, { type: 'action', key: 'A' }, { type: 'character', key: 'C' }, { type: 'dialogue', key: 'D' }, { type: 'parenthetical', key: 'P' },
  { type: 'transition', key: 'T' }, { type: 'shot', key: 'H' }, { type: 'act', key: 'B' }, { type: 'lyrics', key: 'L' }, { type: 'general', key: 'G' },
  { type: 'outline', key: '1', outline: 1 }, { type: 'outline', key: '2', outline: 2 }, { type: 'outline', key: '3', outline: 3 }, { type: 'outline', key: 'O' },
]

export class ScriptView {
  readonly view: EditorView
  private zoomBox = document.createElement('div')
  private canvas = document.createElement('div')
  private title = document.createElement('button')
  private sheets = new Sheets()
  private popup: Popup
  private picking = false
  private dismissed = ''
  private letTabOut = false
  private follow = false

  constructor(readonly root: HTMLElement, readonly ctl: Controller, readonly secondary: boolean) {
    this.zoomBox.className = 'gr-zoom'
    this.canvas.className = 'gr-canvas gr-paper'
    this.title.className = 'gr-title gr-sheet'
    this.title.type = 'button'
    this.title.setAttribute('aria-label', 'Edit title page')
    this.title.addEventListener('click', () => app().set({ dialog: { id: 'titlePage' } }))
    this.canvas.append(this.sheets.dom)
    this.zoomBox.append(this.title, this.canvas)
    root.append(this.zoomBox)
    this.popup = new Popup(root, () => this.view.dom)
    const run = (cmd: import('prosemirror-state').Command) => cmd(ctl.state, tr => this.dispatch(tr))

    this.view = new EditorView({ mount: this.canvas.appendChild(document.createElement('div')) }, {
      state: ctl.state,
      dispatchTransaction: tr => this.dispatch(tr),
      attributes: () => ({
        class: 'gr-script', role: 'textbox', 'aria-multiline': 'true', 'aria-label': secondary ? 'Script, second pane' : 'Script',
        'aria-description': 'Return starts the next element. Tab changes the element. Press Escape, then Tab, to leave the script.',
        lang: document.documentElement.lang || 'en', spellcheck: String(app().prefs.spellcheck), autocorrect: 'off', autocapitalize: 'off', translate: 'no',
      }),
      scrollMargin: 90, scrollThreshold: 40,
      handleScrollToSelection: () => {
        if (ctl.active !== this) return true
        if (!app().prefs.typewriter) return false
        this.typewriter()
        return true
      },
      handleTextInput: (_v, from, to, text) => {
        this.letTabOut = false
        // Changing text mid-composition would make the input method insert it twice.
        if (this.view.composing) return false
        return typeText(ctl.env, () => ctl.state, tr => this.dispatch(tr), from, to, text)
      },
      handleKeyDown: (_v, e) => this.key(e, run),
      handleDOMEvents: {
        focus: () => { ctl.active = this; return false },
        blur: () => { this.popup.close(); this.picking = false; return false },
        compositionend: () => { setTimeout(() => ctl.afterComposition(), 20); return false },
        copy: (_v, e) => this.copy(e, false),
        cut: (_v, e) => this.copy(e, true),
        contextmenu: (v, e) => { ctl.active = this; ctl.clicked = v.posAtCoords({ left: e.clientX, top: e.clientY })?.pos ?? null; return false },
      },
      handleClick: (v, pos) => {
        const $p = v.state.doc.resolve(pos)
        const note = [...$p.marks(), ...($p.nodeAfter?.marks ?? [])].find(m => m.type === schema.marks.note)
        if (note) ctl.openNote(note.attrs.id)
        return false
      },
      handlePaste: (_v, e) => this.paste(e),
      handleDrop: (v, e) => !v.dragging && this.dropIn(e),
      transformPasted: (slice: Slice, v) => (v.dragging?.move ? slice : freshIds(slice, v.state.doc)),
      clipboardTextSerializer: slice => plainText(ctl.env.doc(), slice),
    })
    // Added after the editor's own listener, which clears the data first.
    this.view.dom.addEventListener('dragstart', e => {
      const { dragging } = this.view
      if (dragging) e.dataTransfer?.setData(MIME, JSON.stringify(dragging.slice.toJSON()))
    })
    root.addEventListener('mousedown', this.desk)
    root.addEventListener('scroll', this.scrolled, { passive: true })
    this.refresh()
  }

  private dispatch(tr: import('prosemirror-state').Transaction) {
    if (tr.docChanged) this.follow = true
    this.ctl.active = this
    this.ctl.dispatch(tr, this)
  }
  update(state: EditorState) {
    const old = this.view.state
    this.view.updateState(state)
    if (this.ctl.active !== this) return
    const typed = this.follow
    this.follow = false
    if (old.doc !== state.doc || !old.selection.eq(state.selection)) {
      if (this.picking && old.doc !== state.doc) { this.picking = false; this.popup.close() }
      if (typed) { if (!this.view.composing) this.suggestSoon() } else if (this.popup.open && !old.selection.eq(state.selection)) { this.popup.close(); this.picking = false }
      if (!typed && app().prefs.typewriter && this.view.hasFocus() && !this.mouse) requestAnimationFrame(() => this.typewriter())
    }
  }

  /** Class names, zoom, sizes and attributes that follow preferences. */
  refresh() {
    const { prefs, focus } = app()
    const m = this.ctl.metrics
    const d = this.root.dataset
    d.mode = prefs.mode
    d.focus = String(focus)
    d.theme = prefs.theme
    d.outline = String(prefs.outlineText)
    d.whitepaper = String(prefs.paperInDark && prefs.theme !== 'light')
    d.typewriter = String(prefs.typewriter)
    const doc = this.ctl.env.doc()
    d.numbers = !doc.numbering.enabled ? '' : (doc.numbering.left ? 'l' : '') + (doc.numbering.right ? 'r' : '')
    d.revcolors = String(doc.revisions.showColors)
    this.zoomBox.style.setProperty('zoom', String(m.zoom))
    this.zoomBox.style.width = m.width + 'px'
    this.canvas.style.setProperty('--lh', m.line + 'px')
    this.canvas.style.setProperty('--num-right', doc.styles.action.right * PX + 1.2 * COL + 'px')
    this.view?.setProps({})
  }

  /* ── Paper ─────────────────────────────────────────────────────────── */

  paint(doc: ScriptDocument, layout: Layout, room: OutlineRoom) {
    this.refresh()
    const m = this.ctl.metrics
    const pages = app().prefs.mode === 'pages'
    const pm = this.view.dom
    if (pages) {
      this.sheets.pages(doc, layout, m, this.ctl.adjust, room.pages)
      const first = layout.pages[0]?.lines.find(l => l.kind === 'text')
      const top = `${m.top + (first?.row ?? 0) * m.line}px`
      if (pm.style.paddingTop !== top) pm.style.paddingTop = top
      const h = `${this.sheets.total}px`
      if (this.canvas.style.height !== h) this.canvas.style.height = h
      if (pm.style.minHeight !== h) pm.style.minHeight = h
    } else {
      pm.style.paddingTop = '64px'
      this.canvas.style.height = pm.style.minHeight = ''
      const { byId } = indexDoc(this.view.state.doc)
      const base = this.canvas.getBoundingClientRect().top
      this.sheets.draft(doc, layout, m, id => {
        const l = byId.get(id)
        const dom = l && (this.view.nodeDOM(l.pos) as HTMLElement | null)
        return dom ? (dom.getBoundingClientRect().top - base) / m.zoom : null
      })
    }
    this.paintTitle(doc, pages)
  }
  private paintTitle(doc: ScriptDocument, pages: boolean) {
    const t = doc.titlePage
    const show = t.visible && pages && !this.secondary
    this.title.hidden = !show
    if (!show) return
    const m = this.ctl.metrics
    this.title.style.height = m.height + 'px'
    const block = (cls: string, rows: string[]) => {
      const d = document.createElement('span')
      d.className = cls
      for (const r of rows.filter(Boolean)) { const p = document.createElement('span'); p.textContent = r; d.append(p) }
      return d
    }
    this.title.replaceChildren(
      block('gr-t-main', [t.title || doc.title, t.episode, t.credit && t.author ? t.credit : '', t.author, t.basedOn, t.extra]),
      block('gr-t-left', [t.contact, t.copyright]), block('gr-t-right', [t.draft, t.date, t.notes]),
    )
  }
  /** How far each page's first line sits from where its sheet expects it. Null when everything lines up. */
  drift(layout: Layout): number[] | null {
    if (!this.root.isConnected || !this.root.offsetParent && !this.root.clientHeight) return null
    const m = this.ctl.metrics
    const base = this.canvas.getBoundingClientRect().top
    const tops = this.sheets.tops()
    const out = [...this.ctl.adjust]
    out.length = layout.pages.length
    let shift = 0, bad = false
    for (const el of this.view.dom.querySelectorAll<HTMLElement>('.gr-pb')) {
      const page = +el.dataset.page!
      const first = layout.pages[page]?.lines.find(l => l.kind === 'text')
      const line = first && layout.breaks.find(b => b.pageIndex === page)
      if (!first || !line || tops[page] === undefined || el.closest('.gr-col')) continue
      const space = line.offset > 0 ? 0 : first.type?.spaceBefore ?? 0
      const want = tops[page] + m.top + (first.row - space) * m.line
      const is = (el.getBoundingClientRect().bottom - base) / m.zoom
      const d = is - want - shift
      if (Math.abs(d) > 1.5) { out[page] = (out[page] ?? 0) + (d > 0 ? d : -d); bad = true; shift += d }
    }
    if (!bad) return null
    // Text shorter than its page needs a taller gap; text longer than its page needs a taller sheet.
    return out.map(x => x ?? 0)
  }

  /* ── Scrolling ─────────────────────────────────────────────────────── */

  private mouse = false
  private typewriter() {
    const at = this.view.coordsAtPos(this.view.state.selection.head)
    const box = this.root.getBoundingClientRect()
    const d = (at.top + at.bottom) / 2 - (box.top + box.height * 0.45)
    if (Math.abs(d) > 1) this.root.scrollTop += d
  }
  reveal(pos: number) {
    const at = this.view.coordsAtPos(pos)
    const box = this.root.getBoundingClientRect()
    if (at.top < box.top + 60 || at.bottom > box.bottom - 60) this.root.scrollTop += at.top - box.top - box.height * 0.3
  }
  /** Remember what is on screen; the result puts it back at the same height after the page is drawn anew. */
  hold(): () => void {
    const { root, view } = this, box = root.getBoundingClientRect(), { head } = view.state.selection
    const inside = (y: number) => y > box.top && y < box.bottom
    const top = (pos: number) => view.coordsAtPos(pos).top
    let pos = head
    if (!inside(top(head))) {
      // The paragraph nearest the middle of the window.
      const seen = view.posAtCoords({ left: box.left + box.width / 2, top: box.top + box.height / 2 })
      if (!seen) return () => {}
      pos = seen.pos
    }
    const was = top(pos)
    return () => { if (view.isDestroyed || pos > view.state.doc.content.size) return; const d = top(pos) - was; if (Math.abs(d) > 1) root.scrollTop += d }
  }
  /** The same for a whole word, which a narrow pane may also cut off at the side. */
  revealWord(from: number, to: number) {
    this.reveal(from)
    const box = this.root.getBoundingClientRect(), a = this.view.coordsAtPos(from).left, b = this.view.coordsAtPos(to, -1).right
    if (a < box.left + 20) this.root.scrollLeft -= box.left + 20 - a
    else if (b > box.right - 28) this.root.scrollLeft += b - box.right + 28
  }
  /** A pane opens where the cursor already is. In one too narrow for the page, the text comes before the margin. */
  arrive() {
    this.centerText()
    const { head } = this.view.state.selection
    if (head > 1) this.reveal(head)
  }
  /** Where the page is wider than its pane, put the text column in the middle of it. */
  centerText() {
    const { root } = this
    if (root.scrollWidth <= root.clientWidth) return
    const { zoom } = this.ctl.metrics, { left, right } = this.ctl.env.doc().styles.action
    const text = this.canvas.getBoundingClientRect().left - root.getBoundingClientRect().left + left * PX * zoom
    root.scrollLeft += text - Math.max(28, (root.clientWidth - (right - left) * PX * zoom) / 2)
  }
  private scrolled = () => { if (this.popup.open) { const r = this.anchorRect(); if (r.bottom < 0 || r.top > innerHeight) this.popup.close() } }
  private desk = (e: MouseEvent) => {
    this.mouse = true
    addEventListener('mouseup', () => { this.mouse = false }, { once: true })
    if (e.target === this.root || e.target === this.zoomBox) { e.preventDefault(); this.focus() }
  }
  focus() { this.ctl.active = this; this.view.focus() }

  /* ── Keyboard ──────────────────────────────────────────────────────── */

  private key(e: KeyboardEvent, run: (c: import('prosemirror-state').Command) => boolean): boolean {
    if (this.view.composing || e.isComposing || e.keyCode === 229) return false
    const { ctl } = this
    const plain = !e.metaKey && !e.ctrlKey && !e.altKey
    // Fast typists press Return before the list has caught up with the last letter.
    if (this.queued && plain && (e.key === 'Enter' || e.key === 'Tab')) { cancelAnimationFrame(this.queued); this.queued = 0; this.suggest() }
    if (this.popup.open && plain) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { this.popup.move(e.key === 'ArrowDown' ? 1 : -1); return true }
      if (e.key === 'Escape') { this.dismissed = this.picking ? '' : this.offering; this.popup.close(); this.picking = false; return true }
      if ((e.key === 'Enter' && !e.shiftKey) || (e.key === 'Tab' && !e.shiftKey)) {
        const pick = this.popup.items[this.popup.active >= 0 ? this.popup.active : e.key === 'Tab' && !this.picking && (here(ctl.state)?.text || here(ctl.state)?.type === 'character') ? 0 : -1]
        if (pick) { pick.run(e.key === 'Enter' ? 'enter' : 'tab'); return true }
        this.popup.close()
        if (this.picking) { this.picking = false; return true }
      }
      if (this.picking && e.key.length === 1) {
        const p = PICKS.find(x => x.key === e.key.toUpperCase())
        this.popup.close(); this.picking = false
        if (p) { run(edit.setType(p.type, { outline: p.outline })); return true }
      }
    }
    if (plain && e.key === 'Enter') {
      if (e.shiftKey) return run(edit.softBreak)
      const l = here(ctl.state)
      if (l && ctl.state.selection.empty) {
        const x = expandMacro(ctl.env, ctl.state, l.text.slice(0, l.offset), l.start + l.offset)
        if (x) this.dispatch(closeHistory(x))
      }
      return run(edit.enter(ctl.env, () => this.pick()))
    }
    if (plain && e.key === 'Tab') {
      if (this.letTabOut) { this.letTabOut = false; return false }
      const l = here(ctl.state)
      if (!e.shiftKey && l?.type === 'character' && l.text.trim() && !l.text.includes('(') && l.offset === l.text.length && ctl.state.selection.empty && app().prefs.tabAfterName === 'extension') {
        this.dispatch(ctl.state.tr.insertText(l.text.endsWith(' ') ? '(' : ' (').scrollIntoView())
        this.suggestSoon()
        return true
      }
      run(edit.tab(ctl.env, e.shiftKey ? -1 : 1))
      return true
    }
    if (e.key === 'Escape') {
      this.letTabOut = true
      // The editor marks every Escape as handled, so the window never hears this one.
      if (plain && app().focus) useApp.setState({ focus: false })
      return false
    }
    if (e.key !== 'Shift') this.letTabOut = false
    const word = isMac ? e.altKey : e.ctrlKey
    if ((e.key === 'Backspace' || e.key === 'Delete') && !(isMac && e.metaKey)) return ctl.deleteKey(e.key === 'Backspace' ? -1 : 1, word ? 'word' : 'char')
    if (isMac && e.metaKey && e.key === 'Backspace') {
      const { $from, empty } = ctl.state.selection
      if (empty && $from.parentOffset > 0) { this.dispatch(ctl.state.tr.delete($from.start(), $from.pos).scrollIntoView()); return true }
      return ctl.deleteKey(-1, 'char')
    }
    if (isMac && e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'h' || e.key === 'd')) return ctl.deleteKey(e.key === 'h' ? -1 : 1, 'char')
    if ((isMac ? e.metaKey : e.ctrlKey) && !e.altKey && !e.shiftKey && e.key === 'a') return ctl.run('edit.selectAll')
    const id = commandForKey(e)
    if (!id) return false
    ctl.active = this
    ctl.run(id)
    return true
  }

  /* ── Suggestions ───────────────────────────────────────────────────── */

  /** The line and the part of it the open list is about; Escape silences that part only. */
  private offering = ''
  private lineKey() { const l = here(this.ctl.state); return l ? l.attrs.id + l.type : '' }
  private anchorRect() { return this.view.coordsAtPos(this.view.state.selection.head) }
  private queued = 0
  private suggestSoon() { this.queued ||= requestAnimationFrame(() => { this.queued = 0; this.suggest() }) }
  private suggest() {
    if (this.picking) return
    const { state } = this.ctl
    const l = here(state)
    const eligible = l && state.selection.empty && (l.type === 'scene' || l.type === 'character' || l.type === 'transition')
    if (!eligible || !app().prefs.autocomplete || !this.view.hasFocus() || l.offset !== l.text.length) { this.popup.close(); this.dismissed = eligible ? this.dismissed : ''; return }
    const typed = l.text.slice(0, l.offset)
    // Pagination may lag a frame behind; ranking only needs a document whose elements match the screen.
    this.ctl.flush()
    const off = app().prefs.suggestOff
    const list = suggest(this.ctl.env.doc(), l.attrs.id, l.type, typed).filter(s => !off.includes(s.kind))
    const word = (s: Suggestion) => typed.slice(s.replaceFrom).trim()
    if (!list.length) { this.popup.close(); return }
    this.offering = this.lineKey() + list[0].kind
    if (this.dismissed === this.offering) { this.popup.close(); return }
    const known = list.some(s => word(s) && s.label === word(s).toUpperCase()) || this.complete(l.type, typed, list[0])
    const items: PopupItem[] = list.map(s => ({ label: s.label, run: how => this.accept(s, how) }))
    // Return is only claimed once something has been typed toward a suggestion and is not already a full entry.
    this.popup.show(items, word(list[0]) ? (known ? -1 : 0) : list[0].guess && (list[0].kind !== 'character' || app().prefs.guessSpeaker) ? 0 : -1, this.anchorRect(), 'Suggestions')
  }
  /** Already a name, transition or heading in its own right. */
  private complete(type: ElementType, typed: string, first: Suggestion): boolean {
    const doc = this.ctl.env.doc()
    const t = typed.trim().toUpperCase()
    if (type === 'scene') {
      const word = typed.slice(first.replaceFrom).trim().toUpperCase(), own = here(this.ctl.state)!.attrs.id
      if (!word) return false
      if (first.kind === 'time' || first.kind === 'sublocation') { if (isTimeOfDay(word, doc.smart.times)) return true }
      else if (first.kind === 'intro') return doc.smart.intros.some(x => x.toUpperCase() === word)
      if (doc.smart.locations.some(x => x.toUpperCase() === word)) return true
      return doc.elements.some(e => {
        if (e.type !== 'scene' || e.id === own) return false
        const h = parseHeading(e.runs.map(r => r.text).join(''), doc.smart.times)
        return h.location === word || h.sublocation === word || `${h.location} - ${h.sublocation}` === word
      })
    }
    if (type === 'transition') return doc.smart.transitions.some(x => x.toUpperCase() === t)
    if (type === 'character') {
      if (doc.smart.characters.some(x => x.toUpperCase() === t) || doc.characters.some(c => c.name.toUpperCase() === t)) return true
      const own = here(this.ctl.state)!.attrs.id
      return doc.elements.some(e => e.type === 'character' && e.id !== own && e.runs.map(r => r.text).join('').replace(/\s*\(.*$/, '').trim().toUpperCase() === t)
    }
    return false
  }
  private accept(s: Suggestion, how: 'enter' | 'tab' | 'click') {
    const { state } = this.ctl
    const l = here(state)
    this.popup.close()
    if (!l) return
    const from = l.start + s.replaceFrom
    this.dispatch(ownStep(state.tr.replaceWith(from, l.start + l.offset, schema.text(s.insert, state.selection.$from.marks())).scrollIntoView()))
    // A cue, a transition or a heading with its time is finished once chosen, so Return carries straight on to the next element.
    if (how === 'enter' && (s.kind === 'time' || s.kind === 'character' || s.kind === 'transition' || s.kind === 'extension')) edit.enter(this.ctl.env)(this.ctl.state, tr => this.dispatch(tr))
    if (how === 'click') this.view.focus()
  }
  private pick() {
    const type = here(this.ctl.state)?.type, { doc } = this.ctl.state
    requestAnimationFrame(() => {
      // Already typing: a list opening now would take the next letters for its own shortcuts.
      if (this.ctl.state.doc !== doc) return
      this.picking = true
      this.popup.show(PICKS.map(p => ({ label: elementLabel(p), hint: p.key, run: () => {
        this.picking = false; this.popup.close()
        edit.setType(p.type, { outline: p.outline })(this.ctl.state, tr => this.dispatch(tr))
        this.view.focus()
      } })), Math.max(0, PICKS.findIndex(p => p.type === (type === 'scene' ? 'action' : 'scene'))), this.anchorRect(), 'Change element')
    })
  }

  /* ── Clipboard ─────────────────────────────────────────────────────── */

  private copy(e: Event, cut: boolean): boolean {
    const data = (e as ClipboardEvent).clipboardData
    const { state } = this.ctl
    if (!data || state.selection.empty) return false
    const slice = state.selection.content()
    e.preventDefault()
    data.clearData()
    const clean = cleanMarks(slice)
    data.setData(MIME, JSON.stringify(slice.toJSON()))
    data.setData('text/plain', plainText(this.ctl.env.doc(), clean))
    const box = document.createElement('div')
    box.append(DOMSerializer.fromSchema(schema).serializeFragment(clean.content))
    box.querySelectorAll('[data-id]').forEach(n => n.removeAttribute('data-id'))
    data.setData('text/html', `<div data-goldenrod>${box.innerHTML}</div>`)
    if (cut) edit.deleteRange(state, tr => this.dispatch(tr.setMeta('uiEvent', 'cut')))
    return true
  }
  private paste(e: ClipboardEvent): boolean {
    const data = e.clipboardData
    if (!data) return false
    const plainOnly = (this.view as any).input?.shiftKey
    const own = !plainOnly && data.getData(MIME)
    const slice = own ? readSlice(own) : null
    if (slice) { this.dispatch(ownStep(pasteSlice(this.ctl.state, adopt(cleanMarks(slice), this.ctl.env.doc())).setMeta('paste', true).setMeta('uiEvent', 'paste'))); return true }
    const text = data.getData('text/plain').replace(/[\u200b\u2060\ufeff]/g, ''), html = plainOnly ? '' : data.getData('text/html')
    const type = here(this.ctl.state)?.type ?? 'action'
    const put = (els: import('@core/model').ScriptElement[]) => {
      if (els.length) this.dispatch(ownStep(pasteElements(this.ctl.env, this.ctl.state, els).setMeta('paste', true).setMeta('uiEvent', 'paste')))
    }
    const lines = html ? htmlToLines(html) : []
    if (lines.length === 1) { put(classify(lines, type)); return true }
    if (text.trim()) {
      if (!/\n/.test(text.trim())) { put(classify([{ runs: [{ text: text.replace(/[\r\n]+/g, '') }], blankBefore: false }], type)); return true }
      void textToElements(text, type).then(els => put(lines.length && els.every(x => x.type === 'action') ? classify(lines, type) : els))
      return true
    }
    if (lines.length) { put(classify(lines, type)); return true }
    return !!data.files.length
  }

  /** Script text dragged in from another window or the other pane arrives whole, as a copy. */
  private dropIn(e: DragEvent): boolean {
    const own = e.dataTransfer?.getData(MIME), slice = own ? readSlice(own) : null
    const at = slice && this.view.posAtCoords({ left: e.clientX, top: e.clientY })
    if (!slice || !at) return false
    const { state } = this.ctl
    const there = state.apply(state.tr.setSelection(TextSelection.near(state.doc.resolve(at.pos))))
    this.dispatch(ownStep(pasteSlice(there, adopt(cleanMarks(slice), this.ctl.env.doc())).setMeta('uiEvent', 'drop')))
    e.preventDefault()
    this.view.focus()
    return true
  }

  /** For tests: rendered line count of each element. */
  domLines(): Map<string, number> {
    const out = new Map<string, number>()
    for (const l of indexDoc(this.view.state.doc).lines) {
      const dom = this.view.nodeDOM(l.pos) as HTMLElement
      let h = 0
      const pb = dom.querySelectorAll<HTMLElement>('.gr-pb')
      pb.forEach(b => { h += b.getBoundingClientRect().height })
      out.set(l.node.attrs.id, Math.round((dom.getBoundingClientRect().height - h) / this.ctl.metrics.zoom / parseFloat(getComputedStyle(dom).lineHeight)))
    }
    return out
  }
  caretAt(id: string, offset: number) {
    const l = indexDoc(this.ctl.state.doc).byId.get(id)
    if (l) this.dispatch(this.ctl.state.tr.setSelection(TextSelection.create(this.ctl.state.doc, l.pos + 1 + Math.min(offset, l.node.content.size))))
  }
  destroy() {
    cancelAnimationFrame(this.queued)
    this.root.removeEventListener('mousedown', this.desk)
    this.root.removeEventListener('scroll', this.scrolled)
    this.popup.destroy()
    this.view.destroy()
    this.zoomBox.remove()
  }
}
