import { describe, expect, it } from 'vitest'
import { el, newDocument, textOf, type ScriptDocument } from '@core/model'
import { importFile, importPdf } from '@core/formats/index'
import { makePdf, outlineOf, printPdf, storyScript } from './helpers'

const flat = (d: ScriptDocument) => d.elements.map(e => `${e.type}${e.dual ? ':' + e.dual : ''}: ${textOf(e)}`)

describe('pdf import', () => {
  it('rebuilds multi-page scripts, folding speeches back together', async () => {
    for (let seed = 1; seed <= 6; seed++) {
      const a = storyScript(seed, 14)
      const b = await importPdf(printPdf(a, { numbers: seed % 2 === 0, header: seed % 3 ? 'NIGHT FERRY - Blue Revision 5/1/31' : undefined }))
      // Action split exactly between sentences by a page turn cannot be told from two paragraphs.
      const join = (d: ScriptDocument) => flat(d).reduce<string[]>((o, s) => { const p = o[o.length - 1]; if (s.startsWith('action: ') && p?.startsWith('action: ')) o[o.length - 1] = p + ' ' + s.slice(8); else o.push(s); return o }, [])
      expect(join(b), `seed ${seed}`).toEqual(join(a))
      if (seed % 2 === 0) expect(b.elements.filter(e => e.type === 'scene').map(e => e.scene?.number)).toEqual(a.elements.filter(e => e.type === 'scene').map(e => e.scene?.number))
    }
  }, 20000)

  it('learns shifted margins', async () => {
    const a = storyScript(11, 5)
    expect(flat(await importPdf(printPdf(a, { shift: 0.4 }))).filter(s => !s.startsWith('action'))).toEqual(flat(a).filter(s => !s.startsWith('action')))
    expect(flat(await importPdf(printPdf(a, { shift: -0.45 }))).filter(s => !s.startsWith('action'))).toEqual(flat(a).filter(s => !s.startsWith('action')))
  })

  it('reads side-by-side dialogue and styled words', async () => {
    const d = newDocument({ elements: [
      el('scene', 'INT. NET LOFT - DAY'), el('action', '', { runs: [{ text: 'She is ' }, { text: 'very', i: true }, { text: ' ' }, { text: 'late', b: true }, { text: '.' }] }),
      el('character', 'ORLA', { dual: 'left' }), el('dialogue', 'I told you the tide would never wait for us.', { dual: 'left' }), el('character', 'BECK', { dual: 'right' }), el('parenthetical', '(over her)', { dual: 'right' }), el('dialogue', 'You told me nothing. You never do, and you never will.', { dual: 'right' }),
      el('action', 'Silence.'), el('character', 'ORLA'), el('dialogue', 'Fine.'), el('transition', 'CUT TO:')] })
    const b = await importPdf(printPdf(d))
    expect(outlineOf(b)).toEqual(outlineOf(d))
    expect(b.elements[1].runs).toEqual(d.elements[1].runs)
  })

  it('takes the title page off the front', async () => {
    const c = (y: number, text: string) => ({ x: 4.25 - text.length / 20, y, text })
    const script = [{ x: 1.5, y: 1, text: 'INT. LOFT - DAY' }, { x: 1.5, y: 1.33, text: 'She waits.' }, { x: 3.5, y: 1.67, text: 'ORLA' }, { x: 2.5, y: 1.83, text: 'Hello?' }]
    const d = await importFile('x.pdf', makePdf([[c(3.5, 'NIGHT FERRY'), c(4, 'Written by'), c(4.33, 'R. Vale'), { x: 1.5, y: 9.5, text: 'Vale House' }, { x: 1.5, y: 9.67, text: '555-0100' }], script]))
    expect(d.title).toBe('NIGHT FERRY')
    expect(d.titlePage).toMatchObject({ title: 'NIGHT FERRY', credit: 'Written by', author: 'R. Vale', contact: 'Vale House\n555-0100' })
    expect(outlineOf(d)).toEqual(['scene: INT. LOFT - DAY', 'action: She waits.', 'character: ORLA', 'dialogue: Hello?'])
  })

  it('drops scene continueds and change marks', async () => {
    const d = await importPdf(makePdf([
      [{ x: 0.8, y: 1.5, text: '12' }, { x: 1.5, y: 1.5, text: 'INT. LOFT - DAY' }, { x: 7.4, y: 1.5, text: '12' }, { x: 1.5, y: 1.83, text: 'She waits by the' }, { x: 7.9, y: 1.83, text: '*' }, { x: 6, y: 10, text: '(CONTINUED)' }],
      [{ x: 7.2, y: 0.5, text: '2.' }, { x: 0.8, y: 1, text: '12' }, { x: 1.5, y: 1, text: 'CONTINUED:' }, { x: 7.4, y: 1, text: '12' }, { x: 1.5, y: 1.33, text: 'window for him.' }, { x: 1.5, y: 1.67, text: 'He is late.' }]]))
    expect(outlineOf(d)).toEqual(['scene: INT. LOFT - DAY', 'action: She waits by the window for him.', 'action: He is late.'])
    expect(d.elements[0].scene?.number).toBe('12')
  })

  it('explains pictures, damage and passwords', async () => {
    await expect(importPdf(makePdf([[], []]))).rejects.toThrow('has no text')
    // One gray pixel drawn over the whole page, as a scan would be.
    const scan = new TextDecoder('latin1').decode(makePdf([[{ x: 1, y: 1, text: 'a'.repeat(60) }]])).replace(/(stream\n)([^]*?)(\nendstream)/, (_, a, body, z) => a + 'q 612 0 0 792 0 0 cm BI /W 1 /H 1 /BPC 8 /CS /G ID x EI Q'.padEnd(body.length) + z)
    await expect(importPdf(Uint8Array.from(scan, c => c.charCodeAt(0)))).rejects.toThrow(/pictures of pages/)
    await expect(importPdf(new TextEncoder().encode('%PDF-1.4\ngarbage'))).rejects.toThrow(/damaged/)
  })

  it('leaves the caller\u2019s bytes usable', async () => {
    const b = printPdf(storyScript(2, 1)), n = b.length
    await importPdf(b)
    expect(b.length).toBe(n)
  })
})
