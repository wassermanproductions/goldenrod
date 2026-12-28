import { describe, expect, it } from 'vitest'
import { Slice } from 'prosemirror-model'
import { newDocument, el, textOf, type ScriptElement } from '@core/model'
import { plainText, textToElements } from '../../../src/renderer/src/editor/clipboard'
import { elementsToDoc } from '../../../src/renderer/src/editor/convert'

const flat = (els: ScriptElement[]) => els.map(e => [e.type, textOf(e)])
const scene = [
  el('scene', 'INT. FERRY ENGINE ROOM - NIGHT'),
  el('action', 'Diesel light. Tamsin Rourke, 40s, grease to the elbow, listens to a cylinder through a broom handle.'),
  el('character', 'TAMSIN'), el('dialogue', 'It is not the pump. I know what the pump sounds like when it sulks.'),
  el('character', 'ODELL (O.S.)'), el('parenthetical', '(from the ladder)'), el('dialogue', 'Then what is it?'),
  el('action', 'A long metal groan travels the length of the hull and stops underneath their feet.'),
  el('transition', 'CUT TO:'),
]
const copied = (els: ScriptElement[]) => { const d = elementsToDoc(els); return plainText(newDocument({}), new Slice(d.content, 0, 0)) }

describe('pasting text that was wrapped somewhere else', () => {
  it('reads its own printed text back line for line', async () => {
    expect(flat(await textToElements(copied(scene), 'action'))).toEqual(flat(scene))
  })
  it.each([[0, 2], [1, 4], [2, 4], [2, 7], [4, 7], [2, 8]])('reads part of a scene (%i to %i)', async (a, b) => {
    expect(flat(await textToElements(copied(scene.slice(a, b)), scene[a].type))).toEqual(flat(scene.slice(a, b)))
  })
  it('joins mail-wrapped paragraphs and leaves lists alone', async () => {
    const mail = 'The tide has left a clean line on the stone, a full\nyard higher than yesterday, and nobody in the town\nwill say so.\n\nGulls argue over a glove.'
    expect((await textToElements(mail, 'action')).map(textOf)).toEqual(['The tide has left a clean line on the stone, a full yard higher than yesterday, and nobody in the town will say so.', 'Gulls argue over a glove.'])
    expect((await textToElements('rope\nlamp oil\na second pair of gloves for Odell\nchalk', 'action')).map(textOf)).toHaveLength(4)
  })
  it('drops invisible marks but keeps joined emoji', async () => {
    expect((await textToElements('\u200bOne\u2060 lamp.\n\n👩‍🚀 waves.', 'action')).map(textOf)).toEqual(['One lamp.', '👩‍🚀 waves.'])
  })
})
