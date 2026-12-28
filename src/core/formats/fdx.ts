/** The .fdx interchange format: XML, one <Paragraph> per script element. */
import { XMLParser } from 'fast-xml-parser'
import {
  DEFAULT_TAG_CATEGORIES, PRINTED_TYPES, REVISION_PRESETS, newDocument, outlineAfterDual, styleOf, uid,
  type Beat, type CharacterProfile, type CustomElement, type ElementStyle, type ElementType, type HeaderFooter, type OutlineItem, type OutlineKind,
  type Run, type SceneProps, type ScriptDocument, type ScriptElement, type ScriptNote, type Tag, type TagCategory,
} from '../model'
import { formatEighths, layoutScript, sceneLengths } from '../layout'
import { characterName } from '../smart'
import {
  blocksOf, elRuns, importedDocument, joinText, liveRuns, sliceRuns, stripIllegal, titleFromLines, titleToLines,
  xmlAttr, xmlText, type TitleLine,
} from './shared'

// ---- XML reading -----------------------------------------------------------

interface Node { tag: string; attrs: Record<string, string>; kids: Node[]; text: string }

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
/** Decode only the predefined and numeric entities, once. Declared entities are never expanded. */
const decode = (s: string): string => s.includes('&') ? stripIllegal(s.replace(/&(?:#x([0-9a-f]{1,8})|#(\d{1,8})|(amp|lt|gt|quot|apos));/gi, (_m, hex, dec, name) => {
  if (name) return NAMED[name.toLowerCase()]
  const code = hex ? parseInt(hex, 16) : parseInt(dec, 10)
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
})) : s

export const FDX_ERROR = 'This .fdx file is damaged or incomplete and could not be opened.'

export function readXml(xml: string, error: string): Node {
  // Remove any document type declaration up front so entity and external-DTD tricks have nothing to act on.
  const clean = stripIllegal(xml.replace(/^\uFEFF/, '')).replace(/\r\n?/g, '\n')
  const start = clean.search(/<!DOCTYPE/i)
  let body = clean
  if (start >= 0 && start < 4096) {
    const root = clean.slice(start).search(/<[A-Za-z_][\w.:-]*[\s>/]/)
    if (root < 0) throw new Error(error)
    body = clean.slice(start + root)
  }
  const parser = new XMLParser({
    preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '', trimValues: false,
    parseTagValue: false, parseAttributeValue: false, processEntities: false, cdataPropName: '#cdata',
    ignoreDeclaration: true, ignorePiTags: true, allowBooleanAttributes: true,
  })
  let raw: any[]
  try { raw = parser.parse(body) } catch { throw new Error(error) }
  const convert = (list: any[], into: Node): void => {
    for (const item of list) {
      if (item['#text'] !== undefined) { into.text += decode(String(item['#text'])); continue }
      if (item['#cdata'] !== undefined) {
        for (const t of item['#cdata']) into.text += String(t['#text'] ?? '')
        continue
      }
      const tag = Object.keys(item).find(k => k !== ':@')
      if (!tag) continue
      const attrs: Record<string, string> = Object.create(null)
      for (const [k, v] of Object.entries(item[':@'] ?? {})) attrs[k] = decode(String(v))
      const node: Node = { tag, attrs, kids: [], text: '' }
      convert(item[tag], node)
      into.kids.push(node)
    }
  }
  const root: Node = { tag: '', attrs: {}, kids: [], text: '' }
  convert(raw, root)
  return root
}
export type XmlNode = Node

const kid = (n: Node | undefined, tag: string): Node | undefined => n?.kids.find(k => k.tag === tag)
const kids = (n: Node | undefined, tag: string): Node[] => n ? n.kids.filter(k => k.tag === tag) : []
const yes = (v: string | undefined, fallback = false): boolean => v === undefined ? fallback : /^(yes|true|1)$/i.test(v)
const num = (v: string | undefined, fallback: number): number => {
  const n = parseFloat(v ?? '')
  return Number.isFinite(n) ? n : fallback
}

// ---- Values ----------------------------------------------------------------

