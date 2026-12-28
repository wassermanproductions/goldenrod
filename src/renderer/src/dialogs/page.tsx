import { useMemo, useState, type CSSProperties } from 'react'
import { el, ELEMENT_LABELS, newDocument, screenplayStyles, type ElementStyle, type ElementType, type HeaderFooter, type PageLayout, type ScriptDocument, type TitlePageField } from '@core/model'
import { templateById } from '@core/templates'
import { useApp } from '../state/store'
import { useDerived } from '../state/derived'
import { ELEMENT_ORDER } from '../ui/Toolbar'
import { Button, Check, Field, Input, NumberInput, Segmented, Select, Textarea, Toggle } from '../ui/common'
import { closeDialog, Dialog } from './Dialog'
import { PrintPreview } from './PrintPreview'

const PREVIEW: Record<ElementType, string> = {
  scene: 'Int. lighthouse kitchen - night', action: 'Rain on the glass. MARGIT sets two cups on the table, then puts one of them back.', character: 'Margit', parenthetical: '(to the window)',
  dialogue: 'You said an hour. I have buried men who were quicker than you.', transition: 'Cut to:', shot: 'Close on the lamp', act: 'Act one', castlist: '(Margit, Tobias)', lyrics: 'Hold the light, hold the light for me', general: 'A line of general text.', outline: '',
}
const PREVIEW_ORDER: ElementType[] = ['act', 'scene', 'castlist', 'action', 'character', 'parenthetical', 'dialogue', 'lyrics', 'shot', 'general', 'transition']
const paperStyle = (page: PageLayout, scale: number): CSSProperties => ({ width: page.width * scale, height: page.height * scale, background: '#fffefa', color: '#1b1914', position: 'relative', fontFamily: 'var(--font-script)', fontSize: scale / 6, lineHeight: `${scale / page.linesPerInch}px`, boxShadow: 'var(--shadow-sm)', borderRadius: 2, overflow: 'hidden', flex: 'none' })

