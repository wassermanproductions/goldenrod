import { EditorState, TextSelection, type Command, type Transaction } from 'prosemirror-state'
import { history } from 'prosemirror-history'
import { el, newDocument, textOf, type ElementType, type ScriptDocument, type ScriptElement } from '@core/model'
import { schema, lineAttrs } from '../../../src/renderer/src/editor/schema'
import { docToElements, elementsToDoc, indexDoc } from '../../../src/renderer/src/editor/convert'
import { normalizePlugin } from '../../../src/renderer/src/editor/normalize'
import { findPlugin } from '../../../src/renderer/src/editor/find'
import { trackTransaction } from '../../../src/renderer/src/editor/changes'
import { here, type EditorEnv } from '../../../src/renderer/src/editor/lines'
import { typeText } from '../../../src/renderer/src/editor/input'

export type Spec = [ElementType, string, Partial<ScriptElement>?]
/** A headless editor. In a spec's text, | marks the caret and two | the selection. */
export class Bench {
  state: EditorState
  doc: ScriptDocument
  prefs = { smartQuotes: false, autoCapitalize: true, highlightColor: '#ffe27a' }
  env: EditorEnv = { doc: () => this.doc, prefs: () => this.prefs, author: () => 'Ana', composing: () => false }
  now = '2026-01-01T10:00:00.000Z'
  constructor(specs: Spec[], doc: Partial<ScriptDocument> = {}) {
    const at: [string, number][] = []
    const elements = specs.map(([type, raw, extra]) => {
      const e = el(type, raw.replace(/\|/g, ''), { ...(type === 'scene' ? { scene: {} } : {}), ...extra })
      let n = 0
      for (let i = 0; i < raw.length; i++) if (raw[i] === '|') at.push([e.id, i - n++])
      return e
    })
    this.doc = newDocument({ elements, ...doc })
    const d = elementsToDoc(elements)
    const pos = ([id, o]: [string, number]) => indexDoc(d).byId.get(id)!.pos + 1 + o
    this.state = EditorState.create({ doc: d, schema, plugins: [history(), normalizePlugin(this.env), findPlugin()],
      selection: at.length ? TextSelection.create(d, pos(at[0]), pos(at[1] ?? at[0])) : TextSelection.atStart(d) })
  }
  dispatch = (tr: Transaction) => {
    if (this.doc.trackChanges) trackTransaction(tr, this.env.author(), this.now)
    this.state = this.state.apply(tr)
  }
  run(c: Command) { return c(this.state, this.dispatch) }
  type(text: string) {
    for (const ch of text) {
      const { from, to } = this.state.selection
      if (!typeText(this.env, () => this.state, this.dispatch, from, to, ch)) this.dispatch(this.state.tr.insertText(ch, from, to))
    }
  }
  get elements() { return docToElements(this.state.doc) }
  /** "type:text" per line, with | at the caret. */
  get view(): string[] {
    const l = here(this.state)
    return indexDoc(this.state.doc).lines.map(x => {
      const t = x.node.textContent
      const mark = l && l.pos === x.pos && this.state.selection.empty
      return `${lineAttrs(x.node).type}:${mark ? t.slice(0, l.offset) + '|' + t.slice(l.offset) : t}`
    })
  }
  get plain() { return this.elements.map(e => `${e.type}:${textOf(e)}`) }
  /** Text with tracked changes shown as +ins+ and -del-. */
  get tracked() { return this.elements.map(e => e.runs.map(r => (r.change ? (r.change.kind === 'ins' ? `+${r.text}+` : `-${r.text}-`) : r.text)).join('')) }
}
