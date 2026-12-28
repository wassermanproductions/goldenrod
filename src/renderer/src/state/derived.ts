/** Everything the shell shows that is computed from the script. Recomputed shortly after typing pauses. */
import { create } from 'zustand'
import { printing } from '@core/model'
import type { ScriptDocument } from '@core/model'
import { liveTextOf } from '@core/model'
import { layoutScript, type Layout } from '@core/layout'
import { analyzeScenes, characterStats, countWords, type CharacterStats, type SceneData } from '@core/reports'
import { useApp } from './store'

export interface Derived { layout: Layout | null; scenes: SceneData[]; characters: CharacterStats[]; words: number; tick: number }
export const useDerived = create<Derived>(() => ({ layout: null, scenes: [], characters: [], words: 0, tick: 0 }))

const wordCache = new WeakMap<object, number>()
export function wordsIn(doc: ScriptDocument): number {
  let n = 0
  for (const e of printing(doc.elements)) {
    let w = wordCache.get(e)
    if (w === undefined) wordCache.set(e, (w = countWords(liveTextOf(e))))
    n += w
  }
  return n
}

let memo: { doc: ScriptDocument; layout: Layout } | null = null
/** Pagination that is right for `doc`, from the cheapest source. */
export function freshLayout(doc: ScriptDocument): Layout | null {
  const m = memo?.doc
  if (m && m.elements === doc.elements && m.styles === doc.styles && m.page === doc.page && m.mores === doc.mores
    && m.lockedPages === doc.lockedPages && m.numbering === doc.numbering) return memo!.layout
  try {
    const layout = layoutScript(doc)
    memo = { doc, layout }
    return layout
  } catch (e) { console.error('Could not paginate the script', e); return null }
}

function compute() {
  const { doc, layout: live, editor } = useApp.getState()
  if (!doc) return useDerived.setState({ layout: null, scenes: [], characters: [], words: 0 })
  try {
    const layout = editor && live ? live : freshLayout(doc)
    if (!layout) return
    if (!editor && live !== layout) useApp.getState().setLayout(layout)
    const scenes = analyzeScenes(doc, layout)
    useDerived.setState(s => ({ layout, scenes, characters: characterStats(doc, layout, scenes), words: wordsIn(doc), tick: s.tick + 1 }))
  } catch (e) { console.error('Could not analyse the script', e) }
}

let timer = 0, since = 0
export function startDerived(): () => void {
  const run = () => { timer = 0; since = 0; compute() }
  compute()
  return useApp.subscribe((s, p) => {
    if (s.doc === p.doc && s.layout === p.layout) return
    if (!s.doc || !p.doc || s.doc.id !== p.doc.id) { clearTimeout(timer); return run() }
    if (s.doc.elements === p.doc.elements && s.layout === p.layout && s.doc.numbering === p.doc.numbering
      && s.doc.page === p.doc.page && s.doc.styles === p.doc.styles && s.doc.mores === p.doc.mores && s.doc.lockedPages === p.doc.lockedPages) return
    const now = Date.now()
    if (!since) since = now
    clearTimeout(timer)
    timer = window.setTimeout(run, now - since > 700 ? 0 : 160)
  })
}
