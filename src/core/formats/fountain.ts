/** Fountain 1.1: plain-text screenplay markup, read and written without losing structure or emphasis. */
import { styleOf, uid, type OutlineKind, type Run, type ScriptDocument, type ScriptElement, type ScriptNote, type TitlePageField } from '../model'
import {
  SCENE_RE, SHOT_RE, blocksOf, elRuns, hasLower, importedDocument, isCaps, joinText, liveRuns, splitLines, titleHasContent, trimRuns,
} from './shared'

// ---- Inline emphasis -------------------------------------------------------

const ESCAPABLE = /[\\*_[\]#()<>.!@~=^/&{}:|+\-]/
interface Token { ch: string; literal: boolean }

/** `*italic*`, `**bold**`, `***both***`, `_underline_`; markers must hug the words and close on the same line. */
export function parseInline(line: string): Run[] {
  if (!/[*_\\]/.test(line)) return line ? [{ text: line }] : []
  const tokens: Token[] = []
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\' && i + 1 < line.length && ESCAPABLE.test(line[i + 1])) tokens.push({ ch: line[++i], literal: true })
    else tokens.push({ ch: line[i], literal: line[i] !== '*' && line[i] !== '_' })
  }
  type Mark = { at: number; len: number }
  const marks: Mark[] = []
  for (let i = 0; i < tokens.length;) {
    if (tokens[i].literal) { i++; continue }
    let n = 1
    while (i + n < tokens.length && !tokens[i + n].literal && tokens[i + n].ch === tokens[i].ch) n++
    marks.push({ at: i, len: n })
    i += n
  }
  // The nearest ordinary character on each side of every token, worked out once.
  const left: number[] = [], right: number[] = Array(tokens.length + 1).fill(tokens.length)
  for (let i = 0, seen = -1; i < tokens.length; i++) { left.push(seen); if (tokens[i].literal) seen = i }
  for (let i = tokens.length - 1; i >= 0; i--) right[i] = tokens[i].literal ? i : right[i + 1]
  const off = new Set<number>()
  if (marks.length > 400) marks.forEach(m => off.add(m.at))
  const space = (i: number) => i < 0 || i >= tokens.length || (tokens[i].literal && /\s/.test(tokens[i].ch))
  // A marker that never closes is ordinary text, so drop it and look again.
  for (;;) {
    const state = { b: false, i: false, u: false }
    const opened = { b: -1, i: -1, u: -1 }
    const runs: Run[] = []
    let next = 0
    const push = (text: string) => {
      const run: Run = { text }
      if (state.b) run.b = true
      if (state.i) run.i = true
      if (state.u) run.u = true
      const last = runs[runs.length - 1]
      if (last && !!last.b === !!run.b && !!last.i === !!run.i && !!last.u === !!run.u) last.text += text
      else runs.push(run)
    }
    for (const m of marks) {
      while (next < m.at) push(tokens[next++].ch)
      next = m.at + m.len
      const ch = tokens[m.at].ch
      const flags: ('b' | 'i' | 'u')[] = ch === '_' ? (m.len === 1 ? ['u'] : []) : m.len === 1 ? ['i'] : m.len === 2 ? ['b'] : m.len === 3 ? ['b', 'i'] : []
      // Look past neighbouring markers for the word this one touches.
      const before = left[m.at], after = right[next]
      const ok = !off.has(m.at) && flags.length > 0 && flags.every(f => state[f] ? !space(before) : !space(after))
      if (!ok) { push(ch.repeat(m.len)); continue }
      for (const f of flags) { opened[f] = state[f] ? -1 : m.at; state[f] = !state[f] }
    }
    while (next < tokens.length) push(tokens[next++].ch)
    const dangling = Math.max(opened.b, opened.i, opened.u)
    if (dangling < 0) return runs
    off.add(dangling)
  }
}

