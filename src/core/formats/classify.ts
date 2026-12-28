/** Turns positioned or loose lines of text into screenplay elements. Shared by the PDF, plain text and Word importers. */
import type { ElementType, Run, ScriptElement } from '../model'
import { characterName } from '../smart'
import { ACT_RE, SCENE_NUMBER_RE, SCENE_RE, SHOT_RE, TRANSITION_RE, elRuns, isCaps, isCue, joinText, trimRuns } from './shared'

export interface SourceLine {
  runs: Run[]
  /** Left and right edges in inches from the left of the paper. */
  x: number
  right?: number
  /** Blank lines above. */
  gap: number
  /** First line of a new page. */
  pageTop?: boolean
  dual?: 'left' | 'right'
  number?: string
  /** Known from a paragraph style; skips the guesswork. */
  type?: ElementType
}

const textOfLine = (l: SourceLine) => joinText(l.runs).trim()

/** Most common value, rounded to a tenth of an inch. Ties go to the smaller. */
export function mode(values: number[]): number | null {
  const count = new Map<number, number>()
  for (const v of values) { const k = Math.round(v * 10) / 10; count.set(k, (count.get(k) ?? 0) + 1) }
  let best: number | null = null, n = 0
  for (const [k, c] of [...count].sort((a, b) => a[0] - b[0])) if (c > n) { best = k; n = c }
  return best
}

export interface Columns { margin: number; dialogue: number | null; paren: number | null; character: number | null }

/** Learn where this document puts each element instead of assuming fixed inches. */
export function learnColumns(lines: SourceLine[], paragraphs = false): Columns {
  const single = lines.filter(l => !l.dual)
  const headings = single.filter(l => SCENE_RE.test(textOfLine(l)) && isCaps(textOfLine(l).slice(0, 4)))
  let margin = mode(headings.map(l => l.x))
  if (margin === null) {
    const all = single.map(l => l.x)
    const sorted = [...all].sort((a, b) => a - b)
    const need = Math.max(2, all.length * 0.08)
    // The leftmost edge shared by enough lines, counted with two moving ends.
    let lo = 0, hi = 0
    const common = sorted.find(x => {
      while (sorted[lo] <= x - 0.06) lo++
      while (hi < sorted.length && sorted[hi] < x + 0.06) hi++
      return hi - lo >= need
    })
    margin = common ?? sorted[0] ?? 0
  }
  const under: number[] = [], cueX: number[] = [], paren: number[] = []
  for (let i = 0; i + 1 < single.length; i++) {
    const a = single[i], b = single[i + 1], t = textOfLine(a)
    if (a.x < margin + 0.7 || !isCue(t) || (!paragraphs && (b.gap > 0 || (a.gap === 0 && !a.pageTop && i > 0)))) continue
    if (b.x >= a.x + 0.05 && !textOfLine(b).startsWith('(')) continue
    cueX.push(a.x)
    for (let j = i + 1; j < single.length && j < i + (paragraphs ? 3 : 6) && (paragraphs || (single[j].gap === 0 && !single[j].pageTop)); j++) {
      const s = textOfLine(single[j])
      if (paragraphs && (single[j].x < margin + 0.3 || single[j].x >= a.x - 0.05)) break
      if (s.startsWith('(')) paren.push(single[j].x)
      else if (!textOfLine(single[j - 1]).startsWith('(') || textOfLine(single[j - 1]).endsWith(')')) under.push(single[j].x)
    }
  }
  return { margin, dialogue: mode(under), paren: mode(paren), character: mode(cueX) }
}

const near = (a: number, b: number | null, tol = 0.26) => b !== null && Math.abs(a - b) <= tol

/** Join a wrapped line onto the text before it. */
export function appendWrapped(into: Run[], more: Run[]): Run[] {
  const head = trimRuns(into), tail = trimRuns(more)
  if (!head.length || !tail.length) return [...head, ...tail]
  const before = joinText(head)
  const tight = /[\p{L}\p{N}]-$/u.test(before) || /\S[\u2014/]$/.test(before)
  if (!tight) head[head.length - 1] = { ...head[head.length - 1], text: head[head.length - 1].text + ' ' }
  return [...head, ...tail]
}

