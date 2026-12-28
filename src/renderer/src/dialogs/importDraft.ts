/** Bringing another draft into a script already in production, and marking what dialogs rewrite. */
import { compareScripts, diffWords, mergeAsRevision } from '@core/compare'
import { liveTextOf, mergeRuns, type Run, type SceneProps, type ScriptDocument, type ScriptElement } from '@core/model'
import { renumberScenes } from '@core/numbering'
import { startRevision } from '@core/revisions'

/** For every character of `next`, the character of `old` it came from, or -1. */
function origins(old: string, next: string): Int32Array {
  const out = new Int32Array(next.length).fill(-1)
  if (old === next) return out.map((_, i) => i)
  let a = 0, b = 0
  for (const w of diffWords(old, next)) {
    if (w.kind === 'same') for (let k = 0; k < w.text.length; k++) out[b + k] = a + k
    if (w.kind !== 'added') a += w.text.length
    if (w.kind !== 'removed') b += w.text.length
  }
  return out
}
/** `next` with the formatting, marks, notes and tags the same words carry in `old`. */
function carryRuns(old: Run[], next: Run[], from: Int32Array): Run[] {
  const source: Run[] = []
  for (const r of old) if (r.change?.kind !== 'del') for (let k = 0; k < r.text.length; k++) source.push(r)
  const out: Run[] = []
  let at = 0
  for (const r of next) {
    if (r.change?.kind === 'del') { out.push(r); continue }
    for (let k = 0; k < r.text.length;) {
      const was = source[from[at + k]]
      let n = 1
      while (k + n < r.text.length && source[from[at + k + n]] === was) n++
      const tags = [...new Set([...(was?.tags ?? []), ...(r.tags ?? [])])]
      out.push({ ...was, ...r, ...(tags.length ? { tags } : {}), text: r.text.slice(k, k + n) })
      k += n
    }
    at += r.text.length
  }
  return mergeRuns(out)
}
const filled = <T extends object>(o: T | undefined): Partial<T> =>
  Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== undefined && v !== '')) as Partial<T>
const union = <T,>(mine: T[], theirs: T[], key: (x: T) => string): T[] => {
  const have = new Set(mine.map(key))
  return [...mine, ...theirs.filter(x => !have.has(key(x)))]
}

/**
 * This script with the text of `draft`, every difference marked in a new revision set.
 * Everything else stays: identity, locked pages, scene numbers, earlier sets, snapshots, planning and settings.
 */
export function importAsRevision(doc: ScriptDocument, draft: ScriptDocument): ScriptDocument {
  const base = startRevision(doc), set = base.revisions.active
  const { entries } = compareScripts(base, draft)
  const mates = new Map(entries.flatMap(e => (e.a && e.b ? [[e.b.id, e.a] as const] : [])))
  const maps = new Map<string, Int32Array>()
  const numbers = new Set(doc.elements.map(e => e.scene?.number).filter(Boolean))
  const taken = new Set(doc.elements.map(e => e.id))
  const elements = mergeAsRevision(base, draft, set).elements.map((e): ScriptElement => {
    const a = mates.get(e.id)
    if (!a) {
      const { number, ...scene } = e.scene ?? {}
      return { ...e, id: taken.has(e.id) ? `${e.id}-${set}` : e.id, ...(e.scene ? { scene: number && !numbers.has(number) ? { ...scene, number } : scene } : {}) }
    }
    const text = liveTextOf(e), from = origins(liveTextOf(a), text)
    maps.set(a.id, from)
    const runs = carryRuns(a.runs, e.runs, from)
    const { alts: _alts, altIndex: _index, dual: _dual, scene: was, ...kept } = a
    const alts = e.alts ?? a.alts, altIndex = e.alts ? e.altIndex : a.altIndex
    let scene: SceneProps | undefined
    if (e.type === 'scene') {
      const { omitted, ...own } = was ?? {}
      const hidden = e.scene?.omitted ?? (text === liveTextOf(a) ? omitted : undefined)
      scene = { ...own, ...filled(e.scene), ...(own.number ? { number: own.number } : {}), ...(hidden ? { omitted: hidden } : {}) }
    }
    const revDeleted = Math.max(a.revDeleted ?? 0, e.revDeleted ?? 0)
    return { ...kept, ...filled(e), id: a.id, runs, ...(scene ? { scene } : {}), ...(revDeleted ? { revDeleted } : {}),
      ...(alts && altIndex !== undefined ? { alts: alts.map((x, i) => (i === altIndex ? runs : x)), altIndex } : {}) }
  })

  // A locked page that opened on a line the draft cut now opens on the next line that is still there.
  const alive = new Set(elements.map(e => e.id)), order = new Map(doc.elements.map((e, i) => [e.id, i]))
  const lockedPages = doc.lockedPages.map(p => {
    if (!alive.has(p.elementId)) {
      const next = doc.elements.slice((order.get(p.elementId) ?? doc.elements.length) + 1).find(e => alive.has(e.id))
      return next ? { ...p, elementId: next.id, offset: 0 } : p
    }
    const at = p.offset ? maps.get(p.elementId)!.findIndex(x => x >= p.offset) : 0
    return at === p.offset ? p : { ...p, offset: at < 0 ? maps.get(p.elementId)!.length : at }
  })
  const out: ScriptDocument = { ...base, elements, lockedPages,
    revisions: { ...base.revisions, sets: union(base.revisions.sets, draft.revisions.sets, s => String(s.id)).sort((x, y) => x.id - y.id) },
    notes: union(doc.notes, draft.notes, n => n.id), tags: union(doc.tags, draft.tags, t => t.id), tagCategories: union(doc.tagCategories, draft.tagCategories, c => c.id),
    characters: union(doc.characters, draft.characters, c => c.name) }
  return out.numbering.enabled || out.numbering.locked ? { ...out, elements: renumberScenes(out) } : out
}

/** `next`, with whatever it rewrote in `doc` marked in the current set while revision mode is on. */
export function asRevised(doc: ScriptDocument, next: ScriptDocument): ScriptDocument {
  const { mode, active, sets } = doc.revisions
  if (!mode || next.elements === doc.elements || !sets.some(s => s.id === active)) return next
  return { ...next, elements: mergeAsRevision(doc, next, active).elements }
}