const escapeText = (s: string) => s.replace(/\\(?=[\\*_[\]#()<>.!@~=^/&{}:|+\-]|$)/g, '\\\\').replace(/[*_]/g, '\\$&').replace(/\[\[/g, '\\[\\[')

/** One line of runs as marked-up text. Spaces between styles stay outside the markers. */
export function writeInline(runs: Run[], notes?: (id: string) => string): string {
  const chars: { ch: string; f: number; note?: string }[] = []
  for (const r of runs) {
    const f = (r.b ? 1 : 0) | (r.i ? 2 : 0) | (r.u ? 4 : 0)
    for (const ch of r.text) chars.push({ ch, f, note: r.note })
  }
  for (let i = 0; i < chars.length;) {
    if (!/\s/.test(chars[i].ch)) { i++; continue }
    let j = i
    while (j < chars.length && /\s/.test(chars[j].ch)) j++
    const f = (i ? chars[i - 1].f : 0) & (j < chars.length ? chars[j].f : 0)
    for (; i < j; i++) chars[i].f = f
  }
  let out = '', state = 0, text = ''
  const flush = () => { out += escapeText(text); text = '' }
  const go = (to: number) => {
    const d = state ^ to
    if (!d) return
    flush()
    const stars = '*'.repeat((d & 1 ? 2 : 0) + (d & 2 ? 1 : 0))
    // Underline goes outermost: first in when opening, last out when closing.
    out += d & 4 ? (to & 4 ? '_' + stars : stars + '_') : stars
    state = to
  }
  chars.forEach((c, i) => {
    go(c.f)
    text += c.ch
    if (notes && c.note && chars[i + 1]?.note !== c.note) {
      const n = notes(c.note)
      if (n) { if (chars[i + 1]?.f !== c.f || i + 1 === chars.length) go(0); flush(); out += n }
    }
  })
  go(0)
  flush()
  // A slash meeting a marker would open a comment.
  return out.replace(/(?<!\\)\/(?=\*)/g, '\\/')
}

// ---- Reading ---------------------------------------------------------------

const TITLE_KEYS: Record<string, Exclude<keyof TitlePageField, 'visible'>> = {
  'title': 'title', 'episode': 'episode', 'additional lines': 'extra', 'credit': 'credit', 'author': 'author', 'authors': 'author', 'source': 'basedOn', 'based on': 'basedOn',
  'draft': 'draft', 'draft date': 'date', 'date': 'date', 'contact': 'contact', 'copyright': 'copyright', 'notes': 'notes', 'revision': 'draft',
}
const KEY_LINE = /^([A-Za-z][A-Za-z ]{0,30}):[ \t]*(.*)$/
const SCENE_NUMBER = /(?<!\\)#([^\s#\\][^#\n\\]{0,15})#[ \t]*$/
const NOTE_OPEN = '\uE000', NOTE_CLOSE = '\uE001'
// Plain sections and synopses are acts, bookmarks and scene summaries. Outline text says so in a comment other apps skip.
const OUTLINE_MARK = /^([ \t]*(?:#{1,3}|=).*?)[ \t]*\/\* outline(?: (body|summary|note|more))? \*\/[ \t]*$/gm
const OUTLINE_LINE = /^(#{1,3}|=)\s*(.*)\uE002(\w*)$/

export const looksLikeFountain = (text: string): boolean => {
  const head = text.replace(/^\uFEFF/, '').trimStart().split('\n')[0] ?? ''
  const key = head.match(KEY_LINE)
  return !!(key && TITLE_KEYS[key[1].toLowerCase()]) || /^(?:!|@\S|~\S|\.[A-Za-z]|#{1,6}\s|={3,}\s*$|>\s*\S)/m.test(text) ||
    ([['[[', ']]'], ['/*', '*/']] as const).some(([open, close]) => { const at = text.indexOf(open); return at >= 0 && text.indexOf(close, at + 2) > 0 })
}

/** Replace each unescaped `open…close` span. One pass, however many are left unclosed. */
function replaceSpans(text: string, open: string, close: string, fn: (body: string, all: string) => string): string {
  let out = '', from = 0
  for (let at = text.indexOf(open); at >= 0; at = text.indexOf(open, at)) {
    if (text[at - 1] === '\\') { at++; continue }
    const end = text.indexOf(close, at + open.length)
    if (end < 0) break
    out += text.slice(from, at) + fn(text.slice(at + open.length, end), text.slice(at, end + close.length))
    from = at = end + close.length
  }
  return out + text.slice(from)
}

export function parseFountain(source: string): ScriptDocument {
  let text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/[\uE000-\uE002\u0000]/g, '')
  const title: TitlePageField = { title: '', episode: '', credit: '', author: '', basedOn: '', draft: '', date: '', contact: '', copyright: '', notes: '', extra: '', visible: false }

  // Title page: known keys at the very top, up to the first blank line.
  const top = text.replace(/^(?:[ \t]*\n)+/, '')
  const block = top.split(/\n[ \t]*\n/)[0]
  const first = block.split('\n')[0].match(KEY_LINE)
  if (first && TITLE_KEYS[first[1].toLowerCase()] && (first[2].trim() || block.includes('\n'))) {
    let key: Exclude<keyof TitlePageField, 'visible'> = 'notes'
    const plain = (s: string) => joinText(parseInline(s.trim()))
    for (const line of block.split('\n')) {
      const m = /^\s/.test(line) ? null : line.match(KEY_LINE)
      let value = line
      if (m) {
        const known = TITLE_KEYS[m[1].toLowerCase()]
        key = known ?? 'notes'
        value = known ? m[2] : line
        if (!value.trim()) continue
      }
      title[key] = title[key] ? title[key] + '\n' + plain(value) : plain(value)
    }
    title.visible = titleHasContent(title)
    text = top.slice(block.length)
  }

  // Boneyard comments go; notes become one marker character so they cannot disturb line structure.
  const noteTexts: string[] = []
  text = text.replace(OUTLINE_MARK, (_m, line: string, kind = '') => `${line}\uE002${kind}`)
  text = replaceSpans(text, '/*', '*/', (_body, all) => all.includes('\n') ? '\n' : '')
  text = replaceSpans(text, '[[', ']]', (body, m) => {
    // A blank line ends a note unless it holds two spaces.
    if (/\n\n/.test(body)) return m
    noteTexts.push(body.split('\n').map(l => l === '  ' ? '' : l).join('\n').trim())
    return NOTE_OPEN + (noteTexts.length - 1) + NOTE_CLOSE
  })
  const lines = text.split('\n').map(l => l.replace(/\t/g, '    '))

  const notes: ScriptNote[] = []
  const newNote = (body: string, general: boolean, category = ''): ScriptNote => {
    const at = new Date().toISOString()
    const n: ScriptNote = { id: uid('n'), title: '', text: body, category, color: '#ffd479', author: '', createdAt: at, updatedAt: at, resolved: false, ...(general ? { general: true } : {}) }
    notes.push(n)
    return n
  }
  const elements: ScriptElement[] = []

  /** Attach a note to the last word of these runs. */
  const anchor = (runs: Run[], id: string): Run[] | null => {
    for (let i = runs.length - 1; i >= 0; i--) {
      const m = runs[i].text.match(/^([\s\S]*?)(\S+)(\s*)$/)
      if (!m || runs[i].note) { if (runs[i].text.trim()) return null; continue }
      return [...runs.slice(0, i), ...(m[1] ? [{ ...runs[i], text: m[1] }] : []), { ...runs[i], text: m[2], note: id }, ...(m[3] ? [{ ...runs[i], text: m[3] }] : []), ...runs.slice(i + 1)]
    }
    return null
  }
  /** Text of a line with its emphasis, notes anchored to the word they follow. */
  const inline = (line: string): Run[] => {
    if (!line.includes(NOTE_OPEN)) return parseInline(line)
    const ids: { at: number; index: number }[] = []
    let bare = ''
    for (const part of line.split(/(\uE000\d+\uE001)/)) {
      if (part[0] !== NOTE_OPEN) { bare += /(?:^|\s)\uE000$/.test(bare) ? part.replace(/^ /, '') : part; continue }
      ids.push({ at: bare.length, index: parseInt(part.slice(1), 10) })
      bare += NOTE_OPEN
    }
    // Emphasis is read with the markers still in place, then each marker becomes an anchor.
    let runs: Run[] = []
    let next = 0
    const pending: string[] = []
    for (const r of parseInline(bare)) r.text.split(NOTE_OPEN).forEach((t, i) => {
      if (i) {
        const body = noteTexts[ids[next++].index]
        if (body) {
          const n = newNote(body, false)
          const done = anchor(runs, n.id)
          if (done) runs = done
          else pending.push(n.id)
        }
      }
      if (t) runs.push({ ...r, text: t })
    })
    for (const id of pending) {
      const i = runs.findIndex(r => r.text.trim() && !r.note)
      const m = i >= 0 ? runs[i].text.match(/^(\s*)(\S+)([\s\S]*)$/) : null
      if (!m) { notes.find(n => n.id === id)!.general = true; continue }
      runs.splice(i, 1, ...(m[1] ? [{ ...runs[i], text: m[1] }] : []), { ...runs[i], text: m[2], note: id }, ...(m[3] ? [{ ...runs[i], text: m[3] }] : []))
    }
    return runs
  }
  const bareOf = (line: string) => line.replace(/\uE000\d+\uE001/g, '')

  let pageBreak = false
  let bookmark = ''
  let synopsis: string[] = []
  const push = (e: ScriptElement): ScriptElement => {
    if (pageBreak) { e.pageBreak = true; pageBreak = false }
    if (bookmark) { e.bookmark = bookmark; bookmark = '' }
    if (e.type === 'scene' && synopsis.length) { e.scene!.summary = synopsis.join('\n'); synopsis = [] }
    elements.push(e)
    return e
  }
  const joinRuns = (rows: Run[][]): Run[] => rows.flatMap((r, i) => i ? [{ text: '\n' }, ...r] : r)
  const isBlank = (i: number) => i < 0 || i >= lines.length || !lines[i].trim()
  let leftStart = -1, leftEnd = -1

  for (let i = 0; i < lines.length;) {
    const line = lines[i]
    const trimmed = line.trim()
    if (!trimmed) { i++; continue }
    const outlined = trimmed.match(OUTLINE_LINE)
    if (outlined) {
      const [, sign, words, kind] = outlined, last = elements[elements.length - 1]
      const runs = trimRuns(inline(words))
      if (kind === 'more' && last?.type === 'outline') last.runs = joinRuns([last.runs, runs])
      else {
        const e = elRuns('outline', runs, sign !== '=' ? { outline: sign.length as OutlineKind } : kind === 'summary' || kind === 'note' ? { outline: kind } : {})
        if (bookmark) { e.bookmark = bookmark; bookmark = '' }
        elements.push(e)
      }
      i++
      continue
    }
    const bare = bareOf(trimmed).trim()
    if (!bare) {
      // A note alone on its line belongs to what came before it.
      for (const m of trimmed.matchAll(/\uE000(\d+)\uE001/g)) {
        const body = noteTexts[+m[1]]
        if (!body) continue
        const last = elements[elements.length - 1]
        const n = newNote(body, false)
        const done = last ? anchor(last.runs, n.id) : null
        if (done) last.runs = done
        else n.general = true
      }
      i++
      continue
    }
    if (/^={3,}$/.test(bare)) { pageBreak = true; i++; continue }
    const section = bare.match(/^(#{1,6})\s*(.*)$/)
    if (section) {
      if (section[1].length === 1) {
        if (section[2]) push(elRuns('act', trimRuns(inline(trimmed.replace(/^#\s*/, '')))))
      } else if (section[2]) {
        const name = '#'.repeat(section[1].length - 2) + (section[1].length > 2 ? ' ' : '') + joinText(parseInline(section[2]))
        bookmark = bookmark ? bookmark + '\n' + name : name
      }
      i++
      continue
    }
    if (/^=(?!=)/.test(bare)) {
      const body = joinText(parseInline(bare.slice(1).trim()))
      const last = elements[elements.length - 1]
      if (body) {
        if (last?.type === 'scene' && !bookmark) last.scene!.summary = last.scene!.summary ? last.scene!.summary + '\n' + body : body
        else if (last?.type === 'act' && !bookmark) {
          const n = newNote(body, false, 'Synopsis')
          const done = anchor(last.runs, n.id)
          if (done) last.runs = done
          else n.general = true
        } else synopsis.push(body)
      }
      i++
      continue
    }
    const centered = trimmed.startsWith('>') && /(?<!\\)<$/.test(bare)
    if (centered) {
      const rows: Run[][] = []
      while (!isBlank(i) && lines[i].trim().startsWith('>') && /(?<!\\)<$/.test(bareOf(lines[i]).trim()))
        rows.push(trimRuns(inline(lines[i++].trim().replace(/^>/, '').replace(/<(?=(?:\uE000\d+\uE001|\s)*$)/, ''))))
      push(elRuns('action', joinRuns(rows), { align: 'center' }))
      continue
    }
    if (trimmed[0] === '>') { push(elRuns('transition', trimRuns(inline(trimmed.slice(1))), /^>\s*FADE IN\b/.test(bare) ? { align: 'left' } : {})); i++; continue }
    if (trimmed[0] === '~') { push(elRuns('lyrics', trimRuns(inline(trimmed.slice(1))))); i++; continue }

    const before = isBlank(i - 1), after = isBlank(i + 1)
    const forcedScene = /^\.[^.\s]/.test(bare)
    if (forcedScene || (SCENE_RE.test(bare) && before)) {
      let s = forcedScene ? trimmed.slice(1) : trimmed
      const extra: Partial<ScriptElement> = { scene: {} }
      const m = bareOf(s).match(SCENE_NUMBER)
      if (m) {
        extra.scene!.number = m[1]
        const at = s.lastIndexOf('#' + m[1] + '#')
        if (at >= 0) s = s.slice(0, at).trimEnd() + s.slice(at + m[1].length + 2)
      }
      push(elRuns('scene', trimRuns(inline(s)), extra))
      i++
      continue
    }
    const forcedCue = trimmed[0] === '@'
    const cue = bare.replace(/(?<!\\)\^\s*$/, '').trim()
    const cueName = cue.replace(/\([^)]*\)?/g, '').trim()
    if (forcedCue || (before && !after && trimmed[0] !== '!' && isCaps(cueName))) {
      const dual = /(?<!\\)\^\s*$/.test(bare)
      const start = elements.length
      const name = trimRuns(inline((forcedCue ? trimmed.slice(1) : trimmed).replace(/(?<!\\)\^(?=(?:\uE000\d+\uE001|\s)*$)/, '')))
      if (name.length) push(elRuns('character', name))
      i++
      let rows: Run[][] = []
      const flush = () => { if (rows.length) push(elRuns('dialogue', joinRuns(rows))); rows = [] }
      while (i < lines.length && (lines[i].trim() || (/^ {2,}$/.test(lines[i]) && i + 1 < lines.length && lines[i + 1].trim()))) {
        const raw = lines[i].trim(), plain = bareOf(raw).trim()
        if (/^={3,}$/.test(plain) || OUTLINE_LINE.test(raw)) break
        if (raw && !plain) {
          // An empty note is a seam between two speeches by the same character.
          const bodies = [...raw.matchAll(/\uE000(\d+)\uE001/g)].map(m => noteTexts[+m[1]])
          if (bodies.every(b => !b)) flush()
          else for (const body of bodies) if (body) {
            const n = newNote(body, false)
            const into = rows.length ? rows[rows.length - 1] : elements[elements.length - 1]?.runs
            const done = into ? anchor(into, n.id) : null
            if (!done) n.general = true
            else if (rows.length) rows[rows.length - 1] = done
            else elements[elements.length - 1].runs = done
          }
          i++
          continue
        }
        if (plain[0] === '~') { flush(); push(elRuns('lyrics', trimRuns(inline(raw.slice(1))))); i++; continue }
        if (/^[*_]*\(/.test(plain)) {
          // A parenthetical may run over a few lines before it closes.
          let end = i
          if (!plain.includes(')')) while (end + 1 < lines.length && end - i < 4 && lines[end + 1].trim() && !bareOf(lines[end]).includes(')')) end++
          if (/(?<!\\)\)[*_]*$/.test(bareOf(lines[end]).trim())) {
            flush()
            push(elRuns('parenthetical', joinRuns(lines.slice(i, end + 1).map(l => trimRuns(inline(l.trim()))))))
            i = end + 1
            continue
          }
        }
        rows.push(raw ? inline(raw) : [])
        i++
      }
      flush()
      if (dual && leftStart >= 0 && leftEnd === start) {
        for (let k = leftStart; k < leftEnd; k++) elements[k].dual = 'left'
        for (let k = start; k < elements.length; k++) elements[k].dual = 'right'
        leftStart = -1
      } else { leftStart = start; leftEnd = elements.length }
      continue
    }
    if (before && after && trimmed[0] !== '!' && isCaps(bare) && /TO:$/.test(bare)) { push(elRuns('transition', trimRuns(inline(trimmed)))); i++; continue }
    if (before && after && trimmed[0] !== '!' && SHOT_RE.test(bare)) { push(elRuns('shot', trimRuns(inline(trimmed)))); i++; continue }

    const rows: Run[][] = []
    for (let k = i; !isBlank(i); i++) {
      let s = lines[i]
      const t = s.trim(), b = bareOf(t).trim()
      if (i > k && (b.includes('\uE002') || /^[~>]/.test(b) || /^={3,}$/.test(b) || /^#{1,6}\s/.test(b) || /^=\s/.test(b))) break
      if (t[0] === '!') s = s.replace('!', '')
      rows.push(inline(s.trimEnd()))
    }
    push(elRuns('action', joinRuns(rows)))
  }
  if (synopsis.length) newNote(synopsis.join('\n'), true, 'Synopsis')
  if (bookmark && elements.length) { const last = elements[elements.length - 1]; last.bookmark ??= bookmark }
  return importedDocument({ elements, notes, ...(title.visible ? { titlePage: title } : {}) })
}

// ---- Writing ---------------------------------------------------------------

const TITLE_OUT: [string, Exclude<keyof TitlePageField, 'visible'>][] = [
  ['Title', 'title'], ['Episode', 'episode'], ['Credit', 'credit'], ['Author', 'author'], ['Source', 'basedOn'], ['Additional lines', 'extra'], ['Draft', 'draft'],
  ['Draft date', 'date'], ['Contact', 'contact'], ['Copyright', 'copyright'], ['Notes', 'notes'],
]

export function serializeFountain(doc: ScriptDocument): string {
  const out: string[] = []
  if (titleHasContent(doc.titlePage)) {
    for (const [label, key] of TITLE_OUT) {
      const v = doc.titlePage[key].trim()
      if (!v) continue
      const rows = v.split('\n').filter(r => r.trim()).map(r => escapeText(r.trim()))
      if (rows.length === 1) out.push(`${label}: ${rows[0]}`)
      else out.push(`${label}:`, ...rows.map(r => '    ' + r))
    }
    out.push('')
  }
  const noteById = new Map(doc.notes.map(n => [n.id, n]))
  const written = new Set<string>()
  const noteText = (n: ScriptNote) => `[[${(n.title && n.title !== n.text ? n.title + ': ' : '') + n.text.replace(/\]\]/g, '] ]').replace(/\/\*/g, "/ *").split('\n').map(l => l || '  ').join('\n')}]]`
  const noteOut = (id: string): string => {
    const n = noteById.get(id)
    if (!n || written.has(id) || n.general || !(n.text || n.title)) return ''
    written.add(id)
    return noteText(n)
  }
  for (const n of doc.notes) if (n.general && (n.text || n.title)) out.push(noteText(n), '')

  const one = (runs: Run[]) => writeInline(trimRuns(runs.map(r => ({ ...r, text: r.text.split('\n').map((t, i, a) => { const s = i ? t.trimStart() : t; return i < a.length - 1 ? s.trimEnd() : s }).join(' ') }))), noteOut)
  const blank = () => { if (out.length && out[out.length - 1] !== '') out.push('') }
  let body = 0
  let inBlock = false

  const all = doc.elements
  const duals = new Map<string, 'left' | 'right'>()
  for (const b of blocksOf(all)) if (b.kind === 'dual' && b.left.length && b.right.length) b.right.slice(0, 1).forEach(e => duals.set(e.id, 'right'))

  all.forEach((e, index) => {
    const runs = liveRuns(e)
    const text = joinText(runs)
    const lead = () => {
      blank()
      if (e.bookmark) { for (const b of e.bookmark.split('\n')) out.push('##' + (b.startsWith('#') ? '' : ' ') + escapeText(b)); out.push('') }
      if (e.pageBreak) out.push('===', '')
      body++
    }
    if (!text.trim()) {
      if (e.pageBreak || e.bookmark) { lead(); body--; inBlock = false }
      return
    }
    // The first line of a script must not read as a title page key.
    const titleish = (s: string) => body <= 1 && !titleHasContent(doc.titlePage) && KEY_LINE.test(s)
    switch (e.type) {
      case 'scene': {
        lead(); inBlock = false
        let s = one(runs)
        if (!SCENE_RE.test(s) || /^[.!@~>=#[]/.test(s)) s = '.' + (/^[.\s]/.test(s) ? '\\' : '') + s
        s = s.replace(/#(?=\s*$)/, '\\#')
        const number = e.scene?.number?.replace(/[#\n]/g, '').trim()
        out.push(s + (number ? ` #${number}#` : ''))
        if (e.scene?.summary) { out.push(''); for (const l of e.scene.summary.split('\n')) if (l.trim()) out.push('= ' + escapeText(l.trim())) }
        out.push('')
        return
      }
      case 'act': {
        lead(); inBlock = false
        out.push('# ' + one(runs), '')
        for (const id of new Set(e.runs.map(r => r.note))) {
          const n = id ? noteById.get(id) : undefined
          if (n?.category === 'Synopsis' && !written.has(n.id)) { written.add(n.id); out.push('= ' + n.text.replace(/\n/g, ' '), '') }
        }
        return
      }
      case 'outline': {
        lead(); inBlock = false
        const kind = e.outline, rows = splitLines(runs).map(l => writeInline(trimRuns(l), noteOut))
        rows.forEach((row, i) => out.push(`${!i && typeof kind === 'number' ? '#'.repeat(kind) : '='} ${row}${row && ' '}/* outline${i ? ' more' : typeof kind === 'number' ? '' : ` ${kind ?? 'body'}`} */`))
        out.push('')
        return
      }
      case 'character': {
        lead()
        const s = one(runs)
        let next = index + 1
        while (next < all.length && !joinText(liveRuns(all[next])).trim()) next++
        const speaks = next < all.length && ['dialogue', 'parenthetical', 'lyrics'].includes(all[next].type) && !all[next].pageBreak && !all[next].bookmark
        const natural = speaks && !titleish(s) && isCaps(text.replace(/\([^)]*\)?/g, '')) && !SCENE_RE.test(s) && /^[\p{L}\p{N}]/u.test(s) && !/[*_]/.test(s[0])
        out.push((natural ? '' : '@') + s.replace(/\^$/, '\\^') + (duals.get(e.id) === 'right' ? ' ^' : ''))
        inBlock = true
        return
      }
      case 'parenthetical': case 'dialogue': {
        if (!inBlock || e.pageBreak || e.bookmark) { lead(); out.push('@'); inBlock = true }
        else if (e.type === 'dialogue' && out.length && all[index - 1]?.type === 'dialogue') out.push('[[]]')
        const rows = splitLines(runs)
        if (e.type === 'parenthetical') {
          const s = one(runs)
          out.push(/^\([\s\S]*\)$/.test(text.trim()) ? s : `(${s})`)
          return
        }
        while (rows.length && !joinText(rows[0]).trim()) rows.shift()
        while (rows.length && !joinText(rows[rows.length - 1]).trim()) rows.pop()
        for (const r of rows) {
          const s = writeInline(r, noteOut)
          out.push(!s.trim() ? '  ' : /^\s*(?:[*_]*\(|~|={3,}\s*$)/.test(s) ? s.replace(/[(~=]/, '\\$&') : s)
        }
        return
      }
      case 'lyrics': {
        if (!inBlock || e.pageBreak || e.bookmark) {
          if (all[index - 1]?.type !== 'lyrics' || e.pageBreak || e.bookmark) lead()
          inBlock = false
        }
        for (const r of splitLines(runs)) if (joinText(r).trim()) out.push('~' + writeInline(trimRuns(r), noteOut))
        return
      }
      case 'transition': {
        lead(); inBlock = false
        const s = one(runs)
        const natural = !titleish(s) && isCaps(text) && /TO:$/.test(s) && /^\p{L}/u.test(s) && !SCENE_RE.test(s)
        out.push(natural ? s : '> ' + s.replace(/<$/, '\\<'), '')
        return
      }
      default: {
        lead(); inBlock = false
        const rows = splitLines(runs).filter(r => joinText(r).trim())
        const centered = (e.align ?? styleOf(doc, e).align) === 'center'
        rows.forEach((r, i) => {
          if (centered) { out.push(`> ${writeInline(trimRuns(r), noteOut)} <`); return }
          const s = writeInline(r, noteOut)
          const t = s.trim(), plain = joinText(r).trim()
          const special = /^[.!@~>=#]/.test(t) || (i === 0 && (titleish(t) || SCENE_RE.test(plain) || (e.type !== 'shot' && SHOT_RE.test(plain) && rows.length === 1) ||
            (!hasLower(plain.replace(/\([^)]*\)?/g, '')) && /\p{L}/u.test(plain) && (rows.length > 1 || /TO:$/.test(plain)))))
          out.push((special ? '!' : '') + s)
        })
        out.push('')
      }
    }
  })
  while (out.length && !out[out.length - 1].trim()) out.pop()
  return out.join('\n') + '\n'
}