const endsSentence = (s: string) => /[.!?:;\u2026"\u201d')\]]\s*$|--?\s*$|\u2014\s*$/.test(s)
const CONTD = /\s*\((?:CONT(?:'|\u2019|INUE)?D?\.?|CONTINUING)\)\s*$/i

export interface ClassifyOptions { width: number; /** Each source line is already a whole paragraph. */ paragraphs?: boolean }

export function classifyLines(lines: SourceLine[], opts: ClassifyOptions): ScriptElement[] {
  const col = learnColumns(lines, opts.paragraphs)
  const out: ScriptElement[] = []
  const dualCols = { left: columnsOf(lines, 'left'), right: columnsOf(lines, 'right') }
  let last: { type: ElementType; line: SourceLine; cont: boolean } | null = null
  let speaking = false
  let sawMore = ''

  // How far full lines of action reach.
  const edge = lines.reduce((m, l) => (!l.dual && l.x < col.margin + 0.3 ? Math.max(m, l.right ?? 0) : m), 0)
  lines.forEach((line, i) => {
    const text = textOfLine(line)
    if (!text) return
    if (/^\((?:MORE|CONTINUED)\)$/i.test(text)) { sawMore = lastCue(out); return }
    let n = i + 1
    while (n < lines.length && lines[n].dual && lines[n].dual !== line.dual) n++
    const next: SourceLine | undefined = lines[n]
    const c: Columns = line.dual ? { ...col, ...dualCols[line.dual] } : col
    let runs = trimRuns(line.runs)
    let type: ElementType | null = line.type ?? null
    const fresh = line.gap > 0 || !!line.pageTop || !last || last.line.dual !== line.dual
    const right = line.right ?? line.x + text.length * 0.1
    const centered = Math.abs((line.x + right) / 2 - (opts.width / 2 + 0.25)) < 0.42 && line.x > col.margin + 0.7
    const atMargin = line.x < col.margin + 0.55

    if (!type) {
      if (!line.dual && atMargin && SCENE_RE.test(text) && (isCaps(text.slice(0, 5)) || fresh)) type = 'scene'
      else if (fresh && !line.dual && ACT_RE.test(text) && (centered || atMargin)) type = 'act'
      else if (speaking && !fresh && text.startsWith('(') && !(last?.type === 'parenthetical' && last.cont)) type = 'parenthetical'
      else if (speaking && !fresh && last?.type === 'parenthetical' && last.cont) type = 'parenthetical'
      else if (!atMargin && isCue(text) && !TRANSITION_RE.test(text) && next && (fresh || !speaking || near(line.x, c.character)) &&
        (near(line.x, c.character) || (line.x > (c.dialogue ?? col.margin + 0.5) + 0.25 && next.gap === 0)) &&
        (next.gap === 0 || next.pageTop || opts.paragraphs) && !(next.x < col.margin + 0.55 && !line.dual && !next.type)) type = 'character'
      else if (!atMargin && TRANSITION_RE.test(text) && line.x > (c.dialogue ?? col.margin + 1) + 0.4) type = 'transition'
      else if (speaking && (!fresh || line.pageTop) && (!atMargin || line.dual) && (near(line.x, c.dialogue, 0.4) || near(line.x, c.paren, 0.4) || line.dual || (!fresh && last && Math.abs(last.line.x - line.x) < 0.12))) type = 'dialogue'
      else if (opts.paragraphs && speaking && !atMargin && near(line.x, c.dialogue, 0.4)) type = 'dialogue'
      else if (atMargin && fresh && TRANSITION_RE.test(text) && isCaps(text)) type = 'transition'
      else if (atMargin && fresh && SHOT_RE.test(text) && (!next || next.gap > 0 || next.pageTop)) type = 'shot'
      else type = 'action'
    }

    const prev = out[out.length - 1]
    // Speech carried over a page break repeats the cue; fold it back into one speech.
    if (type === 'character' && line.pageTop && sawMore) {
      if (characterName(text) === sawMore) { speaking = true; sawMore = ''; last = { type: 'character', line, cont: false }; return }
    }
    sawMore = ''

    const sameKind = !!prev && !!last && prev.type === type && last.line.dual === line.dual && !line.type
    let wraps = false
    if (sameKind && !opts.paragraphs) {
      const before = joinText(prev.runs)
      if (type === 'dialogue') wraps = true
      else if (type === 'parenthetical') wraps = last!.cont
      else if (type === 'action') {
        // Over a page break the space between paragraphs is gone. A line that stopped with room for the next word ended one.
        const room = edge - (last!.line.right ?? 0) - 0.1 * (text.split(/\s/, 1)[0].length + 1)
        if (line.pageTop) wraps = (!endsSentence(before) || (room < -0.05 && edge > col.margin + 4)) && Math.abs(last!.line.x - line.x) < 0.3
        else wraps = line.gap === 0 && Math.abs(last!.line.x - line.x) < 0.3
      } else if (type === 'scene') wraps = line.gap === 0 && !SCENE_RE.test(text)
    }
    if (type === 'action' && prev?.type === 'scene' && last?.type === 'scene' && line.gap === 0 && !line.pageTop && !opts.paragraphs && !line.type && isCaps(text) && line.x < col.margin + 0.3 && !!next) {
      type = 'scene'; wraps = true
    }
    if (type === 'dialogue' && last?.type === 'character' && prev?.type === 'dialogue' && line.pageTop) wraps = true
    // A cue skipped after (MORE): the speech goes on.
    if (type === 'dialogue' && last?.type === 'character' && prev && prev.type !== 'character' && prev.type === 'dialogue') wraps = true

    if (wraps && prev) prev.runs = elRuns(prev.type, appendWrapped(prev.runs, runs)).runs
    else {
      if (type === 'character' && CONTD.test(text) && speaksAgain(out, characterName(text), line.dual)) runs = trimRuns(cutEnd(runs, text.length - text.replace(CONTD, '').length))
      const e = elRuns(type, runs)
      if (line.dual) e.dual = line.dual
      if (type === 'scene') takeNumber(e, line.number)
      if (type === 'transition' && atMargin) e.align = 'left'
      if (type === 'action' && centered && line.gap > 0 && text.length < 45 && !opts.paragraphs) e.align = 'center'
      out.push(e)
    }
    speaking = type === 'character' || type === 'parenthetical' || type === 'dialogue'
    const whole = joinText(out[out.length - 1].runs)
    last = { type, line, cont: type === 'parenthetical' && !/\)\s*$/.test(whole) }
  })
  return out
}

function columnsOf(lines: SourceLine[], side: 'left' | 'right'): Partial<Columns> {
  const own = lines.filter(l => l.dual === side).map(l => ({ ...l, dual: undefined }))
  if (!own.length) return {}
  const c = learnColumns(own.map(l => ({ ...l, x: l.x + 2 })))
  const back = (v: number | null) => v === null ? null : v - 2
  const cue = own.filter(l => isCue(textOfLine(l))).map(l => l.x)
  return { character: mode(cue) ?? back(c.character), dialogue: Math.min(...own.map(l => l.x)), paren: null }
}

const lastCue = (out: ScriptElement[]): string => {
  for (let i = out.length - 1; i >= 0; i--) if (out[i].type === 'character') return characterName(joinText(out[i].runs))
  return ''
}
/** True when this cue only repeats the previous speaker, so its (CONT'D) is generated, not written. */
const speaksAgain = (out: ScriptElement[], name: string, side?: 'left' | 'right'): boolean => {
  let paired = false
  for (let i = out.length - 1; i >= 0; i--) {
    const e = out[i]
    if (e.type === 'scene') return false
    if (side === 'right' && e.dual === 'left') continue
    side = undefined
    // After side-by-side speeches, either speaker may carry on.
    if (paired && !e.dual) return false
    if (e.type !== 'character') continue
    if (characterName(joinText(e.runs)) === name) return true
    if (!e.dual) return false
    paired = true
  }
  return false
}
function cutEnd(runs: Run[], count: number): Run[] {
  const out = runs.map(r => ({ ...r }))
  while (count > 0 && out.length) {
    const r = out[out.length - 1]
    if (r.text.length <= count) { count -= r.text.length; out.pop() } else { r.text = r.text.slice(0, -count); count = 0 }
  }
  return out
}

/** Move "12 INT. HOUSE - DAY 12" style numbers from the text into the scene number. */
export function takeNumber(e: ScriptElement, known?: string): void {
  let text = joinText(e.runs)
  let number = known?.replace(/[.)]$/, '') ?? ''
  if (!number) {
    const m = text.match(/^([A-Z]{0,3}\d+[A-Z]{0,3})[.)]?\s+(?=(?:INT|EXT|EST|I\.?\/E|E\.?\/I)\b)/i)
    if (m) {
      number = m[1]
      e.runs = trimRuns(dropStart(e.runs, m[0].length))
      text = joinText(e.runs)
    }
  }
  if (number) {
    const tail = text.match(/\s+(\S+)$/)
    if (tail && tail[1].replace(/[.)]$/, '') === number && SCENE_NUMBER_RE.test(number)) e.runs = trimRuns(cutEnd(e.runs, tail[0].length))
    e.scene = { ...e.scene, number }
  }
}
function dropStart(runs: Run[], count: number): Run[] {
  const out = runs.map(r => ({ ...r }))
  while (count > 0 && out.length) {
    if (out[0].text.length <= count) { count -= out[0].text.length; out.shift() } else { out[0].text = out[0].text.slice(count); count = 0 }
  }
  return out
}