export function ElementsDialog() {
  const doc = useApp(s => s.doc!)
  const [page, setPage] = useState(doc.page), [styles, setStyles] = useState(doc.styles), [mores, setMores] = useState(doc.mores)
  const [type, setType] = useState<ElementType>(ELEMENT_ORDER.find(t => t === useApp.getState().selection.type) ?? 'action')
  const [tab, setTab] = useState<'elements' | 'page' | 'breaks'>('elements')
  const st = styles[type], put = (p: Partial<ElementStyle>) => setStyles(s => ({ ...s, [type]: { ...s[type], ...p } }))
  const size = Math.abs(page.width - 8.5) < 0.02 && Math.abs(page.height - 11) < 0.02 ? 'letter' : Math.abs(page.width - 8.27) < 0.02 && Math.abs(page.height - 11.69) < 0.02 ? 'a4' : 'custom'
  const defaults = useMemo(() => templateById(doc.template)?.create() ?? newDocument({ styles: screenplayStyles() }), [doc.template])
  const bad = ELEMENT_ORDER.find(t => styles[t].right - styles[t].left < 0.5)
  const setSize = (w: number, h: number) => {
    // Keep the right margin when the paper changes width.
    const d = w - page.width
    setPage(p => ({ ...p, width: w, height: h }))
    if (Math.abs(d) < 1) setStyles(s => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.right > page.width - 1.3 ? { ...v, right: Math.round((v.right + d) * 100) / 100, ...(k === 'transition' ? { left: Math.round((v.left + d) * 100) / 100 } : {}) } : v])) as typeof s)
  }
  const save = () => { useApp.getState().update(d => ({ ...d, page, styles, mores })); closeDialog() }
  const scale = 40
  let used = 0
  return <Dialog title="Page and element styles" width={940} height={680} footer={<><span className="g-grow" style={bad && { color: 'var(--danger)' }}>{bad && `${ELEMENT_LABELS[bad]} needs at least half an inch of width.`}</span>
    <Button onClick={() => { setPage(defaults.page); setStyles(defaults.styles); setMores(defaults.mores) }}>Reset to template</Button><Button onClick={closeDialog}>Cancel</Button><Button v="primary" disabled={!!bad} onClick={save}>Apply</Button></>}>
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: 28 }}>
      <div className="g-stack" style={{ gap: 18 }}>
        <div><Segmented label="Section" value={tab} onChange={setTab} options={[['elements', 'Elements'], ['page', 'Page'], ['breaks', 'Breaks and continueds']]} /></div>
        {tab === 'elements' && <>
          <Field label="Element"><Select value={type} options={ELEMENT_ORDER.map(t => [t, ELEMENT_LABELS[t]] as const)} onChange={setType} /></Field>
          <div className="g-grid3">
            <Field label="Left, inches"><NumberInput step={0.05} min={0} max={page.width - 0.5} value={st.left} onChange={left => put({ left })} /></Field>
            <Field label="Right, inches"><NumberInput step={0.05} min={0.5} max={page.width} value={st.right} onChange={right => put({ right })} /></Field>
            <Field label="Lines before"><NumberInput min={0} max={6} value={st.spaceBefore} onChange={n => put({ spaceBefore: Math.round(n) })} /></Field>
          </div>
          <div className="g-row g-wrap" style={{ gap: 16 }}><Segmented label="Alignment" value={st.align} onChange={align => put({ align })} options={[['left', 'Left'], ['center', 'Center'], ['right', 'Right']]} />
            <Segmented label="Line spacing" value={String(st.lineSpacing ?? 1)} onChange={v => put({ lineSpacing: +v as 1 | 1.5 | 2 })} options={[['1', 'Single'], ['1.5', '1.5'], ['2', 'Double']]} /></div>
          <div className="g-grid3" style={{ gap: 4 }}><Check label="All capitals" checked={!!st.caps} onChange={caps => put({ caps })} /><Check label="Bold" checked={!!st.bold} onChange={bold => put({ bold })} /><Check label="Italic" checked={!!st.italic} onChange={italic => put({ italic })} /><Check label="Underline" checked={!!st.underline} onChange={underline => put({ underline })} /><Check label="Starts a new page" checked={!!st.startsPage} onChange={startsPage => put({ startsPage })} /></div>
          <div className="g-grid2"><Field label="Return goes to"><Select value={st.next} options={ELEMENT_ORDER.map(t => [t, ELEMENT_LABELS[t]] as const)} onChange={next => put({ next })} /></Field><Field label="Tab goes to"><Select value={st.tab} options={ELEMENT_ORDER.map(t => [t, ELEMENT_LABELS[t]] as const)} onChange={t => put({ tab: t })} /></Field></div>
        </>}
        {tab === 'page' && <>
          <Field label="Paper"><Select value={size} options={[['letter', 'US Letter, 8.5 × 11 in'], ['a4', 'A4, 210 × 297 mm'], ['custom', 'Custom']]} onChange={v => v === 'letter' ? setSize(8.5, 11) : v === 'a4' ? setSize(8.27, 11.69) : setSize(page.width + 0.05, page.height)} /></Field>
          <div className="g-grid2">{([['width', 'Width', 4, 14], ['height', 'Height', 5, 20], ['top', 'Top margin', 0.25, 4], ['bottom', 'Bottom margin', 0.25, 4], ['header', 'Header from top', 0.1, 3], ['footer', 'Footer from bottom', 0.1, 3]] as const).map(([k, l, min, max]) => <Field key={k} label={`${l}, inches`}><NumberInput step={0.05} min={min} max={max} value={page[k]} onChange={v => k === 'width' ? setSize(v, page.height) : setPage(p => ({ ...p, [k]: v }))} /></Field>)}</div>
          <Field label="Lines per inch" hint="Six is standard. A little more fits extra lines on each page."><Select value={String(page.linesPerInch)} options={[...new Set([page.linesPerInch, 5.5, 6, 6.25, 6.5])].sort((a, b) => a - b).map(n => [String(n), n === 6 ? '6, standard' : String(n)] as const)} onChange={v => setPage(p => ({ ...p, linesPerInch: +v }))} /></Field>
        </>}
        {tab === 'breaks' && <div>
          <Toggle label="Break pages only at sentence ends" checked={page.breakAtSentences} onChange={v => setPage(p => ({ ...p, breakAtSentences: v }))} />
          <Toggle label="Mark dialogue that runs onto the next page" checked={mores.dialogueMore} onChange={dialogueMore => setMores(m => ({ ...m, dialogueMore }))} />
          <Toggle label="Repeat the name at the top of the next page" checked={mores.dialogueContd} onChange={dialogueContd => setMores(m => ({ ...m, dialogueContd }))} />
          <Toggle label="Continue a name when the same person speaks again" checked={mores.autoCharacterContd} onChange={autoCharacterContd => setMores(m => ({ ...m, autoCharacterContd }))} />
          <Toggle label="Mark scenes that continue across pages" checked={mores.sceneContinued} onChange={sceneContinued => setMores(m => ({ ...m, sceneContinued }))} />
          <div className="g-grid2" style={{ marginTop: 14 }}>{([['moreText', 'More'], ['contdText', 'Continued'], ['sceneBottomText', 'Scene, bottom of page'], ['sceneTopText', 'Scene, top of page']] as const).map(([k, l]) => <Field key={k} label={l}><Input value={mores[k]} onChange={e => setMores(m => ({ ...m, [k]: e.target.value }))} /></Field>)}</div></div>}
      </div>
      <div aria-label="Preview" role="img" style={paperStyle(page, scale)}>
        <div style={{ position: 'absolute', left: 0, right: 0, top: page.top * scale, bottom: page.bottom * scale, overflow: 'hidden' }}>
          {PREVIEW_ORDER.map(t => { const s = styles[t], on = tab === 'elements' && t === type; const before = used ? s.spaceBefore : 0; used++
            return <div key={t} onClick={() => { setType(t); setTab('elements') }} style={{ marginTop: `${before}lh`, marginLeft: s.left * scale, width: Math.max(8, (s.right - s.left) * scale), textAlign: s.align, textTransform: s.caps ? 'uppercase' : undefined, fontWeight: s.bold ? 700 : 400, fontStyle: s.italic ? 'italic' : undefined, textDecoration: s.underline ? 'underline' : undefined, lineHeight: s.lineSpacing && s.lineSpacing > 1 ? `${scale / page.linesPerInch * s.lineSpacing}px` : undefined, background: on ? 'rgba(224,165,38,.22)' : undefined }}>{PREVIEW[t]}</div> })}
        </div>
      </div>
    </div>
  </Dialog>
}

