import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { layoutScript } from '@core/layout'
import { ELEMENT_TYPES, normalizeDocument, textOf } from '@core/model'
import { checkFormat } from '@core/check'
import { insights } from '@core/insights'
import { TEMPLATES, TEMPLATE_GROUPS } from '@core/templates'
import { sampleScript } from '@core/sample'

const apart = (boxes: { x: number; y: number; w: number; h: number }[]) => boxes.every((a, i) => boxes.slice(i + 1).every(b => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y))

describe('templates', () => {
  it('has unique ids and fills every group', () => {
    expect(new Set(TEMPLATES.map(t => t.id)).size).toBe(TEMPLATES.length)
    expect(TEMPLATES).toHaveLength(27)
    for (const g of TEMPLATE_GROUPS) expect(TEMPLATES.some(t => t.group === g)).toBe(true)
  })
  it.each(TEMPLATES.map(t => [t.id, t] as const))('%s', (_, t) => {
    const d = t.create()
    expect(t.create().id).not.toBe(d.id)
    expect(normalizeDocument(JSON.parse(JSON.stringify(d))).elements).toHaveLength(d.elements.length)
    expect(() => layoutScript(d)).not.toThrow()
    expect(checkFormat(d).filter(i => i.severity !== 'info')).toEqual([])
    for (const k of ELEMENT_TYPES) { expect(d.styles[k].left).toBeLessThan(d.styles[k].right); expect(d.styles[k].right).toBeLessThan(d.page.width) }
    expect(d.goals.targetPages).toBeGreaterThan(0)
    if (t.group !== 'Story structures') return
    expect(d.beats.length).toBeGreaterThanOrEqual(8)
    expect(d.beats[0]).toMatchObject({ x: 60, y: 60, w: 220, h: 150 })
    expect(apart(d.beats)).toBe(true)
    expect(d.flowLines).toHaveLength(d.beats.length - 1)
    expect(d.beats.map(b => b.page!)).toEqual(d.beats.map(b => b.page!).sort((a, b) => a - b))
    for (const o of d.outline) { expect(o.end).toBeGreaterThan(o.start); expect(o.end).toBeLessThanOrEqual(d.goals.targetPages); expect(d.lanes.some(l => l.id === o.laneId)).toBe(true) }
  })
})

describe('sample', () => {
  const d = sampleScript()
  const layout = layoutScript(d)
  it('runs ten to twelve pages and passes its own format check', () => {
    expect(layout.pages.length).toBeGreaterThanOrEqual(10)
    expect(layout.pages.length).toBeLessThanOrEqual(12)
    expect(checkFormat(d)).toEqual([])
  })
  it('shows every feature, with no dangling references', () => {
    const runs = d.elements.flatMap(e => e.runs)
    const notes = new Set(runs.flatMap(r => r.note ?? [])), tags = new Set(runs.flatMap(r => r.tags ?? []))
    expect([...notes].every(n => d.notes.some(x => x.id === n))).toBe(true)
    expect(d.notes.every(n => n.general || notes.has(n.id))).toBe(true)
    expect([...tags].sort()).toEqual(d.tags.map(t => t.id).sort())
    expect(new Set(d.tags.map(t => t.categoryId)).size).toBeGreaterThanOrEqual(8)
    const ids = new Set(d.elements.map(e => e.id)), beats = new Set(d.beats.map(b => b.id))
    expect(d.beats.length).toBeGreaterThanOrEqual(12)
    expect(d.beats.every(b => ids.has(b.sceneId!))).toBe(true)
    expect(d.flowLines.every(f => beats.has(f.from) && beats.has(f.to))).toBe(true)
    expect(d.outline.every(o => !o.beatId || beats.has(o.beatId))).toBe(true)
    expect(apart(d.beats)).toBe(true)
    expect(d.elements.some(e => e.dual === 'left') && d.elements.some(e => e.dual === 'right') && d.elements.some(e => e.alts)).toBe(true)
    expect(runs.some(r => /\[\[|\]\]/.test(r.text))).toBe(false)
    expect(d.elements.filter(e => e.type === 'scene').every(e => e.scene?.summary && e.scene.color)).toBe(true)
  })
  it('plans each beat on the page where its scene plays', () => {
    const starts = d.elements.filter(e => e.type === 'scene').map(e => e.id)
    for (const b of d.beats) {
      const next = starts[starts.indexOf(b.sceneId!) + 1]
      expect(b.page!).toBeGreaterThanOrEqual(layout.pageIndexOf.get(b.sceneId!)! + 1)
      expect(b.page!).toBeLessThanOrEqual((next ? layout.pageIndexOf.get(next)! : layout.pages.length - 1) + 1)
    }
  })
  it('has a month of history ending today', () => {
    const h = insights(d, layout).sessions
    expect(h.days[29].words).toBeGreaterThan(0)
    expect(h.streak).toBeGreaterThan(5)
    expect(h.days.filter(x => x.words).length).toBe(d.sessions.length)
  })
})

it('ships clean text', () => {
  for (const f of ['smart', 'reports', 'insights', 'compare', 'check', 'templates', 'sample']) {
    const src = readFileSync(`src/core/${f}.ts`, 'utf8')
    expect(src).not.toMatch(new RegExp(['Final' + ' Draft', 'Save the ' + 'Cat', '\\bCl' + 'aude\\b', '\\bA' + 'I\\b'].join('|'), 'i'))
  }
  expect(sampleScript().elements.map(textOf).join(' ')).not.toMatch(/_|\*/)
})
