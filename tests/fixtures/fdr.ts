/** Builds a small, invented .fdr file for tests. */
const hex = (n: number, w: number) => n.toString(16).toUpperCase().padStart(w, '0')
const block = (kind: number, data: string, count = 0) => hex(kind, 4) + hex(data.length, 8) + hex(count, 8) + data
/** Numbers the way the format packs them: runs of one value become a repeat tag. */
const pack = (list: number[]) => {
  let out = ''
  for (let i = 0; i < list.length;) {
    let n = 1
    while (list[i + n] === list[i] && n < 200) n++
    const v = list[i] < 0 ? '-' + (-list[i]).toString(16).toUpperCase() : list[i].toString(16).toUpperCase()
    out += '\x02' + v + (n === 2 ? '\x82' : n > 2 ? '\xc2' + String.fromCharCode(n - 1) : '')
    i += n
  }
  return out + '\x03'
}
const para = (id: number) => { const r = Array(37).fill(0); r[2] = id; return r }
const char = (set: Record<number, number> = {}) => { const r = Array(77).fill(0); for (const k in set) r[k] = set[k]; return r }
const text = (s: string) => block(2, `\x00${hex(s.length, 3)},${s}\x03`)
/** One saved text document: lines with a paragraph style each, split over blocks of 40 characters. */
function chain(lines: [string, number][], paras: number[][], chars: number[][], charRuns: number[]): string {
  const all = lines.map(l => l[0]).join('\r'), runs: number[] = []
  let at = 0
  for (const [t, s] of lines) { runs.push(at, s); at += t.length + 1 }
  return block(0, pack([1, 2])) + (all.match(/[\s\S]{1,40}/g) ?? []).map(text).join('') + block(4, pack(charRuns)) + block(5, pack([...runs, at, 0])) +
    block(6, pack(chars.flat()), chars.length) + block(7, pack(paras.flat()), paras.length)
}
const PARAS = [para(1), para(2), para(-3), para(4), para(5), para(6), para(-7), para(72)]
const LINES: [string, number][] = [
  ['Int. Lamp Room - Night', 1], ['Oren winds the clock. It isn\xd5t his.', 2], ['', 2], ['OREN', 3], ['(quietly)', 4], ['Eleven minutes.', 5], ['cut to:', 6], ['EXT. GALLERY RAIL - DAWN', 7], ['Gulls.', 7],
]
const file = (body: string) => Uint8Array.from('\xfd\xfd\xfd\xfd\x00\x00\x00\x00' + '\xff'.repeat(40) + body, c => c.charCodeAt(0))
const cover = ['', '', 'THE LONG WATCH', '', 'Written by', '', 'Ines Valdar', ...Array(30).fill('')].map(t => [t, 0] as [string, number])
const at = LINES[0][0].length + 1
export const oldScript = () => file(chain(LINES, PARAS, [char(), char({ 40: -1 }), char({ 41: -1, 42: -1 })], [0, 0, at, 1, at + 4, 0, at + 11, 2, at + 14, 0]) + '\x00junk' + chain(cover, [para(1)], [char()], [0, 0]))
