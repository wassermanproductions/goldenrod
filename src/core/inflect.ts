/** English word forms: from "walked" to "walk", and from "stroll" to "strolled". */

export type Form = 'base' | 's' | 'past' | 'participle' | 'ing' | 'plural' | 'more' | 'most'
export type Part = 'n' | 'v' | 'a' | 'r'
export const PART_NAMES: Record<Part, string> = { n: 'noun', v: 'verb', a: 'adjective', r: 'adverb' }
export interface Reading { lemma: string; /** Null when the word is used as it stands and could be any part of speech. */ part: Part | null; form: Form }

/** Base, past, and past participle where it differs. Alternatives that are also regular are left to the rules. */
const VERBS = `arise arose arisen|awake awoke awoken|be was been|bear bore borne|beat beat beaten|become became become|begin began begun|behold beheld|bend bent|bet bet|bid bid|bind bound|bite bit bitten|bleed bled|blow blew blown
break broke broken|breed bred|bring brought|build built|burst burst|buy bought|cast cast|catch caught|choose chose chosen|cling clung|come came come|cost cost|creep crept|cut cut|deal dealt|dig dug|do did done|dwell dwelt|draw drew drawn
drink drank drunk|drive drove driven|eat ate eaten|fall fell fallen|feed fed|feel felt|fight fought|find found|flee fled|fling flung|fly flew flown|forbid forbade forbidden|forget forgot forgotten|forgive forgave forgiven|freeze froze frozen
get got gotten|give gave given|go went gone|grind ground|grow grew grown|hang hung|have had|hear heard|hide hid hidden|hit hit|hold held|hurt hurt|keep kept|kneel knelt|know knew known|lay laid|lead led|leave left|lend lent|let let|lie lay lain
light lit|lose lost|make made|mean meant|meet met|mistake mistook mistaken|overcome overcame overcome|overhear overheard|overtake overtook overtaken|pay paid|put put|quit quit|read read|rid rid|ride rode ridden|ring rang rung|rise rose risen|run ran run
say said|see saw seen|seek sought|sell sold|send sent|set set|shake shook shaken|shed shed|shine shone|shoot shot|show showed shown|shrink shrank shrunk|shut shut|sing sang sung|sink sank sunk|sit sat|slay slew slain|sleep slept|slide slid|sling slung|slit slit
speak spoke spoken|speed sped|spend spent|spin spun|spit spat|split split|spread spread|spring sprang sprung|stand stood|steal stole stolen|stick stuck|sting stung|stink stank stunk|stride strode stridden|strike struck|string strung|strive strove striven
swear swore sworn|sweep swept|swell swelled swollen|swim swam swum|swing swung|take took taken|teach taught|tear tore torn|tell told|think thought|throw threw thrown|thrust thrust|tread trod trodden|undergo underwent undergone|understand understood
undertake undertook undertaken|undo undid undone|upset upset|wake woke woken|wear wore worn|weave wove woven|weep wept|win won|wind wound|withdraw withdrew withdrawn|withstand withstood|wring wrung|write wrote written`
const NOUNS = `man men|woman women|child children|person people|foot feet|tooth teeth|goose geese|mouse mice|louse lice|ox oxen|knife knives|life lives|wife wives|leaf leaves|half halves|shelf shelves|wolf wolves|thief thieves|loaf loaves|calf calves|self selves|hoof hooves
crisis crises|analysis analyses|basis bases|oasis oases|hero heroes|potato potatoes|tomato tomatoes|echo echoes|sheep sheep|deer deer|fish fish|aircraft aircraft|series series|species species|stomach stomachs|headquarters headquarters|offspring offspring|personnel personnel|people people|police police|cattle cattle|clothing clothing|furniture furniture|equipment equipment|quarters quarters`
const IRREGULAR = new Map(VERBS.split(/[|\n]/).map(r => { const [b, past, part = past] = r.split(' '); return [b, { past, part }] as const }))
const PLURALS = new Map(NOUNS.split(/[|\n]/).map(r => r.split(' ') as [string, string]))
const SINGULARS = new Map([...PLURALS].map(([a, b]) => [b, a]))
/** Longer verbs stressed on the last syllable, which double their consonant: "admitted" beside "visited". */
const DOUBLING = new Set(('abet abhor abut acquit admit allot annul befit begin commit compel confer control corral defer deter dispel emit enrol equip excel expel extol forbid forget impel incur infer inter occur omit outrun outwit patrol permit prefer propel rebut recur refer regret remit repel submit transfer transmit undercut upset').split(' '))

