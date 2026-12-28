/** Production revisions: coloured sets, stamping changed text, and what to print. */
import { REVISION_PRESETS, mergeRuns, type RevisionSet, type Run, type ScriptDocument, type ScriptElement } from './model'
import type { LaidPage, Layout } from './layout'

/** The writer's own calendar date, YYYY-MM-DD. */
export const today = (d = new Date()): string => {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * Begin (or return to) a revision set and turn revision mode on.
 * Pass a preset index (0 = Blue), a custom set, or nothing for the next colour in order.
 */
export function startRevision(doc: ScriptDocument, set?: number | (Partial<Omit<RevisionSet, 'id'>> & { name: string }), date = today()): ScriptDocument {
  const { sets } = doc.revisions
  const top = sets.reduce((n, s) => Math.max(n, s.id), 0)
  let next: RevisionSet
  if (set === undefined || typeof set === 'number') {
    const index = set ?? top
    const p = REVISION_PRESETS[index] ?? { ...REVISION_PRESETS[index % REVISION_PRESETS.length], id: index + 1,
      name: `Revision ${index + 1}` }
    next = sets.find(s => s.id === p.id) ?? { ...p, date }
  } else {
    // Ids grow with time: the highest set on a page decides its colour.
    const base = REVISION_PRESETS[top % REVISION_PRESETS.length]
    next = { ...base, date, ...set, id: top + 1 }
  }
  const all = sets.some(s => s.id === next.id) ? sets : [...sets, next].sort((a, b) => a.id - b.id)
  return { ...doc, revisions: { ...doc.revisions, sets: all, active: next.id, mode: true } }
}

/** Mark characters [from, to) of a run list as changed in a revision set. */
export function applyRevision(runs: Run[], from: number, to: number, rev: number): Run[] {
  const out: Run[] = []
  let at = 0
  for (const r of runs) {
    const a = Math.max(0, Math.min(r.text.length, from - at)), b = Math.max(a, Math.min(r.text.length, to - at))
    if (a) out.push({ ...r, text: r.text.slice(0, a) })
    if (b > a) out.push({ ...r, text: r.text.slice(a, b), rev })
    if (b < r.text.length) out.push({ ...r, text: r.text.slice(b) })
    at += r.text.length
  }
  return mergeRuns(out)
}
export const reviseElement = (e: ScriptElement, rev: number): ScriptElement =>
  ({ ...e, runs: applyRevision(e.runs, 0, Infinity, rev) })

/** Remove a paragraph and leave a margin mark on the one that follows it. */
export function deleteRevised(elements: ScriptElement[], index: number, rev: number): ScriptElement[] {
  const out = elements.filter((_, i) => i !== index)
  const at = Math.min(index, out.length - 1)
  if (at >= 0) out[at] = { ...out[at], revDeleted: Math.max(rev, out[at].revDeleted ?? 0) }
  return out
}

/** Forget revision marks, for every set or only those up to and including `upToSet`. */
export function clearRevisions(doc: ScriptDocument, upToSet = Infinity): ScriptDocument {
  const old = (n?: number) => !!n && n <= upToSet
  const runs = (list: Run[]) => list.some(r => old(r.rev)) ? mergeRuns(list.map(r => {
    if (!old(r.rev)) return r
    const { rev: _gone, ...rest } = r
    return rest
  })) : list
  const clean = (e: ScriptElement): ScriptElement => {
    const next = { ...e, runs: runs(e.runs) }
    if (e.alts) next.alts = e.alts.map(runs)
    if (old(e.revDeleted)) delete next.revDeleted
    if (e.scene?.omitted) next.scene = { ...e.scene, omitted: e.scene.omitted.map(clean) }
    const same = next.runs === e.runs && next.revDeleted === e.revDeleted && !e.scene?.omitted &&
      (!e.alts || e.alts.every((a, i) => a === next.alts![i]))
    return same ? e : next
  }
  const sets = doc.revisions.sets.filter(s => s.id > upToSet)
  const alive = sets.some(s => s.id === doc.revisions.active)
  return { ...doc, elements: doc.elements.map(clean),
    revisions: { ...doc.revisions, sets, mode: doc.revisions.mode && alive, active: alive ? doc.revisions.active : sets[sets.length - 1]?.id ?? 1 } }
}

/** Pages carrying any change, or only those one set touched, including new pages its changes pushed text onto. */
export const revisedPages = (layout: Layout, set?: number): LaidPage[] =>
  layout.pages.filter(p => set === undefined ? p.rev > 0 : p.lines.some(l => l.rev === set) || !!p.pushedBy?.includes(set))

/** "2026-12-05" prints as 12/5/26; anything else is printed as typed. */
export function shortDate(date: string): string {
  const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(date)
  return m ? `${+m[2]}/${+m[3]}/${m[1].slice(2)}` : date
}
/** The {revision} header token: "Blue Rev. 12/5/26". Empty for an unrevised page. */
export function revisionLabel(doc: ScriptDocument, rev: number): string {
  const set = doc.revisions.sets.find(s => s.id === rev) ?? REVISION_PRESETS.find(s => s.id === rev)
  if (!set) return ''
  const date = 'date' in set ? shortDate((set as RevisionSet).date) : ''
  return `${set.name} Rev.${date ? ' ' + date : ''}`
}
