/** Word documents, read and written as WordprocessingML inside a zip. */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { ELEMENT_LABELS, PRINTED_TYPES, styleOf, screenplayStyles, type ElementStyle, type ElementType, type Run, type ScriptDocument, type ScriptElement } from '../model'
import { classifyFlat, classifyLines, takeNumber, type SourceLine } from './classify'
import { readXml, type XmlNode } from './fdx'
import {
  ACT_RE, SCENE_RE, TRANSITION_RE, blocksOf, elRuns, importedDocument, joinText, liveRuns, titleFromLines, titleToLines, trimRuns, xmlAttr, xmlText, type TitleLine,
} from './shared'

const BAD = 'This Word document is damaged and could not be opened.'
const MAX = 200 * 1024 * 1024

// ---- Reading ---------------------------------------------------------------

const kid = (n: XmlNode | undefined, tag: string) => n?.kids.find(k => k.tag === tag)
const val = (n: XmlNode | undefined) => n?.attrs['w:val']
const on = (n: XmlNode | undefined): boolean | undefined => n ? !/^(0|false|off|none)$/i.test(val(n) ?? '1') : undefined

const STYLE_TYPES: [RegExp, ElementType][] = [
  [/scene|slug/i, 'scene'], [/parenthetical|wryly/i, 'parenthetical'], [/dialog/i, 'dialogue'], [/character(?! ?style)|^cue$|speaker/i, 'character'],
  [/transition/i, 'transition'], [/^shot|camera/i, 'shot'], [/cast ?list/i, 'castlist'], [/lyric|song/i, 'lyrics'], [/^act\b(?!ion)|act break|new act|end of act/i, 'act'],
  [/action|stage direction|scene ?description|business/i, 'action'], [/^general$/i, 'general'],
]
const styleType = (name: string): ElementType | undefined =>
  /description/i.test(name) ? 'action' : STYLE_TYPES.find(([re]) => re.test(name))?.[1]

interface Style { name: string; based?: string; left?: number; right?: number; first?: number; align?: string; b?: boolean; i?: boolean; u?: boolean; caps?: boolean; before?: number; pageBreak?: boolean }

function readProps(ppr: XmlNode | undefined, rpr: XmlNode | undefined): Partial<Style> {
  const out: Partial<Style> = {}
  const ind = kid(ppr, 'w:ind')?.attrs
  const n = (v: string | undefined) => { const f = parseFloat(v ?? ''); return Number.isFinite(f) ? f / 1440 : undefined }
  if (ind) {
    out.left = n(ind['w:left'] ?? ind['w:start']); out.right = n(ind['w:right'] ?? ind['w:end'])
    const hang = n(ind['w:hanging'])
    out.first = hang !== undefined ? -hang : n(ind['w:firstLine'])
  }
  out.align = val(kid(ppr, 'w:jc'))
  out.pageBreak = on(kid(ppr, 'w:pageBreakBefore'))
  const before = parseFloat(kid(ppr, 'w:spacing')?.attrs['w:before'] ?? '')
  if (Number.isFinite(before)) out.before = before / 240
  out.b = on(kid(rpr, 'w:b')); out.i = on(kid(rpr, 'w:i')); out.u = on(kid(rpr, 'w:u')); out.caps = on(kid(rpr, 'w:caps'))
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined))
}

