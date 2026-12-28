/** Scenes: numbering, omitting, moving and the scene list. Pure: elements in, new elements out. */
import { liveTextOf, uid, type ScriptDocument, type ScriptElement } from './model'
import { insertLabel, sceneLengths, type Layout } from './layout'

export interface SceneInfo {
  id: string
  /** Position in the script, from 0. */
  index: number
  number: string
  heading: string
  intro: string
  location: string
  time: string
  /** Page label the scene starts on; empty without a layout. */
  page: string
  /** 0 without a layout. */
  eighths: number
  color: string
  title: string
  summary: string
  omitted: boolean
  /** Speaking and silent characters, in order of appearance. */
  characters: string[]
  firstElementIndex: number
  /** Inclusive. */
  lastElementIndex: number
}

const patch = (e: ScriptElement, scene: Partial<NonNullable<ScriptElement['scene']>>): ScriptElement =>
  ({ ...e, scene: { ...e.scene, ...scene } })

/**
 * Number every scene. Unlocked: 1, 2, 3 from `numbering.start`; omitted scenes keep their number.
 * Locked: existing numbers never change. A scene added between 12 and 13 becomes 12A, then 12B;
 * one added between 12 and 12A becomes 12AA; one added before scene 1 becomes A1.
 */
export function renumberScenes(doc: ScriptDocument): ScriptElement[] {
  const scenes = doc.elements.filter(e => e.type === 'scene')
  const numbers = new Map<string, string>()
  if (doc.numbering.locked && scenes.some(e => e.scene?.number)) {
    const used = new Set<string>()
    for (const e of scenes) {
      const n = e.scene?.number
      // A pasted copy carries its original's number: the first one keeps it.
      if (n && !used.has(n)) { used.add(n); numbers.set(e.id, n) }
    }
    const firstAt = scenes.findIndex(e => numbers.has(e.id))
    const first = numbers.get(scenes[firstAt].id)!
    let prefix = 'A'
    for (let i = 0; i < firstAt; i++) {
      while (used.has(prefix + first)) prefix = nextLetters(prefix)
      used.add(prefix + first)
      numbers.set(scenes[i].id, prefix + first)
    }
    let prev = first
    for (const e of scenes.slice(firstAt)) {
      let n = numbers.get(e.id)
      if (!n) { n = insertLabel(prev, used); used.add(n); numbers.set(e.id, n) }
      prev = n
    }
  } else {
    const kept = new Set(scenes.filter(e => e.scene?.omitted && e.scene.number).map(e => e.scene!.number!))
    let n = doc.numbering.start
    for (const e of scenes) {
      if (e.scene?.omitted && e.scene.number) {
        numbers.set(e.id, e.scene.number)
        const own = parseInt(e.scene.number, 10)
        if (own >= n) n = own + 1
        continue
      }
      while (kept.has(String(n))) n++
      numbers.set(e.id, String(n++))
    }
  }
  return doc.elements.map(e => e.type !== 'scene' || e.scene?.number === numbers.get(e.id) ? e : patch(e, { number: numbers.get(e.id) }))
}
const nextLetters = (s: string): string =>
  s.endsWith('Z') ? (s.length > 1 ? nextLetters(s.slice(0, -1)) : 'A') + 'A' : s.slice(0, -1) + String.fromCharCode(s.charCodeAt(s.length - 1) + 1)

export function clearSceneNumbers(elements: ScriptElement[]): ScriptElement[] {
  return elements.map(e => {
    if (e.type !== 'scene' || !e.scene?.number) return e
    const { number: _gone, ...scene } = e.scene
    return { ...e, scene }
  })
}

/** Where the scene whose heading is at `from` ends (exclusive). An act heading closes the scene before it. */
export function sceneEnd(elements: ScriptElement[], from: number): number {
  let to = from + 1
  while (to < elements.length && elements[to].type !== 'scene' && elements[to].type !== 'act') to++
  // Outline headings just above the next scene introduce that scene, so they stay put as an act heading does.
  let tail = to
  while (tail - 1 > from && elements[tail - 1].type === 'outline') tail--
  for (let i = tail; i < to; i++) if (typeof elements[i].outline === 'number') return i
  return to
}
/**
 * Elements of one scene, heading first: [from, to). Null when the id is not a scene heading.
 * Act breaks are never part of it, so they stay put when scenes move.
 */
export function sceneRange(elements: ScriptElement[], sceneId: string): { from: number; to: number } | null {
  const from = elements.findIndex(e => e.id === sceneId && e.type === 'scene')
  return from < 0 ? null : { from, to: sceneEnd(elements, from) }
}

