/** Changes to the script made from panels and dialogs. All go through the store, so all can be undone. */
import type { CharacterProfile, Run, SceneProps, ScriptDocument, ScriptElement, ScriptNote, Tag } from '@core/model'
import { liveTextOf, mergeRuns, uid } from '@core/model'
import { lockPages } from '@core/layout'
import { omitScene, renumberScenes, restoreScene, sceneRange } from '@core/numbering'
import * as planning from '@core/planning'
import { startRevision } from '@core/revisions'
import { characterName } from '@core/smart'
import { useApp } from './store'

const app = () => useApp.getState()
const update: ReturnType<typeof app>['update'] = (fn, opts) => app().update(fn, opts)

/** Show the script editor (if it is hidden) and run `fn` once it is there. */
export function withEditor(fn: (ed: NonNullable<ReturnType<typeof app>['editor']>) => void) {
  const s = app()
  if (!s.doc) return
  if (s.view !== 'script' && s.split !== 'script') s.set({ view: 'script' })
  const ed = app().editor
  if (ed && (s.view === 'script' || s.split === 'script')) return fn(ed)
  const off = useApp.subscribe(n => { if (n.editor) { stop(); requestAnimationFrame(() => { const e = app().editor; if (e) fn(e) }) } })
  const timer = setTimeout(() => stop(), 4000)
  const stop = () => { off(); clearTimeout(timer) }
}
export function jumpTo(elementId: string | undefined, opts: { from?: number; to?: number } = {}) {
  if (elementId) withEditor(ed => { ed.scrollTo(elementId, { select: true, ...opts }); ed.focus() })
}

// ---------------------------------------------------------------- scenes

/** Scenes are renumbered on every structural change unless numbers are locked. */
export const withNumbers = (doc: ScriptDocument): ScriptDocument =>
  doc.numbering.enabled ? { ...doc, elements: renumberScenes(doc) } : doc

export function setScene(id: string, patch: Partial<SceneProps>, key?: string) { setScenes([id], patch, key) }
export function setScenes(ids: string[], patch: Partial<SceneProps>, key?: string) {
  const set = new Set(ids)
  update(d => ({ ...d, elements: d.elements.map(e => (set.has(e.id) ? { ...e, scene: { ...e.scene, ...patch } } : e)) }), { key })
}
/** Elements of one scene, stopping at an act heading. */
export function linesOf(elements: ScriptElement[], sceneId: string): ScriptElement[] {
  const r = sceneRange(elements, sceneId)
  return r ? elements.slice(r.from, r.to) : []
}
/** `before` is the scene to land in front of; null means after the last scene. Act headings stay where they are. */
export function moveScenes(ids: string[], before: string | null) {
  const set = new Set(ids)
  update(d => {
    const target = before ?? d.elements.findLast(e => e.type === 'scene' && !set.has(e.id))?.id
    const elements = target ? planning.moveScenes(d.elements, ids, target, before ? 'before' : 'after') : d.elements
    return elements === d.elements ? d : withNumbers({ ...d, elements })
  })
}
export function deleteScenes(ids: string[]) {
  update(d => {
    const elements = planning.removeScenes(d.elements, ids)
    return elements === d.elements ? d : withNumbers({ ...d, elements })
  })
  app().toast(ids.length === 1 ? 'Scene deleted' : `${ids.length} scenes deleted`, 'info', { label: 'Undo', run: undoStructural })
}
/** A copy with its own ids, including the lines kept inside an omitted scene. */
const copyOf = (e: ScriptElement): ScriptElement => {
  const c = { ...structuredClone(e), id: uid('e') }
  if (!c.scene) return c
  const { number: _number, omitted, ...scene } = c.scene
  return { ...c, scene: { ...scene, ...(omitted ? { omitted: omitted.map(copyOf) } : {}) } }
}
export function duplicateScenes(ids: string[]) {
  update(d => {
    let elements = d.elements
    for (const id of ids) {
      const r = sceneRange(elements, id)
      if (r) elements = [...elements.slice(0, r.to), ...elements.slice(r.from, r.to).map(copyOf), ...elements.slice(r.to)]
    }
    return elements === d.elements ? d : withNumbers({ ...d, elements })
  })
}
export function toggleOmit(ids: string[]) {
  update(d => {
    let doc = d
    const allOmitted = ids.every(id => d.elements.find(e => e.id === id)?.scene?.omitted)
    for (const id of ids) {
      const omitted = !!doc.elements.find(e => e.id === id)?.scene?.omitted
      if (omitted === allOmitted) doc = { ...doc, elements: allOmitted ? restoreScene(doc.elements, id) : omitScene(doc.elements, id) }
    }
    return doc
  })
}
/** Undo from a toast: the editor owns history while it is on screen. */
export function undoStructural() {
  const s = app()
  const { editor } = s
  if (editor && (s.view === 'script' || s.split === 'script')) s.travelWith(true, () => editor.run('edit.undo'))
  else s.undoDoc()
}

// ------------------------------------------------------------ characters

