import { describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { el, newDocument, textOf, type ScriptDocument, type ScriptElement } from '@core/model'
import {
  EXPORTS, decodeText, exportCorkBoard, exportFile, importFile, parseCorkBoard, parseDocx, parseText, serializeDocx, serializeHtml, serializeRtf, serializeText,
} from '@core/formats/index'
import { titleFromLines, wrap } from '@core/formats/shared'
import { rtfText } from '@core/formats/rtf'
import { emphasis, outlineOf, randomScript, storyScript } from './helpers'

const bytes = (s: string) => new TextEncoder().encode(s)
const upper = (d: ScriptDocument) => d.elements.map(e => `${e.type}${e.dual ? ':' + e.dual : ''}: ${['scene', 'character', 'transition', 'shot', 'act'].includes(e.type) ? textOf(e).toUpperCase() : textOf(e)}`)

describe('plain text', () => {
  it('exports standard columns', () => {
    const d = newDocument({ elements: [el('scene', 'int. loft - day'), el('action', 'She waits.'), el('character', 'Orla'), el('parenthetical', '(beat)'), el('dialogue', 'Not today and not tomorrow, whatever the harbor master says.'), el('transition', 'cut to:')] })
    expect(serializeText(d).split('\n')).toEqual(['INT. LOFT - DAY', '', 'She waits.', '', ' '.repeat(20) + 'ORLA', ' '.repeat(15) + '(beat)', ' '.repeat(10) + 'Not today and not tomorrow,', ' '.repeat(10) + 'whatever the harbor master says.', '', ' '.repeat(53) + 'CUT TO:', ''])
  })
  it('reads its own export back, numbers and all', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const a = storyScript(seed)
      a.numbering.enabled = seed % 2 === 0
      const b = parseText(serializeText(a))
      expect(upper(b), `seed ${seed}`).toEqual(upper(a))
      if (seed % 2 === 0) expect(b.elements.filter(e => e.type === 'scene').map(e => e.scene?.number)).toEqual(a.elements.filter(e => e.type === 'scene').map(e => e.scene?.number))
    }
  })
  it('sets and reads side-by-side dialogue', () => {
    const d = newDocument({ elements: [el('scene', 'INT. LOFT - DAY'), el('action', 'They talk at once.'), el('character', 'ORLA', { dual: 'left' }), el('dialogue', 'I told you the tide would never wait for either of us.', { dual: 'left' }), el('character', 'BECK', { dual: 'right' }), el('dialogue', 'You never told me anything of the sort.', { dual: 'right' }),
      el('action', 'Silence.'), el('character', 'ORLA'), el('dialogue', 'Fine.')] })
    expect(outlineOf(parseText(serializeText(d)))).toEqual(outlineOf(d))
  })
  it('reads unindented scripts by shape', () => {
    const d = parseText('INT. LOFT - DAY\n\nOrla ties the last knot and steps back to look at the net\nwhile rain beats the roof.\n\nORLA\n(quietly)\nIt will hold.\n\nBECK (O.S.)\nWill it?\n\nCUT TO:\n\nEXT. PIER - NIGHT\n\nFog.\n')
    expect(outlineOf(d)).toEqual(['scene: INT. LOFT - DAY', 'action: Orla ties the last knot and steps back to look at the net while rain beats the roof.', 'character: ORLA', 'parenthetical: (quietly)', 'dialogue: It will hold.', 'character: BECK (O.S.)', 'dialogue: Will it?', 'transition: CUT TO:', 'scene: EXT. PIER - NIGHT', 'action: Fog.'])
  })
  it('reads scripts pasted with a blank line between everything', () => {
    const d = parseText('INT. LOFT - DAY\n\nOrla ties a knot.\n\nORLA\n\nIt will hold.\n\nBeck nods.\n\nBECK\n\n(doubtful)\n\nWill it?\n')
    expect(d.elements.map(e => e.type)).toEqual(['scene', 'action', 'character', 'dialogue', 'action', 'character', 'parenthetical', 'dialogue'])
  })
  it('drops page numbers and continueds, and keeps a title page', () => {
    const p = ' '
    const d = parseText(`${p.repeat(25)}NIGHT FERRY\n\n${p.repeat(27)}written by\n\n${p.repeat(28)}R. Vale\n\n\nINT. LOFT - DAY\n\nShe waits.\n\n${p.repeat(20)}ORLA\n${p.repeat(10)}I am going to say something\n${p.repeat(20)}(MORE)\n\f${p.repeat(58)}2.\n\n${p.repeat(20)}ORLA (CONT'D)\n${p.repeat(10)}that runs over the page.\n\nShe goes.\n`)
    expect(d.titlePage).toMatchObject({ title: 'NIGHT FERRY', credit: 'written by', author: 'R. Vale' })
    expect(outlineOf(d)).toEqual(['scene: INT. LOFT - DAY', 'action: She waits.', 'character: ORLA', 'dialogue: I am going to say something that runs over the page.', 'action: She goes.'])
  })
  it.each(['', '   ', '\f\f', 'x', '\t\t\tX'])('accepts %j', s => { expect(parseText(s).elements.length).toBeGreaterThan(0) })
  it('wraps without losing or splitting characters', () => {
    const rows = wrap([{ text: 'aaaa \ud83d\ude80\ud83d\ude80\ud83d\ude80 bbbbbbbbbbbb' }], 5).map(r => r.map(x => x.text).join(''))
    expect(rows.every(r => r.length <= 5 && !/[\ud800-\udbff](?![\udc00-\udfff])/.test(r))).toBe(true)
  })
})