const TOKENS: [string, string][] = [['{page}', 'Page'], ['{title}', 'Title'], ['{revision}', 'Revision'], ['{date}', 'Date'], ['{scene}', 'Scene'], ['{draft}', 'Draft']]
export function HeadersDialog() {
  const doc = useApp(s => s.doc!)
  const [header, setHeader] = useState(doc.header), [footer, setFooter] = useState(doc.footer), [wm, setWm] = useState(doc.watermark)
  const [last, setLast] = useState<{ which: 'header' | 'footer'; slot: 'left' | 'center' | 'right' }>({ which: 'header', slot: 'right' })
  const save = () => { useApp.getState().update(d => ({ ...d, header, footer, watermark: wm })); closeDialog() }
  const add = (t: string) => { const set = last.which === 'header' ? setHeader : setFooter; set(h => ({ ...h, visible: true, [last.slot]: h[last.slot] + t })) }
  const row = (which: 'header' | 'footer', h: HeaderFooter, set: typeof setHeader) => <section className="g-sect"><Toggle label={<strong>{which === 'header' ? 'Header' : 'Footer'}</strong>} checked={h.visible} onChange={visible => set(s => ({ ...s, visible }))} />
    {h.visible && <><div className="g-grid3" style={{ marginTop: 8 }}>{(['left', 'center', 'right'] as const).map(slot => <Field key={slot} label={slot[0].toUpperCase() + slot.slice(1)}><Input value={h[slot]} onFocus={() => setLast({ which, slot })} onChange={e => set(s => ({ ...s, [slot]: e.target.value }))} /></Field>)}</div>
      <div style={{ marginTop: 8 }}><Check label="Also on the first page" checked={h.onFirstPage} onChange={onFirstPage => set(s => ({ ...s, onFirstPage }))} /></div></>}</section>
  const layout = useDerived(s => s.layout)
  const page = layout?.pages[1] ? parseInt(layout.pages[1].label) || 1 : 1
  const shown = useMemo(() => ({ ...doc, header: { ...header, onFirstPage: header.onFirstPage || page === 1 }, footer: { ...footer, onFirstPage: footer.onFirstPage || page === 1 }, watermark: { ...wm, text: wm.text || 'Confidential' } }), [doc, header, footer, wm, page])
  return <Dialog title="Headers, footers and watermark" width={900} footer={<><span className="g-grow" /><Button onClick={closeDialog}>Cancel</Button><Button v="primary" onClick={save}>Apply</Button></>}>
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 300px', gap: 28 }}><div>
      {row('header', header, setHeader)}{row('footer', footer, setFooter)}
      <div className="g-field" style={{ paddingBottom: 16 }}><span className="g-label">Insert into {last.which}, {last.slot}</span><div className="g-chips">{TOKENS.map(([t, l]) => <button key={t} type="button" className="g-chip" onMouseDown={e => e.preventDefault()} onClick={() => add(t)}>{l}</button>)}</div></div>
      <section className="g-sect"><Toggle label={<strong>Watermark</strong>} hint="Printed across every page. Put the reader’s name here to trace a copy." checked={wm.enabled} onChange={enabled => setWm(w => ({ ...w, enabled }))} />
        {wm.enabled && <div className="g-grid2" style={{ marginTop: 8 }}><Field label="Text"><Input value={wm.text} placeholder="Confidential" onChange={e => setWm(w => ({ ...w, text: e.target.value }))} /></Field><Field label={`Strength, ${Math.round(wm.opacity * 100)}%`}><input type="range" min={4} max={40} value={Math.round(wm.opacity * 100)} style={{ height: 30 }} onChange={e => setWm(w => ({ ...w, opacity: +e.target.value / 100 }))} /></Field></div>}</section>
    </div>
      <PrintPreview label="Page preview" doc={shown} width={300} choices={{ titlePage: false, pages: { from: page, to: page } }} /></div>
  </Dialog>
}