/** Replace a scene by an OMITTED heading that keeps its id, number and original elements. */
export function omitScene(elements: ScriptElement[], sceneId: string): ScriptElement[] {
  const r = sceneRange(elements, sceneId)
  if (!r || elements[r.from].scene?.omitted) return elements
  const original = elements.slice(r.from, r.to)
  const { alts: _alts, altIndex: _altIndex, ...heading } = original[0]
  return [...elements.slice(0, r.from), { ...patch(heading, { omitted: original }), runs: [{ text: 'OMITTED' }] }, ...elements.slice(r.to)]
}

export function restoreScene(elements: ScriptElement[], sceneId: string): ScriptElement[] {
  const at = elements.findIndex(e => e.id === sceneId)
  const omitted = elements[at]?.scene?.omitted
  if (!omitted) return elements
  const { omitted: _gone, ...scene } = elements[at].scene!
  const taken = new Set(elements.filter((_, i) => i !== at).map(e => e.id))
  // A copied scene carries the same hidden ids as its original. Its text comes back under new ones.
  const back = omitted.map((e, i) => i > 0 && taken.has(e.id) ? { ...e, id: uid('e') } : e)
  // Number, color or title may have changed while the scene was out; keep the newer values.
  const heading: ScriptElement = back[0]?.type === 'scene'
    ? { ...back[0], id: sceneId, scene: { ...back[0].scene, ...scene } }
    : { ...elements[at], runs: [], scene }
  return [...elements.slice(0, at), heading, ...(back[0]?.type === 'scene' ? back.slice(1) : back), ...elements.slice(at + 1)]
}

/** Move a whole scene in front of another one, or behind the last scene when `beforeSceneId` is null. */
export function moveScene(elements: ScriptElement[], sceneId: string, beforeSceneId: string | null): ScriptElement[] {
  const r = sceneRange(elements, sceneId)
  if (!r || sceneId === beforeSceneId) return elements
  const moved = elements.slice(r.from, r.to)
  const rest = [...elements.slice(0, r.from), ...elements.slice(r.to)]
  let at: number
  if (beforeSceneId === null) {
    const last = rest.map(e => e.type).lastIndexOf('scene')
    at = last < 0 ? rest.length : sceneRange(rest, rest[last].id)!.to
  } else {
    at = rest.findIndex(e => e.id === beforeSceneId && e.type === 'scene')
    if (at < 0) return elements
  }
  if (at === r.from) return elements
  return [...rest.slice(0, at), ...moved, ...rest.slice(at)]
}

const INTRO = /^\s*((?:INT|EXT)\.?\s*\/\s*(?:INT|EXT)\.?|I\.?\s*\/\s*E\.?|E\.?\s*\/\s*I\.?|INT\.?|EXT\.?|EST\.?)(?=[\s.]|$)[\s.]*/i
function splitHeading(text: string): { intro: string; location: string; time: string } {
  const m = INTRO.exec(text)
  const rest = (m ? text.slice(m[0].length) : text).trim()
  const dash = /^(.*\S)\s+(?:--?|\u2013|\u2014)\s+(\S.*?)$/.exec(rest)
  return { intro: m ? m[1].toUpperCase().replace(/\s/g, '') : '',
    location: (dash ? dash[1] : rest).toUpperCase(), time: dash ? dash[2].trim().toUpperCase() : '' }
}

export function sceneList(doc: ScriptDocument, layout?: Layout): SceneInfo[] {
  const lengths = layout ? sceneLengths(doc, layout) : null
  const out: SceneInfo[] = []
  let cast = new Set<string>()
  let open: SceneInfo | null = null
  const close = () => {
    if (!open) return
    if (!open.omitted) for (const s of doc.elements[open.firstElementIndex].scene?.silent ?? []) if (s.trim()) cast.add(s.trim().toUpperCase())
    open.characters = [...cast]
    open.lastElementIndex = Math.min(open.lastElementIndex, sceneEnd(doc.elements, open.firstElementIndex) - 1)
    open = null
  }
  doc.elements.forEach((e, i) => {
    if (e.type === 'scene') {
      close()
      const heading = liveTextOf(e).replace(/\s+/g, ' ').trim()
      cast = new Set()
      open = { id: e.id, index: out.length, number: e.scene?.number ?? '', heading, ...splitHeading(heading),
        page: layout?.pageOf.get(e.id) ?? '', eighths: lengths?.get(e.id) ?? 0, color: e.scene?.color ?? '',
        title: e.scene?.title ?? '', summary: e.scene?.summary ?? '', omitted: !!e.scene?.omitted,
        characters: [], firstElementIndex: i, lastElementIndex: i }
      if (open.omitted) Object.assign(open, { heading: 'OMITTED', intro: '', location: '', time: '' })
      out.push(open)
    } else if (e.type === 'act') close()
    else if (open) {
      open.lastElementIndex = i
      if (e.type === 'character') {
        const name = liveTextOf(e).replace(/\([^)]*\)?/g, '').replace(/\s+/g, ' ').trim().toUpperCase()
        if (name) cast.add(name)
      }
    }
  })
  close()
  return out
}
