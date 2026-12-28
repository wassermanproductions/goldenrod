import { describe, expect, it } from 'vitest'
import { EditorState, TextSelection } from 'prosemirror-state'
import { history, undo } from 'prosemirror-history'
import { el, type ScriptElement } from '@core/model'
import { sampleScript } from '@core/sample'
import { docToElements, elementsToDoc, indexDoc, liveToNode, nodeToLive } from '../../../src/renderer/src/editor/convert'
import { externalTransaction } from '../../../src/renderer/src/editor/diff'
import { schema } from '../../../src/renderer/src/editor/schema'

const change = { kind: 'ins' as const, author: 'Ana', at: '2026-01-01T00:00:00Z' }
const rich: ScriptElement[] = [
  { id: 'a', type: 'scene', runs: [{ text: 'INT. BARN - DAY' }], scene: { number: '4A', color: '#fff000', summary: 'x', silent: ['OTTO'], omitted: [el('action', 'gone')] }, bookmark: 'Start', pageBreak: true },
  { id: 'b', type: 'action', align: 'center', revDeleted: 2, runs: [{ text: 'One ', b: true, i: true, u: true, s: true }, { text: 'two', color: '#112233', highlight: '#ffee00', rev: 3, note: 'n1', tags: ['t2', 't1'] }, { text: ' three\nfour', change }] },
  { id: 'c', type: 'dialogue', runs: [{ text: 'Second' }], alts: [[{ text: 'First', b: true }], [{ text: 'Second' }]], altIndex: 1 },
  { id: 'd', type: 'character', runs: [{ text: 'OTTO' }], dual: 'left' }, { id: 'e', type: 'dialogue', runs: [{ text: 'Hi' }], dual: 'left' },
  { id: 'f', type: 'character', runs: [{ text: 'IDA' }], dual: 'right' }, { id: 'g', type: 'dialogue', runs: [], dual: 'right' },
  { id: 'h', type: 'character', runs: [{ text: 'PIP' }], dual: 'left' }, { id: 'i', type: 'character', runs: [{ text: 'LU' }], dual: 'right' },
  { id: 'j', type: 'action', runs: [] },
]
const copy = <T,>(x: T): T => structuredClone(x)
/** Rebuild through JSON so no cache can answer. */
const cold = (els: ScriptElement[]) => docToElements(schema.nodeFromJSON(elementsToDoc(copy(els)).toJSON()))

describe('conversion', () => {
  it('round-trips every attribute and mark', () => { expect(cold(rich)).toEqual(rich); elementsToDoc(rich).check() })
  it('round-trips the sample script', () => { const e = sampleScript().elements; expect(cold(e)).toEqual(copy(e)) })
  it('keeps object identity for untouched elements', () => {
    const doc = elementsToDoc(rich)
    docToElements(doc).forEach((e, i) => expect(e).toBe(rich[i]))
    const s = EditorState.create({ doc }), l = indexDoc(doc).byId.get('j')!
    const out = docToElements(s.apply(s.tr.insertText('x', l.pos + 1)).doc)
    out.slice(0, -1).forEach((e, i) => expect(e).toBe(rich[i]))
    expect(out.at(-1)!.runs).toEqual([{ text: 'x' }])
  })
  it('shows an unpaired dual side as plain lines', () => {
    const doc = elementsToDoc([el('character', 'A', { dual: 'left' }), el('action', 'b'), el('character', 'C', { dual: 'right' })])
    expect(doc.childCount).toBe(3)
    expect(docToElements(doc).some(e => e.dual)).toBe(false)
  })
  it('maps live offsets around struck text', () => {
    const d = { ...change, kind: 'del' as const }
    const n = elementsToDoc([{ id: 'x', type: 'action', runs: [{ text: 'ab' }, { text: 'XX', change: d }, { text: 'cd' }] }]).firstChild!
    expect([0, 1, 2, 3, 4].map(i => liveToNode(n, i))).toEqual([0, 1, 4, 5, 6])
    expect([0, 1, 2, 3, 4, 5, 6].map(i => nodeToLive(n, i))).toEqual([0, 1, 2, 2, 2, 3, 4])
  })
})

describe('changes from outside', () => {
  const start = (els: ScriptElement[], id: string, off: number) => {
    const doc = elementsToDoc(els)
    return EditorState.create({ doc, plugins: [history()], selection: TextSelection.create(doc, indexDoc(doc).byId.get(id)!.pos + 1 + off) })
  }
  const caretId = (s: EditorState) => [s.selection.$head.parent.attrs.id, s.selection.$head.parentOffset]
  const apply = (s: EditorState, next: ScriptElement[]) => { const tr = externalTransaction(s, next); return tr ? s.apply(tr) : s }

  it('does nothing when nothing changed', () => expect(externalTransaction(start(rich, 'b', 2), copy(rich))).toBeNull())
  it('patches attributes and text in place, keeping the caret and the other nodes', () => {
    const s = start(rich, 'b', 6), next = copy(rich)
    next[0].scene!.number = '9'; next[2].runs = [{ text: 'Second!' }]; next[2].alts![1] = [{ text: 'Second!' }]
    const t = apply(s, next)
    expect(docToElements(t.doc)).toEqual(next)
    expect(caretId(t)).toEqual(['b', 6])
    expect(t.doc.child(1)).toBe(s.doc.child(1))
    let u = t; undo(t, tr => { u = t.apply(tr) })
    expect(docToElements(u.doc)).toEqual(rich)
  })
  it('follows the caret through reordering, insertion and removal', () => {
    const els = ['p', 'q', 'r', 's', 't'].map(id => ({ id, type: 'action' as const, runs: [{ text: 'text ' + id }] }))
    const [p, q, r, s, t] = els
    for (const order of [[r, p, q, s, t], [t, s, r, q, p], [q, r], [p, el('action', 'new'), r, s, el('scene', 'EXT. X', { scene: {} }), t], [r]]) {
      const out = apply(start(els, 'r', 3), order as ScriptElement[])
      expect(docToElements(out.doc)).toEqual(order)
      expect(caretId(out)).toEqual(['r', 3])
    }
  })
  it('survives random edits', () => {
    let seed = 5; const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n
    let s = start(copy(rich), 'b', 1), cur = copy(rich)
    for (let k = 0; k < 200; k++) {
      const next = copy(cur), i = rnd(next.length)
      const op = rnd(4)
      if (op === 0 && next.length > 2) next.splice(i, 1)
      else if (op === 1) next.splice(i, 0, el('action', 'n' + k))
      else if (op === 2) next[i].runs = [{ text: 'z' + k }, { text: 'tail', b: true }]
      else next.splice(rnd(next.length), 0, ...next.splice(i, 1 + rnd(3)))
      next.forEach(e => { delete e.alts; delete e.altIndex })
      s = apply(s, next); s.doc.check()
      const want = docToElements(elementsToDoc(copy(next)))
      expect(docToElements(s.doc)).toEqual(want)
      cur = copy(want)
    }
  })
})
