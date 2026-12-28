import { describe, expect, it } from 'vitest'
import { el, newDocument, textOf, type ScriptElement } from '@core/model'
import { parseFountain, parseInline, serializeFountain, writeInline } from '@core/formats/fountain'
import { emphasis, outlineOf, randomScript } from './helpers'

const trip = (elements: ScriptElement[], extra = {}) => parseFountain(serializeFountain(newDocument({ elements, ...extra })))

describe('fountain reading', () => {
  it('reads a small script', () => {
    const d = parseFountain(`Title:
    _**NIGHT FERRY**_
    A Crossing
Credit: Written by
Author: R. Vale
Source: Based on a rumor
Draft date: 5/1/2031
Contact:
\tVale House
\t555-0100
Format: A4

FADE IN:

INT. PILOT HOUSE - NIGHT #12A#

= Orla finds the key.

Rain. *Real* rain.
It hits **hard**.

ORLA
(to herself)
Where did you put it?
  
Beck?

@McAvoy (O.S.)
Behind you.

BECK ^
Behind you!

CUT TO:

.THE HOLD

>Slow push in

> THE END <

~Row, row

===

# ACT TWO

## Sequence: The Hold

!INT. IS NOT A HEADING HERE
`)
    expect(d.titlePage).toMatchObject({ title: 'NIGHT FERRY\nA Crossing', credit: 'Written by', author: 'R. Vale', basedOn: 'Based on a rumor', date: '5/1/2031', contact: 'Vale House\n555-0100', notes: 'Format: A4', visible: true })
    expect(d.title).toBe('NIGHT FERRY A Crossing')
    expect(outlineOf(d)).toEqual([
      'action: FADE IN:', 'scene: INT. PILOT HOUSE - NIGHT', 'action: Rain. Real rain.\nIt hits hard.', 'character: ORLA', 'parenthetical: (to herself)', 'dialogue: Where did you put it?\n\nBeck?',
      'character:left: McAvoy (O.S.)', 'dialogue:left: Behind you.', 'character:right: BECK', 'dialogue:right: Behind you!', 'transition: CUT TO:', 'scene: THE HOLD', 'transition: Slow push in', 'action: THE END', 'lyrics: Row, row', 'act: ACT TWO', 'action: INT. IS NOT A HEADING HERE'])
    expect(d.elements[1].scene).toEqual({ number: '12A', summary: 'Orla finds the key.' })
    expect(d.elements[13].align).toBe('center')
    expect(d.elements[15].pageBreak).toBe(true)
    expect(d.elements[16].bookmark).toBe('Sequence: The Hold')
  })

  it('does not mistake an opening transition for a title page', () => {
    expect(parseFountain('FADE IN:\n\nEXT. PIER - DAY\n\nFog.').titlePage.visible).toBe(false)
  })

  it('drops the boneyard and anchors notes', () => {
    const d = parseFountain('A gull lands. [[Real gull?]] It stays.\n\n/* cut\n\nEXT. NOWHERE - DAY\n*/\n\nBeck waits.\n\n[[Too slow\n  \nhere?]]')
    expect(outlineOf(d)).toEqual(['action: A gull lands. It stays.', 'action: Beck waits.'])
    expect(d.notes.map(n => n.text)).toEqual(['Real gull?', 'Too slow\n\nhere?'])
    expect(d.elements[0].runs.find(r => r.note)?.text).toBe('lands.')
    expect(d.elements[1].runs.find(r => r.note)?.note).toBe(d.notes[1].id)
  })

  it('needs a line beneath a cue', () => {
    expect(outlineOf(parseFountain('BOOM\n\nSilence.\n\nORLA\nHi.'))).toEqual(['action: BOOM', 'action: Silence.', 'character: ORLA', 'dialogue: Hi.'])
  })

  it.each(['', '\n\n\n', '[[', '/*', '*/', '@', '~', '>', '<', '#', '=', '===', '!', '.', '[[a\n\nb]]', '***', '^', 'A ^\nb', 'Title:', '\\', '(', 'ORLA\n(', '@\n(\n', '\u0000'])('never fails on %j', s => {
    expect(() => serializeFountain(parseFountain(s))).not.toThrow()
  })

  it('handles Windows line ends and a byte-order mark', () => {
    expect(outlineOf(parseFountain('\ufeffINT. A - DAY\r\n\r\nORLA\r\nHi.\r\n'))).toEqual(['scene: INT. A - DAY', 'character: ORLA', 'dialogue: Hi.'])
  })
})

