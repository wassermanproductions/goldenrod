/**
 * Opens .fdr, the binary screenplay format that came before .fdx. Reading only.
 *
 * A file is a signature followed by several saved text documents: the script, headers and footers, and the title page.
 * Each document is a chain of blocks. A block starts with 20 hex digits (4 for its kind, 8 for its size, 8 for a count)
 * and its data follows. Block 2 is text; 5 and 4 say which paragraph and character style applies from which offset;
 * 7 and 6 are the styles themselves.
 */
import { el, mergeRuns, type ElementType, type Run, type ScriptDocument, type ScriptElement } from '../model'
import { ACT_RE, SCENE_RE, TRANSITION_RE, importedDocument, isCaps, joinText, stripIllegal, titleFromLines, trimRuns } from './shared'

const UNREADABLE = 'This .fdr file could not be read. If you still have the program that made it, save the script as .fdx or PDF and open that.'
const SIGNATURE = 0xfd
/** Style numbers used for the standard elements. Writers' own elements are numbered above these. */
const TYPES: Record<number, ElementType> = { 1: 'general', 2: 'scene', 3: 'action', 4: 'character', 5: 'parenthetical', 6: 'dialogue', 7: 'transition', 8: 'shot' }
/** Sizes of a style record, and where the parts we read sit in it. */
const PARA = { size: 37, id: 2 }, CHAR = { size: 77, kind: 2, bold: 40, italic: 41, underline: 42, strike: 51 }
const EMBEDDED = 1

interface Block { kind: number; count: number; at: number; end: number }

export const isFdr = (b: Uint8Array): boolean => b.length > 40 && b[0] === SIGNATURE && b[1] === SIGNATURE && b[2] === SIGNATURE && b[3] === SIGNATURE

export function parseFdr(bytes: Uint8Array): ScriptDocument {
  if (!isFdr(bytes)) throw new Error(UNREADABLE)
  const raw = new TextDecoder('latin1').decode(bytes)
  const hex = (at: number, n: number) => { const s = raw.slice(at, at + n); return s.length === n && /^[0-9a-f]+$/i.test(s) ? parseInt(s, 16) : -1 }

  /** Every chain starts with block 0, which has a count of 0. */
  const chains: Block[][] = []
  const start = /0000[0-9A-Fa-f]{8}0{8}\x02/g
  for (let m = start.exec(raw); m; m = start.exec(raw)) {
    const chain: Block[] = []
    let at = m.index
    for (;;) {
      const kind = hex(at, 4), size = hex(at + 4, 8), count = hex(at + 12, 8)
      if (kind < 0 || size < 0 || count < 0 || at + 20 + size > bytes.length) break
      chain.push({ kind, count, at: at + 20, end: at + 20 + size })
      at += 20 + size
    }
    if (chain.some(b => b.kind === 2)) { chains.push(chain); start.lastIndex = at }
  }
  if (!chains.length) throw new Error(UNREADABLE)

  /** Packed numbers: a tag byte then hex digits, or a tag that repeats the last number of its size. */
  const numbers = (b: Block | undefined, max: number): number[] => {
    const out: number[] = [], last = [0, 0, 0]
    for (let i = b?.at ?? 0; b && i < b.end && out.length < max;) {
      const tag = bytes[i++], size = tag & 0x3f
      if (size !== 1 && size !== 2) break
      if (tag & 0x80) {
        const times = tag & 0x40 ? bytes[i++] : 1
        for (let k = 0; k < times && out.length < max; k++) out.push(last[size])
      } else {
        const from = i
        while (i < b.end && /[-0-9A-Fa-f]/.test(raw[i])) i++
        const v = parseInt(raw.slice(from, i), 16)
        out.push(last[size] = Number.isFinite(v) ? v : 0)
      }
    }
    return out
  }
  const pairs = (b: Block | undefined, length: number): { at: number; style: number }[] => {
    const n = numbers(b, 2 * (length + 2)), out: { at: number; style: number }[] = []
    for (let i = 0; i + 1 < n.length; i += 2) if (n[i] >= (out[out.length - 1]?.at ?? 0)) out.push({ at: n[i], style: n[i + 1] })
    return out
  }
  const textOf = (chain: Block[]) => chain.filter(b => b.kind === 2).map(b => {
    // A zero byte, the length in hex, a comma, the text.
    const head = /^\x00?([0-9A-Fa-f]{1,8}),/.exec(raw.slice(b.at, Math.min(b.end, b.at + 12)))
    if (!head) return ''
    const from = b.at + head[0].length
    return raw.slice(from, Math.min(b.end, from + parseInt(head[1], 16)))
  }).join('')

  const all = chains.map(textOf)
  // Files written on a Mac use its old character set. Curly quotes, the commonest accents of all, show which it is.
  const count = (re: RegExp) => all.reduce((n, t) => n + (t.match(re)?.length ?? 0), 0)
  const charset = new TextDecoder(count(/[\x91-\x94]/g) > count(/[\xd2-\xd5]/g) ? 'windows-1252' : 'macintosh')
  const decode = (s: string) => stripIllegal(/[\x80-\xff]/.test(s) ? charset.decode(Uint8Array.from(s, c => c.charCodeAt(0))) : s)

  const [script] = chains, text = all[0], find = (kind: number) => script.find(b => b.kind === kind)
  const paraStyles = numbers(find(7), PARA.size * 4000), charStyles = numbers(find(6), CHAR.size * 4000)
  const paraRuns = pairs(find(5), text.length), charRuns = pairs(find(4), text.length)

  const elements: ScriptElement[] = []
  let p = 0, c = 0, at = 0
  for (const line of text.split('\r')) {
    while (paraRuns[p + 1]?.at <= at) p++
    const type = TYPES[Math.abs(paraStyles[(paraRuns[p]?.style ?? -1) * PARA.size + PARA.id] ?? 0)]
    const runs: Run[] = []
    for (let i = 0; i < line.length;) {
      while (charRuns[c + 1]?.at <= at + i) c++
      const s = (charRuns[c]?.style ?? 0) * CHAR.size
      const n = Math.max(1, Math.min(line.length, (charRuns[c + 1]?.at ?? Infinity) - at) - i)
      // Embedded objects are markers for the old program, not writing.
      if (charStyles[s + CHAR.kind] !== EMBEDDED) runs.push({ text: decode(line.slice(i, i + n)),
        ...(charStyles[s + CHAR.bold] ? { b: true } : {}), ...(charStyles[s + CHAR.italic] ? { i: true } : {}),
        ...(charStyles[s + CHAR.underline] ? { u: true } : {}), ...(charStyles[s + CHAR.strike] ? { s: true } : {}) })
      i += n
    }
    at += line.length + 1
    const kept = trimRuns(mergeRuns(runs)), plain = joinText(kept)
    if (!plain.trim()) continue
    elements.push(el(type ?? guess(plain), '', { runs: kept }))
  }
  if (!elements.length) throw new Error('This .fdr file has no script in it.')

  // The title page is the last document long enough to be a page of lines.
  const cover = all.slice(1).reverse().find(t => t.split('\r').length > 20)
  const titlePage = cover ? titleFromLines(cover.split('\r').map(l => ({ text: decode(l), align: 'center' as const }))) : null
  return importedDocument({ elements, ...(titlePage?.visible ? { titlePage } : {}) })
}

/** An element the writer defined themselves: go by how it reads. */
function guess(text: string): ElementType {
  if (SCENE_RE.test(text)) return 'scene'
  if (ACT_RE.test(text)) return 'act'
  return isCaps(text) && TRANSITION_RE.test(text) ? 'transition' : 'action'
}
