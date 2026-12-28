import { describe, expect, it } from 'vitest'
import { el, liveTextOf, mergeRuns, newDocument, screenplayStyles, textOf, type ScriptDocument, type ScriptElement } from '@core/model'
import { colorIn, colorOut, parseFdx, serializeFdx } from '@core/formats/fdx'
import { emphasis, outlineOf, randomScript, rng } from './helpers'

const wrapDoc = (content: string, rest = '') => `<?xml version="1.0" encoding="UTF-8"?>\n<FinalDraft DocumentType="Script" Template="No" Version="4">\n<Content>${content}</Content>${rest}</FinalDraft>`
const bare = (e: ScriptElement): unknown => ({ ...e, id: 0, ...(e.scene ? { scene: { ...e.scene, ...(e.scene.omitted ? { omitted: e.scene.omitted.map(bare) } : {}) } } : {}) })
const trip = (d: ScriptDocument) => parseFdx(serializeFdx(d))

describe('fdx reading', () => {
  it('reads paragraph types, styles, whitespace and mixed content in order', () => {
    const d = parseFdx(wrapDoc(`
      <Paragraph Type="Scene Heading" Number="12A"><SceneProperties Length="1/8" Page="1" Title="Arrival" Color="#FFFFD4D47979"><Summary><Paragraph><Text>First.</Text></Paragraph><Paragraph><Text>Second.</Text></Paragraph></Summary></SceneProperties><Text>INT. DRY DOCK - DAY</Text></Paragraph>
      <Paragraph Type="Action"><Text>One </Text><Text Style="Bold+Italic"> two</Text><Text> </Text><Text Style="Underline+Strikeout">three</Text></Paragraph>
      <Paragraph Type="Action"><Text Style="AllCaps">loud</Text></Paragraph>
      <Paragraph Type="New Act"><Text>ACT ONE</Text></Paragraph><Paragraph Type="End of Act"><Text>END OF ACT ONE</Text></Paragraph>
      <Paragraph><Text>No type</Text></Paragraph><Paragraph Type="Singing"><Text>La</Text></Paragraph><Paragraph Type="Action"><Text/></Paragraph><Paragraph Type="Action"/>`))
    expect(outlineOf(d)).toEqual(['scene: INT. DRY DOCK - DAY', 'action: One  two three', 'action: LOUD', 'act: ACT ONE', 'act: END OF ACT ONE', 'action: No type', 'lyrics: La', 'action: ', 'action: '])
    expect(d.elements[0].scene).toEqual({ number: '12A', title: 'Arrival', color: '#ffd479', summary: 'First.\nSecond.' })
    expect(d.elements[1].runs).toEqual([{ text: 'One ' }, { text: ' two', b: true, i: true }, { text: ' ' }, { text: 'three', u: true, s: true }])
    expect(d.numbering.enabled).toBe(true)
  })

  it('maps custom elements through the element they paginate as', () => {
    const d = parseFdx(wrapDoc('<Paragraph Type="Radio Voice"><Text>Hi</Text></Paragraph><Paragraph Type="Mystery"><Text>?</Text></Paragraph>',
      '<ElementSettings Type="Radio Voice"><Behavior PaginateAs="Dialogue"/></ElementSettings>'))
    expect(d.elements.map(e => e.type)).toEqual(['dialogue', 'action'])
  })

  it('decodes entities exactly once and keeps CDATA literal', () => {
    const d = parseFdx(wrapDoc('<Paragraph Type="Action"><Text>&amp;lt; &lt;b&gt; &#x1F680; &#233; &quot;q&apos; &bogus;</Text></Paragraph><Paragraph Type="Action"><Text><![CDATA[a &amp; <b>]]></Text></Paragraph>'))
    expect(d.elements.map(textOf)).toEqual(['&lt; <b> \u{1F680} \u00e9 "q\' &bogus;', 'a &amp; <b>'])
  })

  it('is unmoved by entity expansion and external entities', () => {
    const bomb = `<?xml version="1.0"?><!DOCTYPE FinalDraft [<!ENTITY a "ha"><!ENTITY b "${'&a;'.repeat(1000)}"><!ENTITY c "${'&b;'.repeat(1000)}"><!ENTITY x SYSTEM "file:///etc/passwd">]>` + wrapDoc('<Paragraph Type="Action"><Text>&c;&x;</Text></Paragraph>').replace(/^<\?xml.*\n/, '')
    const t = performance.now()
    expect(textOf(parseFdx(bomb).elements[0])).toBe('&c;&x;')
    expect(performance.now() - t).toBeLessThan(500)
  })

  it('shrugs off hostile names', () => {
    expect(outlineOf(parseFdx(wrapDoc('<Paragraph Type="__proto__" Bookmark="constructor"><Text>ok</Text></Paragraph>', '<ElementSettings Type="__proto__"><Behavior PaginateAs="constructor"/></ElementSettings>')))).toEqual(['action: ok'])
    expect(() => parseFdx(wrapDoc('<Paragraph __proto__="x"><Text>ok</Text></Paragraph>'))).toThrow(/fdx/)
    expect(({} as any).x).toBeUndefined()
  })

  it.each(['', 'hello', '<html></html>', '<FinalDraft>', '<FinalDraft></FinalDraft>', wrapDoc('<Paragraph Type="Action"><Text>cut').slice(0, 120)])('refuses broken input %#', s => {
    expect(() => parseFdx(s)).toThrow(/fdx/)
  })

  it('gives an empty script one line to type on', () => {
    expect(parseFdx(wrapDoc('')).elements).toHaveLength(1)
  })

  it('reads headers with labels and tab stops, layout, continueds and page setup', () => {
    const d = parseFdx(wrapDoc('<Paragraph Type="Action"><Text>x</Text></Paragraph>', `
      <HeaderAndFooter HeaderVisible="Yes" HeaderFirstPage="No" FooterVisible="Yes" FooterFirstPage="Yes"><Header><Paragraph Alignment="Left"><Text>Night Ferry	</Text><DynamicLabel Type="Date"/><Text>	</Text><DynamicLabel Type="Page #"/><Text>.</Text><Tabstops><Tabstop Type="Center"/><Tabstop Type="Right"/></Tabstops></Paragraph></Header><Footer><Paragraph Alignment="Right"><Text>Draft </Text><DynamicLabel Type="Active Revision"/></Paragraph></Footer></HeaderAndFooter>
      <PageLayout TopMargin="72" BottomMargin="54" HeaderMargin="36" FooterMargin="18" BreakDialogueAndActionAtSentences="No"><PageSize Width="8.27" Height="11.69"/></PageLayout>
      <ElementSettings Type="Dialogue"><FontSpec Style="Italic"/><ParagraphSpec Alignment="Left" LeftIndent="2.25" RightIndent="-2.00" SpaceBefore="6" Spacing="1.5"/><Behavior ReturnKey="Character"/></ElementSettings>
      <MoresAndContinueds><DialogueBreaks AutomaticCharacterContinueds="No" BottomOfPage="No" DialogueBottom="(more)" DialogueTop="(cont)" TopOfNext="Yes"/><SceneBreaks SceneBottom="(next)" SceneBottomOfPage="Yes" SceneTop="again:" SceneTopOfNext="Yes"/></MoresAndContinueds>`))
    expect(d.header).toEqual({ left: 'Night Ferry', center: '{date}', right: '{page}.', visible: true, onFirstPage: false })
    expect(d.footer).toEqual({ left: '', center: '', right: 'Draft {revision}', visible: true, onFirstPage: true })
    expect(d.page).toMatchObject({ width: 8.27, height: 11.69, top: 1, bottom: 0.75, header: 0.5, footer: 0.25, breakAtSentences: false })
    expect(d.styles.dialogue).toMatchObject({ left: 2.25, spaceBefore: 0.5, lineSpacing: 1.5, italic: true, next: 'character' })
    expect(d.styles.dialogue.right).toBeCloseTo(6.27)
    expect(d.mores).toEqual({ dialogueMore: false, moreText: '(more)', dialogueContd: true, contdText: '(cont)', autoCharacterContd: false, sceneContinued: true, sceneBottomText: '(next)', sceneTopText: 'again:' })
  })

  it('places a note with no recorded extent on the words it sits beside', () => {
    const note = '<ScriptNote Name="Why" Type="Idea" DateTime="20240102T030405"><Paragraph><Text>Really?</Text></Paragraph></ScriptNote>'
    const d = parseFdx(wrapDoc(`<Paragraph Type="Action"><Text>One.</Text>${note}<Text>Two.</Text></Paragraph><Paragraph Type="Action"><Text>End.</Text>${note}</Paragraph><Paragraph Type="Action">${note}</Paragraph>`))
    expect(d.notes[0]).toMatchObject({ title: 'Why', category: 'Idea', text: 'Really?', createdAt: '2024-01-02T03:04:05.000Z' })
    expect(d.elements[0].runs).toEqual([{ text: 'One.' }, { text: 'Two.', note: d.notes[0].id }])
    expect(d.elements[1].runs).toEqual([{ text: 'End.', note: d.notes[1].id }])
    expect(d.notes[2].general).toBe(true)
  })

  it('reads notes stored by document range', () => {
    const d = parseFdx(wrapDoc('<Paragraph Type="Action"><Text>One two.</Text></Paragraph><Paragraph Type="Action"><Text>Three four.</Text></Paragraph>',
      '<ScriptNotes><ScriptNote Range="4,14"><Paragraph><Text>spans</Text></Paragraph></ScriptNote></ScriptNotes>'))
    const id = d.notes[0].id
    expect(d.elements.map(e => e.runs)).toEqual([[{ text: 'One ' }, { text: 'two.', note: id }], [{ text: 'Three', note: id }, { text: ' four.' }]])
  })
})