/** "#RRRRGGGGBBBB" (or "#RRGGBB") to "#rrggbb". */
export function colorIn(v: string | undefined): string | undefined {
  if (!v) return undefined
  const long = v.match(/^#([0-9a-f]{12})$/i)
  if (long) { const h = long[1]; return ('#' + h.slice(0, 2) + h.slice(4, 6) + h.slice(8, 10)).toLowerCase() }
  return /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : undefined
}
export function colorOut(v: string | undefined, fallback = '#000000000000'): string {
  let h = v?.match(/^#([0-9a-f]{6})/i)?.[1]
  const short = v?.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i)
  if (short) h = short.slice(1).map(c => c + c).join('')
  if (!h) return fallback
  h = h.toUpperCase()
  return '#' + [0, 2, 4].map(i => h!.slice(i, i + 2).repeat(2)).join('')
}
const notWhite = (c: string | undefined) => c === '#ffffff' ? undefined : c
const notBlack = (c: string | undefined) => c === '#000000' ? undefined : c

const stampIn = (v: string | undefined): string => {
  const m = v?.match(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)$/)
  const iso = m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}.000Z` : v ?? ''
  const t = Date.parse(iso)
  return Number.isNaN(t) ? new Date().toISOString() : new Date(t).toISOString()
}
const stampOut = (v: string): string => {
  const t = Date.parse(v)
  return new Date(Number.isNaN(t) ? Date.now() : t).toISOString().replace(/[-:]/g, '').slice(0, 15)
}

const TYPE_IN: Record<string, ElementType> = {
  'general': 'general', 'scene heading': 'scene', 'action': 'action', 'character': 'character', 'parenthetical': 'parenthetical',
  'dialogue': 'dialogue', 'transition': 'transition', 'shot': 'shot', 'cast list': 'castlist', 'new act': 'act', 'end of act': 'act',
  'lyrics': 'lyrics', 'singing': 'lyrics', 'act': 'act', 'act break': 'act', 'sequence': 'act',
  'outline 1': 'outline', 'outline 2': 'outline', 'outline 3': 'outline', 'outline body': 'outline', 'summary': 'outline', 'note': 'outline',
}
const OUTLINE_IN: Record<string, OutlineKind> = { 'outline 1': 1, 'outline 2': 2, 'outline 3': 3, 'summary': 'summary', 'note': 'note' }
const outlineOut = (k: OutlineKind | undefined): string => typeof k === 'number' ? `Outline ${k}` : k === 'summary' ? 'Summary' : k === 'note' ? 'Note' : 'Outline Body'
const TYPE_OUT: Record<ElementType, string> = {
  general: 'General', scene: 'Scene Heading', action: 'Action', character: 'Character', parenthetical: 'Parenthetical',
  dialogue: 'Dialogue', transition: 'Transition', shot: 'Shot', act: 'New Act', castlist: 'Cast List', lyrics: 'Lyrics', outline: 'Outline Body',
}
const isEndOfAct = (text: string) => /^\s*end\b/i.test(text)

const joinParas = (n: Node | undefined): string =>
  kids(n, 'Paragraph').map(p => kids(p, 'Text').map(t => t.text).join('')).join('\n')

// ---- Parsing ---------------------------------------------------------------

export function parseFdx(xml: string): ScriptDocument {
  if (!/<FinalDraft[\s>]/.test(xml)) throw new Error('This is not an .fdx screenplay.')
  if (!/<\/FinalDraft\s*>/.test(xml)) throw new Error(FDX_ERROR)
  const root = kid(readXml(xml, FDX_ERROR), 'FinalDraft')
  const content = kid(root, 'Content')
  if (!root || !content) throw new Error(FDX_ERROR)

  const base = newDocument()
  const styles = base.styles

  // Element styles, and what each custom element behaves like.
  const types: Record<string, ElementType> = Object.assign(Object.create(null), TYPE_IN)
  const typeOf = (name: string | undefined): ElementType => {
    if (!name) return 'action'
    const key = name.trim().toLowerCase()
    if (types[key]) return types[key]
    if (/^outline\b/.test(key)) return 'outline'
    if (/scene|slug/.test(key)) return 'scene'
    if (/dialog/.test(key)) return 'dialogue'
    if (/lyric|song/.test(key)) return 'lyrics'
    return 'action'
  }
  const settings = kids(root, 'ElementSettings')
  for (const s of settings) {
    const name = (s.attrs.Type ?? '').trim().toLowerCase()
    const as = kid(s, 'Behavior')?.attrs.PaginateAs?.trim().toLowerCase()
    if (name && !types[name] && as && Object.hasOwn(TYPE_IN, as)) types[name] = TYPE_IN[as]
  }
  const pageSize = kid(kid(root, 'PageLayout'), 'PageSize')
  const width = num(pageSize?.attrs.Width, base.page.width)
  const custom = new Map<string, CustomElement>()
  const later: (() => void)[] = []
  for (const s of settings) {
    const name = (s.attrs.Type ?? '').trim().toLowerCase()
    const type = Object.hasOwn(TYPE_IN, name) ? TYPE_IN[name] : undefined
    // "End of Act" and "Singing" share a style with their main form; the main form wins.
    if (type === 'outline' || name === 'end of act' || name === 'singing') continue
    const own = (s.attrs.Type ?? '').trim()
    if (!own) continue
    if (type) styles[type] = readStyle(s, styles[type])
    else later.push(() => { if (!custom.has(name)) custom.set(name, { name: own, type: typeOf(own), style: readStyle(s, styles[typeOf(own)]) }) })
  }
  // A custom element starts from the element it behaves like, once those are all known.
  for (const f of later) f()
  function readStyle(s: Node, from: ElementStyle): ElementStyle {
    const p = kid(s, 'ParagraphSpec')?.attrs ?? {}
    const f = (kid(s, 'FontSpec')?.attrs.Style)
    const b = kid(s, 'Behavior')?.attrs ?? {}
    const st: ElementStyle = { ...from }
    const right = num(p.RightIndent, st.right)
    st.left = num(p.LeftIndent, st.left)
    st.right = right <= 0 ? width + right : right
    if (st.right <= st.left) { st.left = from.left; st.right = from.right }
    st.spaceBefore = Math.max(0, Math.round(num(p.SpaceBefore, st.spaceBefore * 12) / 12 * 100) / 100)
    st.align = alignIn(p.Alignment) ?? st.align
    const spacing = num(p.Spacing, 1)
    st.lineSpacing = spacing >= 1.75 ? 2 : spacing >= 1.25 ? 1.5 : 1
    st.startsPage = yes(p.StartsNewPage)
    if (f !== undefined) {
      const set = new Set(f.split('+'))
      st.caps = set.has('AllCaps'); st.bold = set.has('Bold'); st.italic = set.has('Italic'); st.underline = set.has('Underline')
    }
    if (b.ReturnKey) st.next = typeOf(b.ReturnKey)
    return st
  }

  // Tag numbers used by text point at tags, which point at definitions.
  const tagData = kid(root, 'TagData')
  const tagCategories: TagCategory[] = []
  const catId = new Map<string, string>()
  for (const c of kids(kid(tagData, 'TagCategories'), 'TagCategory')) {
    const name = c.attrs.Name ?? 'Tags'
    const known = DEFAULT_TAG_CATEGORIES.find(d => d.name.toLowerCase() === name.toLowerCase())
    let id = known?.id ?? (c.attrs.Id || uid('c'))
    if (tagCategories.some(t => t.id === id)) id = c.attrs.Id || uid('c')
    if (tagCategories.some(t => t.id === id)) continue
    catId.set(c.attrs.Id ?? '', id)
    tagCategories.push({ id, name, color: colorIn(c.attrs.Color) ?? known?.color ?? '#888888' })
  }
  const tags: Tag[] = []
  const tagIds = new Set<string>()
  for (const d of kids(kid(tagData, 'TagDefinitions'), 'TagDefinition')) {
    const id = d.attrs.Id || uid('t')
    if (tagIds.has(id)) continue
    tagIds.add(id)
    let categoryId = catId.get(d.attrs.CatId ?? '')
    if (!categoryId) {
      categoryId = 'notes'
      if (!tagCategories.some(c => c.id === 'notes')) tagCategories.push({ ...DEFAULT_TAG_CATEGORIES.find(c => c.id === 'notes')! })
    }
    tags.push({ id, categoryId, label: d.attrs.Label ?? '', ...(d.attrs.Notes ? { notes: d.attrs.Notes } : {}) })
  }
  const tagByNumber = new Map<string, string[]>()
  for (const t of kids(kid(tagData, 'Tags'), 'Tag')) {
    const ids = kids(t, 'DefId').map(d => d.text.trim()).filter(id => tagIds.has(id))
    if (t.attrs.Number && ids.length) tagByNumber.set(t.attrs.Number, [...new Set(ids)])
  }

  const alts = new Map<string, Node[]>()
  for (const a of kids(kid(root, 'AltCollection'), 'Alt')) if (a.attrs.Id) alts.set(a.attrs.Id, kids(a, 'Paragraph'))

  const notes: ScriptNote[] = []
  const readNote = (n: Node, general: boolean): ScriptNote => {
    const createdAt = stampIn(n.attrs.DateTime)
    const note: ScriptNote = {
      id: uid('n'), title: n.attrs.Name ?? '', text: joinParas(n), category: n.attrs.Type ?? '', color: colorIn(n.attrs.Color) ?? '#ffd479',
      author: n.attrs.Author ?? '', createdAt, updatedAt: n.attrs.DateModified ? stampIn(n.attrs.DateModified) : createdAt,
      resolved: yes(n.attrs.Resolved), ...(general ? { general: true } : {}),
    }
    notes.push(note)
    return note
  }

  const readText = (t: Node, s: ElementStyle): Run => {
    const set = new Set((t.attrs.Style ?? '').split('+'))
    const run: Run = { text: set.has('AllCaps') && !s.caps ? t.text.toUpperCase() : t.text }
    if (set.has('Bold') && !s.bold) run.b = true
    if (set.has('Italic') && !s.italic) run.i = true
    if (['Underline', 'WordUnderline', 'DottedUnderline', 'DoubleUnderline'].some(x => set.has(x)) && !s.underline) run.u = true
    if (set.has('Strikeout')) run.s = true
    const color = notBlack(colorIn(t.attrs.Color)); if (color) run.color = color
    const bg = notWhite(colorIn(t.attrs.Background)); if (bg) run.highlight = bg
    const rev = parseInt(t.attrs.RevisionID ?? '0', 10); if (rev > 0) run.rev = rev
    const tagged = t.attrs.TagNumber ? tagByNumber.get(t.attrs.TagNumber) : undefined
    if (tagged) run.tags = [...tagged]
    return run
  }

  // Character positions count every text unit, one per paragraph end and one per embedded object.
  const starts: { pos: number; el: ScriptElement; objects: number[] }[] = []
  let position = 0
  const elements: ScriptElement[] = []

  const readParagraph = (p: Node, inside: boolean, paired = false): ScriptElement => {
    const type = typeOf(p.attrs.Type)
    const name = (p.attrs.Type ?? '').trim(), key = name.toLowerCase()
    let own = custom.get(key)
    if (!own && name && !Object.hasOwn(TYPE_IN, key) && type !== 'outline') custom.set(key, own = { name, type, style: { ...styles[type] } })
    const look = own?.style ?? styles[type]
    const runs: Run[] = []
    const objects: number[] = []
    const anchored: { id: string; at: number; length: number }[] = []
    let at = 0
    for (const k of p.kids) {
      if (k.tag === 'Text') {
        const r = readText(k, look)
        if (r.text) { runs.push(r); at += r.text.length }
      } else if (k.tag === 'ScriptNote' && !inside) {
        anchored.push({ id: readNote(k, false).id, at, length: num(k.attrs.Length, 0) })
        objects.push(at)
      } else if (k.tag === 'OmittedScene') objects.push(at)
    }
    let marked = runs
    for (const a of anchored) {
      if (!at) { notes.find(n => n.id === a.id)!.general = true; continue }
      let from = a.at, to = a.length ? Math.min(at, a.at + a.length) : -1
      if (to < 0) {
        // No recorded extent: cover the text run that follows the marker, or the one before it.
        let c = 0
        for (const r of marked) {
          const end = c + r.text.length
          if (from < end || end === at) { from = from < end ? from : c; to = end; break }
          c = end
        }
      }
      marked = [...sliceRuns(marked, 0, from), ...sliceRuns(marked, from, to).map(r => ({ ...r, note: r.note ?? a.id })), ...sliceRuns(marked, to)]
      if (!marked.some(r => r.note === a.id)) notes.find(n => n.id === a.id)!.general = true
    }
    const e = elRuns(type, marked)
    const align = alignIn(p.attrs.Alignment)
    if (align && align !== look.align) e.align = align
    if (yes(p.attrs.StartsNewPage) && !look.startsPage) e.pageBreak = true
    if (own) e.custom = own.name
    if (type === 'outline' && OUTLINE_IN[key]) e.outline = OUTLINE_IN[key]
    if (p.attrs.Bookmark) e.bookmark = p.attrs.Bookmark
    const props = kid(p, 'SceneProperties')
    if (type === 'scene') {
      const scene: SceneProps = {}
      if (p.attrs.Number) scene.number = p.attrs.Number
      if (props) {
        if (props.attrs.Title) scene.title = props.attrs.Title
        const color = notWhite(colorIn(props.attrs.Color)); if (color) scene.color = color
        const summary = joinParas(kid(props, 'Summary')); if (summary) scene.summary = summary
        const listed = kids(kid(props, 'SceneArcBeats'), 'CharacterArcBeat').filter(b => b.attrs.Name)
        const arc: Record<string, string> = {}
        for (const b of listed) { const t = joinParas(b); if (t) arc[b.attrs.Name] = t }
        if (Object.keys(arc).length) scene.arcBeats = arc
        if (listed.length) scene.silent = listed.map(b => b.attrs.Name)
      }
      const omitted = kid(p, 'OmittedScene')
      if (omitted) scene.omitted = readList(omitted, true)
      e.scene = scene
    }
    const altNode = kid(p, 'Alts')
    if (altNode) {
      const list = kids(altNode, 'AltId').map(a => alts.get((a.text.trim() || a.attrs.Id || '')))
        .filter((a): a is Node[] => !!a)
        .map(ps => ps.flatMap((q, i) => [...(i ? [{ text: '\n' }] : []), ...kids(q, 'Text').map(t => readText(t, look))]).filter(r => r.text))
      if (list.length) {
        let index = parseInt(altNode.attrs.Current ?? '-1', 10)
        const text = joinText(e.runs)
        if (!list[index] || joinText(list[index]) !== text) index = list.findIndex(r => joinText(r) === text)
        if (index < 0) { list.unshift([]); index = 0 }
        list[index] = e.runs.map(r => ({ ...r }))
        e.alts = list; e.altIndex = index
      }
    }
    if (!inside && !paired) {
      starts.push({ pos: position, el: e, objects })
      position += at + objects.length + 1
    }
    return e
  }
  const readList = (n: Node, inside: boolean): ScriptElement[] => {
    const out: ScriptElement[] = []
    for (const p of kids(n, 'Paragraph')) {
      const dual = kid(p, 'DualDialogue')
      if (!dual) { out.push(readParagraph(p, inside)); continue }
      const parts = kids(dual, 'Paragraph').map(q => readParagraph(q, inside, true))
      // A side-by-side block takes a single position, whatever it holds.
      if (!inside) { if (parts[0]) starts.push({ pos: position, el: parts[0], objects: [] }); position += 1 }
      let cue = 0
      const cues = parts.filter(e => e.type === 'character').length
      parts.forEach(e => {
        if (e.type === 'character') cue++
        e.dual = cue > Math.max(1, Math.floor(cues / 2)) ? 'right' : 'left'
      })
      if (parts[0] && p.attrs.StartsNewPage && yes(p.attrs.StartsNewPage)) parts[0].pageBreak = true
      if (parts[0] && p.attrs.Bookmark) parts[0].bookmark = p.attrs.Bookmark
      out.push(...parts)
    }
    return out
  }
  elements.push(...readList(content, false))
  const ordered = outlineAfterDual(elements)
  if (ordered !== elements) elements.splice(0, elements.length, ...ordered)

  // Characters listed for a scene who never speak in it are there silently.
  let open: ScriptElement | null = null
  let spoke = new Set<string>()
  const close = () => {
    if (!open?.scene?.silent) return
    const silent = open.scene.silent.filter(n => !spoke.has(characterName(n)) && !open!.scene!.arcBeats?.[n])
    if (silent.length) open.scene.silent = silent
    else delete open.scene.silent
  }
  for (const e of elements) {
    if (e.type === 'scene') { close(); open = e; spoke = new Set() }
    else if (e.type === 'character') spoke.add(characterName(joinText(e.runs)))
  }
  close()

  /** Element and text offset at a document position. */
  const locate = (pos: number): { el: ScriptElement; offset: number; index: number } | null => {
    let lo = 0, hi = starts.length - 1, found = -1
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (starts[mid].pos <= pos) { found = mid; lo = mid + 1 } else hi = mid - 1 }
    if (found < 0) return null
    const s = starts[found]
    let offset = pos - s.pos
    offset -= s.objects.filter((o, i) => o + i < offset).length
    return { el: s.el, offset: Math.max(0, Math.min(offset, joinText(s.el.runs).length)), index: found }
  }

  for (const n of kids(kid(root, 'UnanchoredScriptNotes'), 'ScriptNote')) readNote(n, true)
  // Some files keep notes in one list with a "from,to" document range.
  for (const n of kids(kid(root, 'ScriptNotes'), 'ScriptNote')) {
    const m = (n.attrs.Range ?? '').match(/^(\d+)\s*,\s*(\d+)$/)
    const note = readNote(n, !m)
    if (!m) continue
    const a = locate(+m[1]), b = locate(Math.max(+m[1] + 1, +m[2]))
    if (!a || !b) { note.general = true; continue }
    let placed = false
    for (let i = a.index; i <= b.index; i++) {
      const e = starts[i].el
      const from = i === a.index ? a.offset : 0
      const to = i === b.index ? b.offset : Infinity
      e.runs = [...sliceRuns(e.runs, 0, from), ...sliceRuns(e.runs, from, to).map(r => { placed = true; return { ...r, note: note.id } }), ...sliceRuns(e.runs, to)]
    }
    if (!placed) note.general = true
  }

  const lockedPages = kids(kid(root, 'LockedPages'), 'LockedPage').flatMap(p => {
    const at = locate(num(p.attrs.Position, -1))
    if (!at || !p.attrs.PageNumber) return []
    // A page that opens inside a side-by-side block: which of its paragraphs, and where in it.
    const inner = at.el.dual && p.attrs.Inner?.match(/^(\d{1,6}),(\d{1,9})$/)
    const e = inner ? elements[elements.indexOf(at.el) + +inner[1]] : undefined
    return [e?.dual ? { label: p.attrs.PageNumber, elementId: e.id, offset: +inner![2] } : { label: p.attrs.PageNumber, elementId: at.el.id, offset: at.offset }]
  })
  for (const d of kids(kid(root, 'DeletedText'), 'DeletedTextLocation')) {
    const at = locate(num(d.attrs.Offset, -1))
    const rev = parseInt(d.attrs.RevisionID ?? '0', 10)
    if (at && at.offset === 0 && rev > 0) at.el.revDeleted = rev
  }

  // Revisions
  const revNode = kid(root, 'Revisions')
  const revisions = { ...base.revisions }
  if (revNode) {
    revisions.sets = kids(revNode, 'Revision').map((r, i) => {
      const id = parseInt(r.attrs.ID ?? '', 10) || i + 1
      const preset = REVISION_PRESETS.find(p => p.id === id)
      return {
        id, name: r.attrs.Name || preset?.name || `Revision ${id}`,
        color: notBlack(colorIn(r.attrs.Color)) ?? preset?.color ?? '#1f6fd6',
        page: colorIn(r.attrs.PageColor) ?? preset?.page ?? '#ffffff', mark: r.attrs.Mark ?? '*', date: r.attrs.Date ?? '',
      }
    }).filter((r, i, all) => all.findIndex(o => o.id === r.id) === i)
    revisions.active = Math.max(1, num(revNode.attrs.ActiveSet, 1))
    revisions.mode = yes(revNode.attrs.RevisionMode)
    if (revNode.attrs.ShowPageColor) revisions.showPageColor = yes(revNode.attrs.ShowPageColor)
    if (revNode.attrs.RevisionsShown) revisions.showMarks = !/^none$/i.test(revNode.attrs.RevisionsShown)
  }

  // Page, headers, numbering, continueds
  const pl = kid(root, 'PageLayout')
  const page = { ...base.page, width, height: num(pageSize?.attrs.Height, base.page.height) }
  if (pl) {
    const inch = (k: string, d: number) => Math.round(num(pl.attrs[k], d * 72) / 72 * 10000) / 10000
    page.top = inch('TopMargin', page.top); page.bottom = inch('BottomMargin', page.bottom)
    page.header = inch('HeaderMargin', page.header); page.footer = inch('FooterMargin', page.footer)
    page.breakAtSentences = yes(pl.attrs.BreakDialogueAndActionAtSentences, page.breakAtSentences)
    page.linesPerInch = LEADING.find(l => l[0] === (pl.attrs.DocumentLeading ?? '').replace(/\s/g, ''))?.[1] ?? page.linesPerInch
  }
  const hf = kid(root, 'HeaderAndFooter')
  const header = hf ? readHeader(kid(hf, 'Header'), yes(hf.attrs.HeaderVisible, true), yes(hf.attrs.HeaderFirstPage)) : base.header
  const footer = hf ? readHeader(kid(hf, 'Footer'), yes(hf.attrs.FooterVisible), yes(hf.attrs.FooterFirstPage)) : base.footer

  const mc = kid(root, 'MoresAndContinueds')
  const mores = { ...base.mores }
  const db = kid(mc, 'DialogueBreaks')?.attrs, sb = kid(mc, 'SceneBreaks')?.attrs
  if (db) {
    mores.autoCharacterContd = yes(db.AutomaticCharacterContinueds, mores.autoCharacterContd)
    mores.dialogueMore = yes(db.BottomOfPage, mores.dialogueMore); mores.dialogueContd = yes(db.TopOfNext, mores.dialogueContd)
    mores.moreText = db.DialogueBottom ?? mores.moreText; mores.contdText = db.DialogueTop ?? mores.contdText
  }
  if (sb) {
    mores.sceneContinued = yes(sb.SceneBottomOfPage) || yes(sb.SceneTopOfNext)
    mores.sceneBottomText = sb.SceneBottom ?? mores.sceneBottomText; mores.sceneTopText = sb.SceneTop ?? mores.sceneTopText
  }
  const sn = kid(root, 'SceneNumberOptions')?.attrs
  const numbering = { ...base.numbering, enabled: elements.some(e => e.scene?.number) }
  if (sn) {
    const left = yes(sn.ShowNumbersOnLeft, true), right = yes(sn.ShowNumbersOnRight, true)
    if (left || right) { numbering.left = left; numbering.right = right }
    else numbering.enabled = false
    if (sn.Locked !== undefined) numbering.locked = yes(sn.Locked)
    numbering.start = Math.max(1, num(sn.StartingNumber, 1))
  }

  // Autocomplete lists
  const smartNode = kid(root, 'SmartType')
  const list = (group: string, item: string, fallback: string[]) => {
    const g = kid(smartNode, group)
    return g ? [...new Set(kids(g, item).map(k => k.text.trim()).filter(Boolean))] : fallback
  }
  const smart = {
    characters: list('Characters', 'Character', []), locations: list('Locations', 'Location', []),
    times: list('TimesOfDay', 'TimeOfDay', base.smart.times), transitions: list('Transitions', 'Transition', base.smart.transitions),
    intros: list('SceneIntros', 'SceneIntro', base.smart.intros).map(s => /[./]$/.test(s) || !/^(INT|EXT|I\/E|E\/I|EST)/i.test(s) ? s : s + '.'),
    extensions: list('Extensions', 'Extension', base.smart.extensions).map(s => s.startsWith('(') ? s : `(${s})`),
  }

  const macros = kids(kid(root, 'Macros'), 'Macro').flatMap(m => {
    const trigger = kids(m, 'Alias').map(a => a.attrs.Text).find(Boolean) || m.attrs.Name || ''
    if (!m.attrs.Text || !trigger) return []
    return [{ id: uid('m'), trigger, text: m.attrs.Text, ...(m.attrs.Element && m.attrs.Element !== 'None' ? { element: typeOf(m.attrs.Element) } : {}) }]
  })

  const profiles = new Map<string, CharacterProfile>()
  const profile = (name: string) => {
    let p = profiles.get(name)
    if (!p) profiles.set(name, p = { name })
    return p
  }
  for (const c of kids(kid(root, 'CharacterHighlighting'), 'Character')) {
    const color = notWhite(colorIn(c.attrs.Color))
    if (!c.attrs.Name || (!color && !yes(c.attrs.Visible))) continue
    const p = profile(c.attrs.Name)
    if (color) p.color = color
    p.highlight = yes(c.attrs.Visible)
  }
  const traits = kid(kid(root, 'Characters'), 'CharacterTraitData')
  const values = new Map<string, { field: 'age' | 'gender'; value: string }>()
  for (const t of kids(kid(traits, 'Traits'), 'Trait')) {
    const field = t.attrs.Name?.toLowerCase()
    if (field !== 'age' && field !== 'gender') continue
    for (const a of kids(kid(t, 'Attributes'), 'Attribute')) if (a.attrs.ID && a.text.trim()) values.set(a.attrs.ID, { field, value: a.text.trim() })
  }
  for (const h of kids(kid(traits, 'Holders'), 'Holder')) for (const a of kids(kid(h, 'Attributes'), 'Attribute')) {
    const v = values.get(a.attrs.ID ?? '')
    if (v && h.attrs.Name) profile(h.attrs.Name)[v.field] = v.value
  }

  // Board and outline
  const items = new Map<string, Node>()
  for (const i of kids(kid(root, 'ListItems'), 'ListItem')) if (i.attrs.Id) items.set(i.attrs.Id, i)
  const boards = kids(kid(root, 'DisplayBoards'), 'DisplayBoard')
  const beats: Beat[] = []
  const goal = (i: Node): number | undefined => {
    const s = kids(i, 'SubordinateTo').find(x => x.attrs.Type === 'PageGoal')
    return s ? num(s.attrs.Number, 0) : undefined
  }
  const placed = new Set<string>()
  const addBeat = (i: Node, at: Record<string, string> | null) => {
    if (placed.has(i.attrs.Id)) return
    placed.add(i.attrs.Id)
    const n = beats.length
    const planned = goal(i)
    beats.push({
      id: i.attrs.Id, title: i.attrs.Title ?? '', text: joinParas(kid(i, 'Content')), color: colorIn(i.attrs.Color) ?? '#ffffff',
      x: num(at?.Left, 40 + (n % 5) * 260), y: num(at?.Top, 40 + Math.floor(n / 5) * 200), w: Math.max(40, num(at?.Width, 240)), h: Math.max(24, num(at?.Height, 180)),
      ...(planned !== undefined ? { page: planned } : {}),
    })
  }
  for (const b of boards.filter(b => b.attrs.Type === 'Beat')) for (const at of kids(b, 'Item')) {
    const i = items.get(at.attrs.Id ?? '')
    if (i) addBeat(i, at.attrs)
  }
  const outline: OutlineItem[] = []
  const lanes = base.lanes
  const mapped = boards.filter(b => b.attrs.Type === 'StoryMap').flatMap(b => kids(b, 'Item'))
    .map(at => ({ at: at.attrs, item: items.get(at.attrs.Id ?? '') })).filter((m): m is { at: Record<string, string>; item: Node } => !!m.item)
  const target = Math.max(1, num(kid(root, 'TargetScriptLength')?.text, base.goals.targetPages))
  for (const { at, item } of mapped) {
    placed.has(item.attrs.Id) || placed.add(item.attrs.Id)
    const structure = item.attrs.Type === 'Structure'
    const laneId = at.Lane || (structure ? 'acts' : 'beats')
    if (!lanes.some(l => l.id === laneId)) lanes.push({ id: laneId, name: at.LaneName || laneId, color: colorIn(at.LaneColor) ?? '#58b58a' })
    const start = num(at.Start, goal(item) ?? 1)
    const next = structure ? Math.min(...mapped.filter(m => m.item.attrs.Type === 'Structure').map(m => goal(m.item) ?? 0).filter(g => g > start), target) : start + 1
    const beatId = at.BeatId || (beats.some(b => b.id === item.attrs.Id) ? item.attrs.Id : undefined)
    outline.push({
      id: uid('o'), laneId, title: item.attrs.Title ?? '', text: joinParas(kid(item, 'Content')), color: colorIn(item.attrs.Color) ?? '#ffffff',
      start, end: num(at.End, Math.max(start, next)), ...(beatId ? { beatId } : {}),
    })
  }
  for (const i of items.values()) if (i.attrs.Type === 'Beat') addBeat(i, null)

  const titleLines: TitleLine[] = kids(kid(kid(root, 'TitlePage'), 'Content'), 'Paragraph').map(p => ({
    text: kids(p, 'Text').map(t => t.text).join(''), align: alignIn(p.attrs.Alignment) ?? 'left',
    ...(p.attrs.Field ? { field: p.attrs.Field as TitleLine['field'] } : {}),
  }))
  const tp = titleFromLines(titleLines)
  const wm = kid(root, 'Watermarking')
  const mark = joinParas(kid(wm, 'DynamicContent')).trim()

  const doc = importedDocument({
    elements, styles, customElements: [...custom.values()], page, header, footer, mores, numbering, revisions, lockedPages, notes, tags, macros, beats, outline, lanes, smart,
    ...(tp.visible ? { titlePage: tp } : {}),
    ...(tagCategories.length ? { tagCategories } : {}),
    characters: [...profiles.values()], goals: { ...base.goals, targetPages: target },
    watermark: { ...base.watermark, text: mark, enabled: !!mark, ...(mark ? { opacity: Math.min(1, Math.max(0, num(wm?.attrs.Opacity, 12) / 100)) } : {}) },
  })
  doc.numbering = numbering
  return doc
}

const alignIn = (v: string | undefined): 'left' | 'center' | 'right' | undefined => {
  const k = v?.toLowerCase()
  return k === 'left' || k === 'center' || k === 'right' ? k : k === 'full' ? 'left' : undefined
}
const LEADING: [string, number][] = [['Normal', 6], ['Tight', 6.5], ['VeryTight', 7], ['Loose', 5.5]]
const LABEL_IN: Record<string, string> = {
  'page #': '{page}', 'date': '{date}', 'last revised': '{date}', 'active revision': '{revision}', 'collated revisions': '{revision}',
  'scene #': '{scene}', 'file name': '{title}', 'title': '{title}', 'label': '{draft}',
}
const LABEL_OUT: Record<string, string> = { page: 'Page #', date: 'Date', revision: 'Active Revision', scene: 'Scene #', title: 'File Name', draft: 'Label' }

function readHeader(n: Node | undefined, visible: boolean, onFirstPage: boolean): HeaderFooter {
  const out: HeaderFooter = { left: '', center: '', right: '', visible, onFirstPage }
  for (const p of kids(n, 'Paragraph')) {
    const s = p.kids.map(k => k.tag === 'Text' ? k.text : k.tag === 'DynamicLabel' ? LABEL_IN[(k.attrs.Type ?? '').toLowerCase()] ?? '' : '').join('')
    if (!s.trim()) continue
    const parts = s.split('\t').map(x => x.trim())
    const align = alignIn(p.attrs.Alignment) ?? 'left'
    const stops = kids(kid(p, 'Tabstops'), 'Tabstop').map(t => (t.attrs.Type ?? '').toLowerCase())
    const add = (k: 'left' | 'center' | 'right', v: string) => { if (v) out[k] = out[k] ? `${out[k]} ${v}` : v }
    if (parts.length === 1) add(align, parts[0])
    else {
      add('left', parts[0])
      parts.slice(1).forEach((v, i) => add(stops[i] === 'right' || (!stops.length && (i > 0 || parts.length === 2)) || i > 0 ? 'right' : 'center', v))
    }
  }
  return out
}

// ---- Writing ---------------------------------------------------------------

type Attrs = Record<string, string | number | undefined>
const attrs = (a: Attrs): string => Object.entries(a).filter(([, v]) => v !== undefined).map(([k, v]) => ` ${k}="${xmlAttr(String(v))}"`).join('')
const yn = (b: boolean | undefined) => b ? 'Yes' : 'No'
const FONT = 'Courier New'
const plainText = (text: string, style = '', font = FONT) =>
  `<Text${attrs({ AdornmentStyle: 0, Background: '#FFFFFFFFFFFF', Color: '#000000000000', Font: font, RevisionID: 0, Size: 12, Style: style })}>${xmlText(text)}</Text>`
const SPEC = { FirstIndent: '0.00', Leading: 'Regular', LeftIndent: '0.00', RightIndent: '1.39', SpaceBefore: 0, Spacing: 1, StartsNewPage: 'No' }
const paras = (text: string): string => text.split('\n').map(t => `<Paragraph${attrs({ Alignment: 'Left', ...SPEC })}>${plainText(t)}</Paragraph>`).join('\n')
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

export function serializeFdx(doc: ScriptDocument): string {
  const out: string[] = ['<?xml version="1.0" encoding="UTF-8" standalone="no" ?>', '<FinalDraft DocumentType="Script" Template="No" Version="4">']
  const noteById = new Map(doc.notes.map(n => [n.id, n]))
  const written = new Set<string>()
  const knownTags = new Set(doc.tags.map(t => t.id))
  const tagRows: string[] = []
  let tagNumber = 0
  const altRows: string[] = []
  let altNumber = 0

  let layout: ReturnType<typeof layoutScript> | null = null
  let lengths = new Map<string, number>()
  // Page counts are a courtesy to other programs; the file is valid without them.
  try { layout = layoutScript(doc); lengths = sceneLengths(doc, layout) } catch { layout = null }

  const styleNames = (r: Run, s: ElementStyle | undefined): string => [
    (r.b || s?.bold) && 'Bold', (r.i || s?.italic) && 'Italic', (r.u || s?.underline) && 'Underline', r.s && 'Strikeout', s?.caps && 'AllCaps',
  ].filter(Boolean).join('+')
  const text = (r: Run, s: ElementStyle | undefined, tag?: number) => `<Text${attrs({
    AdornmentStyle: 0, Background: colorOut(r.highlight, '#FFFFFFFFFFFF'), Color: colorOut(r.color), Font: FONT,
    RevisionID: r.rev ?? 0, Size: 12, Style: styleNames(r, s), TagNumber: tag,
  })}>${xmlText(r.text)}</Text>`
  const note = (n: ScriptNote, length?: number) => `<ScriptNote${attrs({
    Author: n.author, Color: colorOut(n.color, '#FFFFD4D47979'), DateModified: stampOut(n.updatedAt), DateTime: stampOut(n.createdAt), Name: n.title, Type: n.category,
    Length: length, Resolved: n.resolved ? 'Yes' : undefined,
  })}>\n${paras(n.text)}\n</ScriptNote>`

  const customs = doc.customElements.map(c => c.name)
  let position = 0
  const startOf = new Map<string, { pos: number; objects: number[]; inner?: number }>()
  const deleted: string[] = []

  const paragraph = (e: ScriptElement, inside: boolean, paired = false): void => {
    const s = styleOf(doc, e)
    // Text that XML cannot carry is dropped here so offsets match what is written.
    const runs = liveRuns(e).map(r => ({ ...r, text: stripIllegal(r.text) })).filter(r => r.text)
    const plain = joinText(runs)
    const type = e.custom && customs.includes(e.custom) ? e.custom : e.type === 'outline' ? outlineOut(e.outline) : e.type === 'act' && isEndOfAct(plain) ? 'End of Act' : TYPE_OUT[e.type]
    out.push(`<Paragraph${attrs({
      Type: type, Number: e.type === 'scene' && e.scene?.number ? e.scene.number : undefined,
      Alignment: e.align ? cap(e.align) : undefined, StartsNewPage: e.pageBreak ? 'Yes' : undefined, Bookmark: e.bookmark || undefined,
    })}>`)
    const objects: number[] = []
    if (e.type === 'scene') {
      const sc = e.scene ?? {}
      out.push(`<SceneProperties${attrs({ Color: sc.color ? colorOut(sc.color) : undefined, Length: lengths.has(e.id) ? formatEighths(lengths.get(e.id)!) : undefined, Page: layout?.pageOf.get(e.id), Title: sc.title ?? '' })}>`)
      if (sc.summary) out.push(`<Summary>\n${paras(sc.summary)}\n</Summary>`)
      const arcs = Object.entries(sc.arcBeats ?? {})
      out.push('<SceneArcBeats>')
      for (const [name, t] of arcs) out.push(`<CharacterArcBeat${attrs({ Name: name })}>\n${paras(t)}\n</CharacterArcBeat>`)
      for (const name of sc.silent ?? []) if (!sc.arcBeats?.[name]) out.push(`<CharacterArcBeat${attrs({ Name: name })}>\n${paras('')}\n</CharacterArcBeat>`)
      out.push('</SceneArcBeats>', '</SceneProperties>')
    }
    let at = 0
    let lastTags = '', number: number | undefined
    runs.forEach((r, i) => {
      const n = r.note ? noteById.get(r.note) : undefined
      if (n && !n.general && !written.has(n.id) && !inside) {
        written.add(n.id)
        let length = 0
        for (let j = i; j < runs.length && runs[j].note === n.id; j++) length += runs[j].text.length
        out.push(note(n, length))
        objects.push(at)
      }
      const ids = (r.tags ?? []).filter(t => knownTags.has(t))
      const key = ids.join('\u0000')
      if (!key) number = undefined
      else if (key !== lastTags) {
        number = ++tagNumber
        tagRows.push(`<Tag${attrs({ Number: number })}>${ids.map(id => `<DefId>${xmlText(id)}</DefId>`).join('')}</Tag>`)
      }
      lastTags = key
      out.push(text(r, s, number))
      at += r.text.length
    })
    if (!runs.length) out.push(plainText('', styleNames({ text: '' }, s)))
    if (e.scene?.omitted) {
      out.push('<OmittedScene>')
      list(e.scene.omitted, true)
      out.push('</OmittedScene>')
      objects.push(at)
    }
    if (e.alts && e.alts.length > 1) {
      const ids = e.alts.map((a, i) => {
        const id = ++altNumber
        const rs = i === (e.altIndex ?? 0) ? runs : liveRuns({ runs: a })
        altRows.push(`<Alt${attrs({ Id: id })}>\n<Paragraph${attrs({ Alignment: 'Left', ...SPEC })}>${rs.map(r => text({ ...r, tags: undefined }, s)).join('') || plainText('')}</Paragraph>\n</Alt>`)
        return `<AltId>${id}</AltId>`
      })
      out.push(`<Alts${attrs({ Current: e.altIndex ?? 0 })}>${ids.join('')}</Alts>`)
    }
    out.push('</Paragraph>')
    if (inside) return
    startOf.set(e.id, { pos: position, objects })
    if (e.revDeleted) deleted.push(`<DeletedTextLocation${attrs({ Offset: position, RevisionID: e.revDeleted })}/>`)
    if (!paired) position += at + objects.length + 1
  }
  const list = (elements: ScriptElement[], inside: boolean): void => {
    for (const b of blocksOf(elements)) {
      if (b.kind === 'single') { paragraph(b.left[0], inside); continue }
      out.push('<Paragraph>', '<DualDialogue>')
      ;[...b.left, ...b.right].forEach((e, i) => { paragraph(e, inside, true); if (!inside) startOf.get(e.id)!.inner = i })
      out.push('</DualDialogue>', '</Paragraph>')
      if (!inside) position += 1
    }
  }
  out.push('<Content>')
  list(doc.elements, false)
  out.push('</Content>')

  if (doc.watermark.text && doc.watermark.enabled)
    out.push(`<Watermarking${attrs({ Opacity: Math.round(doc.watermark.opacity * 100), Position: 'Diagonal Descending' })}>\n<DynamicContent>\n${paras(doc.watermark.text)}\n</DynamicContent>\n</Watermarking>`)

  out.push(headerAndFooter(doc.header, doc.footer, doc.page.width))
  const p = doc.page
  const leading = [...LEADING].sort((a, b) => Math.abs(a[1] - p.linesPerInch) - Math.abs(b[1] - p.linesPerInch))[0][0]
  const pt = (inches: number) => Math.round(inches * 72 * 100) / 100
  out.push(`<PageLayout${attrs({
    BackgroundColor: '#FFFFFFFFFFFF', BottomMargin: pt(p.bottom), BreakDialogueAndActionAtSentences: yn(p.breakAtSentences), DocumentLeading: leading,
    FooterMargin: pt(p.footer), ForegroundColor: '#000000000000', HeaderMargin: pt(p.header), TopMargin: pt(p.top), UsesSmartQuotes: 'No',
  })}>\n<PageSize${attrs({ Height: p.height.toFixed(2), Width: p.width.toFixed(2) })}/>\n</PageLayout>`)

  const kinds = [...new Set(doc.elements.filter(e => e.type === 'outline').map(e => outlineOut(e.outline)))]
  const settings: [string, ElementType, ElementStyle, string][] = [
    ...PRINTED_TYPES.flatMap((t): [string, ElementType, ElementStyle, string][] => {
      const row = (name: string): [string, ElementType, ElementStyle, string] => [name, t, doc.styles[t], t === 'lyrics' ? 'Dialogue' : t === 'act' ? 'General' : name]
      return t === 'act' ? [row('New Act'), row('End of Act')] : [row(TYPE_OUT[t])]
    }),
    ...doc.customElements.map((c): [string, ElementType, ElementStyle, string] => [c.name, c.type, c.style, TYPE_OUT[c.type]]),
    ...kinds.map((k): [string, ElementType, ElementStyle, string] => [k, 'outline', doc.styles.outline, 'General']),
  ]
  settings.forEach(([name, , s, as], i) => {
    out.push(`<ElementSettings${attrs({ Type: name })}>`,
      `<FontSpec${attrs({ AdornmentStyle: 0, Background: '#FFFFFFFFFFFF', Color: '#000000000000', Font: FONT, RevisionID: 0, Size: 12, Style: styleNames({ text: '' }, s) })}/>`,
      `<ParagraphSpec${attrs({
        Alignment: cap(s.align), FirstIndent: '0.00', Leading: 'Regular', LeftIndent: s.left.toFixed(2), RightIndent: s.right.toFixed(2),
        SpaceBefore: Math.round(s.spaceBefore * 12 * 100) / 100, Spacing: s.lineSpacing ?? 1, StartsNewPage: yn(s.startsPage),
      })}/>`,
      `<Behavior${attrs({ PaginateAs: as, ReturnKey: TYPE_OUT[s.next], Shortcut: i < 10 ? i : '' })}/>`,
      '</ElementSettings>')
  })

  const title = titleToLines(doc.titlePage)
  if (title.length) {
    out.push('<TitlePage>', '<Content>')
    for (const l of title) out.push(`<Paragraph${attrs({ Alignment: cap(l.align), FirstIndent: '0.00', Leading: 'Regular', LeftIndent: '1.00', RightIndent: '7.50', SpaceBefore: 0, Spacing: 1, StartsNewPage: 'No', Field: l.field })}>${plainText(l.text)}</Paragraph>`)
    out.push('</Content>', '</TitlePage>')
  }

  const loose = doc.notes.filter(n => !written.has(n.id))
  if (loose.length) out.push('<UnanchoredScriptNotes>', ...loose.map(n => note(n)), '</UnanchoredScriptNotes>')

  const group = (tag: string, item: string, rows: string[], a: Attrs = {}) =>
    out.push(`<${tag}${attrs(a)}>`, ...rows.map(r => `<${item}>${xmlText(r)}</${item}>`), `</${tag}>`)
  out.push('<SmartType>')
  group('Characters', 'Character', doc.smart.characters)
  group('Extensions', 'Extension', doc.smart.extensions)
  group('SceneIntros', 'SceneIntro', doc.smart.intros, { Separator: ' ' })
  group('Locations', 'Location', doc.smart.locations)
  group('TimesOfDay', 'TimeOfDay', doc.smart.times, { Separator: ' - ' })
  group('Transitions', 'Transition', doc.smart.transitions)
  out.push('</SmartType>')

  const m = doc.mores
  out.push('<MoresAndContinueds>',
    `<DialogueBreaks${attrs({ AutomaticCharacterContinueds: yn(m.autoCharacterContd), BottomOfPage: yn(m.dialogueMore), DialogueBottom: m.moreText, DialogueTop: m.contdText, TopOfNext: yn(m.dialogueContd) })}/>`,
    `<SceneBreaks${attrs({ ContinuedNumber: 'No', SceneBottom: m.sceneBottomText, SceneBottomOfPage: yn(m.sceneContinued), SceneTop: m.sceneTopText, SceneTopOfNext: yn(m.sceneContinued) })}/>`,
    '</MoresAndContinueds>')

  const paired = new Set(doc.elements.filter(e => e.dual).map(e => e.id))
  out.push('<LockedPages>')
  doc.lockedPages.forEach((l, i) => {
    const s = startOf.get(l.elementId)
    if (s) out.push(`<LockedPage${attrs({ Deleted: 0, LevelIndex: i, LockLevel: 0, PageNumber: l.label, Position: s.pos + (paired.has(l.elementId) ? 0 : l.offset) + (l.offset && !paired.has(l.elementId) ? s.objects.filter(o => o < l.offset).length : 0),
      Inner: s.inner || (paired.has(l.elementId) && l.offset) ? `${s.inner ?? 0},${l.offset}` : undefined })}/>`)
  })
  out.push('</LockedPages>')

  const r = doc.revisions
  out.push(`<Revisions${attrs({ ActiveSet: r.active, Location: '7.75', RevisionMode: yn(r.mode), RevisionsShown: r.showMarks ? 'Active' : 'None', ShowAllMarks: 'No', ShowAllSets: 'No', ShowPageColor: yn(r.showPageColor) })}>`)
  for (const s of r.sets) out.push(`<Revision${attrs({ Color: colorOut(s.color), FullRevision: 'No', ID: s.id, Mark: s.mark, Name: s.name, PageColor: colorOut(s.page, '#FFFFFFFFFFFF'), Style: '', Date: s.date || undefined })}/>`)
  out.push('</Revisions>')
  if (deleted.length) out.push('<DeletedText>', ...deleted, '</DeletedText>')

  if (doc.macros.length) {
    out.push('<Macros>')
    for (const x of doc.macros) out.push(`<Macro${attrs({ Element: x.element ? TYPE_OUT[x.element] : 'None', Name: x.trigger, Shortcut: '', Text: x.text, Transition: 'None' })}>`,
      `<Alias${attrs({ Confirm: 'No', MatchCase: 'No', SmartReplace: 'Yes', Text: x.trigger, WordOnly: 'No' })}/>`, '</Macro>')
    out.push('</Macros>')
  }

  const n = doc.numbering
  out.push(`<SceneNumberOptions${attrs({ LeftLocation: '0.75', NumberScheme: '1A', RightLocation: '7.38', ShowNumbersOnLeft: yn(n.enabled && n.left), ShowNumbersOnRight: yn(n.enabled && n.right), Locked: yn(n.locked), StartingNumber: n.start })}/>`)

  const lit = doc.characters.filter(c => c.name && (c.color || c.highlight))
  if (lit.length) out.push('<CharacterHighlighting>', ...lit.map(c => `<Character${attrs({ Color: colorOut(c.color, '#FFFFFFFFFFFF'), Name: c.name, Visible: yn(c.highlight) })}/>`), '</CharacterHighlighting>')
  if (altRows.length) out.push('<AltCollection>', ...altRows, '</AltCollection>')
  out.push(`<TargetScriptLength>${doc.goals.targetPages}</TargetScriptLength>`)

  // Cards on the board, then outline blocks that are not simply a card seen on the timeline.
  const item = (id: string, type: string, t: string, color: string, body: string, page?: number) => out.push(
    `<ListItem${attrs({ Color: colorOut(color, '#FFFFFFFFFFFF'), Id: id, Title: t, Type: type })}>`, `<Content>\n${paras(body)}\n</Content>`,
    ...(page !== undefined ? [`<SubordinateTo${attrs({ Number: page.toFixed(3), Order: 0, Type: 'PageGoal' })}/>`] : []), '</ListItem>')
  const beatIds = new Map(doc.beats.map(b => [b.id, b]))
  if (doc.beats.length || doc.outline.length) {
    const onMap: string[] = []
    out.push('<ListItems>')
    for (const b of doc.beats) item(b.id, 'Beat', b.title, b.color, b.text, b.page)
    for (const o of doc.outline) {
      const b = o.beatId ? beatIds.get(o.beatId) : undefined
      const shared = b && b.title === o.title && b.text === o.text && b.color === o.color && !onMap.some(x => x.includes(` Id="${xmlAttr(b.id)}"`))
      const id = shared ? b.id : 'outline-' + o.id
      if (!shared) item(id, o.laneId === 'acts' ? 'Structure' : 'Beat', o.title, o.color, o.text, o.start)
      const lane = doc.lanes.find(l => l.id === o.laneId)
      onMap.push(`<Item${attrs({ Id: id, Lane: o.laneId, LaneName: lane?.name, LaneColor: lane ? colorOut(lane.color) : undefined, Start: o.start, End: o.end, BeatId: b ? b.id : undefined })}/>`)
    }
    out.push('</ListItems>', '<DisplayBoards>', `<DisplayBoard${attrs({ Height: 10000, ScrollOrigin: '0,0', Type: 'Beat', Width: 24000, ZoomLevel: '100.000' })}>`,
      ...doc.beats.map(b => `<Item${attrs({ Height: b.h, Id: b.id, Left: b.x, Top: b.y, Width: b.w })}/>`), '</DisplayBoard>')
    if (onMap.length) out.push(`<DisplayBoard${attrs({ Height: 73, ScrollOrigin: '0,0', Type: 'StoryMap', Width: 2032, ZoomLevel: '100.000' })}>`, ...onMap, '</DisplayBoard>')
    out.push('</DisplayBoards>')
  }

  out.push('<TagData>', '<TagCategories>',
    ...doc.tagCategories.map((c, i) => `<TagCategory${attrs({ Color: colorOut(c.color), Id: c.id, Name: c.name, Number: i + 1, Style: '' })}/>`), '</TagCategories>',
    '<TagDefinitions>', ...doc.tags.map((t, i) => `<TagDefinition${attrs({ CatId: t.categoryId, Id: t.id, Label: t.label, Number: i + 1, Notes: t.notes || undefined })}/>`), '</TagDefinitions>',
    '<Tags>', ...tagRows, '</Tags>', '</TagData>', '</FinalDraft>', '')
  return out.join('\n')
}

function headerAndFooter(h: HeaderFooter, f: HeaderFooter, width: number): string {
  const label = { AdornmentStyle: 0, Background: '#FFFFFFFFFFFF', Color: '#000000000000', Font: FONT, RevisionID: 0, Size: 12, Style: '' }
  const row = (x: HeaderFooter) => {
    const s = [x.left, x.center, x.right].join('\t')
    const parts = s.split(/(\{(?:page|title|revision|date|scene|draft)\})/)
    return `<Paragraph${attrs({ Alignment: 'Left', FirstIndent: '0.00', Leading: 'Regular', LeftIndent: '1.25', RightIndent: '-1.00', SpaceBefore: 0, Spacing: 1, StartsNewPage: 'No' })}>` +
      parts.filter(Boolean).map(p => /^\{\w+\}$/.test(p) && LABEL_OUT[p.slice(1, -1)] ? `<DynamicLabel${attrs({ ...label, Type: LABEL_OUT[p.slice(1, -1)] })}/>` : plainText(p)).join('') +
      `<Tabstops><Tabstop${attrs({ Position: (width / 2).toFixed(2), Type: 'Center' })}/><Tabstop${attrs({ Position: (width - 1.25).toFixed(2), Type: 'Right' })}/></Tabstops></Paragraph>`
  }
  return [`<HeaderAndFooter${attrs({ FooterFirstPage: yn(f.onFirstPage), FooterVisible: yn(f.visible), HeaderFirstPage: yn(h.onFirstPage), HeaderVisible: yn(h.visible), StartingPage: 1 })}>`,
    `<Header>\n${row(h)}\n</Header>`, `<Footer>\n${row(f)}\n</Footer>`, '</HeaderAndFooter>'].join('\n')
}