describe('word documents', () => {
  it('round trips types, words, formatting, numbers and pairs', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const a = randomScript(seed)
      a.numbering.enabled = true
      const b = parseDocx(serializeDocx(a))
      expect(outlineOf(b), `seed ${seed}`).toEqual(outlineOf(a))
      expect(b.elements.map(emphasis)).toEqual(a.elements.map(emphasis))
      expect(b.elements.map(e => e.scene?.number ?? '')).toEqual(a.elements.map(e => e.scene?.number ?? ''))
      expect(b.elements.map(e => [e.align, !!e.pageBreak])).toEqual(a.elements.map(e => [e.align, !!e.pageBreak]))
    }
  })
  it('keeps the title page, colors and highlights', () => {
    const a = newDocument({ titlePage: { title: 'Night Ferry', episode: 'Episode 101\n“The Crossing”', credit: 'Written by', author: 'R. Vale', basedOn: '', draft: 'Second', date: '2031', contact: 'a\nb', copyright: '', notes: '', extra: 'Directed by T. Moss', visible: true }, elements: [el('scene', 'INT. X'), el('action', '', { runs: [{ text: 'red', color: '#cc0000', s: true }, { text: 'lit', highlight: '#ffee00' }] })] })
    const b = parseDocx(serializeDocx(a))
    expect(b.titlePage).toEqual(a.titlePage)
    expect(b.elements[1].runs).toEqual(a.elements[1].runs)
  })
  it('writes well-formed parts with a page-numbered header', () => {
    const files = unzipSync(serializeDocx(randomScript(3)))
    expect(Object.keys(files)).toEqual(expect.arrayContaining(['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml', 'word/header1.xml', 'word/_rels/document.xml.rels']))
    expect(strFromU8(files['word/header1.xml'])).toContain(' PAGE ')
    expect(strFromU8(files['word/styles.xml'])).toContain('w:val="Scene Heading"')
  })
  const word = (body: string) => zipSync({ 'word/document.xml': strToU8(`<w:document xmlns:w="x"><w:body>${body}</w:body></w:document>`) })
  const p = (text: string, ppr = '', rpr = '') => `<w:p><w:pPr>${ppr}</w:pPr><w:r><w:rPr>${rpr}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`
  it('reads documents that only use indents', () => {
    const at = (n: number) => `<w:ind w:left="${n * 1440}"/>`
    const d = parseDocx(word(p('INT. LOFT - DAY') + p('She waits.') + p('ORLA', at(2)) + p('(beat)', at(1.5)) + p('Not today.', at(1), '<w:b/>') + p('BECK', at(2)) + p('Tomorrow?', at(1)) + p('She goes.')))
    expect(outlineOf(d)).toEqual(['scene: INT. LOFT - DAY', 'action: She waits.', 'character: ORLA', 'parenthetical: (beat)', 'dialogue: Not today.', 'character: BECK', 'dialogue: Tomorrow?', 'action: She goes.'])
    expect(d.elements[4].runs[0].b).toBe(true)
  })
  it('reads tab-indented and unformatted documents', () => {
    const tab = '<w:tab/>'
    const t = (n: number, s: string) => `<w:p><w:r>${tab.repeat(n)}<w:t>${s}</w:t></w:r></w:p>`
    expect(parseDocx(word(t(0, 'EXT. PIER - DAY') + t(0, 'Fog.') + t(4, 'ORLA') + t(2, 'Hello?') + t(0, 'Nothing.'))).elements.map(e => e.type)).toEqual(['scene', 'action', 'character', 'dialogue', 'action'])
    expect(parseDocx(word(p('EXT. PIER - DAY') + p('Fog.') + p('ORLA') + p('Hello?') + p('Nothing.'))).elements.map(e => e.type)).toEqual(['scene', 'action', 'character', 'dialogue', 'action'])
  })
  it('applies tracked changes: insertions in, deletions out', () => {
    const d = parseDocx(word('<w:p><w:r><w:t>Stay</w:t></w:r><w:ins><w:r><w:t xml:space="preserve"> here</w:t></w:r></w:ins><w:del><w:r><w:delText> gone</w:delText></w:r></w:del></w:p>'))
    expect(textOf(d.elements[0])).toBe('Stay here')
  })
  it('refuses damaged files politely', () => {
    const good = serializeDocx(randomScript(1))
    for (const b of [good.slice(0, 200), good.slice(0, good.length / 2), zipSync({ 'a.txt': strToU8('x') }), word('').slice(0, 30)]) expect(() => parseDocx(b)).toThrow(/Word document is damaged/)
  })
})