/** No indentation to go by: read blank-line structure, capitals and punctuation. */
export function classifyFlat(lines: SourceLine[], paragraphs = false): ScriptElement[] {
  const rows = lines.filter(l => textOfLine(l))
  const out: ScriptElement[] = []
  const heading = (t: string) => SCENE_RE.test(t.replace(/^[A-Z]{0,2}\d+[A-Z]{0,2}[.)]?\s+/, ''))
  const plainCue = (t: string) => isCue(t) && !heading(t) && !TRANSITION_RE.test(t) && !ACT_RE.test(t) && !SHOT_RE.test(t) && !/^\(/.test(t)
  // When every line stands alone, blank lines carry no meaning and cues must be recognized by their shape.
  const hugging = rows.filter((l, i) => plainCue(textOfLine(l)) && rows[i + 1]?.gap === 0).length
  const loose = paragraphs || !hugging
  let speaking = false
  let lastType: ElementType | null = null
  rows.forEach((l, i) => {
    const t = textOfLine(l), next = rows[i + 1]
    const runs = trimRuns(l.runs)
    const fresh = l.gap > 0 || i === 0 || loose
    let type: ElementType
    if (l.type) type = l.type
    else if (heading(t) && (fresh || isCaps(t))) type = 'scene'
    else if (ACT_RE.test(t) && fresh) type = 'act'
    else if (TRANSITION_RE.test(t) && isCaps(t) && fresh) type = 'transition'
    else if (speaking && /^\(/.test(t) && (!fresh || loose)) type = 'parenthetical'
    else if (plainCue(t) && next && fresh && (loose ? t.split(/\s+/).length <= 5 && !/[.,;]$/.test(t.replace(/\([^)]*\)/g, '').trim()) && !plainCue(textOfLine(next)) && !heading(textOfLine(next)) : next.gap === 0)) type = 'character'
    else if (speaking && (!fresh || (loose && lastType !== 'dialogue'))) type = 'dialogue'
    else if (SHOT_RE.test(t) && fresh) type = 'shot'
    else type = 'action'
    const prev = out[out.length - 1]
    if (prev && !loose && !fresh && prev.type === type && (type === 'dialogue' || type === 'action'))
      prev.runs = elRuns(type, appendWrapped(prev.runs, runs)).runs
    else {
      const e = elRuns(type, runs)
      if (type === 'scene') takeNumber(e)
      if (type === 'transition' && /^FADE IN/.test(t)) e.align = 'left'
      out.push(e)
    }
    speaking = type === 'character' || type === 'parenthetical' || type === 'dialogue'
    lastType = type
  })
  return out
}
