import { describe, expect, it } from 'vitest'
import { el, elementLabel, liveTextOf, newDocument, normalizeDocument, printing, type OutlineKind, type ScriptDocument, type ScriptElement } from '@core/model'
import { layoutScript, lockPages } from '@core/layout'
import { parseFdx, serializeFdx } from '@core/formats/fdx'
import { parseFountain, serializeFountain } from '@core/formats/fountain'
import { exportFile } from '@core/formats'
import { sceneList } from '@core/numbering'
import { statistics } from '@core/reports'
import { mergeAsRevision } from '@core/compare'
import { renderPrintHtml } from '@core/print'

const note = (text: string, outline?: OutlineKind, extra: Partial<ScriptElement> = {}) => el('outline', text, { ...(outline ? { outline } : {}), ...extra })
const say = (n: number) => [el('character', 'WREN'), el('dialogue', `Line ${n}. ` + 'The tide will not wait for us. '.repeat(6))]
/** A few pages, with and without outline text dropped between every other line. */
function pair(): [ScriptDocument, ScriptDocument] {
  const plain: ScriptElement[] = []
  for (let i = 0; i < 24; i++) plain.push(el('scene', `INT. HOLD ${i} - DAY`, { scene: {} }), el('action', 'Ropes creak. '.repeat(12)), ...say(i))
  const mixed = plain.flatMap((e, i) => i % 2 ? [e] : [note(`Turn ${i}`, 1), note('What she wants. '.repeat(9)), e])
  return [newDocument({ elements: plain }), newDocument({ elements: [...mixed, note('The end', 2)] })]
}
const shape = (e: ScriptElement[]) => e.map(x => [x.type, x.outline ?? null, liveTextOf(x)])
const all = [note('Act one: the storm', 1), note('The dock', 2), el('scene', 'EXT. DOCK - NIGHT', { scene: {} }), note('A beat', 3), note('Loose thoughts.\nOn two lines.'), el('action', 'Rain.'),
  el('character', 'WREN'), note('She lies', 'note'), el('dialogue', 'Fine.'), note('How it ends', 'summary'), el('action', 'Dark.')]

describe('outline text stays out of print', () => {
  it('never moves a line or a page', () => {
    const [plain, mixed] = pair(), a = layoutScript(plain), b = layoutScript(mixed)
    expect(a.pages.length).toBeGreaterThan(5)
    expect(b.pages.map(p => p.lines.map(l => [l.row, l.kind, l.elementId]))).toEqual(a.pages.map(p => p.lines.map(l => [l.row, l.kind, l.elementId])))
    expect(b.eighths).toBe(a.eighths)
    expect(b.pageOf.get(mixed.elements.at(-1)!.id)).toBe(b.pages.at(-1)!.label)
    expect(renderPrintHtml(mixed)).toBe(renderPrintHtml(plain))
  })
  it('is not counted, and keeps the array it was given when there is none', () => {
    const [plain, mixed] = pair()
    expect(statistics(mixed, layoutScript(mixed))).toEqual(statistics(plain, layoutScript(plain)))
    expect(printing(plain.elements)).toBe(plain.elements)
  })
  it('leaves other exports alone', async () => {
    const [plain, mixed] = pair()
    for (const f of ['txt', 'rtf', 'html'] as const) expect(Buffer.from(await exportFile(mixed, f) as any).toString(), f).toBe(Buffer.from(await exportFile(plain, f) as any).toString())
  })
  it('works with locked pages, even one that opened on a line turned into outline text', () => {
    const [plain] = pair(), locked = { ...plain, lockedPages: lockPages(plain) }, before = layoutScript(locked)
    const at = locked.lockedPages[2].elementId
    const i = locked.elements.findIndex(e => e.id === at)
    const changed = { ...locked, elements: locked.elements.map((e, j): ScriptElement => j === i ? { ...e, type: 'outline', scene: undefined, dual: undefined } : e) }
    const after = layoutScript(changed)
    expect(after.pages.map(p => p.label)).toEqual(before.pages.map(p => p.label))
    expect(lockPages(pair()[1]).every(l => l.elementId)).toBe(true)
  })
  it('keeps a heading with the scene it introduces', () => {
    const d = newDocument({ elements: [el('scene', 'INT. A - DAY', { scene: {} }), el('action', 'One.'), note('Next up', 1), note('Why'), el('scene', 'INT. B - DAY', { scene: {} }), el('action', 'Two.')] })
    expect(sceneList(d).filter(s => s.heading).map(s => s.lastElementIndex)).toEqual([1, 5])
  })
  it('never becomes part of a dual block and is not marked by a comparison', () => {
    const d = normalizeDocument({ ...newDocument(), elements: [el('character', 'A', { dual: 'left' }), note('x', 1, { dual: 'left' }), el('dialogue', 'Hi.', { dual: 'left' }), el('character', 'B', { dual: 'right' }), el('dialogue', 'Yo.', { dual: 'right' })] })
    expect(d.elements.map(e => [e.type, e.dual])).toEqual([['character', 'left'], ['dialogue', 'left'], ['character', 'right'], ['dialogue', 'right'], ['outline', undefined]])
    const a = newDocument({ elements: [el('action', 'Rain.')] }), b = newDocument({ elements: [note('New idea', 1), el('action', 'Rain.')] })
    const m = mergeAsRevision(a, b, 1)
    expect(m.elements.some(e => e.revDeleted || e.runs.some(r => r.rev))).toBe(false)
  })
})