describe('rich text', () => {
  it('escapes everything outside ASCII', () => {
    expect(rtfText('a{b}\\c\u00e9\u2019\ud83d\ude80\n')).toBe("a\\{b\\}\\\\c\\u233?\\u8217?\\u-10179?\\u-8576?\\line ")
  })
  it('is balanced, pure ASCII and styled', () => {
    for (let seed = 1; seed < 20; seed++) {
      const s = serializeRtf(randomScript(seed))
      expect(/^[\x00-\x7f]*$/.test(s)).toBe(true)
      let depth = 0
      for (let i = 0; i < s.length; i++) { if (s[i] === '\\') { i++; continue } if (s[i] === '{') depth++; if (s[i] === '}') depth--; if (depth < 0) break }
      expect(depth).toBe(0)
      expect(s).toContain('Scene Heading;')
      expect(s).toContain('PAGE')
    }
  })
})

describe('web page', () => {
  it('escapes script text and carries no scripts', () => {
    const h = serializeHtml(newDocument({ title: '<script>alert(1)</script>', elements: [el('scene', 'INT. "A" & <B>'), el('action', '', { runs: [{ text: '<img onerror=x>', b: true, color: 'red;background:url(x)' }] })] }))
    expect(h).not.toMatch(/<script|<img|url\(/)
    expect(h).toContain('INT. &quot;A&quot; &amp; &lt;B&gt;')
    expect(h).toContain('<strong>&lt;img onerror=x&gt;</strong>')
  })
})

describe('cork board', () => {
  const project = {
    schema: 1, id: 'p', title: 'Night Ferry', type: 'feature', activeBoardId: 'b1', characters: [{ id: 'c1', name: 'Orla', color: '#287d8e', role: 'Lead', want: 'Out', need: 'Home', arc: 'Learns' }, { id: 'c2', name: 'Beck' }], locations: [{ id: 'l1', name: 'Pilot House', kind: 'INT' }], labels: [{ id: 'x1', name: 'Storm', color: '#000000' }],
    boards: [{ id: 'b0', title: 'Spare', columns: [{ id: 'k0', title: 'Ideas', cards: ['s3'] }] }, { id: 'b1', title: 'Wall', columns: [{ id: 'k1', title: 'Act I', accent: '#d89124', cards: ['s1', 's2', 'missing'] }, { id: 'k2', title: 'Act II', cards: [] }] }],
    cards: {
      s1: { id: 's1', title: 'The key', synopsis: 'Orla finds it.', notes: 'Slow', paper: 'blue', labelIds: ['x1'], characterIds: ['c1', 'c2'], locationId: 'l1', intExt: 'INT/EXT', timeOfDay: 'NIGHT', pages: 2.5, arcNotes: { c1: 'Hope' }, checklist: [{ text: 'Buy key', done: true }] },
      s2: { id: 's2', title: 'Adrift', pages: '' }, s3: { id: 's3', title: 'Later idea' },
    },
  }
  it('turns columns into acts and cards into scenes', () => {
    const d = parseCorkBoard(JSON.stringify(project))
    expect(d.title).toBe('Night Ferry')
    expect(outlineOf(d)).toEqual(['act: Act I', 'scene: INT./EXT. PILOT HOUSE - NIGHT', 'scene: INT. ADRIFT', 'act: Act II'])
    expect(d.elements[1].scene).toEqual({ title: 'The key', summary: 'Orla finds it.', color: '#ddebf7', arcBeats: { ORLA: 'Hope' }, silent: ['ORLA', 'BECK'] })
    expect(d.beats.map(b => [b.title, b.page, b.sceneId === undefined])).toEqual([['The key', 1, false], ['Adrift', 4, false], ['Later idea', undefined, true]])
    expect(d.beats[0].text).toContain('Labels: Storm')
    expect(d.outline.map(o => [o.title, o.start, o.end])).toEqual([['Act I', 1, 4.5], ['Act II', 4.5, 5.5]])
    expect(d.characters[0]).toEqual({ name: 'ORLA', color: '#287d8e', role: 'Lead', want: 'Out', need: 'Home', notes: 'Learns' })
  })
  it('reads the project inside a shared page', () => {
    expect(parseCorkBoard(`<!doctype html><script type="application/json" id="corkboard-project">${JSON.stringify(project)}</script>`).title).toBe('Night Ferry')
  })
  it('writes a project with every reference intact', () => {
    const a = storyScript(4)
    a.elements.unshift(el('act', 'ACT ONE'))
    a.elements.splice(20, 0, el('act', 'END OF ACT ONE'), el('act', 'ACT TWO'))
    const j = JSON.parse(exportCorkBoard(a))
    expect(j).toMatchObject({ schema: 1, title: a.title, labels: [] })
    expect(j.boards.find((b: any) => b.id === j.activeBoardId).columns.map((c: any) => c.title)).toEqual(['ACT ONE', 'ACT TWO'])
    const ids = j.boards[0].columns.flatMap((c: any) => c.cards)
    expect(ids).toHaveLength(12)
    for (const id of ids) {
      const c = j.cards[id]
      expect(c.id).toBe(id)
      expect(j.locations.some((l: any) => l.id === c.locationId)).toBe(true)
      expect(c.characterIds.length).toBeGreaterThan(0)
      expect(c.characterIds.every((x: string) => j.characters.some((p: any) => p.id === x))).toBe(true)
      expect(['INT', 'EXT']).toContain(c.intExt)
      for (const k of ['title', 'synopsis', 'notes', 'paper', 'labelIds', 'status', 'checklist', 'arcNotes']) expect(c).toHaveProperty(k)
    }
    expect(parseCorkBoard(JSON.stringify(j)).elements.filter(e => e.type === 'scene').map(textOf)).toEqual(a.elements.filter(e => e.type === 'scene').map(textOf))
  })
  it.each(['{', '{}', '[]', '{"boards":[]}', 'null', '{"boards":[],"cards":null}'])('refuses %s', s => { expect(() => parseCorkBoard(s)).toThrow(/Cork Board/) })
  it('tolerates holes in the data', () => {
    expect(parseCorkBoard('{"boards":[{"columns":[{"cards":["a","b",3,null]}]},{}],"cards":{"a":{},"b":null},"characters":[null,{}],"locations":"x"}').elements).toHaveLength(1)
  })
})

describe('title page reading', () => {
  const c = (...t: string[]) => t.map(text => ({ text, align: 'center' as const })), l = (...t: string[]) => t.map(text => ({ text, align: 'left' as const }))
  it('sorts loose lines into fields', () => {
    expect(titleFromLines([...c('NIGHT FERRY', '', 'Screenplay by', '', 'R. Vale', '& T. Moss', '', 'Based on the novel', 'by I. Quill', '', ''), ...l('Second Draft', 'May 3, 2031', '\u00a9 2031 R. Vale', '', 'Vale House', 'r@example.test')])).toMatchObject({
      title: 'NIGHT FERRY', credit: 'Screenplay by', author: 'R. Vale\n& T. Moss', basedOn: 'Based on the novel\nby I. Quill', draft: 'Second Draft', date: 'May 3, 2031', copyright: '\u00a9 2031 R. Vale', contact: 'Vale House\nr@example.test' })
  })
  it('keeps title lines, the episode and other credits apart', () => {
    expect(titleFromLines([...c('SALT LINE', 'A LOVE STORY', 'Episode 101', '"Pilot"', '', 'Written by', 'R. Vale', '', 'Directed by', '', 'T. Moss', '', 'Produced by I. Quill'), ...l('Vale House')])).toMatchObject({
      title: 'SALT LINE\nA LOVE STORY', episode: 'Episode 101\n"Pilot"', credit: 'Written by', author: 'R. Vale', extra: 'Directed by\nT. Moss\nProduced by I. Quill', contact: 'Vale House' })
    expect(titleFromLines(c('SALT LINE', '', 'Pilot', '', 'Written and Directed by', 'R. Vale'))).toMatchObject({ title: 'SALT LINE', episode: 'Pilot', credit: 'Written and Directed by', author: 'R. Vale', extra: '' })
    expect(titleFromLines(c('SALT LINE', '', 'Directed by T. Moss', '', 'Written by R. Vale'))).toMatchObject({ extra: 'Directed by T. Moss', credit: 'Written by', author: 'R. Vale' })
    expect(titleFromLines(c('PILOT', '', 'by R. Vale'))).toMatchObject({ title: 'PILOT', episode: '' })
  })
  it('splits a credit and name on one line', () => {
    expect(titleFromLines(c('DRIFT', '', 'by R. Vale'))).toMatchObject({ title: 'DRIFT', credit: 'by', author: 'R. Vale' })
  })
})

describe('opening files', () => {
  const xml = exportFile(storyScript(1), 'fdx') as string
  it('names the script after its title page or its file, with fresh identity and lists', async () => {
    const d = await importFile('/tmp/night_ferry.fdx', bytes(xml))
    expect(d.title).toBe('night ferry')
    expect(d.smart.characters).toContain('HARBOR MASTER')
    expect(d.smart.locations).toContain('NET LOFT')
    expect(new Set(d.elements.map(e => e.id)).size).toBe(d.elements.length)
    expect((await importFile('x.fountain', bytes('Title: Drift\n\nINT. A - DAY\n'))).title).toBe('Drift')
  })
  it('decodes marks, bare UTF-16 and Western text', () => {
    const u16 = (s: string, big: boolean, mark: boolean) => { const v = new DataView(new ArrayBuffer((s.length + +mark) * 2)); [...(mark ? '\ufeff' : ''), ...s].forEach((c, i) => v.setUint16(i * 2, c.charCodeAt(0), !big)); return new Uint8Array(v.buffer) }
    const s = 'INT. CAF\u00c9 - DAY'
    for (const big of [true, false]) for (const mark of [true, false]) expect(decodeText(u16(s, big, mark))).toBe(s)
    expect(decodeText(bytes('\ufeff' + s))).toBe(s)
    expect(decodeText(Uint8Array.from('It\x92s caf\xe9', c => c.charCodeAt(0)))).toBe('It\u2019s caf\u00e9')
  })
  it('trusts content over the name', async () => {
    expect((await importFile('script.txt', bytes(xml))).elements).toHaveLength(storyScript(1).elements.length)
    expect((await importFile('noext', serializeDocx(randomScript(2)))).elements.length).toBeGreaterThan(5)
    expect((await importFile('a.txt', bytes('.THE HOLD\n\n@McAvoy\nHi.'))).elements.map(e => e.type)).toEqual(['scene', 'character', 'dialogue'])
    expect((await importFile('board.json', bytes(exportCorkBoard(storyScript(2))))).elements.some(e => e.type === 'scene')).toBe(true)
    const native = storyScript(3)
    expect((await importFile('a.goldenrod', bytes(JSON.stringify(native)))).id).toBe(native.id)
  })
  it.each([
    ['a.fdx', '', /empty/], ['a.fdx', '   ', /empty/], ['a.fdx', 'nope', /fdx/], ['a.fdx', '<FinalDraft><Content>', /damaged/], ['a.pdf', 'nope', /PDF is damaged/], ['a.docx', 'nope', /damaged/], ['a.json', '{"a":1}', /not a Goldenrod/], ['a.json', '{oops', /damaged/],
    ['a.rtf', '{\\rtf1 x}', /docx or plain text/], ['a.html', '<!doctype html><p>x', /cannot be opened/], ['a.doc', '\u00d0\u00cf\u0011\u00e0\u00a1\u00b1\u001a\u00e1', /\.docx/], ['a.zip', 'PK\u0003\u0004zzzzzz', /cannot be opened/], ['a.bin', '\u0001\u0002\u0003\u0004\u0005\u0006\u0007x', /cannot be opened/],
  ])('explains why %s %j will not open', async (name, body, why) => {
    await expect(importFile(name, Uint8Array.from(body, c => c.charCodeAt(0)))).rejects.toThrow(why)
  })
  it('exports every listed format without touching the script or leaking deletions', () => {
    const d = randomScript(9)
    d.elements.push(el('action', '', { runs: [{ text: 'seen ' }, { text: 'XSECRETX', change: { kind: 'del', author: '', at: '' } }] }), el('character', 'ORLA'), el('dialogue', '', { runs: [{ text: 'XSECRETX', change: { kind: 'del', author: '', at: '' } }, { text: '=1+1' }] }))
    const before = JSON.stringify(d)
    for (const f of EXPORTS) {
      const out = exportFile(d, f.id)
      expect(out.length, f.id).toBeGreaterThan(100)
      const text = typeof out === 'string' ? out : Object.values(unzipSync(out)).map(b => strFromU8(b)).join('')
      expect(text, f.id).not.toContain('XSECRETX')
    }
    expect(JSON.stringify(d)).toBe(before)
    expect(exportFile(d, 'csv-dialogue')).toContain(",'=1+1\r\n")
    expect(() => exportFile(d, 'nope' as any)).toThrow(/cannot export/)
  })
  it('stays quick on hostile input', async () => {
    const evil = ['CUT '.repeat(20000), '[['.repeat(30000), '/* '.repeat(30000), ' '.repeat(100000) + 'x', '*a '.repeat(20000), '('.repeat(50000), 'INT. ' + '- '.repeat(40000), 'written by '.repeat(10000), 'BOB\nhi\n\n'.repeat(5000)]
    for (const s of evil) for (const ext of ['fountain', 'txt']) {
      const t = performance.now()
      const d = await importFile('x.' + ext, bytes(s)).catch(() => newDocument({ elements: [el('action', s)] }))
      exportFile(d, 'fountain')
      expect(performance.now() - t, s.slice(0, 12)).toBeLessThan(1500)
    }
  })
  it('exports an empty script everywhere', () => {
    const empty: ScriptElement[] = []
    for (const d of [newDocument(), newDocument({ elements: empty })]) for (const f of EXPORTS) expect(() => exportFile(d, f.id)).not.toThrow()
  })
})
