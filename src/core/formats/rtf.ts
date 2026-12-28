/** Rich Text export with a paragraph style per element. */
import { ELEMENT_LABELS, PRINTED_TYPES, styleOf, type ElementStyle, type Run, type ScriptDocument, type ScriptElement } from '../model'
import { liveRuns, stripIllegal, titleToLines } from './shared'

/** Escape text; everything outside ASCII becomes a signed 16-bit unicode escape per UTF-16 unit. */
export function rtfText(s: string): string {
  let out = ''
  const clean = stripIllegal(s)
  for (let i = 0; i < clean.length; i++) {
    const c = clean.charCodeAt(i), ch = clean[i]
    if (ch === '\\' || ch === '{' || ch === '}') out += '\\' + ch
    else if (ch === '\n') out += '\\line '
    else if (ch === '\t') out += '\\tab '
    else if (c < 128) out += ch
    else out += `\\u${c > 32767 ? c - 65536 : c}?`
  }
  return out
}

const twips = (inches: number) => Math.round(inches * 1440)
/** Exactly 12 points a line. Proportional spacing would follow the font's own height and drift off the page count. */
const exact = (lines = 1) => `\\sl-${Math.round(lines * 240)}\\slmult0`

export function serializeRtf(doc: ScriptDocument): string {
  const p = doc.page
  const marginLeft = 1.5, marginRight = 1
  const colors: string[] = []
  const color = (hex: string | undefined) => {
    const m = hex?.match(/^#([0-9a-f]{6})/i)
    if (!m) return 0
    const v = m[1].toLowerCase()
    if (!colors.includes(v)) colors.push(v)
    return colors.indexOf(v) + 1
  }
  const paragraph = (s: ElementStyle, align = s.align) =>
    `\\q${align === 'center' ? 'c' : align === 'right' ? 'r' : 'l'}\\li${twips(s.left - marginLeft)}\\ri${twips(p.width - marginRight - s.right)}\\sb${Math.round(s.spaceBefore * 240)}` +
    exact(s.lineSpacing)
  const character = (s: ElementStyle) => `${s.bold ? '\\b' : ''}${s.italic ? '\\i' : ''}${s.underline ? '\\ul' : ''}${s.caps ? '\\caps' : ''}`
  const run = (r: Run) => {
    const c = color(r.color), h = color(r.highlight)
    const f = `${r.b ? '\\b' : ''}${r.i ? '\\i' : ''}${r.u ? '\\ul' : ''}${r.s ? '\\strike' : ''}${c ? `\\cf${c}` : ''}${h ? `\\chshdng0\\chcbpat${h}\\cb${h}` : ''}`
    return f ? `{${f} ${rtfText(r.text)}}` : rtfText(r.text)
  }
  const index = (t: string) => PRINTED_TYPES.indexOf(t as never) + 1
  const body: string[] = []
  const title = titleToLines(doc.titlePage)
  title.forEach(l => body.push(`{\\pard\\plain\\q${l.align === 'center' ? 'c' : l.align === 'right' ? 'r' : 'l'}${exact()}\\f0\\fs24 ${rtfText(l.text)}\\par}`))

  // The title page is a section of its own, so the script after it starts at page 1.
  if (title.length) body.push('\\sect\\sectd\\pgnrestart\\pgnstarts1\\titlepg')
  const element = (e: ScriptElement, cell?: { left: number; right: number }) => {
    const s = styleOf(doc, e)
    const place = cell ? `\\ql\\intbl\\li${twips(cell.left)}\\ri${twips(cell.right)}\\sb${e.type === 'character' ? 240 : 0}${exact()}` : paragraph(s, e.align)
    const keep = e.type === 'scene' || e.type === 'character' || e.type === 'parenthetical' ? '\\keepn' : ''
    const n = !cell && e.type === 'scene' && doc.numbering.enabled ? e.scene?.number ?? '' : ''
    const number = n ? `\\fi-720\\tx${twips(s.left - marginLeft)}` : ''
    const breakBefore = !cell && (e.pageBreak || s.startsPage) ? '\\pagebb' : ''
    return `\\pard\\plain\\s${index(e.type)}${place}${number}${keep}${breakBefore}\\f0\\fs24${character(s)} ${n ? `{${rtfText(n)}\\tab }` : ''}${liveRuns(e).map(run).join('')}`
  }
  for (let i = 0; i < doc.elements.length;) {
    const e = doc.elements[i]
    if (e.dual === 'left') {
      const left: ScriptElement[] = [], right: ScriptElement[] = []
      while (doc.elements[i]?.dual === 'left') left.push(doc.elements[i++])
      while (doc.elements[i]?.dual === 'right') right.push(doc.elements[i++])
      const inset = (x: ScriptElement) => ({ left: x.type === 'character' ? 0.9 : x.type === 'parenthetical' ? 0.4 : 0, right: 0.1 })
      const cell = (list: ScriptElement[]) => (list.length ? list.map(x => element(x, inset(x))).join('\\par\n') : '\\pard\\plain\\intbl') + '\\cell'
      body.push(`{\\trowd\\trgaph0\\trleft0\\cellx${twips(3)}\\cellx${twips(6)}\n${cell(left)}\n${cell(right)}\\row}`)
    } else { body.push(`{${element(e)}\\par}`); i++ }
  }
  const sheet = PRINTED_TYPES.map(t => `{\\s${index(t)}${paragraph(doc.styles[t])}\\f0\\fs24${character(doc.styles[t])}\\snext${index(doc.styles[t].next)} ${rtfText(ELEMENT_LABELS[t])};}`).join('\n')
  const table = colors.map(c => `\\red${parseInt(c.slice(0, 2), 16)}\\green${parseInt(c.slice(2, 4), 16)}\\blue${parseInt(c.slice(4, 6), 16)};`).join('')
  return `{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1
{\\fonttbl{\\f0\\fmodern\\fcharset0 Courier New{\\*\\falt Courier Prime};}}
{\\colortbl;${table}}
{\\stylesheet{\\s0\\f0\\fs24 Normal;}
${sheet}}
{\\info{\\title ${rtfText(doc.title)}}${doc.titlePage.author ? `{\\author ${rtfText(doc.titlePage.author.replace(/\n/g, ', '))}}` : ''}}
\\paperw${twips(p.width)}\\paperh${twips(p.height)}\\margl${twips(marginLeft)}\\margr${twips(marginRight)}\\margt${twips(p.top)}\\margb${twips(p.bottom)}\\headery${twips(p.header)}\\titlepg
{\\header\\pard\\plain\\qr\\f0\\fs24 {\\field{\\*\\fldinst PAGE}{\\fldrslt 1}}.\\par}
${body.join('\n')}
}
`
}