describe('emphasis', () => {
  it.each([
    ['*i* **b** ***bi*** _u_', 'i|i  b|b  bi|bi  u|u'], ['_**x** y_', 'x|bu  y|u'], ['5 * 3 * 2', '5 * 3 * 2'], ['a * b*', 'a * b*'], ['**open', '**open'], ['\\*no\\*', '*no*'], ['**a *b* c**', 'a |b b|bi  c|b'], ['*a**b***', 'a|i b|bi'],
  ])('%s', (src, want) => {
    const got = parseInline(src).map(r => { const f = (r.b ? 'b' : '') + (r.i ? 'i' : '') + (r.u ? 'u' : ''); return f ? `${r.text}|${f}` : r.text }).join('')
    const loose = (s: string) => s.replace(/[\s]+/g, '')
    expect(loose(got)).toBe(loose(want))
  })
  it('keeps spaces outside markers', () => {
    expect(writeInline([{ text: 'a' }, { text: ' bold ', b: true }, { text: 'z' }])).toBe('a **bold** z')
  })
  it('stays quick on a wall of markers', () => {
    const t = performance.now()
    parseInline('*a _b '.repeat(5000)); parseInline('*a _b '.repeat(150)); parseInline('*'.repeat(50000))
    expect(performance.now() - t).toBeLessThan(400)
  })
})

describe('fountain round trip', () => {
  it('keeps awkward but real elements', () => {
    const list = [
      el('action', 'Title: not a title page'), el('scene', '...somewhere', { scene: {} }), el('scene', 'INT. HOUSE #4#', { scene: { number: '7' } }), el('scene', 'INT. HALL #9#', { scene: {} }),
      el('character', 'Mc Fee'), el('dialogue', '(not a direction) he said'), el('dialogue', '~wave~'), el('dialogue', '==='), el('character', 'ORLA'), el('action', 'She never speaks.'),
      el('dialogue', 'Whose line is this?'), el('transition', 'CUT TO:'), el('transition', 'to black <'), el('action', 'CUT TO:'), el('action', 'ANGLE ON THE KEY'), el('shot', 'ANGLE ON THE KEY'), el('action', 'BANG\nBANG'), el('act', 'ACT TWO'),
    ]
    const back = trip(list)
    expect(outlineOf(back)).toEqual(list.map(e => `${e.type}: ${textOf(e)}`))
    expect(back.elements[2].scene?.number).toBe('7')
    expect(back.elements[3].scene?.number).toBeUndefined()
  })

  it('keeps notes, summaries, bookmarks and the title page', () => {
    const n = (id: string, text: string, general = false) => ({ id, title: '', text, category: '', color: '#ffd479', author: '', createdAt: '', updatedAt: '', resolved: false, ...(general ? { general } : {}) })
    const d = trip([el('scene', 'EXT. PIER - DAY', { scene: { summary: 'One.\nTwo *stars*.' }, bookmark: 'Seq' }), el('action', '', { runs: [{ text: 'The ' }, { text: 'gull', b: true, note: 'a' }, { text: ' waits.' }] })],
      { notes: [n('a', 'Which?\n\nThis?'), n('g', 'Overall', true)], titlePage: { ...newDocument().titlePage, title: 'A*B_C', author: 'X\nY', visible: true } })
    expect(d.elements[0].scene?.summary).toBe('One.\nTwo *stars*.')
    expect(d.elements[0].bookmark).toBe('Seq')
    expect(d.notes.map(x => [x.text, !!x.general])).toEqual([['Overall', true], ['Which?\n\nThis?', false]])
    expect(d.elements[1].runs).toEqual([{ text: 'The ' }, { text: 'gull', b: true, note: d.notes[1].id }, { text: ' waits.' }])
    expect(d.titlePage).toMatchObject({ title: 'A*B_C', author: 'X\nY' })
  })

  it('omits deleted text', () => {
    const e = el('action', '', { runs: [{ text: 'In' }, { text: 'visible', change: { kind: 'del', author: '', at: '' } }] })
    expect(serializeFountain(newDocument({ elements: [e] }))).toBe('In\n')
  })

  it('loses no type, word, emphasis, number or pairing in 400 random scripts', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const a = randomScript(seed), text = serializeFountain(a), b = parseFountain(text)
      expect(outlineOf(b), `seed ${seed}\n${text}`).toEqual(outlineOf(a))
      expect(b.elements.map(emphasis), `seed ${seed}\n${text}`).toEqual(a.elements.map(emphasis))
      expect(b.elements.map(e => e.scene?.number ?? '')).toEqual(a.elements.map(e => e.scene?.number ?? ''))
      expect(b.elements.map(e => !!e.pageBreak)).toEqual(a.elements.map(e => !!e.pageBreak))
      expect(serializeFountain(b)).toBe(text)
    }
  })
})
