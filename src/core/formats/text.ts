/** Plain-text screenplays: read by indentation or by shape, written in standard columns. */
import { PRINTED_TYPES, styleOf } from '../model'
import type { ScriptDocument, ScriptElement, ElementStyle } from '../model'
import { classifyFlat, classifyLines, type SourceLine } from './classify'
import { looksLikeFountain, parseFountain } from './fountain'
import {
  SCENE_RE, TRANSITION_RE, ACT_RE, blocksOf, importedDocument, joinText, liveRuns, titleFromLines, titleToLines, wrap, type TitleLine,
} from './shared'

const PAGE_NUMBER = /^\s*(?:page\s+)?\d{1,3}[A-Z]?\.?\s*$/i
const CONTINUED = /^\s*(?:\d+[A-Z]?\s+)?\(?CONTINUED:?\)?(?:\s*\(\d+\))?(?:\s+\d+[A-Z]?)?\s*$/

export function parseText(source: string): ScriptDocument {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\u0000/g, '')
  const pages = text.split('\f')
  const raw: { text: string; indent: number; gap: number; pageTop: boolean }[] = []
  pages.forEach((page, p) => {
    let gap = 0, top = true
    for (const line of page.split('\n')) {
      const s = line.replace(/\t/g, '        ').replace(/\u00a0/g, ' ').trimEnd()
      if (!s.trim()) { gap++; continue }
      const indent = s.length - s.trimStart().length
      if ((indent > 30 && PAGE_NUMBER.test(s) && raw.length) || CONTINUED.test(s)) { gap = Math.max(gap, 1); continue }
      raw.push({ text: s.trim(), indent, gap, pageTop: top && p > 0 })
      gap = 0; top = false
    }
  })
  if (!raw.length) return importedDocument({ elements: [] })
  const min = Math.min(...raw.map(r => r.indent))
  const deep = raw.filter(r => r.indent - min >= 8).length
  const indented = deep >= Math.max(1, raw.length * 0.08)
  if (!indented && (looksLikeFountain(text))) return parseFountain(text)

  // Everything before the first heading, transition or act marker may be a title page.
  const start = raw.findIndex(r => { const t = r.text.replace(/^\d+[A-Z]?\s+/, ''); return SCENE_RE.test(t) || TRANSITION_RE.test(t) || ACT_RE.test(t) })
  let titlePage
  let body = raw
  if (start > 0 && start < 40) {
    const head = raw.slice(0, start)
    const by = head.some(r => /^(?:written|screenplay|teleplay|created|story)?\s*by\b/i.test(r.text))
    if (by) {
      const lines: TitleLine[] = head.flatMap(r => [...Array.from({ length: Math.min(r.gap, 4) }, () => ({ text: '', align: 'center' as const })), { text: r.text, align: r.indent - min > 6 ? 'center' as const : 'left' as const }])
      const tp = titleFromLines(lines)
      if (tp.visible) { titlePage = tp; body = raw.slice(start) }
    }
  }
  const lines: SourceLine[] = body.map(r => {
    // Scene numbers sit in both margins.
    const m = r.text.match(/^([A-Z]{0,2}\d+[A-Z]{0,2})[.)]?(\s+)(?=(?:INT|EXT|EST|I\.?\/E|E\.?\/I)\b)/i)
    const s = m ? r.text.slice(m[0].length) : r.text
    const indent = m ? r.indent + m[0].length : r.indent
    return { runs: [{ text: s }], x: indent / 10, right: (indent + s.length) / 10, gap: r.gap, pageTop: r.pageTop, ...(m ? { number: m[1] } : {}) }
  })
  const elements = indented ? classifyLines(splitDual(lines), { width: 6.5 + min / 5 }) : classifyFlat(lines)
  return importedDocument({ elements, ...(titlePage ? { titlePage } : {}) })
}

