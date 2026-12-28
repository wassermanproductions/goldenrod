/** Looks words up in the table made by scripts/thesaurus.mjs, which describes its format. */
import { inflect, PART_NAMES, readings, type Form, type Part } from './inflect'

export interface Meaning {
  part: Part
  /** The word that was found, which may be the base form of the one asked for. */
  lemma: string
  gloss: string
  /** Words in the form that was asked for, the most common first. */
  same: string[]
  exact: string[]
  close: string[]
  general: string[]
  opposite: string[]
}
interface Row { part: Part; words: [string, number][]; gloss: string; broader: number[]; similar: number[]; opposite: string[] }
const MANY = 28

export class Thesaurus {
  private lines: string[]
  private index = new Map<string, number[]>()
  private common = new Map<string, number>()
  private narrower = new Map<number, number[]>()

  constructor(text: string) {
    this.lines = text.split('\n').filter(l => l && l[0] !== '#')
    this.lines.forEach((l, i) => {
      const f = l.split('|')
      for (const w of f[1].split(',')) {
        const at = w.indexOf('^'), word = at < 0 ? w : w.slice(0, at)
        if (at > 0) this.common.set(word, (this.common.get(word) ?? 0) + +w.slice(at + 1))
        const list = this.index.get(word)
        if (list) list.push(i); else this.index.set(word, [i])
      }
      if (f[3]) for (const p of f[3].split(',')) { const n = parseInt(p, 36), list = this.narrower.get(n); if (list) list.push(i); else this.narrower.set(n, [i]) }
    })
  }
  get size() { return this.index.size }
  has(word: string) { return this.index.has(word.toLowerCase()) }

  private row(i: number): Row {
    const [part, words, gloss, broader, similar, opposite] = this.lines[i].split('|')
    const ids = (s?: string) => (s ? s.split(',').map(x => parseInt(x, 36)) : [])
    return { part: part as Part, words: words.split(',').map(w => { const [t, n] = w.split('^'); return [t, +(n ?? 0)] }), gloss, broader: ids(broader), similar: ids(similar), opposite: opposite ? opposite.split(',') : [] }
  }
  /** Common words first, but common in this meaning: "foot" is everywhere, though hardly ever as a way to walk. */
  private sorted(words: Iterable<[string, number]>): string[] {
    const rank = new Map<string, number>()
    for (const [w, uses] of words) rank.set(w, Math.max(rank.get(w) ?? 0, uses + Math.min(this.common.get(w) ?? 0, 6) / 2 + (w.includes(' ') ? 0 : 0.6)))
    return [...rank.keys()].sort((a, b) => rank.get(b)! - rank.get(a)! || a.length - b.length || a.localeCompare(b))
  }

  /** Meanings of a word or of what it is a form of. `participle` says a past form follows "had" or "was". */
  lookup(input: string, participle = false): Meaning[] {
    const word = input.trim().toLowerCase().replace(/\u2019/g, "'").replace(/\s+/g, ' ')
    if (!word) return []
    const found: { row: Row; lemma: string; form: Form; uses: number; order: number }[] = []
    const seen = new Set<number>()
    readings(word).forEach((r, k) => {
      for (const i of this.index.get(r.lemma) ?? []) {
        const row = this.row(i)
        if ((r.part && row.part !== r.part) || seen.has(i)) continue
        seen.add(i)
        const form = r.form === 'past' && participle ? 'participle' : r.form
        found.push({ row, lemma: r.lemma, form, uses: row.words.find(w => w[0] === r.lemma)![1], order: k * 1e6 + i })
      }
    })
    found.sort((a, b) => b.uses - a.uses || a.order - b.order)
    return found.map(({ row, lemma, form }) => {
      const used = new Set([lemma, word])
      const take = (words: [string, number][]) => this.sorted(words.filter(w => !used.has(w[0]))).slice(0, MANY).map(w => { used.add(w); return inflect(w, row.part, form) }).filter((w, i, all) => w !== word && all.indexOf(w) === i)
      const of = (ids: number[]) => ids.flatMap(i => this.row(i).words)
      const kin = row.similar.flatMap(i => [i, ...(row.similar.length === 1 ? this.row(i).similar : [])])
      const me = this.index.get(lemma)!.filter(i => { const x = this.row(i); return x.gloss === row.gloss && x.part === row.part })
      return {
        part: row.part, lemma, gloss: row.gloss, same: take(row.words), close: take(of(kin)),
        exact: take(of(me.flatMap(i => this.narrower.get(i) ?? []))), general: take(of(row.broader)), opposite: take(row.opposite.map(w => [w, 0])),
      }
    }).filter(m => m.same.length || m.close.length || m.exact.length || m.general.length || m.opposite.length)
  }
  /** A few of the best, for a menu. */
  brief(input: string, participle = false, groups = 3, each = 5): { title: string; words: string[] }[] {
    const out: { title: string; words: string[] }[] = []
    const used = new Set<string>()
    for (const m of this.lookup(input, participle)) {
      const words = [...m.same, ...m.close, ...m.exact].filter(w => !used.has(w)).slice(0, each)
      if (!words.length) continue
      words.forEach(w => used.add(w))
      out.push({ title: `${PART_NAMES[m.part]}: ${m.gloss}`, words })
      if (out.length === groups) break
    }
    return out
  }
  /** Words that begin the same way, when nothing was found. */
  near(input: string, count = 8): string[] {
    const w = input.trim().toLowerCase()
    for (let n = w.length; n >= 3; n--) {
      const hit = [...this.index.keys()].filter(k => k.startsWith(w.slice(0, n)) && k !== w && !k.includes(' '))
      if (hit.length) return this.sorted(hit.map(k => [k, this.common.get(k) ?? 0])).slice(0, count)
    }
    return []
  }
}
