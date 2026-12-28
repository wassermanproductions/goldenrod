/** Putting the text of one script inside another: fresh ids, shared lists merged, nothing doubled. */
import { el, liveTextOf, printing, uid, type Beat, type ScriptDocument, type ScriptElement, type SmartLists } from './model'
import { layoutScript } from './layout'
import { clearSceneNumbers, renumberScenes, sceneRange } from './numbering'

export interface InsertOptions {
  /** Element the cursor is in: the script goes after its scene. Null for the end. */
  after: string | null
  pageBreak: boolean
  /** Section heading written above the inserted text. */
  heading: string
}
export interface Combined {
  doc: ScriptDocument
  /** First inserted element. */
  first: string
  scenes: number
  /** What the other script had that stayed behind, in the writer's words. */
  skipped: string[]
}

/** The nearest scene boundary at or after an element, as an index to insert at. */
export function boundaryAfter(elements: ScriptElement[], id: string | null): number {
  const at = id === null ? -1 : elements.findIndex(e => e.id === id)
  if (at < 0) return elements.length
  for (let i = at; i >= 0 && elements[i].type !== 'act'; i--) if (elements[i].type === 'scene') { const { to } = sceneRange(elements, elements[i].id)!; if (to > at) return to; break }
  const next = elements.findIndex((e, i) => i > at && (e.type === 'scene' || e.type === 'act'))
  return next < 0 ? elements.length : next
}

const low = (s: string) => s.trim().toLowerCase()
const every = (elements: ScriptElement[]): ScriptElement[] => elements.flatMap(e => [e, ...(e.scene?.omitted ? every(e.scene.omitted) : [])])
/** Match each of `theirs` to one of `mine`, or add it under a new id. Returns the joined list and old id to new id. */
function join<T extends { id: string }>(mine: T[], theirs: T[], key: (x: T) => string, make: (x: T) => T = x => x): [T[], Map<string, string>] {
  const have = new Map(mine.map(x => [key(x), x.id])), ids = new Map<string, string>(), out = [...mine]
  for (const x of theirs) {
    const k = key(x)
    let id = have.get(k)
    if (!id) { id = uid('i'); have.set(k, id); out.push({ ...make(x), id }) }
    ids.set(x.id, id)
  }
  return [out, ids]
}

