import { el, newDocument, liveTextOf, type ElementType, type Run, type ScriptDocument, type ScriptElement } from '@core/model'
import type { Layout } from '@core/layout'

export function rng(seed: number) {
  return (n: number) => {
    seed = (seed + 0x6D2B79F5) | 0
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) % n
  }
}
export const docOf = (elements: ScriptElement[], extra: Partial<ScriptDocument> = {}) => newDocument({ elements, ...extra })
/** Text that wraps to exactly `n` lines at the given width. */
export const linesOf = (n: number, cols = 60) => Array.from({ length: n }, () => 'x'.repeat(cols - 1)).join(' ')
/** One-line sentences, each filling a line. */
export const sentences = (n: number, cols = 60) => Array.from({ length: n }, () => 'X' + 'x'.repeat(cols - 3) + '.').join(' ')

const WORDS = ['tide', 'gauge', 'a', 'the', 're-entry', '--', 'lamp', 'caf\u00e9', 'waits.', 'Orla', 'no!', '\u4e2d\u6587', 'antidisestablishmentarianism', 'What?', '\u2014', '\ud83d\ude00', 'stra\u00dfe']
export function randomScript(seed: number, size: number): ScriptDocument {
  const r = rng(seed)
  const text = (n: number) => Array.from({ length: n }, () => WORDS[r(WORDS.length)]).join(r(20) ? ' ' : '\n')
  const runs = (n: number): Run[] => {
    if (!n) return []
    const t = text(n), k = r(t.length)
    return [{ text: t.slice(0, k) || 'q' }, { text: t.slice(k), b: true, ...(r(5) ? {} : { rev: 1 + r(3) }) },
      ...(r(6) ? [] : [{ text: ' gone words', change: { kind: 'del' as const, author: 'A', at: '' } }])]
  }
  const types: ElementType[] = ['scene', 'action', 'action', 'character', 'dialogue', 'parenthetical', 'transition', 'shot', 'general', 'act', 'castlist', 'lyrics']
  const out: ScriptElement[] = []
  while (out.length < size) {
    const kind = r(10)
    if (kind < 5) {
      out.push({ ...el('character'), runs: [{ text: ['ORLA', 'BRAM (V.O.)', 'VEY'][r(3)] }] })
      if (!r(3)) out.push({ ...el('parenthetical'), runs: runs(1 + r(8)) })
      out.push({ ...el('dialogue'), runs: runs(1 + r(r(12) ? 40 : 700)) })
    } else if (kind === 5 && !r(3)) {
      for (const dual of ['left', 'right'] as const) {
        out.push({ ...el('character'), dual, runs: [{ text: 'ORLA' }] }, { ...el('dialogue'), dual, runs: runs(1 + r(r(8) ? 40 : 500)) })
      }
    } else {
      const type = types[r(types.length)]
      out.push({ ...el(type), runs: runs(r(type === 'action' ? 60 : 9)), ...(r(40) ? {} : { pageBreak: true }), ...(type === 'scene' ? { scene: {} } : {}) })
    }
  }
  return docOf(out)
}

/** Every live character is printed once, in order; nothing overflows. */
export function problems(doc: ScriptDocument, layout: Layout): string[] {
  const bad: string[] = []
  const covered = new Map<string, number>()
  const seen = new Map<string, number>()
  const live = new Map(doc.elements.map(e => [e.id, liveTextOf(e)]))
  for (const p of layout.pages) {
    const cells = new Set<string>()
    for (const l of p.lines) {
      const h = l.type?.lineSpacing ?? 1
      if (l.row < 0 || l.row + (l.kind === 'text' ? h : 1) > layout.linesPerPage + 1e-6) bad.push(`page ${p.label} overflows at row ${l.row}`)
      if (l.kind !== 'blank') {
        const key = l.row + (l.dual ?? '')
        if (cells.has(key) || (l.dual && cells.has(String(l.row)))) bad.push(`page ${p.label} row ${l.row} used twice`)
        cells.add(key)
      }
      if (l.kind !== 'text') continue
      const id = l.elementId!, text = live.get(id)!
      seen.set(id, (seen.get(id) ?? 0) + 1)
      const at = covered.get(id) ?? 0
      if (/[^\n]/.test(text.slice(at, l.from)) || l.from < at) bad.push(`${id}: jumped from ${at} to ${l.from}`)
      covered.set(id, l.to)
      if (!l.type?.caps && l.runs.map(r => r.text).join('') !== text.slice(l.from, l.to)) bad.push(`${id}: wrong text`)
    }
    if (!p.lines.some(l => l.kind === 'text')) bad.push(`page ${p.label} is empty`)
  }
  for (const e of doc.elements) {
    if (!seen.has(e.id)) bad.push(`${e.type} never printed`)
    if (/[^\n]/.test(live.get(e.id)!.slice(covered.get(e.id) ?? 0))) bad.push(`${e.type} cut short`)
    if (layout.lineCount.get(e.id) !== seen.get(e.id)) bad.push('line count differs')
  }
  return bad
}