const doubles = (w: string) => /[^aeiou][aeiouy][^aeiouwxyh]$/.test(w.replace(/qu/g, 'qw')) && (DOUBLING.has(w) || !/[aeiouy].*[^aeiou][aeiouy][^aeiou]$/.test(w.replace(/qu/g, 'qw')) || /(kidnap|worship|handicap|program)$/.test(w))
  || /^[aeiou][^aeiouwxy]$/.test(w)
const stem = (w: string) => (doubles(w) ? w + w.at(-1) : /[^aeiou]ic$|^(panic|picnic|mimic|frolic|traffic)$/.test(w) ? w + 'k' : w)
const withS = (w: string) => /[^aeiou]y$/.test(w) ? w.slice(0, -1) + 'ies' : /(s|x|z|ch|sh)$/.test(w) || /^(go|do|undergo|veto|echo|undo|forgo|outdo|overdo|torpedo|embargo)$/.test(w) ? w + 'es' : w + 's'

function verb(w: string, form: Form): string {
  if (w === 'be') return form === 's' ? 'is' : form === 'ing' ? 'being' : form === 'participle' ? 'been' : 'was'
  if (w === 'have' && form === 's') return 'has'
  if (form === 's') return withS(w)
  if (form === 'ing') {
    if (/ie$/.test(w)) return w.slice(0, -2) + 'ying'
    return (/[^eoy]e$/.test(w) && !/^(singe|tinge|binge|swinge)$/.test(w) && w.length > 2 ? w.slice(0, -1) : stem(w)) + 'ing'
  }
  const odd = IRREGULAR.get(w) ?? prefixed(w)
  if (odd) return form === 'past' ? odd.past : odd.part
  return /e$/.test(w) ? w + 'd' : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + 'ied' : stem(w) + 'ed'
}
/** "outrun", "rewrite", "misunderstand": a prefix on a verb that is irregular on its own. */
function prefixed(w: string): { past: string; part: string } | undefined {
  const m = w.match(/^(out|over|under|re|mis|un|fore|with|up)(\w{3,})$/), odd = m && IRREGULAR.get(m[2])
  return odd ? { past: m[1] + odd.past, part: m[1] + odd.part } : undefined
}
function plural(w: string): string {
  const odd = PLURALS.get(w)
  if (odd) return odd
  const man = w.match(/^(.*[a-z-])(man|woman|child|foot|tooth|person|wife|life|knife|shelf|leaf)$/)
  // "human" and "german" only look like compounds.
  if (man && !/^(hu|ger|ro|sha|talis|otto|cay)$/.test(man[1])) return man[1] + PLURALS.get(man[2])
  return withS(w)
}

function compared(w: string, form: 'more' | 'most'): string {
  const odd: Record<string, [string, string]> = { good: ['better', 'best'], well: ['better', 'best'], bad: ['worse', 'worst'], ill: ['worse', 'worst'], far: ['farther', 'farthest'], little: ['less', 'least'] }
  if (Object.hasOwn(odd, w)) return odd[w][form === 'more' ? 0 : 1]
  const beats = w.replace(/e$/, '').match(/[aeiouy]+/g)?.length ?? 0
  const short = /^[a-z]+$/.test(w) && (beats === 1 || (beats === 2 && /[^aeiou]y$/.test(w))) && !/(ed|ing|ous|ful)$/.test(w) && !/^(real|right|wrong|just|like|worth|dead|fun|prone|sole|mere|main|gross)$/.test(w)
  if (!short) return `${form} ${w}`
  const b = /e$/.test(w) ? w.slice(0, -1) : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + 'i' : doubles(w) ? w + w.at(-1) : w
  return b + (form === 'more' ? 'er' : 'est')
}

