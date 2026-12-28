/** ProseMirror schema for a script. Pure: usable without a DOM. */
import { Schema, type DOMOutputSpec, type Node } from 'prosemirror-model'
import { ELEMENT_TYPES, OUTLINE_KINDS, type ElementType, type OutlineKind, type Run, type SceneProps } from '@core/model'

export interface LineAttrs {
  id: string
  type: ElementType
  align: 'left' | 'center' | 'right' | null
  scene: SceneProps | null
  alts: Run[][] | null
  altIndex: number
  pageBreak: boolean
  bookmark: string | null
  revDeleted: number
  outline: OutlineKind | null
  custom: string | null
}
export interface ChangeAttrs { kind: 'ins' | 'del'; author: string; at: string }

const lineDOM = (node: Node): DOMOutputSpec => {
  const a = node.attrs as LineAttrs
  const dom: Record<string, string> = { 'data-id': a.id, 'data-type': a.type, class: 'gr-line' }
  // Names are not in the dictionary.
  if (a.type === 'character') dom.spellcheck = 'false'
  if (a.type === 'outline') dom['data-outline'] = String(a.outline ?? 'body')
  if (a.custom) dom['data-custom'] = a.custom
  if (a.align) dom['data-align'] = a.align
  if (a.scene?.number) dom['data-num'] = a.scene.number
  if (a.scene?.omitted) dom['data-omitted'] = ''
  if (a.pageBreak) dom['data-break'] = ''
  if (a.revDeleted) dom['data-revdel'] = String(a.revDeleted)
  return ['p', dom, 0]
}

const flag = (tag: string, others: { tag?: string; style?: string }[]) => ({
  parseDOM: [{ tag }, ...others] as any[],
  toDOM: (): DOMOutputSpec => [tag, 0],
})
const styleColor = (v: unknown) => (typeof v === 'string' && /^(#[0-9a-f]{3,8}|[a-z]+|rgba?\([\d\s.,%]+\))$/i.test(v) ? v : 'inherit')

export const schema = new Schema({
  nodes: {
    doc: { content: '(line|dual)+' },
    line: {
      content: 'text*',
      whitespace: 'pre',
      defining: true,
      attrs: {
        id: { default: '' }, type: { default: 'action' }, align: { default: null }, scene: { default: null },
        alts: { default: null }, altIndex: { default: 0 }, pageBreak: { default: false }, bookmark: { default: null },
        revDeleted: { default: 0 }, outline: { default: null }, custom: { default: null },
      },
      parseDOM: [
        {
          tag: 'p[data-type]',
          getAttrs: dom => {
            const type = (dom as HTMLElement).getAttribute('data-type') as ElementType
            const outline = OUTLINE_KINDS.find(k => String(k) === (dom as HTMLElement).getAttribute('data-outline'))
            return { type: ELEMENT_TYPES.includes(type) ? type : 'action', scene: type === 'scene' ? {} : null, outline: type === 'outline' && outline ? outline : null, custom: (dom as HTMLElement).getAttribute('data-custom') }
          },
        },
        ...['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'pre', 'td', 'div'].map(tag => ({ tag, priority: 10 })),
      ],
      toDOM: lineDOM,
    },
    dual: { content: 'dualColumn dualColumn', isolating: true, toDOM: () => ['div', { class: 'gr-dual' }, 0], parseDOM: [{ tag: 'div.gr-dual' }] },
    dualColumn: { content: 'line+', isolating: true, toDOM: () => ['div', { class: 'gr-col' }, 0], parseDOM: [{ tag: 'div.gr-col' }] },
    text: {},
  },
  marks: {
    note: { attrs: { id: {} }, inclusive: false, toDOM: m => ['span', { class: 'gr-note', 'data-note': m.attrs.id }, 0] },
    tag: { attrs: { id: {} }, inclusive: false, excludes: '', toDOM: m => ['span', { class: 'gr-tag', 'data-tag': m.attrs.id }, 0] },
    rev: { attrs: { id: {} }, inclusive: false, toDOM: m => ['span', { class: 'gr-rev', 'data-rev': String(m.attrs.id) }, 0] },
    highlight: { attrs: { color: {} }, toDOM: m => ['mark', { style: `background-color:${styleColor(m.attrs.color)}` }, 0] },
    color: { attrs: { color: {} }, toDOM: m => ['span', { class: 'gr-color', style: `color:${styleColor(m.attrs.color)}` }, 0] },
    bold: flag('strong', [{ tag: 'b' }, { style: 'font-weight=bold' }, { style: 'font-weight=700' }]),
    italic: flag('em', [{ tag: 'i' }, { style: 'font-style=italic' }]),
    underline: flag('u', [{ style: 'text-decoration=underline' }]),
    strike: flag('s', [{ tag: 'strike' }, { style: 'text-decoration=line-through' }]),
    change: {
      attrs: { kind: {}, author: { default: '' }, at: { default: '' } },
      inclusive: false,
      toDOM: m => [m.attrs.kind === 'del' ? 'del' : 'ins', { class: 'gr-change', title: `${m.attrs.kind === 'del' ? 'Deleted' : 'Added'} by ${m.attrs.author || 'unknown'}` }, 0],
    },
  },
})

export const N = schema.nodes
export const M = schema.marks
export const lineAttrs = (n: Node) => n.attrs as LineAttrs
export const isDeleted = (n: Node) => n.marks.some(m => m.type === M.change && m.attrs.kind === 'del')