const HIGHLIGHT: Record<string, string> = { yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', red: '#ff0000', blue: '#0000ff', lightGray: '#c0c0c0', darkYellow: '#808000' }

export function parseDocx(bytes: Uint8Array): ScriptDocument {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes, { filter: f => {
      if (!/^word\/(document|styles)\.xml$/.test(f.name)) return false
      if (f.originalSize > MAX) throw new Error('too large')
      return true
    } })
  } catch { throw new Error(BAD) }
  if (!files['word/document.xml']) throw new Error(BAD)
  const body = kid(kid(readXml(strFromU8(files['word/document.xml']), BAD), 'w:document'), 'w:body')
  if (!body) throw new Error(BAD)

  const styles = new Map<string, Style>()
  let normal = ''
  if (files['word/styles.xml']) for (const s of kid(readXml(strFromU8(files['word/styles.xml']), BAD), 'w:styles')?.kids ?? []) {
    if (s.tag !== 'w:style' || !s.attrs['w:styleId']) continue
    if (s.attrs['w:default'] === '1' && s.attrs['w:type'] === 'paragraph') normal = s.attrs['w:styleId']
    styles.set(s.attrs['w:styleId'], { name: val(kid(s, 'w:name')) ?? '', based: val(kid(s, 'w:basedOn')), ...readProps(kid(s, 'w:pPr'), kid(s, 'w:rPr')) })
  }
  const resolve = (id: string | undefined): Style => {
    const chain: Style[] = []
    for (let k = id || normal, n = 0; k && n < 12; n++) { const s = styles.get(k); if (!s) break; chain.unshift(s); k = s.based ?? '' }
    const own = styles.get(id || normal)
    return Object.assign({ name: '' }, ...chain, { name: own?.name ?? id ?? '' })
  }
  const sect = kid(body, 'w:sectPr')
  const margin = (parseFloat(kid(sect, 'w:pgMar')?.attrs['w:left'] ?? '') || 2160) / 1440
  const marginRight = (parseFloat(kid(sect, 'w:pgMar')?.attrs['w:right'] ?? '') || 1440) / 1440
  const width = (parseFloat(kid(sect, 'w:pgSz')?.attrs['w:w'] ?? '') || 12240) / 1440

  interface Para { runs: Run[]; style: Style; type?: ElementType; dual?: 'left' | 'right'; number?: string; pageBreak: boolean; left: number; align: string; jc?: string }
  const paras: Para[] = []
  let breakNext = false

  const readParagraph = (p: XmlNode, dual?: 'left' | 'right') => {
    const ppr = kid(p, 'w:pPr')
    const style: Style = { ...resolve(val(kid(ppr, 'w:pStyle'))), ...readProps(ppr, undefined) }
    const type = styleType(style.name)
    const runs: Run[] = []
    let number = ''
    let pageBreak = breakNext || !!style.pageBreak
    breakNext = false
    const readRun = (r: XmlNode) => {
      const rpr = kid(r, 'w:rPr')
      const charId = val(kid(rpr, 'w:rStyle'))
      const cs = charId ? resolve(charId) : undefined
      const own = readProps(undefined, rpr)
      let text = ''
      for (const k of r.kids) {
        if (k.tag === 'w:t') text += k.text
        else if (k.tag === 'w:tab') text += '\t'
        else if (k.tag === 'w:noBreakHyphen') text += '-'
        else if (k.tag === 'w:br' || k.tag === 'w:cr') {
          if (k.attrs['w:type'] === 'page') { if (joinText(runs).trim() || text.trim()) breakNext = true; else pageBreak = true } else if (k.attrs['w:type'] !== 'column') text += '\n'
        }
      }
      if (!text) return
      if (cs && /scene ?number/i.test(cs.name)) { number ||= text.trim(); return }
      if (own.caps ?? cs?.caps ?? false) text = text.toUpperCase()
      const run: Run = { text }
      const typed = type !== undefined
      // Formatting that comes from a recognized element style belongs to the element, not the words.
      if (own.b ?? cs?.b ?? (!typed && style.b)) run.b = true
      if (own.i ?? cs?.i ?? (!typed && style.i)) run.i = true
      if (own.u ?? cs?.u ?? (!typed && style.u)) run.u = true
      if (on(kid(rpr, 'w:strike'))) run.s = true
      const color = val(kid(rpr, 'w:color'))
      if (color && /^[0-9a-f]{6}$/i.test(color) && color !== '000000') run.color = '#' + color.toLowerCase()
      const shade = kid(rpr, 'w:shd')?.attrs['w:fill']
      const hl = HIGHLIGHT[val(kid(rpr, 'w:highlight')) ?? ''] ?? (shade && /^[0-9a-f]{6}$/i.test(shade) && !/^ffffff$/i.test(shade) ? '#' + shade.toLowerCase() : undefined)
      if (hl) run.highlight = hl
      runs.push(run)
    }
    const walk = (n: XmlNode) => {
      for (const k of n.kids) {
        if (k.tag === 'w:r') readRun(k)
        else if (['w:ins', 'w:hyperlink', 'w:smartTag', 'w:sdt', 'w:sdtContent', 'w:fldSimple', 'w:moveTo'].includes(k.tag)) walk(k)
      }
    }
    walk(p)
    if (kid(ppr, 'w:sectPr')) breakNext = true
    paras.push({ runs, style, type, dual, number, pageBreak, left: margin + (style.left ?? 0) + (number ? 0 : style.first ?? 0), align: style.align ?? 'left', jc: val(kid(ppr, 'w:jc')) })
  }
  const walkBody = (n: XmlNode, dual?: 'left' | 'right') => {
    for (const k of n.kids) {
      if (k.tag === 'w:p') readParagraph(k, dual)
      else if (k.tag === 'w:sdt' || k.tag === 'w:sdtContent' || k.tag === 'w:ins') walkBody(k, dual)
      else if (k.tag === 'w:tbl') for (const row of k.kids.filter(r => r.tag === 'w:tr')) {
        const cells = row.kids.filter(c => c.tag === 'w:tc')
        // Two cells that both open with a cue are side-by-side dialogue.
        const cue = (c: XmlNode) => { const p = kid(c, 'w:p'); return !!p && styleType(resolve(val(kid(kid(p, 'w:pPr'), 'w:pStyle'))).name) === 'character' }
        const pair = cells.length === 2 && cells.every(cue)
        cells.forEach((c, i) => walkBody(c, pair ? (i ? 'right' : 'left') : undefined))
      }
    }
  }
  walkBody(body)

  // A cover page is whatever precedes the first page break or script element, if it reads like one.
  let titlePage
  let list = paras
  const cut = paras.findIndex((p, i) => i > 0 && (p.pageBreak || p.type !== undefined || SCENE_RE.test(joinText(p.runs)) || TRANSITION_RE.test(joinText(p.runs)) || ACT_RE.test(joinText(p.runs))))
  if (cut > 0 && cut < 90 && paras[0].type === undefined) {
    const head = paras.slice(0, cut)
    const words = head.map(p => joinText(p.runs).trim()).filter(Boolean)
    if (words.length && words.length < 40 && (paras[cut].pageBreak || words.some(w => /\bby\b/i.test(w))) && !words.some(w => SCENE_RE.test(w))) {
      const field = (s: string) => s.match(/^Title Page (title|episode|extra|credit|author|basedOn|draft|date|contact|copyright|notes)$/)?.[1] as TitleLine['field']
      titlePage = titleFromLines(head.flatMap(p => joinText(p.runs).split('\n').map(text => ({
        text, align: p.align === 'center' ? 'center' as const : p.align === 'right' ? 'right' as const : 'left' as const, ...(field(p.style.name) ? { field: field(p.style.name) } : {}),
      }))))
      if (titlePage.visible) { list = paras.slice(cut); if (list[0]) list[0].pageBreak = false }
    }
  }

  const standard = screenplayStyles()
  const typed = list.filter(p => p.type && joinText(p.runs).trim()).length
  const filled = list.filter(p => joinText(p.runs).trim())
  let elements: ScriptElement[]
  if (typed >= filled.length * 0.5 && filled.length) {
    elements = list.filter(p => p.type || joinText(p.runs).trim()).map(p => {
      const e = elRuns(p.type ?? 'action', p.runs)
      if (p.dual) e.dual = p.dual
      if (e.type === 'scene') takeNumber(e, p.number || undefined)
      if (p.pageBreak) e.pageBreak = true
      const own = p.jc === 'both' || p.jc === 'start' ? 'left' : p.jc === 'end' ? 'right' : p.jc
      if ((own === 'left' || own === 'center' || own === 'right') && own !== standard[e.type].align) e.align = own
      return e
    })
  } else {
    let gap = 0
    const lines: SourceLine[] = []
    const breaks = new Set<SourceLine>()
    for (const p of list) for (const [i, row] of splitRows(p.runs).entries()) {
      const text = joinText(row)
      if (!text.trim()) { gap++; continue }
      // Leading tabs and spaces are how many writers indent by hand.
      const lead = text.match(/^\s*/)![0]
      const indent = [...lead].reduce((x, ch) => ch === '\t' ? Math.floor(x / 0.5 + 1) * 0.5 : x + 0.1, 0)
      const trimmed = trimRuns(row)
      const length = joinText(trimmed).length * 0.1
      const room = width - margin - marginRight
      const x = p.align === 'center' ? margin + Math.max(0, (room - length) / 2) : p.align === 'right' ? width - marginRight - length : p.left + indent
      const line: SourceLine = { runs: trimmed, x, right: x + length, gap: gap + (i === 0 ? Math.round(p.style.before ?? 0) : 0), ...(p.type ? { type: p.type } : {}), ...(p.dual ? { dual: p.dual } : {}), ...(p.number ? { number: p.number } : {}) }
      if (p.pageBreak && !i) breaks.add(line)
      lines.push(line)
      gap = 0
    }
    const xs = lines.map(l => l.x), min = Math.min(...xs)
    const indented = xs.filter(x => x > min + 0.7).length >= Math.max(1, lines.length * 0.08)
    elements = indented ? classifyLines(lines, { width, paragraphs: true }) : classifyFlat(lines, !lines.some(l => l.gap > 0) || !lines.some(l => l.gap === 0))
    if (breaks.size && elements.length === lines.length) lines.forEach((l, i) => { if (breaks.has(l)) elements[i].pageBreak = true })
  }
  return importedDocument({ elements, ...(titlePage?.visible ? { titlePage } : {}) })
}

