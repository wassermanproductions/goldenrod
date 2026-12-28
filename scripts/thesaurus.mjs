/**
 * Builds the thesaurus the app ships from the WordNet database: node scripts/thesaurus.mjs
 *
 * One line per meaning: part|words|meaning|broader|similar|opposites
 *   words      first the most common; "walk^184" was counted 184 times in WordNet's tagged texts
 *   meaning    the start of the definition
 *   the rest   lines of related meanings, numbered from 0 in base 36; opposites are plain words
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..'), dict = join(root, 'node_modules/wordnet-db/dict')
const read = f => readFileSync(join(dict, f), 'latin1').split('\n').filter(Boolean)
const PARTS = { noun: 'n', verb: 'v', adj: 'a', adv: 'r' }
const MEANING = 52
/** Names people are insulted by have no place in a list of suggestions. */
const INSULT = /\bslurs?\b|offensive (?:and \w+ )?(?:name|term|word|terms|to)|disparag|derogatory|contemptuous (?:name|term)|ethnic/i
/** Animals, plants, places, people and substances: mostly Latin and proper names, so only those in common use. */
const RARE = new Set(['05', '15', '18', '20', '27'])

const license = read('data.noun').filter(l => l.startsWith('  ')).map(l => l.replace(/^\s+\d+ ?/, '').trim())
const uses = new Map()
for (const l of read('index.sense')) {
  const [key, at, sense, n] = l.split(' '), [lemma, rest] = key.split('%')
  uses.set(`${'nvara'[rest[0] - 1]}${at}/${lemma}`, [+sense, +n])
}

const all = new Map()
for (const [name, part] of Object.entries(PARTS)) for (const l of read(`data.${name}`)) {
  if (l.startsWith('  ')) continue
  const bar = l.indexOf(' | '), f = l.slice(0, bar).split(' '), gloss = l.slice(bar + 3)
  const count = parseInt(f[3], 16), at = 4 + count * 2, pointers = []
  for (let i = 0; i < +f[at]; i++) pointers.push(f.slice(at + 1 + i * 4, at + 5 + i * 4))
  const raw = Array.from({ length: count }, (_, i) => f[4 + i * 2].replace(/\(\w+\)$/, ''))
  const words = raw.map(w => { const [sense, n] = uses.get(`${part}${f[0]}/${w.toLowerCase()}`) ?? [99, 0]; return { w, sense, n } })
  const plain = words.filter(x => /^[a-z][a-z'_-]*$/.test(x.w) && x.w.split('_').length <= 3)
  const common = words.some(x => x.n > 0)
  if (!plain.length || INSULT.test(gloss)) continue
  if (part === 'n' && !common && (RARE.has(f[1]) || plain.length < 2 || pointers.some(p => p[0] === '@i'))) continue
  all.set(part + f[0], { part, raw, words: plain, gloss, pointers, sense: Math.min(...plain.map(x => x.sense)) })
}

const useful = [...all.entries()].filter(([, s]) => s.words.length > 1 || s.pointers.some(p => /^[@&!]$/.test(p[0]) && all.has(p[2].replace('s', 'a') + p[1])))
useful.sort((a, b) => a[1].part.localeCompare(b[1].part) || a[1].sense - b[1].sense)
const line = new Map(useful.map(([k], i) => [k, i.toString(36)]))
const total = new Map()
for (const [, s] of useful) for (const x of s.words) total.set(x.w, (total.get(x.w) ?? 0) + x.n)

function meaning(gloss) {
  let g = gloss.split(/;\s|: "|"/)[0].replace(/[|\s]+/g, ' ').trim()
  // Usage notes say nothing about the meaning; a field such as "(baseball)" does.
  g = g.replace(/^\([^)]{16,}\)\s*(?=\S)/, '')
  if (g.length > MEANING) g = g.slice(0, MEANING + 1).replace(/[\s,(]+\S*$/, '') + '…'
  return g
}
const rows = useful.map(([, s]) => {
  const to = sign => [...new Set(s.pointers.filter(p => p[0] === sign).map(p => line.get(p[2].replace('s', 'a') + p[1])).filter(Boolean))].join()
  const opposite = [...new Set(s.pointers.filter(p => p[0] === '!').map(p => all.get(p[2].replace('s', 'a') + p[1])?.raw[parseInt(p[3].slice(2), 16) - 1]).filter(Boolean))].join()
  const words = [...s.words].sort((a, b) => b.n - a.n || total.get(b.w) - total.get(a.w)).map(x => x.w + (x.n ? `^${x.n}` : '')).join()
  return [s.part, words, meaning(s.gloss), to('@'), to('&'), opposite].join('|').replace(/_/g, ' ').replace(/\|+$/, '')
})
const text = [...license.map(l => `# ${l}`.trim()), ...rows].join('\n') + '\n'
writeFileSync(join(root, 'src/renderer/public/thesaurus/words.txt'), text)
writeFileSync(join(root, 'src/renderer/public/thesaurus/WordNet-LICENSE.txt'), license.join('\n').trim() + '\n')
console.log(`${rows.length} meanings, ${total.size} words, ${(Buffer.byteLength(text) / 1e6).toFixed(2)} MB`)