describe('fdx round trip', () => {
  const full = (): ScriptDocument => {
    const scene = el('scene', 'INT. NET LOFT - NIGHT', { scene: { number: '4B', color: '#5b8def', title: 'Loft', summary: 'She waits.\nHe does not.', arcBeats: { ORLA: 'Gives up "hope" & moves on' }, silent: ['GULL'] }, bookmark: 'Turn <1>' })
    const omitted = el('scene', 'OMITTED', { scene: { number: '5', omitted: [el('scene', 'EXT. PIER - DAY', { scene: { number: '5' } }), el('action', 'Gone now.')] } })
    const alt = el('dialogue', 'Second try.', { alts: [[{ text: 'First try.' }], [{ text: 'Second try.' }], [{ text: 'Third\ntry.', b: true }]], altIndex: 1 })
    const last = el('action', 'The end of the page runs on.', { pageBreak: true, revDeleted: 2 })
    return newDocument({
      title: 'Night Ferry',
      elements: [
        el('act', 'ACT ONE'), scene,
        el('action', '', { runs: [{ text: 'A ' }, { text: 'brass key', tags: ['t1', 't2'], note: 'n1', color: '#aa1100', highlight: '#ffff88', rev: 2 }, { text: ' and ', note: 'n1' }, { text: 'a coil of rope', tags: ['t2'] }, { text: '.' }] }),
        el('character', 'ORLA', { dual: 'left' }), el('dialogue', 'Now?', { dual: 'left' }), el('character', 'BECK', { dual: 'right' }), el('parenthetical', '(beat)', { dual: 'right' }), el('dialogue', 'Now.', { dual: 'right' }),
        omitted, el('character', 'Orla'), alt, el('general', 'Centered', { align: 'center' }), el('castlist', 'ORLA'), el('lyrics', 'Oh, the tide'), el('shot', 'ANGLE ON THE KEY'), last, el('act', 'END OF ACT ONE'),
      ],
      titlePage: { title: 'Night Ferry', episode: 'Episode 101\n“The Crossing”', credit: 'Written by', author: 'R. Vale\n& Co.', basedOn: 'Based on a rumor', draft: 'Second draft', date: 'May 1, 2031', contact: 'r@example.test\n555-0100', copyright: '\u00a9 2031 R. Vale', notes: 'For readers', extra: 'Directed by T. Moss', visible: true },
      styles: { ...screenplayStyles(), scene: { ...screenplayStyles().scene, bold: true, spaceBefore: 1.5 }, transition: { ...screenplayStyles().transition, left: 5.25 } },
      header: { left: '{title} & co', center: '{revision} ({date})', right: '{page}.', visible: true, onFirstPage: true },
      footer: { left: '', center: 'x < y', right: '{draft}', visible: true, onFirstPage: false },
      numbering: { enabled: true, left: true, right: false, locked: true, start: 3 },
      revisions: { active: 2, mode: true, showMarks: true, showColors: true, showPageColor: false, sets: [{ id: 1, name: 'Blue', color: '#1f6fd6', page: '#cfe3fb', mark: '*', date: '' }, { id: 2, name: 'Pink "B"', color: '#d1408a', page: '#fbd3e3', mark: '**', date: '2031-05-01' }] },
      lockedPages: [{ label: '1', elementId: scene.id, offset: 0 }, { label: '1A', elementId: last.id, offset: 8 }],
      notes: [
        { id: 'n1', title: 'Prop', text: 'Which key?\n\nAsk.', category: 'Idea', color: '#ffd479', author: 'Vale', createdAt: '2031-01-02T03:04:05.000Z', updatedAt: '2031-01-03T03:04:05.000Z', resolved: true },
        { id: 'n2', title: '', text: 'Whole script', category: '', color: '#aabbcc', author: '', createdAt: '2031-01-02T03:04:05.000Z', updatedAt: '2031-01-02T03:04:05.000Z', resolved: false, general: true }],
      tags: [{ id: 't1', categoryId: 'props', label: 'Brass key', notes: 'two copies' }, { id: 't2', categoryId: 'custom', label: 'Rope & key' }],
      tagCategories: [{ id: 'props', name: 'Props', color: '#a855f7' }, { id: 'custom', name: 'Hand "stuff"', color: '#123456' }],
      beats: [{ id: 'b1', title: 'Open', text: 'Fog.\nBell.', color: '#ffee00', x: 10, y: 20, w: 200, h: 100, page: 3 }, { id: 'b2', title: '', text: '', color: '#ffffff', x: -5, y: 900.5, w: 240, h: 180 }],
      outline: [{ id: 'o1', laneId: 'acts', title: 'Act One', text: '', color: '#e0a526', start: 1, end: 25.5 }, { id: 'o2', laneId: 'mine', title: 'Open', text: 'Fog.\nBell.', color: '#ffee00', start: 2.25, end: 4, beatId: 'b1' }],
      lanes: [{ id: 'acts', name: 'Acts', color: '#e0a526' }, { id: 'mine', name: 'My lane', color: '#112233' }],
      macros: [{ id: 'm1', trigger: 'nf', text: 'NIGHT FERRY ', element: 'scene' }, { id: 'm2', trigger: 'zz', text: '"zz"' }],
      characters: [{ name: 'ORLA', color: '#ff8800', highlight: true }],
      watermark: { text: 'Reader copy', opacity: 0.2, enabled: true },
      goals: { dailyPages: 3, dailyWords: 0, dailyMinutes: 0, targetPages: 95 },
    })
  }

  it('keeps everything the format can carry', () => {
    const a = full(), b = trip(a)
    const noteText = (d: ScriptDocument) => new Map(d.notes.map(n => [n.id, n.text]))
    const na = noteText(a), nb = noteText(b)
    const shape = (e: ScriptElement, names: Map<string, string>) => ({ ...(bare(e) as object), runs: e.runs.map(r => ({ ...r, note: r.note && names.get(r.note) })) })
    expect(b.elements.map(e => shape(e, nb))).toEqual(a.elements.map(e => shape(e, na)))
    for (const k of ['titlePage', 'header', 'footer', 'page', 'mores', 'numbering', 'tags', 'tagCategories', 'beats', 'watermark', 'goals', 'characters', 'smart'] as const) expect(b[k], k).toEqual(a[k])
    expect(b.title).toBe('Night Ferry')
    expect(b.revisions).toEqual(a.revisions)
    expect(b.notes.map(n => ({ ...n, id: 0 }))).toEqual(a.notes.map(n => ({ ...n, id: 0 })))
    expect(b.macros.map(m => ({ ...m, id: 0 }))).toEqual(a.macros.map(m => ({ ...m, id: 0 })))
    expect(b.outline.map(o => ({ ...o, id: 0 }))).toEqual(a.outline.map(o => ({ ...o, id: 0 })))
    expect(b.lanes.find(l => l.id === 'mine')).toEqual(a.lanes[1])
    expect(b.styles.scene).toMatchObject({ bold: true, caps: true, spaceBefore: 1.5 })
    expect(b.styles.transition).toMatchObject({ left: 5.25, align: 'right' })
    const index = (d: ScriptDocument) => d.lockedPages.map(p => [p.label, d.elements.findIndex(e => e.id === p.elementId), p.offset])
    expect(index(b)).toEqual(index(a))
  })

  it('is stable on a second pass', () => {
    const once = trip(full()), twice = trip(once)
    expect(twice.elements.map(e => liveTextOf(e))).toEqual(once.elements.map(e => liveTextOf(e)))
    expect(twice.beats).toEqual(once.beats)
  })

  it('leaves out deleted text and settles insertions', () => {
    const d = newDocument({ elements: [el('action', '', { runs: [{ text: 'Keep ' }, { text: 'secret ', change: { kind: 'del', author: 'v', at: '' } }, { text: 'this.', change: { kind: 'ins', author: 'v', at: '' } }] })] })
    expect(serializeFdx(d)).not.toContain('secret')
    expect(trip(d).elements[0].runs).toEqual([{ text: 'Keep this.' }])
  })

  it('escapes markup and drops characters XML cannot hold', () => {
    const text = 'a\u0000\u0007b <Text> & "x" \'y\' ]]> \ud83d\ude80 \ud83d end\ttab\nline  two  '
    const d = trip(newDocument({ elements: [el('action', text)] }))
    expect(textOf(d.elements[0])).toBe('ab <Text> & "x" \'y\' ]]> \ud83d\ude80  end\ttab\nline  two  ')
  })

  it('converts sixteen-bit colors both ways', () => {
    expect(colorOut('#1f6fd6')).toBe('#1F1F6F6FD6D6')
    expect(colorOut('#fa0')).toBe('#FFFFAAAA0000')
    expect(colorIn('#1F1F6F6FD6D6')).toBe('#1f6fd6')
    expect(colorIn('#0E5B6D40014F')).toBe('#0e6d01')
    expect(colorIn('red')).toBeUndefined()
  })

  it('survives a hundred random scripts', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const r = rng(seed), a = randomScript(seed)
      for (const e of a.elements) {
        // Italics on an italic style, or underline on an underlined one, belong to the style.
        const st = a.styles[e.type]
        for (const run of e.runs) { if (st.italic) delete run.i; if (st.underline) delete run.u; if (r.chance(0.1)) run.rev = 1 + r.int(5); if (r.chance(0.05)) run.s = true; if (r.chance(0.05)) run.color = '#336699' }
        e.runs = mergeRuns(e.runs)
        if (r.chance(0.1)) e.bookmark = 'Mark & <' + seed + '>'
      }
      const b = trip(a)
      expect(b.elements.map(bare), `seed ${seed}`).toEqual(a.elements.map(bare))
      expect(b.elements.map(emphasis)).toEqual(a.elements.map(emphasis))
    }
  })

  it('opens a 3000-element script in under a second', () => {
    const d = randomScript(7, 1200)
    d.elements = Array.from({ length: 3000 }, (_, i) => ({ ...d.elements[i % d.elements.length], id: 'x' + i }))
    const xml = serializeFdx(d)
    parseFdx(serializeFdx(randomScript(1)))
    const t = performance.now()
    expect(parseFdx(xml).elements).toHaveLength(3000)
    expect(performance.now() - t).toBeLessThan(1000)
  })
})