function splitRows(runs: Run[]): Run[][] {
  const out: Run[][] = [[]]
  for (const r of runs) r.text.split('\n').forEach((t, i) => { if (i) out.push([]); if (t) out[out.length - 1].push({ ...r, text: t }) })
  return out
}

// ---- Writing ---------------------------------------------------------------

const twips = (inches: number) => Math.round(inches * 1440)
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const styleId = (t: ElementType) => ELEMENT_LABELS[t].replace(/[^A-Za-z]/g, '')
/** "Character" alone reads as a character style in Word, so element names stay as people know them. */
const styleName = (t: ElementType) => t === 'act' ? 'Act Break' : ELEMENT_LABELS[t]

export function serializeDocx(doc: ScriptDocument): Uint8Array {
  const p = doc.page
  const marginLeft = 1.5, marginRight = 1
  const text = (s: string) => s.split(/([\n\t])/).filter(Boolean).map(t => t === '\n' ? '<w:br/>' : t === '\t' ? '<w:tab/>' : `<w:t xml:space="preserve">${xmlText(t)}</w:t>`).join('')
  const hex = (c: string | undefined) => c?.match(/^#([0-9a-f]{6})/i)?.[1].toUpperCase()
  const run = (r: Run) => {
    const c = hex(r.color), h = hex(r.highlight)
    const props = [r.b && '<w:b/>', r.i && '<w:i/>', r.s && '<w:strike/>', c && `<w:color w:val="${c}"/>`, r.u && '<w:u w:val="single"/>', h && `<w:shd w:val="clear" w:color="auto" w:fill="${h}"/>`].filter(Boolean).join('')
    return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}${text(r.text)}</w:r>`
  }
  const element = (e: ScriptElement, cell = false, opens = false): string => {
    const s = styleOf(doc, e)
    const own = e.custom ? doc.customElements.findIndex(c => c.name === e.custom && c.type === e.type) : -1
    const n = !cell && e.type === 'scene' && doc.numbering.enabled ? e.scene?.number : ''
    const left = twips(s.left - marginLeft), right = twips(p.width - marginRight - s.right)
    const ind = cell ? `<w:ind w:left="${twips(e.type === 'character' ? 0.9 : e.type === 'parenthetical' ? 0.4 : 0)}" w:right="100"/>` : n ? `<w:ind w:left="${left}" w:right="${right}" w:hanging="720"/>` : ''
    const props = [
      `<w:pStyle w:val="${own < 0 ? styleId(e.type) : `Custom${own + 1}`}"/>`, (e.pageBreak || opens) && !cell && '<w:pageBreakBefore/>', n && `<w:tabs><w:tab w:val="left" w:pos="${left}"/></w:tabs>`, ind,
      e.align && `<w:jc w:val="${e.align}"/>`,
    ].filter(Boolean).join('')
    return `<w:p><w:pPr>${props}</w:pPr>${n ? `<w:r><w:rPr><w:rStyle w:val="SceneNumber"/></w:rPr><w:t>${xmlText(n)}</w:t><w:tab/></w:r>` : ''}${liveRuns(e).map(run).join('')}</w:p>`
  }
  const cellOf = (list: ScriptElement[]) => `<w:tc><w:tcPr><w:tcW w:w="${twips(3)}" w:type="dxa"/></w:tcPr>${list.length ? list.map(e => element(e, true)).join('') : '<w:p/>'}</w:tc>`
  const title = titleToLines(doc.titlePage)
  const fields = [...new Set(title.map(l => l.field).filter(Boolean))] as string[]
  const cover = title.map(l => `<w:p><w:pPr><w:pStyle w:val="${l.field ? 'TitlePage' + l.field : 'Normal'}"/><w:jc w:val="${l.align}"/></w:pPr>${l.text ? `<w:r>${text(l.text)}</w:r>` : ''}</w:p>`).join('') +
    (title.length && doc.elements[0]?.dual ? '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' : '')
  const blocks = blocksOf(doc.elements).map((b, i, all) => b.kind === 'single' ? element(b.left[0], false, i === 0 && title.length > 0)
    : `<w:tbl><w:tblPr><w:tblW w:w="${twips(6)}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="${twips(3)}"/><w:gridCol w:w="${twips(3)}"/></w:tblGrid><w:tr>${cellOf(b.left)}${cellOf(b.right)}</w:tr></w:tbl>` +
      (all[i + 1]?.kind === 'dual' || i === all.length - 1 ? '<w:p/>' : ''))
  const document = `${HEAD}<w:document ${W}><w:body>${cover}${blocks.join('')}<w:sectPr><w:headerReference w:type="default" r:id="rId2"/>` +
    `<w:pgSz w:w="${twips(p.width)}" w:h="${twips(p.height)}"/><w:pgMar w:top="${twips(p.top)}" w:right="${twips(marginRight)}" w:bottom="${twips(p.bottom)}" w:left="${twips(marginLeft)}" w:header="${twips(p.header)}" w:footer="${twips(p.footer)}" w:gutter="0"/>` +
    `${title.length ? '<w:pgNumType w:start="0"/>' : ''}<w:titlePg/></w:sectPr></w:body></w:document>`

  const style = (t: ElementType, s: ElementStyle = doc.styles[t], id = styleId(t), name = styleName(t)) => {
    const keep = t === 'scene' || t === 'character' || t === 'parenthetical' ? '<w:keepNext/>' : ''
    const r = [s.bold && '<w:b/>', s.italic && '<w:i/>', s.caps && '<w:caps/>', s.underline && '<w:u w:val="single"/>'].filter(Boolean).join('')
    return `<w:style w:type="paragraph" w:customStyle="1" w:styleId="${id}"><w:name w:val="${xmlAttr(name)}"/><w:basedOn w:val="Normal"/><w:next w:val="${styleId(s.next)}"/><w:qFormat/>` +
      `<w:pPr>${keep}<w:keepLines/>${s.startsPage ? '<w:pageBreakBefore/>' : ''}<w:spacing w:before="${Math.round(s.spaceBefore * 240)}" w:line="${Math.round((s.lineSpacing ?? 1) * 240)}" w:lineRule="${(s.lineSpacing ?? 1) === 1 ? 'exact' : 'auto'}"/>` +
      `<w:ind w:left="${twips(s.left - marginLeft)}" w:right="${twips(p.width - marginRight - s.right)}"/><w:jc w:val="${s.align}"/>${t === 'scene' ? '<w:outlineLvl w:val="0"/>' : ''}</w:pPr>${r ? `<w:rPr>${r}</w:rPr>` : ''}</w:style>`
  }
  const styles = `${HEAD}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New" w:eastAsia="Courier New"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:rPrDefault>` +
    `<w:pPrDefault><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="exact"/></w:pPr></w:pPrDefault></w:docDefaults>` +
    `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Header"><w:name w:val="header"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="right"/></w:pPr></w:style>` +
    `<w:style w:type="character" w:customStyle="1" w:styleId="SceneNumber"><w:name w:val="Scene Number"/></w:style>` +
    fields.map(f => `<w:style w:type="paragraph" w:customStyle="1" w:styleId="TitlePage${f}"><w:name w:val="Title Page ${f}"/><w:basedOn w:val="Normal"/></w:style>`).join('') +
    PRINTED_TYPES.map(t => style(t)).join('') + doc.customElements.map((c, i) => style(c.type, c.style, `Custom${i + 1}`, c.name)).join('') + '</w:styles>'
  const header = `${HEAD}<w:hdr ${W}><w:p><w:pPr><w:pStyle w:val="Header"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:t>.</w:t></w:r></w:p></w:hdr>`
  const fonts = `${HEAD}<w:fonts ${W}><w:font w:name="Courier New"><w:altName w:val="Courier Prime"/><w:family w:val="modern"/><w:pitch w:val="fixed"/></w:font></w:fonts>`
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const pkg = 'http://schemas.openxmlformats.org/package/2006'
  const wml = 'application/vnd.openxmlformats-officedocument.wordprocessingml'
  const files: Record<string, string> = {
    '[Content_Types].xml': `${HEAD}<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/word/document.xml" ContentType="${wml}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${wml}.styles+xml"/><Override PartName="/word/header1.xml" ContentType="${wml}.header+xml"/>` +
      `<Override PartName="/word/fontTable.xml" ContentType="${wml}.fontTable+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    '_rels/.rels': `${HEAD}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="${pkg}/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    'docProps/core.xml': `${HEAD}<cp:coreProperties xmlns:cp="${pkg}/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xmlText(doc.title)}</dc:title><dc:creator>${xmlText(doc.titlePage.author.replace(/\n/g, ', '))}</dc:creator></cp:coreProperties>`,
    'word/_rels/document.xml.rels': `${HEAD}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${rel}/header" Target="header1.xml"/><Relationship Id="rId3" Type="${rel}/fontTable" Target="fontTable.xml"/></Relationships>`,
    'word/document.xml': document, 'word/styles.xml': styles, 'word/header1.xml': header, 'word/fontTable.xml': fonts,
  }
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])), { level: 6 })
}