describe('outline text in files', () => {
  it('round-trips through .fdx under its own names', () => {
    const doc = newDocument({ elements: all }), xml = serializeFdx(doc)
    for (const t of ['Outline 1', 'Outline 2', 'Outline 3', 'Outline Body', 'Summary', 'Note']) expect(xml).toContain(`<Paragraph Type="${t}"`)
    const back = parseFdx(xml)
    expect(shape(back.elements)).toEqual(shape(all))
    expect(back.customElements).toEqual([])
    expect(layoutScript(back).pages[0].lines.filter(l => l.kind === 'text')).toHaveLength(5)
  })
  it('round-trips through Fountain as sections and synopses', () => {
    const doc = newDocument({ elements: all }), text = serializeFountain(doc)
    expect(text).toContain('# Act one: the storm /* outline */')
    expect(text).toContain('### A beat')
    expect(text).toContain('= How it ends')
    expect(shape(parseFountain(text).elements)).toEqual(shape(all))
    // Sections from elsewhere still read as they always have.
    expect(parseFountain('# Act One\n\n.HERE\n\n= Sum\n').elements.map(e => e.type)).toEqual(['act', 'scene'])
  })
})

describe('custom elements', () => {
  const xml = `<?xml version="1.0"?><FinalDraft DocumentType="Script" Version="5"><Content>
    <Paragraph Type="Scene Heading"><Text>INT. CAR - DAY</Text></Paragraph>
    <Paragraph Type="Text Message"><Text>where are you</Text></Paragraph>
    <Paragraph Type="Radio" Alignment="Right"><Text Style="Bold">Come in.</Text></Paragraph>
    <Paragraph Type="Action"><Text>She drives.</Text></Paragraph></Content>
    <ElementSettings Type="Text Message"><FontSpec Style="Italic"/><ParagraphSpec Alignment="Center" LeftIndent="2.00" RightIndent="6.50" SpaceBefore="12" Spacing="1"/><Behavior PaginateAs="Action" ReturnKey="Action"/></ElementSettings></FinalDraft>`
  it('keep their name and look, through .fdx and back', () => {
    const d = parseFdx(xml), m = d.elements[1]
    expect([m.type, m.custom, elementLabel(m)]).toEqual(['action', 'Text Message', 'Text Message'])
    expect(d.customElements.find(c => c.name === 'Text Message')!.style).toMatchObject({ align: 'center', italic: true, left: 2, right: 6.5 })
    const line = layoutScript(d).pages[0].lines.find(l => l.elementId === m.id)!
    expect(line.type).toMatchObject({ align: 'center', italic: true })
    const out = serializeFdx(d), back = parseFdx(out)
    expect(out).toContain('<Paragraph Type="Text Message"')
    expect(back.elements.map(e => e.custom)).toEqual(d.elements.map(e => e.custom))
    for (const [i, c] of d.customElements.entries()) expect(back.customElements[i]).toMatchObject(c)
    expect(back.elements[2]).toMatchObject({ align: 'right', runs: [{ text: 'Come in.', b: true }] })
  })
  it('survive a save and an old file without them opens', () => {
    const d = parseFdx(xml)
    expect(normalizeDocument(JSON.parse(JSON.stringify(d))).customElements).toEqual(d.customElements)
    const old = JSON.parse(JSON.stringify(newDocument())); delete old.customElements; delete old.styles.outline
    expect(normalizeDocument(old)).toMatchObject({ customElements: [], styles: { outline: { next: 'outline' } } })
  })
  it('look the same in Word and web pages', async () => {
    const d = parseFdx(xml)
    expect(Buffer.from(await exportFile(d, 'html') as any).toString()).toMatch(/text-align:center[^>]*font-style:italic[^>]*>where are you/)
    expect((await exportFile(d, 'docx') as any).length).toBeGreaterThan(1000)
  })
})

describe('title pages with an episode', () => {
  const xml = (rows: string[]) => `<?xml version="1.0"?><FinalDraft DocumentType="Script" Version="5"><Content><Paragraph Type="Action"><Text>Rain.</Text></Paragraph></Content><TitlePage><Content>${rows.map(r => `<Paragraph Alignment="Center"><Text>${r}</Text></Paragraph>`).join('')}</Content></TitlePage></FinalDraft>`
  it('come from .fdx line by line and go back out everywhere', async () => {
    const d = parseFdx(xml(['', 'SALT LINE', 'Episode 101', 'Pilot', '', 'Written by', '', 'R. Vale', '', 'Directed by', 'T. Moss']))
    expect(d.titlePage).toMatchObject({ title: 'SALT LINE', episode: 'Episode 101\nPilot', author: 'R. Vale', extra: 'Directed by\nT. Moss' })
    expect(parseFdx(serializeFdx(d)).titlePage).toEqual(d.titlePage); expect(parseFountain(serializeFountain(d)).titlePage).toEqual(d.titlePage)
    for (const out of [renderPrintHtml(d), Buffer.from(await exportFile(d, 'html') as any).toString(), Buffer.from(await exportFile(d, 'rtf') as any).toString()]) { expect(out).toContain('Episode 101'); expect(out).toContain('T. Moss') }
    const { parseDocx } = await import('@core/formats/docx') as any
    if (parseDocx) expect((await parseDocx(await exportFile(d, 'docx'))).titlePage).toMatchObject({ episode: 'Episode 101\nPilot', extra: 'Directed by\nT. Moss' })
  })
  it('keep a title in lines but call the script by one', () => {
    const d = parseFdx(xml(['SALT', 'LINE', '', 'by R. Vale']))
    expect([d.titlePage.title, d.title]).toEqual(['SALT\nLINE', 'SALT LINE'])
    const old = JSON.parse(JSON.stringify(d)); delete old.titlePage.episode; delete old.titlePage.extra
    expect(normalizeDocument(old).titlePage).toMatchObject({ episode: '', extra: '' })
  })
})
