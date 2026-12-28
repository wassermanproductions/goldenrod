import { describe, expect, it } from 'vitest'
import { el, liveTextOf, type ScriptElement } from '@core/model'
import { columnsFor, formatEighths, hyphenRuns, insertLabel, layoutScript, lockPages, pageLabelAt, sceneLengths, textWidth, unlockPages, wrapRuns, type Layout } from '@core/layout'
import { docOf, linesOf, problems, randomScript, sentences } from './helpers'
import wraps from './chromium-wraps.json'

const wrap = (text: string, cols: number, caps = false) => wrapRuns([{ text }], cols, caps).map(l => l.runs.map(r => r.text).join(''))
const at = (layout: Layout, id: string) => layout.pageIndexOf.get(id)
const texts = (layout: Layout, page: number, kind = 'text') => layout.pages[page].lines.filter(l => l.kind === kind).map(l => l.runs.map(r => r.text).join('').trim())
/** Action elements filling `rows` rows from the top of a page, one line each. */
const fill = (rows: number) => [el('action', linesOf(rows))]

describe('wrapRuns', () => {
  it('breaks exactly where Chromium does (recorded)', () => {
    for (const [text, cols, starts] of wraps as [string, number, number[]][]) {
      const got = [...new Set([0, ...wrapRuns([{ text }], cols).filter(l => l.to > l.from).map(l => l.from)])]
      expect(got, JSON.stringify([text, cols])).toEqual(starts)
    }
  })
  it('hangs trailing spaces and reports the visible width', () => {
    const l = wrapRuns([{ text: 'hello     world' }], 5)
    expect(l.map(x => [x.from, x.to, x.width])).toEqual([[0, 10, 5], [10, 15, 5]])
  })
  it('breaks after hyphens and dashes but not before a negative number', () => {
    expect(wrap('well-known', 6)).toEqual(['well-', 'known'])
    expect(wrap('he\u2014she', 4)).toEqual(['he\u2014', 'she'])
    expect(wrap('ab -5', 4)).toEqual(['ab ', '-5'])
  })
  it('never splits a double hyphen, only after it', () => {
    expect(wrap('word--word', 6)).toEqual(['word--', 'word'])
    expect(wrap('word--word', 5)).toEqual(['word', '--', 'word'])
    expect(wrap('word -- word', 6)).toEqual(['word ', '-- ', 'word'])
    expect(wrap('word --', 7)).toEqual(['word --'])
    expect(wrap('ab---cd', 4)).toEqual(['ab', '---', 'cd'])
    const l = wrapRuns([{ text: 'word-', b: true }, { text: '-word' }], 5)
    expect(l.map(x => [x.from, x.to])).toEqual([[0, 4], [4, 6], [6, 10]])
    expect(wrap('-'.repeat(70), 60).map(x => x.length)).toEqual([60, 10])
    expect(hyphenRuns('a-b -- c---d ' + '-'.repeat(21))).toEqual([{ from: 4, to: 6 }, { from: 8, to: 11 }])
  })
  it('splits long words, honours newlines and keeps a trailing empty line', () => {
    expect(wrap('abcdefgh', 3)).toEqual(['abc', 'def', 'gh'])
    expect(wrap('a\n\nb\n', 9)).toEqual(['a', '', 'b', ''])
    expect(wrap('', 9)).toEqual([''])
  })
  it('counts wide and combining characters', () => {
    expect(textWidth('\u4e2d\u6587')).toBe(4)
    expect(textWidth('e\u0301')).toBe(1)
    expect(textWidth('\ud83d\udc69\u200d\ud83d\ude80')).toBe(2)
    expect(textWidth('\ud83d\udc4d\ud83c\udffd')).toBe(2)
    expect(textWidth('\ud83c\uddeb\ud83c\uddf7')).toBe(2)
    for (const l of wrap('\ud83d\udc69\u200d\ud83d\ude80\ud83d\udc69\u200d\ud83d\ude80', 3)) expect(l).toBe('\ud83d\udc69\u200d\ud83d\ude80')
  })
  it('keeps offsets into typed text when capitals grow', () => {
    const l = wrapRuns([{ text: 'stra\u00dfe weg' }], 8, true)
    expect(l.map(x => [x.runs[0].text, x.from, x.to])).toEqual([['STRASSE ', 0, 7], ['WEG', 7, 10]])
  })
  it('keeps formatting and skips tracked deletions', () => {
    const l = wrapRuns([{ text: 'one ', b: true }, { text: 'gone ', change: { kind: 'del', author: '', at: '' } }, { text: 'two', rev: 2 }], 20)
    expect(l).toEqual([{ runs: [{ text: 'one ', b: true }, { text: 'two', rev: 2 }], from: 0, to: 7, width: 7, rev: 2 }])
  })
})