/** Two cues on one line start side-by-side dialogue; cut each line down the gutter. */
function splitDual(lines: SourceLine[]): SourceLine[] {
  const out: SourceLine[] = []
  for (let i = 0; i < lines.length; i++) {
    const text = joinText(lines[i].runs)
    const m = text.match(/^(\S.*?\S)(\s{4,})(\S.*)$/)
    const caps = (s: string) => /[A-Z]/.test(s) && !/[a-z]/.test(s.replace(/\([^)]*\)/g, ''))
    if (!m || !caps(m[1]) || !caps(m[3]) || SCENE_RE.test(text) || lines[i].gap === 0 || !lines[i + 1] || lines[i + 1].gap > 0) { out.push(lines[i]); continue }
    let end = i + 1
    while (end < lines.length && lines[end].gap === 0 && !lines[end].pageTop) end++
    const block = lines.slice(i, end).map(l => ({ at: Math.round(l.x * 10), text: joinText(l.runs) }))
    // The gutter is the left edge of the second column.
    const starts = block.slice(1).flatMap(b => { const g = b.text.match(/^(.*\S)(\s{2,})(\S.*)$/); return g ? [b.at + g[1].length + g[2].length] : [] })
    const cue2 = block[0].at + m[1].length + m[2].length
    const deep = block.slice(1).filter(b => b.at > cue2 - 14 && b.at > block[0].at + 6).map(b => b.at)
    const gutter = Math.min(cue2, ...starts.filter(s => s > block[0].at + 4), ...deep)
    const side = (right: boolean) => block.forEach((b, k) => {
      const cut = gutter - b.at
      const s = right ? (cut <= 0 ? b.text : b.text.slice(cut)) : (cut <= 0 ? '' : b.text.slice(0, cut))
      if (!s.trim()) return
      const at = (right ? Math.max(gutter, b.at) : b.at) + (s.length - s.trimStart().length)
      out.push({ runs: [{ text: s.trim() }], x: at / 10, right: (at + s.trim().length) / 10, gap: k ? 0 : lines[i].gap, dual: right ? 'right' : 'left' })
    })
    side(false); side(true)
    i = end - 1
  }
  return out
}

// ---- Writing ---------------------------------------------------------------

const caps = (s: string, st: ElementStyle) => st.caps ? s.toUpperCase() : s

function setLine(text: string, left: number, width: number, align: string): string {
  const space = align === 'center' ? Math.floor((width - text.length) / 2) : align === 'right' ? width - text.length : 0
  return ' '.repeat(Math.max(0, left + space)) + text
}

/** Lay an element out at its own columns; `from` is the paper column that becomes the first output column. */
function layoutElement(e: ScriptElement, st: ElementStyle, from: number): string[] {
  const left = Math.round(st.left * 10) - from
  const width = Math.max(1, Math.round((st.right - st.left) * 10))
  return wrap(liveRuns(e), width).map(r => setLine(caps(joinText(r), st).trimEnd(), left, width, e.align ?? st.align).trimEnd())
}

export function serializeText(doc: ScriptDocument): string {
  const out: string[] = []
  const numbered = doc.numbering.enabled && doc.elements.some(e => e.scene?.number)
  const from = Math.max(0, Math.round(Math.min(...PRINTED_TYPES.map(t => doc.styles[t].left)) * 10)) - (numbered ? 8 : 0)
  const title = titleToLines(doc.titlePage)
  if (title.length) {
    for (const l of title) out.push(setLine(l.text, 0, 60, l.align).trimEnd())
    out.push('\f')
  }
  const styleGap = (e: ScriptElement) => Math.round(styleOf(doc, e).spaceBefore)
  let first = true
  const space = (e: ScriptElement) => {
    if (first) { first = false; return }
    if (e.pageBreak || styleOf(doc, e).startsPage) { out.push('\f'); return }
    for (let i = 0; i < styleGap(e); i++) out.push('')
  }
  for (const b of blocksOf(doc.elements)) {
    if (b.kind === 'single' || !b.left.length || !b.right.length) {
      for (const e of [...b.left, ...b.right]) {
        const rows = layoutElement(e, styleOf(doc, e), from)
        space(e)
        const n = e.type === 'scene' && numbered ? e.scene?.number : ''
        if (n && rows.length) {
          const base = Math.round(doc.styles.scene.left * 10) - from
          if (doc.numbering.left) rows[0] = n.padEnd(Math.max(n.length + 1, base)) + rows[0].slice(base)
          if (doc.numbering.right) rows[0] = rows[0].padEnd(base + 62) + n
        }
        out.push(...rows)
      }
      continue
    }
    space(b.left[0])
    const start = Math.round(doc.styles.action.left * 10) - from
    const column = (list: ScriptElement[]) => list.flatMap(e => {
      const inset = e.type === 'character' ? 9 : e.type === 'parenthetical' ? 4 : 0
      return wrap(liveRuns(e), 28 - inset).map(r => ' '.repeat(inset) + caps(joinText(r), styleOf(doc, e)).trimEnd())
    })
    const l = column(b.left), r = column(b.right)
    for (let i = 0; i < Math.max(l.length, r.length); i++) out.push((' '.repeat(start) + (l[i] ?? '').padEnd(32) + (r[i] ?? '')).trimEnd())
  }
  return out.join('\n').replace(/\n?\f\n?/g, '\n\f').replace(/^\n/, '') + '\n'
}