export function setProfile(name: string, patch: Partial<CharacterProfile>, key?: string) {
  update(d => ({ ...d, characters: d.characters.some(c => c.name === name)
    ? d.characters.map(c => (c.name === name ? { ...c, ...patch } : c)) : [...d.characters, { name, ...patch }] }), { key })
}
/** Move the cursor to this character's next speech, wrapping at the end. */
export function nextLineOf(name: string) {
  const { doc, selection } = app()
  if (!doc) return
  const at = doc.elements.findIndex(e => e.id === selection.elementId)
  const hits = doc.elements.map((e, i) => (e.type === 'character' && characterName(liveTextOf(e)) === name ? i : -1)).filter(i => i >= 0)
  const hit = hits.find(i => i > at) ?? hits[0]
  if (hit !== undefined) jumpTo(doc.elements[hit].id)
}

// ----------------------------------------------------------- notes, tags

export function mapRuns(elements: ScriptElement[], fn: (r: Run) => Run): ScriptElement[] {
  const one = (list: Run[]) => { let hit = false; const out = list.map(r => { const n = fn(r); if (n !== r) hit = true; return n }); return hit ? mergeRuns(out) : list }
  let any = false
  const out = elements.map(e => {
    const runs = one(e.runs)
    const alts = e.alts?.map(one)
    const altsSame = !alts || alts.every((a, i) => a === e.alts![i])
    const omitted = e.scene?.omitted && mapRuns(e.scene.omitted, fn)
    const omittedSame = !omitted || omitted === e.scene!.omitted
    if (runs === e.runs && altsSame && omittedSame) return e
    any = true
    return { ...e, runs, ...(alts ? { alts } : {}), ...(omittedSame ? {} : { scene: { ...e.scene, omitted } }) }
  })
  return any ? out : elements
}
export const NOTE_CATEGORIES = ['General', 'Story', 'Dialogue', 'Character', 'Research', 'Production', 'To do']
export function newNote(partial: Partial<ScriptNote> = {}): ScriptNote {
  const at = new Date().toISOString(), { doc, prefs } = app()
  return { id: uid('n'), title: '', text: '', category: 'General', color: '#e0a526', author: doc?.author || prefs.author, createdAt: at, updatedAt: at, resolved: false, ...partial }
}
export function setNote(id: string, patch: Partial<ScriptNote>, key?: string) {
  update(d => ({ ...d, notes: d.notes.map(n => (n.id === id ? { ...n, ...patch, updatedAt: new Date().toISOString() } : n)) }), { key })
}
export function deleteNote(id: string) {
  update(d => ({ ...d, notes: d.notes.filter(n => n.id !== id), elements: mapRuns(d.elements, r => { if (r.note !== id) return r; const { note: _, ...rest } = r; return rest }) }))
}
export function noteAnchor(doc: ScriptDocument, id: string): { elementId: string; from: number; to: number } | null { return anchorOf(doc, r => r.note === id) }
export function anchorOf(doc: ScriptDocument, test: (r: Run) => boolean, after?: string | null): { elementId: string; from: number; to: number } | null {
  const hits: { elementId: string; from: number; to: number; i: number }[] = []
  doc.elements.forEach((e, i) => {
    let at = 0
    for (const r of e.runs) {
      if (r.change?.kind === 'del') continue
      if (test(r)) { const last = hits[hits.length - 1]; if (last?.elementId === e.id && last.to === at) last.to += r.text.length; else hits.push({ elementId: e.id, from: at, to: at + r.text.length, i }) }
      at += r.text.length
    }
  })
  if (!after) return hits[0] ?? null
  const at = doc.elements.findIndex(e => e.id === after)
  return hits.find(h => h.i > at) ?? hits[0] ?? null
}
export function setTag(id: string, patch: Partial<Tag>) { update(d => ({ ...d, tags: d.tags.map(t => (t.id === id ? { ...t, ...patch } : t)) })) }
export function deleteTag(id: string) {
  update(d => ({ ...d, tags: d.tags.filter(t => t.id !== id), elements: mapRuns(d.elements, r => {
    if (!r.tags?.includes(id)) return r
    const tags = r.tags.filter(t => t !== id), { tags: _, ...rest } = r
    return tags.length ? { ...rest, tags } : rest
  }) }))
}

// ------------------------------------------------------------- production

/** Turning revision mode on for the first time starts the Blue set. */
export function setRevisionMode(on: boolean) {
  update(d => (on && !d.revisions.sets.length ? startRevision(d) : { ...d, revisions: { ...d.revisions, mode: on } }), { undo: false })
}
export async function toggleLockPages() {
  const { doc, toast } = app()
  if (!doc) return
  if (doc.lockedPages.length) {
    const n = await window.goldenrod.confirm({ message: 'Unlock the pages?', detail: 'Page numbers will flow again, so they may no longer match printed copies.', buttons: ['Unlock Pages', 'Cancel'], cancelId: 1 })
    if (n !== 0) return
    update(d => ({ ...d, lockedPages: [] }))
    toast('Pages unlocked')
  } else {
    app().editor?.flush()
    update(d => ({ ...d, lockedPages: lockPages(d) }))
    toast('Pages locked. New material goes onto A pages.', 'success')
  }
}