describe('page rules', () => {
  it('fits 54 lines on US Letter and 58 on A4', () => {
    expect(layoutScript(docOf(fill(54))).pages).toHaveLength(1)
    expect(layoutScript(docOf(fill(55))).pages).toHaveLength(2)
    const a4 = docOf(fill(58)); a4.page = { ...a4.page, width: 8.27, height: 11.69 }
    expect(layoutScript(a4).pages).toHaveLength(1)
  })
  it('drops the space before the first element of a page', () => {
    const next = el('action', 'Top.')
    const l = layoutScript(docOf([...fill(54), next]))
    expect(l.pages[1].lines[0]).toMatchObject({ kind: 'text', row: 0, elementId: next.id })
  })
  it('keeps a heading with two lines of what follows', () => {
    const scene = el('scene', 'INT. A - DAY', { scene: {} })
    for (const [rows, page] of [[49, 0], [50, 1], [51, 1]] as const) {
      const l = layoutScript(docOf([...fill(rows - 1), scene, el('action', linesOf(5))]))
      expect(at(l, scene.id), `after ${rows}`).toBe(page)
    }
  })
  it('never strands a cue, a parenthetical or a single line of dialogue', () => {
    for (let rows = 30; rows <= 54; rows++) {
      const cue = el('character', 'ORLA'), paren = el('parenthetical', '(low)'), say = el('dialogue', linesOf(6, 35))
      const l = layoutScript(docOf([...fill(rows), cue, paren, say]))
      expect(at(l, cue.id)).toBe(at(l, say.id))
      expect(at(l, cue.id)).toBe(at(l, paren.id))
      for (const p of l.pages) {
        const n = p.lines.filter(x => x.kind === 'text' && x.elementId === say.id).length
        expect(n === 0 || n >= 2).toBe(true)
      }
    }
  })
  it('prints (MORE) and the name with (CONT\'D) around split dialogue', () => {
    const say = el('dialogue', linesOf(20, 35))
    const l = layoutScript(docOf([...fill(42), el('character', 'Orla (V.O.)'), say]))
    expect(texts(l, 0, 'more')).toEqual(['(MORE)'])
    expect(texts(l, 1, 'contd')).toEqual(["ORLA (V.O.) (CONT'D)"])
    expect(l.breaks[0]).toMatchObject({ elementId: say.id, more: '(MORE)', contd: "ORLA (V.O.) (CONT'D)", pageIndex: 1, label: '2' })
    expect(l.breaks[0].offset).toBeGreaterThan(0)
  })
  it('splits at a sentence end, or mid-sentence when that is switched off', () => {
    const body = 'Short one here. ' + linesOf(3) + ' ends now. Then ' + linesOf(6)
    const make = (on: boolean) => { const d = docOf([...fill(46), el('action', body)]); d.page = { ...d.page, breakAtSentences: on }; return layoutScript(d) }
    expect(body.slice(make(true).breaks[0].offset)).toMatch(/^Then/)
    expect(body.slice(make(false).breaks[0].offset)).toMatch(/^x/)
  })
  it('does not take an abbreviation for a sentence end', () => {
    const body = linesOf(4) + ' Mr. Vey ' + linesOf(6)
    const l = layoutScript(docOf([...fill(47), el('action', body)]))
    expect(body.slice(l.breaks[0].offset)).not.toMatch(/^Vey/)
  })
  it('keeps a transition with the element before it and a shot with the one after', () => {
    const last = el('action', 'One line.'), cut = el('transition', 'CUT TO:')
    const l = layoutScript(docOf([...fill(52), last, cut]))
    expect(at(l, cut.id)).toBe(1)
    expect(at(l, last.id)).toBe(1)
    const shot = el('shot', 'CLOSE ON DIAL')
    expect(at(layoutScript(docOf([...fill(52), shot, el('action', 'It drops.')])), shot.id)).toBe(1)
  })
  it('honours forced breaks without printing a blank page', () => {
    const d = docOf([el('action', 'a', { pageBreak: true }), el('action', 'b', { pageBreak: true }), el('act', 'ACT TWO')])
    d.styles.act = { ...d.styles.act, startsPage: true }
    expect(layoutScript(d).pages.map(p => p.lines.length)).toEqual([1, 1, 1])
  })
  it('adds scene CONTINUED lines only inside a scene', () => {
    const d = docOf([el('scene', 'INT. A', { scene: { number: '7' } }), el('action', linesOf(120))])
    d.mores = { ...d.mores, sceneContinued: true }
    const l = layoutScript(d)
    expect(texts(l, 0, 'sceneBottom')).toEqual(['(CONTINUED)'])
    expect(texts(l, 1, 'sceneTop')).toEqual(['CONTINUED:'])
    expect(texts(l, 2, 'sceneTop')).toEqual(['CONTINUED: (2)'])
    expect(l.pages[1].lines[0].sceneNumber).toBe('7')
    expect(problems(d, l)).toEqual([])
    const e = docOf([el('scene', 'INT. A', { scene: {} }), el('action', linesOf(50)), el('scene', 'INT. B', { scene: {} }), el('action', 'x')])
    e.mores = { ...e.mores, sceneContinued: true }
    expect(layoutScript(e).pages.flatMap(p => p.lines).some(x => x.kind === 'sceneBottom')).toBe(false)
  })
  it('sets double and one-and-a-half spacing', () => {
    const d = docOf([el('action', linesOf(27))])
    d.styles.action = { ...d.styles.action, lineSpacing: 2 }
    expect(layoutScript(d).pages).toHaveLength(1)
    d.styles = { ...d.styles, action: { ...d.styles.action, lineSpacing: 1.5 } }
    expect(layoutScript(d).pages[0].lines.map(l => l.row).slice(0, 3)).toEqual([0, 1.5, 3])
  })
  it('counts empty elements and prints omitted scenes as one line', () => {
    const empty = el('action'), gone = el('scene', 'INT. A', { scene: { number: '4', omitted: [el('action', 'secret')] } })
    const l = layoutScript(docOf([empty, gone]))
    expect(l.lineCount.get(empty.id)).toBe(1)
    expect(l.pages[0].lines.find(x => x.elementId === gone.id && x.kind === 'text')).toMatchObject({ sceneNumber: '4', runs: [{ text: 'OMITTED' }] })
  })
  it('carries the highest revision and deleted paragraphs to line and page', () => {
    const l = layoutScript(docOf([{ ...el('action'), runs: [{ text: 'a', rev: 2 }, { text: 'b' }] }, el('action', 'c', { revDeleted: 3 })]))
    expect(l.pages[0].lines.filter(x => x.kind === 'text').map(x => x.rev)).toEqual([2, 3])
    expect(l.pages[0].rev).toBe(3)
  })
  it('aligns right and centre inside the element box', () => {
    const l = layoutScript(docOf([el('transition', 'CUT TO:'), el('action', 'mid', { align: 'center' })]))
    const [a, , b] = l.pages[0].lines
    expect(a.col + 7).toBe(75)
    expect(b.col).toBe(15 + Math.floor(57 / 2))
  })
})

