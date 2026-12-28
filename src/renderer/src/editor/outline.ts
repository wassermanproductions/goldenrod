/** Outline text stands between the lines of the page but takes no room in print. This works out how far it pushes the paper apart. */
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from 'prosemirror-state'
import { styleOf, type ScriptDocument } from '@core/model'
import { columnsFor, wrapRuns, type LaidLine, type Layout } from '@core/layout'
import { lineAttrs } from './schema'
import { indexDoc, type Line } from './convert'

/** `rows` of extra room, before whatever is printed at row `at`. */
export interface Inset { at: number; rows: number }
export interface OutlineRoom {
  pages: Inset[][]
  /** First printed element, when outline text stands above it. */
  lead: string | null
}

export const bottomRow = (lines: LaidLine[], side?: 'left' | 'right') => {
  let b = 0
  for (const l of lines) if (l.kind === 'text' && (!side || l.dual === side)) b = Math.max(b, l.row + (l.type?.lineSpacing || 1))
  return b
}

export function outlineRoom(doc: ScriptDocument, layout: Layout, shown: boolean): OutlineRoom {
  const pages: Inset[][] = layout.pages.map(() => [])
  if (!doc.elements.some(e => e.type === 'outline')) return { pages, lead: null }
  const starts = new Map<string, { page: number; row: number }>()
  layout.pages.forEach((p, page) => { for (const l of p.lines) if (l.kind === 'text' && l.elementId && !starts.has(l.elementId)) starts.set(l.elementId, { page, row: l.row }) })
  const opening = new Set(layout.breaks.filter(b => !b.offset).map(b => b.elementId))
  const put = (page: number, at: number, rows: number) => { if (shown && rows) pages[page]?.push({ at, rows }) }
  let rows = 0, waiting = false, printed = false, lead: string | null = null
  doc.elements.forEach((e, i) => {
    const s = styleOf(doc, e)
    if (e.type === 'outline') {
      // Struck text is on screen too, so it counts here.
      const lines = wrapRuns(e.runs.map(r => (r.change ? { ...r, change: undefined } : r)), columnsFor(s), s.caps).length
      rows += (i ? s.spaceBefore : 0) + lines * (s.lineSpacing || 1)
      waiting = true
      return
    }
    const at = starts.get(e.id)
    if (waiting && at) {
      if (!printed) { lead = e.id; put(at.page, at.row, rows + (e.dual ? doc.styles.character : s).spaceBefore) }
      else if (at.page && opening.has(e.id)) put(at.page - 1, bottomRow(layout.pages[at.page - 1].lines), rows)
      else put(at.page, at.row, rows)
      rows = 0
      waiting = false
    }
    printed = true
  })
  if (waiting) put(pages.length - 1, bottomRow(layout.pages[pages.length - 1].lines), rows)
  return { pages, lead }
}

/** Whether outline text is hidden, kept in the editing state so commands can step around lines nobody can see. */
const hiddenKey = new PluginKey<boolean>('gr-outline')
export const outlinePlugin = (hidden: boolean) => new Plugin<boolean>({ key: hiddenKey, state: { init: () => hidden, apply: (tr, v) => tr.getMeta(hiddenKey) ?? v } })
export const outlineHidden = (state: EditorState) => !!hiddenKey.getState(state)
const isOutline = (l: Line | undefined) => !!l && lineAttrs(l.node).type === 'outline'
export const inOutline = (state: EditorState) => lineAttrs(state.selection.$head.parent).type === 'outline'

/** The nearest line in one direction that can be seen. */
export function neighbor(state: EditorState, index: number, dir: 1 | -1): Line | undefined {
  const { lines } = indexDoc(state.doc), hidden = outlineHidden(state)
  let i = index + dir
  while (hidden && isOutline(lines[i])) i += dir
  return lines[i]
}

/** Hide or show outline text. A cursor inside it moves to the nearest script line; null when there is none. */
export function hideOutline(state: EditorState, hidden: boolean): Transaction | null {
  const tr = state.tr.setMeta(hiddenKey, hidden).setMeta('addToHistory', false)
  if (!hidden || !inOutline(state)) return tr
  const { lines } = indexDoc(state.doc), pos = state.selection.$head.before()
  const at = lines.findIndex(l => l.pos === pos)
  const next = lines.slice(at).find(l => !isOutline(l)), to = next ?? lines.slice(0, at).reverse().find(l => !isOutline(l))
  return to ? tr.setSelection(TextSelection.create(state.doc, to.pos + 1 + (next ? 0 : to.node.content.size))) : null
}