export function insertScript(doc: ScriptDocument, other: ScriptDocument, opts: InsertOptions): Combined {
  const skipped: string[] = []
  const all = every(other.elements)
  const ids = new Map(all.map(e => [e.id, uid('e')]))

  const [tagCategories, categories] = join(doc.tagCategories, other.tagCategories, c => low(c.name))
  const [tags, tagIds] = join(doc.tags, other.tags.map(t => ({ ...t, categoryId: categories.get(t.categoryId) ?? t.categoryId })), t => `${t.categoryId}|${low(t.label)}`)
  // A note on the script as a whole may already be here. One on particular words is a new note on new words.
  const [notes, noteIds] = join(doc.notes, other.notes, n => (n.general ? `${n.title}|${n.text}` : n.id))
  const noteKeys = new Set(doc.notes.map(n => n.id))
  for (const n of other.notes) if (!n.general && noteKeys.has(n.id)) { const id = uid('i'); notes.push({ ...n, id }); noteIds.set(n.id, id) }

  // An element of the same name but another look keeps its own look under a name of its own.
  const customElements = [...doc.customElements], customs = new Map<string, string>()
  for (const c of other.customElements) {
    const same = (x: typeof c) => x.type === c.type && JSON.stringify(x.style) === JSON.stringify(c.style)
    let name = c.name
    for (let n = 2; customElements.some(x => x.name === name && !same(x)); n++) name = `${c.name} ${n}`
    if (!customElements.some(x => x.name === name)) customElements.push({ ...c, name })
    customs.set(c.name, name)
  }

  const runs = (list: ScriptElement['runs']) => list.map(({ rev: _rev, ...r }) => {
    const note = r.note && noteIds.get(r.note), t = r.tags?.map(id => tagIds.get(id)).filter(id => id !== undefined)
    const { note: _n, tags: _t, ...rest } = r
    return { ...rest, ...(note ? { note } : {}), ...(t?.length ? { tags: [...new Set(t)] } : {}) }
  })
  const copy = ({ revDeleted: _gone, ...e }: ScriptElement): ScriptElement => ({
    ...e, id: ids.get(e.id)!, runs: runs(e.runs), ...(e.alts ? { alts: e.alts.map(runs) } : {}), ...(e.custom ? { custom: customs.get(e.custom) ?? e.custom } : {}),
    ...(e.scene?.omitted ? { scene: { ...e.scene, omitted: e.scene.omitted.map(copy) } } : {}),
  })
  let fresh = clearSceneNumbers(other.elements.map(copy))
  if (opts.heading.trim()) fresh = [el('act', opts.heading.trim()), ...fresh]
  if (opts.pageBreak) { const top = printing(fresh)[0]; fresh = fresh.map(e => (e === top ? { ...e, pageBreak: true } : e)) }

  // A script nobody has written in yet is filled rather than added to.
  const empty = !doc.lockedPages.length && doc.elements.every(e => !liveTextOf(e).trim() && !e.scene?.omitted)
  const at = empty ? 0 : boundaryAfter(doc.elements, opts.after)
  const elements = empty ? fresh : [...doc.elements.slice(0, at), ...fresh, ...doc.elements.slice(at)]
  const here = { ...doc, elements, customElements }

  // Plans are laid out by page, so they move along with the pages they belong to.
  const layout = other.outline.length || other.beats.some(b => b.page) ? layoutScript(here) : null
  const shift = layout?.pageIndexOf.get(fresh[0]?.id) ?? 0
  const floor = doc.beats.length && other.beats.length ? Math.max(...doc.beats.map(b => b.y + b.h)) + 60 - Math.min(...other.beats.map(b => b.y)) : 0
  const [beats, beatIds] = join(doc.beats, other.beats, b => (b.title || b.text || b.image ? `${b.title}|${b.text}|${b.image ?? ''}` : b.id), (b): Beat => {
    const { sceneId, page, ...rest } = b, scene = sceneId && ids.get(sceneId)
    return { ...rest, y: b.y + floor, ...(page ? { page: page + shift } : {}), ...(scene ? { sceneId: scene } : {}) }
  })
  const [flowLines] = join(doc.flowLines, other.flowLines.flatMap(f => { const from = beatIds.get(f.from), to = beatIds.get(f.to); return from && to ? [{ ...f, from, to }] : [] }), f => `${f.from}|${f.to}`)
  const [lanes, laneIds] = join(doc.lanes, other.lanes, l => low(l.name))
  const [outline] = join(doc.outline, other.outline.map(({ beatId, ...o }) => { const beat = beatId && beatIds.get(beatId); return { ...o, laneId: laneIds.get(o.laneId) ?? o.laneId, start: o.start + shift, end: o.end + shift, ...(beat ? { beatId: beat } : {}) } }),
    o => `${o.laneId}|${o.title}|${o.text}|${o.start}|${o.end}`)

  const characters = [...doc.characters]
  for (const c of other.characters) {
    const i = characters.findIndex(x => low(x.name) === low(c.name))
    if (i < 0) characters.push(c)
    else characters[i] = { ...c, ...Object.fromEntries(Object.entries(characters[i]).filter(([, v]) => v !== undefined && v !== '')), name: characters[i].name }
  }
  const smart = Object.fromEntries((Object.keys(doc.smart) as (keyof SmartLists)[]).map(k => {
    const have = new Set(doc.smart[k].map(low)), extra = (other.smart[k] ?? []).filter(x => !have.has(low(x)) && have.add(low(x)))
    return [k, extra.length ? [...doc.smart[k], ...extra] : doc.smart[k]]
  })) as unknown as SmartLists
  const triggers = new Set(doc.macros.map(m => low(m.trigger)))
  const macros = [...doc.macros, ...other.macros.filter(m => !triggers.has(low(m.trigger))).map(m => ({ ...m, id: uid('m') }))]

  const numbered = doc.numbering.enabled || doc.numbering.locked
  const joined: ScriptDocument = { ...here, tagCategories, tags, notes, beats, flowLines, lanes, outline, characters, smart, macros }
  if (numbered) joined.elements = renumberScenes(joined)

  if (other.titlePage.visible) skipped.push('title page')
  if (JSON.stringify([other.styles, other.page, other.mores]) !== JSON.stringify([doc.styles, doc.page, doc.mores])) skipped.push('element styles and page layout')
  if ([other.header, other.footer].some((b, i) => b.visible && JSON.stringify(b) !== JSON.stringify([doc.header, doc.footer][i]))) skipped.push('header and footer')
  if (all.some(e => e.scene?.number)) skipped.push('scene numbers')
  if (other.revisions.sets.length || all.some(e => e.revDeleted || e.runs.some(r => r.rev))) skipped.push('revision marks')
  if (other.lockedPages.length) skipped.push('locked pages')
  if (other.snapshots.length) skipped.push('snapshots')
  return { doc: joined, first: fresh[0]?.id ?? '', scenes: fresh.filter(e => e.type === 'scene').length, skipped }
}