describe("automatic (CONT'D)", () => {
  const say = (name: string) => [el('character', name), el('dialogue', 'Words.')]
  const flags = (els: ScriptElement[]) => { const l = layoutScript(docOf(els)); return els.filter(e => e.type === 'character').map(e => l.autoContd.has(e.id)) }
  it('marks the same speaker after action or a shot only', () => {
    expect(flags([...say('ORLA'), el('action', 'x'), ...say('ORLA (O.S.)')])).toEqual([false, true])
    expect(flags([...say('ORLA'), el('shot', 'x'), ...say('orla')])).toEqual([false, true])
    expect(flags([...say('ORLA'), ...say('BRAM'), ...say('ORLA')])).toEqual([false, false, false])
    expect(flags([...say('ORLA'), el('scene', 'INT. B', { scene: {} }), ...say('ORLA')])).toEqual([false, false])
    expect(flags([...say('ORLA'), el('action', 'x'), ...say('ORLA (CONT\u2019D)')])).toEqual([false, false])
  })
  it('prints the text and can be switched off', () => {
    const d = docOf([...say('ORLA'), el('action', 'x'), ...say('ORLA')])
    expect(texts(layoutScript(d), 0)).toContain("ORLA (CONT'D)")
    d.mores = { ...d.mores, autoCharacterContd: false }
    expect(layoutScript(d).autoContd.size).toBe(0)
  })
})