/** Put a word or phrase into a form. Phrases change where English changes them: "took a walk", "men of letters". */
export function inflect(text: string, part: Part, form: Form): string {
  if (form === 'base') return text
  if (form === 'more' || form === 'most') return compared(text, form)
  const words = text.split(' ')
  if (part === 'v') { words[0] = words[0].replace(/[a-z']+$/i, w => verb(w, form)); return words.join(' ') }
  if (part === 'n') {
    const link = words.findIndex(w => /^(of|to|in|for|on|at|with|by|from)$/.test(w)), at = link > 0 ? link - 1 : words.length - 1
    words[at] = plural(words[at])
    return words.join(' ')
  }
  return text
}

const undouble = (w: string) => (/([^aeiou])\1$/.test(w) ? [w.slice(0, -1)] : [])
/** What `word` could be a form of, likeliest first. The caller keeps the ones that are real words. */
export function readings(word: string): Reading[] {
  const w = word.toLowerCase(), out: Reading[] = [{ lemma: w, part: null, form: 'base' }]
  const add = (lemma: string, part: Part, form: Form) => { if (lemma.length > 1 && !out.some(r => r.lemma === lemma && r.part === part)) out.push({ lemma, part, form }) }
  for (const [b, o] of IRREGULAR) if (b !== w) { if (o.past === w) add(b, 'v', 'past'); else if (o.part === w) add(b, 'v', 'participle') }
  if (/^(is|am|are|were)$/.test(w)) add('be', 'v', w === 'is' ? 's' : 'base')
  if (w === 'has') add('have', 'v', 's')
  const single = SINGULARS.get(w)
  if (single && single !== w) add(single, 'n', 'plural')
  else for (const [a, b] of PLURALS) if (b !== a && w.length > b.length && w.endsWith(b) && b.length > 3) add(w.slice(0, -b.length) + a, 'n', 'plural')
  const from = (cut: number, part: Part, form: Form, e: boolean) => {
    const b = w.slice(0, -cut)
    for (const c of [...undouble(b), ...(e ? [b + 'e'] : []), b, ...(b.endsWith('ck') ? [b.slice(0, -1)] : [])]) add(c, part, form)
  }
  // The caller tests each guess by turning it back into the form, so "hoping" is never a form of "hop".
  if (/ied$/.test(w)) add(w.slice(0, -3) + 'y', 'v', 'past')
  if (/ed$/.test(w)) from(2, 'v', 'past', true)
  if (/ying$/.test(w)) add(w.slice(0, -4) + 'ie', 'v', 'ing')
  if (/ing$/.test(w)) from(3, 'v', 'ing', true)
  if (/[^s]s$/.test(w)) for (const [p, f] of [['v', 's'], ['n', 'plural']] as const) {
    if (/ies$/.test(w)) add(w.slice(0, -3) + 'y', p, f)
    if (/es$/.test(w)) add(w.slice(0, -2), p, f)
    add(w.slice(0, -1), p, f)
  }
  for (const [end, f] of [['er', 'more'], ['est', 'most']] as const) if (w.endsWith(end)) {
    if (w.endsWith('i' + end)) add(w.slice(0, -end.length - 1) + 'y', 'a', f)
    from(end.length, 'a', f, true)
  }
  // British spelling doubles an l that American spelling leaves alone.
  const same = (x: string) => x === w || x.replace(/([aeiou])l(ed|ing)$/, '$1ll$2') === w
  return out.filter(r => r.form === 'base' || r.part === 'a' || same(inflect(r.lemma, r.part!, r.form)))
}
/** After "had" or "was", a past form is a participle: "had walked" becomes "had gone", not "had went". */
export const wantsParticiple = (before: string) => /(?:\b(?:have|has|had|having|is|are|was|were|be|been|being|get|gets|got)|['\u2019](?:ve|d|s|re))(?:\s+(?:not|never|just|already|always|\w+ly))?\s+$/i.test(before)
