/** Paragraph-aligned script comparison, with word-level changes and moved-scene detection. */
import { REVISION_PRESETS, liveTextOf, mergeRuns, type Run, type ScriptDocument, type ScriptElement } from './model'
import { sceneEnd } from './numbering'
import { today } from './revisions'

export interface WordChange { kind: 'same' | 'added' | 'removed'; text: string }
export interface CompareEntry {
  kind: 'same' | 'added' | 'removed' | 'changed' | 'moved'
  a?: ScriptElement
  b?: ScriptElement
  /** Word diff, for `changed`. */
  words?: WordChange[]
}
export interface MovedScene { heading: string; /** Scene positions, counted from 1. */ from: number; to: number; elementId: string }
export interface CompareSummary {
  same: number; added: number; removed: number; changed: number; moved: number
  wordsAdded: number; wordsRemoved: number
  movedScenes: MovedScene[]
  identical: boolean
}
export interface CompareResult { entries: CompareEntry[]; summary: CompareSummary }

const norm = (e: ScriptElement) => liveTextOf(e).replace(/\s+/g, ' ').trim()
const keyOf = (e: ScriptElement) => e.type + '\0' + norm(e)
const wordsIn = (s: string) => s.match(/[\p{L}\p{N}'\u2019]+/gu) ?? []

/** Indices of a longest increasing subsequence. */
function increasing(v: number[]): number[] {
  const tails: number[] = []
  const prev = new Array<number>(v.length)
  v.forEach((x, i) => {
    let lo = 0, hi = tails.length
    while (lo < hi) { const m = (lo + hi) >> 1; if (v[tails[m]] < x) lo = m + 1; else hi = m }
    prev[i] = lo ? tails[lo - 1] : -1
    tails[lo] = i
  })
  const out: number[] = []
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) out.push(i)
  return out.reverse()
}

const MAX_CELLS = 16_000_000
/** Matching index pairs between two key lists: shared ends, then unique anchors, then exact LCS in the gaps. */
function matchKeys(a: string[], b: string[], a0 = 0, a1 = a.length, b0 = 0, b1 = b.length, out: [number, number][] = [], anchored = false): [number, number][] {
  while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) out.push([a0++, b0++])
  const tail: [number, number][] = []
  while (a0 < a1 && b0 < b1 && a[a1 - 1] === b[b1 - 1]) tail.push([--a1, --b1])
  const n = a1 - a0, m = b1 - b0
  if (n && m) {
    let anchors: [number, number][] = []
    if (!anchored) {
      const seen = new Map<string, { a: number; b: number; na: number; nb: number }>()
      for (let i = a0; i < a1; i++) { const s = seen.get(a[i]); if (s) s.na++; else seen.set(a[i], { a: i, b: -1, na: 1, nb: 0 }) }
      for (let j = b0; j < b1; j++) { const s = seen.get(b[j]); if (s) { s.nb++; s.b = j } }
      const uniq = [...seen.values()].filter(s => s.na === 1 && s.nb === 1)
      anchors = increasing(uniq.map(s => s.b)).map(i => [uniq[i].a, uniq[i].b])
    }
    if (anchors.length) {
      let i = a0, j = b0
      for (const [x, y] of anchors) { matchKeys(a, b, i, x, j, y, out); out.push([x, y]); i = x + 1; j = y + 1 }
      matchKeys(a, b, i, a1, j, b1, out)
    } else if (n * m <= MAX_CELLS) {
      const w = m + 1
      const t = n < 65535 && m < 65535 ? new Uint16Array((n + 1) * w) : new Uint32Array((n + 1) * w)
      for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
        t[i * w + j] = a[a0 + i] === b[b0 + j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1])
      for (let i = 0, j = 0; i < n && j < m;) {
        if (a[a0 + i] === b[b0 + j]) out.push([a0 + i++, b0 + j++])
        else if (t[(i + 1) * w + j] >= t[i * w + j + 1]) i++
        else j++
      }
    }
  }
  out.push(...tail.reverse())
  return out
}