describe('dual dialogue', () => {
  const block = (left: number, right: number) => (['left', 'right'] as const).flatMap(dual =>
    [el('character', dual, { dual }), el('dialogue', linesOf(dual === 'left' ? left : right, 29), { dual })])
  it('sets the columns side by side', () => {
    const els = block(3, 5)
    const l = layoutScript(docOf([...els, el('action', 'after')]))
    const rows = (id: string) => l.pages[0].lines.filter(x => x.kind === 'text' && x.elementId === id).map(x => x.row)
    expect(rows(els[1].id)).toEqual([1, 2, 3])
    expect(rows(els[3].id)).toEqual([1, 2, 3, 4, 5])
    expect(l.pages[0].lines.at(-1)!.row).toBe(7)
  })
  it('moves whole to the next page when it does not fit', () => {
    const els = block(8, 8)
    const l = layoutScript(docOf([...fill(48), ...els]))
    expect(els.map(e => at(l, e.id))).toEqual([1, 1, 1, 1])
  })
  it('splits a block rather than strand the heading above it', () => {
    const head = el('scene', 'INT. A', { scene: {} }), els = block(51, 51)
    const d = docOf([head, ...els]), l = layoutScript(d)
    expect(at(l, els[0].id)).toBe(0)
    expect(problems(d, l)).toEqual([])
  })
  // 48 + 5 and 52 + 2 rows: the block fits the page, the (CONTINUED) after it does not.
  it.each([[2, 47], [1, 51]])('keeps %i act heading(s) with a dual block of %i lines', (acts, lines) => {
    const heads = Array.from({ length: acts }, () => el('act', 'ACT TWO')), els = block(lines, 6)
    const d = docOf([el('scene', 'INT. A', { scene: {} }), el('action', 'x'), ...heads.map((h, i) => i ? h : { ...h, pageBreak: true }), ...els, el('character', 'VEY'), el('dialogue', linesOf(9, 35))])
    d.mores = { ...d.mores, sceneContinued: true }
    const l = layoutScript(d)
    expect(at(l, els[0].id)).toBe(at(l, heads[acts - 1].id))
    expect(problems(d, l)).toEqual([])
    expect(layoutScript({ ...d, lockedPages: lockPages(d) }).pages).toEqual(l.pages)
  })
  it.each([1614, 3060])('strands no act heading in random script %i', seed => {
    const d = randomScript(seed, 60)
    if (seed % 3 === 0) d.mores = { ...d.mores, sceneContinued: true }
    const l = layoutScript(d)
    for (const p of l.pages.slice(0, -1)) expect(p.lines.filter(x => x.kind === 'text').at(-1)!.elementType).not.toBe('act')
    expect(problems(d, l)).toEqual([])
  })
  it('splits a block taller than a page', () => {
    const d = docOf([...fill(10), ...block(130, 70)])
    const l = layoutScript(d)
    expect(problems(d, l)).toEqual([])
    expect(l.breaks[0].dualRight).toBeTruthy()
    expect(texts(l, 0, 'more')).toHaveLength(2)
  })
})