export function TitlePageDialog() {
  const doc = useApp(s => s.doc!)
  const [t, setT] = useState<TitlePageField>(() => ({ ...doc.titlePage, title: doc.titlePage.title || (/^untitled/i.test(doc.title) ? '' : doc.title), author: doc.titlePage.author || doc.author, visible: true }))
  const put = (k: keyof TitlePageField) => (e: { target: { value: string } }) => setT(s => ({ ...s, [k]: e.target.value }))
  const save = () => { useApp.getState().update((d): ScriptDocument => ({ ...d, titlePage: t, title: /^untitled/i.test(d.title) && t.title.trim() ? t.title.split('\n')[0].trim() : d.title })); closeDialog() }
  // The preview is the real print output for this title page and one short line.
  const shown = useMemo(() => ({ ...doc, titlePage: t, elements: [el('action', '')], lockedPages: [] }), [doc, t])
  return <Dialog title="Title page" width={900} footer={<><div className="g-grow"><Check label="Include when printing and exporting" checked={t.visible} onChange={visible => setT(s => ({ ...s, visible }))} /></div><Button onClick={closeDialog}>Cancel</Button><Button v="primary" onClick={save}>Save title page</Button></>}>
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: 28 }}>
      <div className="g-stack">
        <Field label="Title"><Textarea data-autofocus rows={2} style={{ minHeight: 44 }} value={t.title} onChange={put('title')} /></Field>
        <Field label="Episode"><Textarea rows={2} style={{ minHeight: 44 }} value={t.episode} placeholder="Episode 101, Pilot" onChange={put('episode')} /></Field>
        <div className="g-grid2"><Field label="Credit"><Input list="g-credits" value={t.credit} onChange={put('credit')} /><datalist id="g-credits">{['Written by', 'Screenplay by', 'Teleplay by', 'Story by', 'Created by'].map(c => <option key={c} value={c} />)}</datalist></Field><Field label="Author"><Input value={t.author} onChange={put('author')} /></Field></div>
        <Field label="Based on"><Input value={t.basedOn} placeholder="Based on the novel by…" onChange={put('basedOn')} /></Field>
        <Field label="Additional lines"><Textarea rows={2} style={{ minHeight: 44 }} value={t.extra} placeholder="Directed by…" onChange={put('extra')} /></Field>
        <div className="g-grid2"><Field label="Draft"><Input value={t.draft} placeholder="Second draft" onChange={put('draft')} /></Field><Field label="Date"><Input value={t.date} placeholder={new Date().toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' })} onChange={put('date')} /></Field></div>
        <div className="g-grid2"><Field label="Contact"><Textarea rows={3} value={t.contact} onChange={put('contact')} /></Field><Field label="Copyright"><Textarea rows={3} value={t.copyright} onChange={put('copyright')} /></Field></div>
        <Field label="Other notes"><Textarea rows={2} style={{ minHeight: 44 }} value={t.notes} onChange={put('notes')} /></Field>
      </div>
      <div style={{ opacity: t.visible ? 1 : 0.5 }}><PrintPreview label="Title page preview" doc={shown} width={356} choices={{ titlePage: true, watermark: null }} /></div>
    </div>
  </Dialog>
}