const tokens = (s: string) => s.match(/\s+|[\p{L}\p{N}]+(?:['\u2019][\p{L}\p{N}]+)*|[^\s\p{L}\p{N}]/gu) ?? []

export function diffWords(a: string, b: string): WordChange[] {
  const ta = tokens(a), tb = tokens(b)
  const out: WordChange[] = []
  const push = (kind: WordChange['kind'], text: string) => {
    if (!text) return
    const last = out[out.length - 1]
    if (last?.kind === kind) last.text += text
    else out.push({ kind, text })
  }
  let i = 0, j = 0
  const flush = (x: number, y: number) => { push('removed', ta.slice(i, x).join('')); push('added', tb.slice(j, y).join('')); i = x; j = y }
  for (const [x, y] of matchKeys(ta, tb)) { flush(x, y); push('same', ta[x]); i = x + 1; j = y + 1 }
  flush(ta.length, tb.length)
  // A lone space between two edits reads as noise: fold it into both sides.
  const folded: WordChange[] = []
  for (let k = 0; k < out.length; k++) {
    const c = out[k]
    if (c.kind === 'same' && !c.text.trim() && k > 0 && k < out.length - 1) folded.push({ kind: 'removed', text: c.text }, { kind: 'added', text: c.text })
    else folded.push(c)
  }
  const result: WordChange[] = []
  let del = '', add = ''
  const settle = () => { if (del) result.push({ kind: 'removed', text: del }); if (add) result.push({ kind: 'added', text: add }); del = add = '' }
  for (const c of folded) {
    if (c.kind === 'removed') del += c.text
    else if (c.kind === 'added') add += c.text
    else { settle(); result.push(c) }
  }
  settle()
  return result
}

interface Side { bag: Map<string, number>; size: number }
const bagOf = (e: ScriptElement): Side => {
  const bag = new Map<string, number>()
  const w = wordsIn(liveTextOf(e).toLowerCase())
  for (const x of w) bag.set(x, (bag.get(x) ?? 0) + 1)
  return { bag, size: w.length }
}
function overlap(a: Side, b: Side): number {
  if (!a.size || !b.size) return a.size === b.size ? 1 : 0
  let hit = 0
  for (const [w, n] of a.bag) hit += Math.min(n, b.bag.get(w) ?? 0)
  return 2 * hit / (a.size + b.size)
}

/** Pair rewritten paragraphs inside a gap, keeping order. */
function pairGap(a: ScriptElement[], b: ScriptElement[]): [number, number][] {
  const sa = a.map(bagOf), sb = b.map(bagOf)
  const score = (i: number, j: number) => {
    const o = overlap(sa[i], sb[j])
    const s = o + (a[i].id === b[j].id ? 0.35 : 0) - (a[i].type === b[j].type ? 0 : 0.25)
    return s >= 0.45 ? s : 0
  }
  const n = a.length, m = b.length
  const pairs: [number, number][] = []
  if (n * m <= 40_000) {
    const w = m + 1
    const s = new Float32Array(n * m)
    const t = new Float32Array((n + 1) * w)
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
      const v = s[i * m + j] = score(i, j)
      t[i * w + j] = Math.max(t[(i + 1) * w + j], t[i * w + j + 1], v ? v + t[(i + 1) * w + j + 1] : 0)
    }
    for (let i = 0, j = 0; i < n && j < m;) {
      const v = s[i * m + j], here = t[i * w + j]
      if (v && Math.abs(here - (v + t[(i + 1) * w + j + 1])) < 1e-4) pairs.push([i++, j++])
      else if (here === t[(i + 1) * w + j]) i++
      else j++
    }
    return pairs
  }
  // Very large gap: look only a short way ahead.
  for (let i = 0, j = 0; i < n && j < m; i++) {
    let best = -1, top = 0
    for (let k = j; k < Math.min(m, j + 24); k++) { const v = score(i, k); if (v > top) { top = v; best = k } }
    if (best >= 0) { pairs.push([i, best]); j = best + 1 }
  }
  return pairs
}

const scenesOf = (els: ScriptElement[]): { start: number; end: number }[] =>
  els.flatMap((e, i) => e.type === 'scene' ? [{ start: i, end: sceneEnd(els, i) }] : [])

export function compareScripts(a: Pick<ScriptDocument, 'elements'>, b: Pick<ScriptDocument, 'elements'>): CompareResult {
  const A = a.elements, B = b.elements
  const ka = A.map(keyOf), kb = B.map(keyOf)
  const same = matchKeys(ka, kb)
  const mateA = new Int32Array(A.length).fill(-1), mateB = new Int32Array(B.length).fill(-1)
  for (const [i, j] of same) { mateA[i] = j; mateB[j] = i }

  // Moved scenes: mostly unmatched in both scripts, and mostly the same text.
  const movedA = new Uint8Array(A.length), movedB = new Uint8Array(B.length)
  const movedScenes: MovedScene[] = []
  const sa = scenesOf(A), sb = scenesOf(B)
  const loose = (s: { start: number; end: number }, mate: Int32Array) => {
    let n = 0
    for (let i = s.start; i < s.end; i++) if (mate[i] < 0) n++
    return n / (s.end - s.start) >= 0.6
  }
  const looseB = sb.map((s, i) => ({ s, i })).filter(({ s }) => loose(s, mateB))
  const byKey = new Map<string, number[]>()
  looseB.forEach(({ s }, n) => { for (const k of new Set(kb.slice(s.start, s.end))) byKey.set(k, [...byKey.get(k) ?? [], n]) })
  const taken = new Set<number>()
  sa.forEach((s, from) => {
    if (!loose(s, mateA)) return
    const votes = new Map<number, number>()
    for (const k of new Set(ka.slice(s.start, s.end))) for (const n of byKey.get(k) ?? []) if (!taken.has(n)) votes.set(n, (votes.get(n) ?? 0) + 1)
    const best = [...votes].sort((x, y) => y[1] - x[1])[0]
    if (!best) return
    const t = looseB[best[0]]
    const pairs = matchKeys(ka, kb, s.start, s.end, t.s.start, t.s.end)
    if (2 * pairs.length / (s.end - s.start + t.s.end - t.s.start) < 0.6) return
    const body = pairs.reduce((n, [i]) => n + (A[i].type === 'scene' ? 0 : wordsIn(norm(A[i])).length), 0)
    if (body < 3) return
    taken.add(best[0])
    for (let i = s.start; i < s.end; i++) if (mateA[i] >= 0) { mateB[mateA[i]] = -1; mateA[i] = -1 }
    for (let j = t.s.start; j < t.s.end; j++) if (mateB[j] >= 0) { mateA[mateB[j]] = -1; mateB[j] = -1 }
    for (const [i, j] of pairs) { movedA[i] = 1; movedB[j] = 1; mateA[i] = j; mateB[j] = i }
    movedScenes.push({ heading: liveTextOf(B[t.s.start]).trim() || liveTextOf(A[s.start]).trim(), from: from + 1, to: t.i + 1, elementId: B[t.s.start].id })
  })

  const entries: CompareEntry[] = []
  const gap = (i0: number, i1: number, j0: number, j1: number) => {
    // Moved paragraphs are reported where they now stand and split the gap around them.
    const as: ScriptElement[] = []
    for (let i = i0; i < i1; i++) if (!movedA[i]) as.push(A[i])
    const bs: number[] = []
    for (let j = j0; j < j1; j++) bs.push(j)
    const free = bs.filter(j => !movedB[j])
    const pairs = as.length && free.length ? pairGap(as, free.map(j => B[j])) : []
    let i = 0
    const mate = new Map(pairs.map(([x, y]) => [free[y], x]))
    for (const j of bs) {
      if (movedB[j]) { entries.push({ kind: 'moved', a: A[mateB[j]], b: B[j] }); continue }
      const x = mate.get(j)
      if (x === undefined) { entries.push({ kind: 'added', b: B[j] }); continue }
      while (i < x) entries.push({ kind: 'removed', a: as[i++] })
      entries.push({ kind: 'changed', a: as[i], b: B[j], words: diffWords(liveTextOf(as[i]), liveTextOf(B[j])) })
      i++
    }
    while (i < as.length) entries.push({ kind: 'removed', a: as[i++] })
  }
  let i = 0, j = 0
  for (let x = 0; x < A.length; x++) {
    if (mateA[x] < 0 || movedA[x]) continue
    gap(i, x, j, mateA[x])
    entries.push({ kind: 'same', a: A[x], b: B[mateA[x]] })
    i = x + 1; j = mateA[x] + 1
  }
  gap(i, A.length, j, B.length)

  const s: CompareSummary = { same: 0, added: 0, removed: 0, changed: 0, moved: 0, wordsAdded: 0, wordsRemoved: 0, movedScenes: movedScenes.sort((x, y) => x.to - y.to), identical: false }
  for (const e of entries) {
    s[e.kind]++
    if ((e.b ?? e.a)!.type === 'outline') continue
    if (e.kind === 'added') s.wordsAdded += wordsIn(liveTextOf(e.b!)).length
    else if (e.kind === 'removed') s.wordsRemoved += wordsIn(liveTextOf(e.a!)).length
    else if (e.kind === 'changed') for (const w of e.words!) {
      if (w.kind === 'added') s.wordsAdded += wordsIn(w.text).length
      if (w.kind === 'removed') s.wordsRemoved += wordsIn(w.text).length
    }
  }
  s.identical = s.same === entries.length
  return { entries, summary: s }
}

/** Stamp live-text ranges of a run list with a revision set. Tracked deletions are left as they are. */
function stamp(runs: Run[], ranges: [number, number][], rev: number): Run[] {
  const out: Run[] = []
  let at = 0
  for (const r of runs) {
    if (r.change?.kind === 'del') { out.push({ ...r }); continue }
    const end = at + r.text.length
    let p = at
    for (const [from, to] of ranges) {
      const x = Math.max(from, p), y = Math.min(to, end)
      if (x >= y) continue
      if (x > p) out.push({ ...r, text: r.text.slice(p - at, x - at) })
      out.push({ ...r, text: r.text.slice(x - at, y - at), rev })
      p = y
    }
    if (p < end) out.push({ ...r, text: r.text.slice(p - at) })
    at = end
  }
  return mergeRuns(out)
}

/** Script `b` with everything that differs from `a` marked as revision `setId`. */
export function mergeAsRevision(a: ScriptDocument, b: ScriptDocument, setId: number): ScriptDocument {
  const elements: ScriptElement[] = []
  let deleted = false
  const add = (e: ScriptElement, ranges?: [number, number][]) => {
    // Outline text is never on a page, so there is nothing to mark.
    if (e.type === 'outline') { elements.push({ ...e }); return }
    let out = ranges?.length ? { ...e, runs: stamp(e.runs, ranges, setId) } : { ...e }
    if (out !== e && ranges?.length && out.alts && out.altIndex !== undefined) out.alts = out.alts.map((x, i) => i === out.altIndex ? out.runs : x)
    if (deleted) out = { ...out, revDeleted: setId }
    deleted = false
    elements.push(out)
  }
  for (const e of compareScripts(a, b).entries) {
    if (e.kind === 'removed') { deleted ||= e.a!.type !== 'outline' && !!liveTextOf(e.a!).trim(); continue }
    if (e.kind === 'same') { add(e.b!); continue }
    if (e.kind !== 'changed') { add(e.b!, [[0, Infinity]]); continue }
    const text = liveTextOf(e.b!)
    const ranges: [number, number][] = []
    let at = 0
    e.words!.forEach((w, i) => {
      if (w.kind === 'removed') {
        // Nothing of a pure cut survives on the page, so mark the word beside it.
        if (e.words![i + 1]?.kind === 'added' || !w.text.trim()) return
        const next = text.slice(at).match(/^\s*\S+/)
        const prev = text.slice(0, at).match(/\S+\s*$/)
        if (next) ranges.push([at, at + next[0].length])
        else if (prev) ranges.push([at - prev[0].length, at])
        return
      }
      if (w.kind === 'added') ranges.push([at, at + w.text.length])
      at += w.text.length
    })
    const typeChanged = e.a!.type !== e.b!.type
    add(e.b!, typeChanged ? [[0, Infinity]] : ranges.sort((x, y) => x[0] - y[0]))
  }
  // Cuts at the very end have no following paragraph to carry the mark.
  const last = elements.findLastIndex(e => e.type !== 'outline')
  if (deleted && last >= 0) {
    elements[last] = { ...elements[last], runs: stamp(elements[last].runs, [[Math.max(0, liveTextOf(elements[last]).length - 1), Infinity]], setId) }
  }
  const sets = b.revisions.sets.some(s => s.id === setId) ? b.revisions.sets : [...b.revisions.sets, {
    ...(REVISION_PRESETS.find(p => p.id === setId) ?? { ...REVISION_PRESETS[(setId - 1 + REVISION_PRESETS.length) % REVISION_PRESETS.length], id: setId, name: `Revision ${setId}` }),
    date: today(),
  }].sort((x, y) => x.id - y.id)
  return { ...b, elements, revisions: { ...b.revisions, sets, active: setId } }
}