describe('invariants', () => {
  it('loses nothing, repeats nothing and never overfills a page', () => {
    for (let seed = 1; seed <= 150; seed++) {
      const d = randomScript(seed, 60)
      if (seed % 3 === 0) d.mores = { ...d.mores, sceneContinued: true }
      if (seed % 5 === 0) d.page = { ...d.page, breakAtSentences: false }
      if (seed % 7 === 0) d.styles.dialogue = { ...d.styles.dialogue, lineSpacing: 1.5 }
      const l = layoutScript(d)
      expect(problems(d, l), `seed ${seed}`).toEqual([])
      expect(l.breaks).toHaveLength(l.pages.length - 1)
      const types = new Map(d.elements.map((e, i) => [e.id, i]))
      for (const p of l.pages.slice(0, -1)) {
        const last = p.lines.filter(x => x.kind === 'text').at(-1)!
        const next = d.elements[types.get(last.elementId!)! + 1]
        if (last.dual || !next || next.pageBreak) continue
        const where = `seed ${seed} page ${p.label}`
        expect(['character', 'scene', 'shot', 'act'], where).not.toContain(last.elementType)
        expect(next.type === 'transition' && last.to === liveTextOf(d.elements[types.get(last.elementId!)!]).length, where).toBe(false)
      }
    }
  })
  it('always finishes, even on absurd paper', () => {
    for (const height of [2.1, 2.2, 2.5, 3, 4]) for (let seed = 1; seed <= 12; seed++) {
      const d = randomScript(seed, 25)
      d.page = { ...d.page, height }
      d.mores = { ...d.mores, sceneContinued: true }
      expect(problems(d, layoutScript(d)).filter(x => !/overflows/.test(x))).toEqual([])
    }
    expect(layoutScript(docOf([])).pages).toHaveLength(1)
  })
  it('does not touch its input', () => {
    const d = randomScript(4, 60), before = JSON.stringify(d)
    d.lockedPages = lockPages(d)
    const locked = JSON.stringify(d)
    layoutScript(d)
    expect(JSON.stringify(d)).toBe(locked)
    expect(JSON.stringify(unlockPages(d))).toBe(before)
  })
  it('stays fast', () => {
    const d = randomScript(9, 2600)
    layoutScript(randomScript(8, 2600))
    const t = performance.now(); const l = layoutScript(d); const cold = performance.now() - t
    const e = d.elements.slice(); e[5] = { ...e[5], runs: [{ text: 'changed' }] }
    const u = performance.now(); layoutScript({ ...d, elements: e }); const warm = performance.now() - u
    console.log(`${l.pages.length} pages: cold ${cold.toFixed(1)}ms, warm ${warm.toFixed(1)}ms`)
    expect(cold).toBeLessThan(600)
  })
})

describe('locked pages', () => {
  const paras = (n: number, size = 5) => Array.from({ length: n }, () => el('action', sentences(size)))
  const locked = (els: ScriptElement[]) => { const d = docOf(els); d.lockedPages = lockPages(d); return d }
  const labels = (l: Layout) => l.pages.map(p => p.label)
  it('changes nothing until the text changes', () => {
    for (let seed = 1; seed <= 3500; seed++) {
      const d = randomScript(seed, 60)
      if (seed % 3 === 0) d.mores = { ...d.mores, sceneContinued: true }
      if (seed % 5 === 0) d.page = { ...d.page, breakAtSentences: false }
      if (seed % 7 === 0) d.styles.dialogue = { ...d.styles.dialogue, lineSpacing: 1.5 }
      if (seed % 11 === 0) d.page = { ...d.page, height: 4 + seed % 5 }
      const free = layoutScript(d), lockedDoc = { ...d, lockedPages: lockPages(d) }, l = layoutScript(lockedDoc)
      if (JSON.stringify([l.pages, l.breaks]) !== JSON.stringify([free.pages, free.breaks])) expect.fail(`seed ${seed}: locking moved the pages`)
      expect(lockPages(lockedDoc)).toEqual(lockedDoc.lockedPages)
    }
  }, 60000)
  it('keeps breaks inside an over-long word and before a trailing empty line', () => {
    for (const text of ['y'.repeat(60 * 80), linesOf(54) + '\n']) {
      const d = docOf([el('action', text)])
      const free = layoutScript(d)
      expect(free.pages).toHaveLength(2)
      expect(layoutScript({ ...d, lockedPages: lockPages(d) }).pages).toEqual(free.pages)
    }
  })
  it('puts overflow on A pages and leaves later pages alone', () => {
    const d = locked(paras(27))
    const plain = labels(layoutScript(d))
    expect(plain).toEqual(['1', '2', '3'])
    const second = d.elements.findIndex(e => e.id === d.lockedPages[1].elementId)
    const more = [...d.elements]; more.splice(second + 2, 0, ...paras(22))
    const l = layoutScript({ ...d, elements: more })
    expect(labels(l)).toEqual(['1', '2', '2A', '2B', '2C', '3'])
    expect(pageLabelAt(l, d.lockedPages[2].elementId)).toBe('3')
    const again = { ...d, elements: more }
    expect(labels(layoutScript({ ...again, lockedPages: lockPages(again) }))).toEqual(labels(l))
    expect(problems({ ...d, elements: more }, l)).toEqual([])
  })
  it('leaves short pages when text is cut', () => {
    const d = locked(paras(27))
    const l = layoutScript({ ...d, elements: d.elements.filter((_, i) => i < 2 || i > 5) })
    expect(labels(l)).toEqual(['1', '2', '3'])
    expect(l.pages[0].spare).toBeGreaterThan(20)
  })
  it('joins labels when an anchor is deleted', () => {
    const d = locked(paras(36))
    expect(d.lockedPages.map(p => p.label)).toEqual(['1', '2', '3', '4'])
    const at2 = d.elements.findIndex(e => e.id === d.lockedPages[1].elementId), at3 = d.elements.findIndex(e => e.id === d.lockedPages[2].elementId)
    // Only the anchors go: the rest of page 2 still needs a sheet of its own and keeps its number.
    const some = { ...d, elements: d.elements.filter((_, i) => i !== at2 && i !== at3) }
    expect(labels(layoutScript(some))).toEqual(['1', '2', '3', '4'])
    const whole = { ...d, elements: d.elements.filter((_, i) => i < at2 || i >= at3) }
    expect(labels(layoutScript(whole))).toEqual(['1-2', '3', '4'])
  })
  it('survives moving one page of text to the end', () => {
    const d = locked(paras(45))
    const i = d.elements.findIndex(e => e.id === d.lockedPages[2].elementId)
    const moved = [...d.elements.slice(0, i), ...d.elements.slice(i + 1), d.elements[i]]
    const l = layoutScript({ ...d, elements: moved })
    expect(pageLabelAt(l, d.lockedPages[4].elementId)).toBe('5')
    expect(new Set(labels(l)).size).toBe(l.pages.length)
    expect(problems({ ...d, elements: moved }, l)).toEqual([])
  })
  it('holds up under random edits', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const d = locked(randomScript(seed, 60).elements), extra = randomScript(seed + 500, 20).elements
      const els = d.elements.filter((_, i) => (i * 7 + seed) % 6 !== 0)
      els.splice(seed % els.length, 0, ...extra)
      const e = { ...d, elements: els }, l = layoutScript(e)
      expect(problems(e, l), `seed ${seed}`).toEqual([])
      expect(new Set(labels(l)).size).toBe(l.pages.length)
    }
  })
  it('makes labels in order', () => {
    const used = new Set(['12', '13'])
    const next = (p: string) => { const n = insertLabel(p, used); used.add(n); return n }
    expect(next('12')).toBe('12A')
    expect(next('12A')).toBe('12B')
    expect(next('12')).toBe('12AA')
    expect(insertLabel('12Z', new Set())).toBe('12AA')
  })
})

describe('scene lengths', () => {
  it('measures in eighths, never less than one', () => {
    const a = el('scene', 'INT. A', { scene: {} }), b = el('scene', 'INT. B', { scene: {} }), c = el('scene', 'INT. C', { scene: {} })
    const d = docOf([a, el('action', linesOf(25)), b, c, el('action', linesOf(100))])
    const l = layoutScript(d), m = sceneLengths(d, l)
    expect(m.get(a.id)).toBe(4)
    expect(m.get(b.id)).toBe(1)
    expect(Math.abs([...m.values()].reduce((x, y) => x + y, 0) - l.eighths)).toBeLessThanOrEqual(2)
  })
  it('formats eighths', () => {
    expect([1, 8, 11, 0, 16].map(formatEighths)).toEqual(['1/8', '1', '1 3/8', '0', '2'])
    expect(columnsFor(docOf([]).styles.dialogue)).toBe(35)
  })
})
