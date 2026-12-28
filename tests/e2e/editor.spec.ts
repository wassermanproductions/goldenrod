/** The script editor in the app's own Chromium, rendered offscreen. */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import react from '@vitejs/plugin-react'
import { createServer, type ViteDevServer } from 'vite'

let server: ViteDevServer, app: ElectronApplication, page: Page, base = ''
const errors: string[] = []

test.beforeAll(async () => {
  const data = mkdtempSync(join(tmpdir(), 'goldenrod-editor-'))
  server = await createServer({
    configFile: false, root: resolve('src/renderer'), cacheDir: join(data, 'vite'), resolve: { alias: { '@core': resolve('src/core') } },
    plugins: [react()], server: { host: '127.0.0.1', port: 0, hmr: false, watch: null }, logLevel: 'error',
  })
  await server.listen()
  base = `http://127.0.0.1:${(server.httpServer!.address() as { port: number }).port}/src/editor/harness/index.html`
  app = await _electron.launch({ args: [resolve('src/renderer/src/editor/harness/electron.cjs')], env: { ...process.env, HARNESS_URL: base, HARNESS_DATA: data } as Record<string, string> })
  page = await app.firstWindow()
  page.on('pageerror', e => errors.push(String(e.stack)))
})
test.afterAll(async () => { await app?.close(); await server?.close() })
test.afterEach(() => { expect(errors.splice(0)).toEqual([]) })

const open = async (query = '') => {
  await page.goto(base + query)
  await page.waitForFunction(() => (window as any).app?.getState().layout && document.querySelector('.gr-line'))
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await settle()
}
const settle = () => page.evaluate(() => new Promise<void>(r => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => r())), 90)))
/** Lines of a small script: [type, text or runs]. */
const load = async (specs: [string, string | object[], object?][], doc: object = {}) => {
  await page.evaluate(({ specs, doc }) => {
    const w = window as any
    const elements = specs.map(([type, t, x]: any) => ({ id: 'e' + Math.random().toString(36).slice(2), type, runs: typeof t === 'string' ? (t ? [{ text: t }] : []) : t, ...(type === 'scene' ? { scene: {} } : {}), ...x }))
    w.app.getState().load(w.core.newDocument({ elements, ...doc }), null)
  }, { specs, doc })
  await settle()
}
const caret = (index: number, offset = 9999) => page.evaluate(([i, o]) => {
  const { view } = (window as any).__editor
  view.caretAt((window as any).app.getState().doc.elements[i].id, o); view.focus()
}, [index, offset])
const lines = async (): Promise<string[]> => { await settle(); return page.evaluate(() => { const s = (window as any).app.getState(); s.editor.flush(); return (window as any).app.getState().doc.elements.map((e: any) => e.type + ':' + e.runs.map((r: any) => r.text).join('')) }) }
const press = async (...keys: string[]) => { for (const k of keys) await page.keyboard.press(k) }
const mismatches = () => page.evaluate(() => {
  const { view } = (window as any).__editor, s = (window as any).app.getState(), dom = view.domLines(), bad: unknown[] = []
  for (const e of s.doc.elements) if (dom.get(e.id) !== s.layout.lineCount.get(e.id)) bad.push([e.type, e.runs.map((r: any) => r.text).join(''), dom.get(e.id), s.layout.lineCount.get(e.id)])
  return bad
})
/** Distance, in rows, between where each page's first line is drawn and where its sheet puts it. */
const misplaced = () => page.evaluate(() => {
  const { view, ctl } = (window as any).__editor, L = (window as any).app.getState().layout, z = ctl.metrics.zoom
  const sheets = [...view.root.querySelectorAll('.gr-sheets > .gr-sheet')] as HTMLElement[]
  const bad: unknown[] = []
  for (const pb of view.root.querySelectorAll('.gr-pb') as NodeListOf<HTMLElement>) {
    const i = +pb.dataset.page!, first = L.pages[i].lines.find((l: any) => l.kind === 'text'), b = L.breaks[i - 1]
    if (pb.closest('.gr-col')) continue
    const space = b.offset > 0 ? 0 : first.type.spaceBefore
    const d = (pb.getBoundingClientRect().bottom - sheets[i].getBoundingClientRect().top) / z - ctl.metrics.top - (first.row - space) * ctl.metrics.line
    if (Math.abs(d) > 1) bad.push([i, d])
  }
  return { bad, breaks: view.root.querySelectorAll('.gr-pb').length }
})
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'

test.describe('paper', () => {
  for (const q of ['', '?mode=draft', '?zoom=1.1', '?zoom=0.75', '?zoom=1.37', '?big=1500'])
    test('screen lines equal laid out lines ' + q, async () => {
      await open(q)
      expect(await mismatches()).toEqual([])
      if (!q.includes('draft')) { const m = await misplaced(); expect(m.breaks).toBeGreaterThan(5); expect(m.bad).toEqual([]) }
    })

  test('hyphens, dashes, long words and full-width punctuation wrap like the layout', async () => {
    await open('?blank')
    const specs: [string, string | object[]][] = []
    for (let pad = 44; pad <= 62; pad++) {
      const lead = 'aaaa '.repeat(13).slice(0, pad - 1) + ' '
      for (const w of ['word--word', 'word--', 'wo---rd', 'well-known', 'a\u2014b']) {
        specs.push(['action', lead + w + ' end'])
        for (const cut of [5, 6]) specs.push(['action', [{ text: lead + w.slice(0, cut) }, { text: w.slice(cut) + ' end', b: true }].filter(r => r.text)])
      }
      specs.push(['dialogue', lead + 'x'.repeat(50)], ['action', lead + '\u300c\u4f60\u597d\u300d\uff0c\u518d\u89c1\u3002'])
    }
    await load(specs)
    expect(await mismatches()).toEqual([])
  })

  test('caret, clicks and copied text pass through a joined hyphen run', async () => {
    await open('?blank')
    await load([['action', [{ text: 'word-' }, { text: '-word', b: true }]]])
    expect(await page.locator('.gr-wj').count()).toBe(1)
    await caret(0, 0)
    const at = () => page.evaluate(() => (window as any).__editor.ctl.state.selection.head - 1)
    const seen = []
    for (let i = 0; i < 10; i++) { await press('ArrowRight'); await settle(); seen.push(await at()) }
    expect(seen).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    const hits = await page.evaluate(() => { const v = (window as any).__editor.view.view; return Array.from({ length: 10 }, (_, i) => { const a = v.coordsAtPos(1 + i, 1); return v.posAtCoords({ left: a.left + 2, top: (a.top + a.bottom) / 2 }).pos - 1 }) })
    expect(hits).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
    await caret(0, 6); await page.keyboard.type('x'); expect(await lines()).toEqual(['action:Word--xword'].map(s => s.replace('Word', 'word')))
    await press(mod + '+a')
    expect(await copied()).toMatchObject({ text: 'word--xword' })
  })

  test('numbers, (MORE), revision stars and colored paper', async () => {
    await open('?blank')
    const speech = Array.from({ length: 90 }, (_, i) => `Sentence number ${i} goes on.`).join(' ')
    await load([['scene', 'INT. A', { scene: { number: '7A' } }], ['character', 'IDA'], ['dialogue', [{ text: speech }, { text: ' New.', rev: 1 }]]], {
      numbering: { enabled: true, left: true, right: true, locked: true, start: 1 },
      revisions: { active: 1, mode: false, sets: [{ id: 1, name: 'Blue', color: '#1f6fd6', page: '#cfe3fb', mark: '*', date: '2026-02-01' }], showMarks: true, showColors: true, showPageColor: true },
    })
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('[data-num]')!, '::before').content)).toBe('"7A"')
    const cont = await page.locator('.gr-cont').allTextContents()
    expect(cont).toContain('(MORE)'); expect(cont).toContain("IDA (CONT'D)")
    expect(await page.locator('.gr-star').count()).toBe(1); expect(await page.locator('.gr-tint').count()).toBe(1)
    expect((await misplaced()).bad).toEqual([]); expect(await mismatches()).toEqual([])
  })

  test('an omitted scene shows one word and keeps its numbers', async () => {
    await open('?blank')
    await load([['action', 'x'], ['scene', 'EXT. A VERY LONG PIER WITH A NAME THAT WOULD WRAP TO TWO LINES - DAWN', { scene: { number: '13', omitted: [] } }], ['action', 'y']], { numbering: { enabled: true, left: true, right: true, locked: true, start: 1 } })
    expect(await mismatches()).toEqual([])
    expect(await page.locator('[data-omitted]').innerText()).toBe('OMITTED')
    const b = (await page.locator('.gr-omit').boundingBox())!; expect(b.width).toBeGreaterThan(b.height * 3)
  })

  test('struck text makes its sheet taller instead of spilling', async () => {
    await open('?blank')
    const change = { kind: 'del', author: 'A', at: '2026-01-01T00:00:00Z' }
    await load(Array.from({ length: 60 }, (_, i) => ['action', i === 3 ? [{ text: 'keep ' }, { text: 'gone and away '.repeat(30), change }] : 'Line ' + i] as [string, any]))
    await page.waitForTimeout(200)
    const gap = await page.evaluate(() => { const s = document.querySelectorAll('.gr-sheets > .gr-sheet')[1].getBoundingClientRect().top, b = document.querySelector('.gr-pb')!.getBoundingClientRect(); return { inside: b.bottom - s, above: s - b.top } })
    expect(gap.inside).toBeGreaterThan(60); expect(gap.above).toBeGreaterThan(90)
  })
})

/** Run a synthetic copy or cut, leaving the real clipboard alone. */
const copied = (type = 'copy') => page.evaluate(t => {
  const d = new DataTransfer()
  document.querySelector('.gr-script')!.dispatchEvent(new ClipboardEvent(t, { clipboardData: d, bubbles: true, cancelable: true }))
  return { text: d.getData('text/plain'), html: d.getData('text/html'), own: d.getData('application/x-goldenrod+json') }
}, type)
const paste = async (data: Record<string, string>) => {
  await page.evaluate(d => { const t = new DataTransfer(); for (const k in d) t.setData(k, d[k]); document.querySelector('.gr-script')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: t, bubbles: true, cancelable: true })) }, data)
  await page.waitForTimeout(250)
}

test.describe('writing', () => {
  test.beforeEach(() => open('?blank'))

  test('a page from nothing, keyboard only', async () => {
    await caret(0)
    await page.keyboard.type('int. ferry deck - dawn'); await press('Enter')
    await page.keyboard.type('gulls wheel. the engine coughs.'); await press('Enter', 'Tab')
    await page.keyboard.type('wren'); await press('Tab'); await page.keyboard.type('shouting'); await press('Enter')
    await page.keyboard.type('i said hold on!'); await press('Enter')
    await page.keyboard.type('cut to:'); await press('Enter'); await page.keyboard.type('ext. pier')
    expect(await lines()).toEqual(['scene:INT. FERRY DECK - DAWN', 'action:Gulls wheel. The engine coughs.', 'character:WREN', 'parenthetical:(shouting)', 'dialogue:I said hold on!', 'transition:CUT TO:', 'scene:EXT. PIER'])
    for (let i = 0; i < 60; i++) await press(mod + '+z')
    expect(await lines()).toEqual(['scene:'])
  })

  test('suggestions complete a cue, and never steal Return from finished text', async () => {
    await load([['character', 'MARGUERITE'], ['dialogue', 'Hi.'], ['action', '']])
    await caret(2); await press('Tab'); await settle(); await page.keyboard.type('mar'); await settle()
    const box = page.locator('.gr-pop')
    await expect(box).toBeVisible(); await expect(box).toHaveAttribute('role', 'listbox')
    await expect(page.locator('.gr-script')).toHaveAttribute('aria-activedescendant', /gr-pop/)
    await press('Enter'); expect((await lines()).slice(2)).toEqual(['character:MARGUERITE', 'dialogue:'])
    await load([['character', 'MAR'], ['dialogue', 'Hi.'], ['character', 'MARGUERITE'], ['dialogue', 'Yes.'], ['action', '']])
    await caret(4); await press('Tab'); await page.keyboard.type('mar'); await settle(); await press('Enter')
    expect((await lines()).slice(4)).toEqual(['character:MAR', 'dialogue:'])
    await press('Enter', 'Tab'); await page.keyboard.type('ma'); await settle(); await press('Escape'); await expect(box).toBeHidden(); await press('Enter')
    expect((await lines()).slice(5)).toEqual(['character:MA', 'dialogue:'])
  })

  test('a known place is finished text even when a longer one exists', async () => {
    await load([['scene', 'INT. BARN - DAY'], ['scene', 'INT. BARNYARD - DAY'], ['scene', '']])
    await caret(2); await page.keyboard.type('int. barn'); await settle(); await press('Enter')
    expect((await lines()).slice(2)).toEqual(['scene:INT. BARN', 'action:'])
  })

  test('suggestions stay on screen at the foot of the window', async () => {
    await load([...Array.from({ length: 70 }, () => ['action', 'x'] as [string, string]), ['transition', '']])
    await page.evaluate(() => { const r = document.querySelector('.gr-root')!; r.scrollTop = r.scrollHeight })
    await caret(70); await page.keyboard.type('c'); await settle()
    const b = (await page.locator('.gr-pop').boundingBox())!, h = await page.evaluate(() => [innerWidth, innerHeight])
    expect(b.y).toBeGreaterThanOrEqual(0); expect(b.y + b.height).toBeLessThanOrEqual(h[1]); expect(b.x + b.width).toBeLessThanOrEqual(h[0])
  })

  test('empty heading opens the element picker; shortcuts set types', async () => {
    await caret(0); await press('Enter'); await settle(); await expect(page.locator('.gr-pop')).toBeVisible(); await press('t'); expect(await lines()).toEqual(['transition:'])
    await press(mod + '+2'); await page.keyboard.type('hello'); await press(mod + '+5'); expect(await lines()).toEqual(['dialogue:Hello'])
    await press(mod + '+a', mod + '+b'); expect(await page.locator('.gr-script strong').textContent()).toBe('Hello')
  })

  test('copy keeps everything, paste reads screenplay text and cleans HTML', async () => {
    await load([['scene', 'INT. A', { scene: { color: '#aabbcc' } }], ['character', 'IDA'], ['dialogue', [{ text: 'So ' }, { text: 'loud', i: true }]], ['action', '']])
    await caret(0, 0); await page.evaluate(() => { const c = (window as any).__editor.ctl; c.run('edit.selectScene') })
    const c = await copied(); expect(c.html).toContain('<em>loud</em>')
    await caret(3); await paste({ 'application/x-goldenrod+json': c.own, 'text/plain': c.text })
    expect((await lines()).slice(3, 6)).toEqual(['scene:INT. A', 'character:IDA', 'dialogue:So loud'])
    expect(await page.evaluate(() => { const e = (window as any).app.getState().doc.elements; return [e[3].scene.color, e[5].runs[1].i, new Set(e.map((x: any) => x.id)).size === e.length] })).toEqual(['#aabbcc', true, true])
    await load([['action', '']]); await caret(0); await paste({ 'text/plain': 'EXT. QUAY - DAY\n\nFog.\n\nIDA\nWho is there?' })
    expect(await lines()).toEqual(['scene:EXT. QUAY - DAY', 'action:Fog.', 'character:IDA', 'dialogue:Who is there?'])
    await load([['action', '']]); await caret(0); await paste({ 'text/html': '<p onclick="x()">Fog <b>rolls</b><img src=x onerror="window.pwned=1"><script>window.pwned=1</script></p>' })
    expect(await lines()).toEqual(['action:Fog rolls']); expect(await page.evaluate(() => (window as any).pwned)).toBeUndefined()
  })

  test('dual dialogue, alternates and drawn columns', async () => {
    await load([['character', 'IDA'], ['dialogue', 'We should go now, all of us, together.'], ['character', 'OTTO'], ['dialogue', 'We should stay right here and wait it out.']])
    await caret(3); await press(mod + '+d'); await settle()
    const y = await page.locator('.gr-col').evaluateAll(c => c.map(x => Math.round(x.getBoundingClientRect().top))); expect(y).toHaveLength(2); expect(y[0]).toBe(y[1])
    expect(await mismatches()).toEqual([])
    await press(mod + '+d'); await settle(); expect(await page.locator('.gr-col').count()).toBe(0)
    await press(mod + '+Shift+l'); await page.keyboard.type('go.'); await settle(); await expect(page.locator('.gr-alt span')).toHaveText('2/2')
    await page.locator('.gr-alt-b').first().click(); expect((await lines())[3]).toBe('dialogue:We should stay right here and wait it out.')
  })

  test('changes made elsewhere arrive, keep the caret, and undo', async () => {
    await load([['scene', 'INT. A'], ['action', 'one two'], ['action', 'three']]); await caret(1, 4)
    await page.evaluate(() => (window as any).app.getState().update((d: any) => ({ ...d, elements: [d.elements[2], d.elements[0], d.elements[1]] })))
    await page.keyboard.type('X'); expect(await lines()).toEqual(['action:three', 'scene:INT. A', 'action:one Xtwo'])
    await press(mod + '+z', mod + '+z'); expect(await lines()).toEqual(['scene:INT. A', 'action:one two', 'action:three'])
  })

  test('tracking, notes, tags and find through the published handle', async () => {
    await load([['action', 'The brass key turns. The key sticks.']], { trackChanges: true, author: 'Ana', notes: [{ id: 'n1', title: 'Check', text: '', category: '', color: '#e05050', author: '', createdAt: '', updatedAt: '', resolved: false }] })
    await caret(0); await press('Backspace', 'Backspace'); await page.keyboard.type('!'); await settle()
    const r = await page.evaluate(() => {
      const e = (window as any).app.getState().editor, out: any = { changes: e.changes().map((c: any) => c.kind + c.text) }
      e.resolveChange('all', false); out.after = e.changes().length
      out.find = e.find({ text: 'key', matchCase: false, wholeWord: false, regex: false, types: null }); out.next = e.findStep(1); out.wrap = e.findStep(1)
      out.bad = e.find({ text: '(', matchCase: false, wholeWord: false, regex: true, types: null }).error
      e.find({ text: 'key', matchCase: false, wholeWord: false, regex: false, types: null }); out.note = e.addNote('n1')
      return out
    })
    expect(r).toMatchObject({ after: 0, find: { count: 2, index: 1 }, next: { index: 2 }, wrap: { index: 1 }, note: true }); expect(r.changes.sort()).toEqual(['dels.', 'ins!']); expect(r.bad).toBeTruthy()
    expect(await lines()).toEqual(['action:The brass key turns. The key sticks.'])
    await page.locator('.gr-note').click(); await settle()
    expect(await page.evaluate(() => { const s = (window as any).app.getState(); return [s.selection.noteId, s.prefs.navTab] })).toEqual(['n1', 'notes'])
  })

  test('input methods compose undisturbed, then headings settle into capitals', async () => {
    await caret(0); await page.keyboard.type('int. ')
    const cdp = await page.context().newCDPSession(page)
    for (const t of ['c', 'ca', 'caf', 'caf\u00e9']) { await cdp.send('Input.imeSetComposition', { text: t, selectionStart: t.length, selectionEnd: t.length }); await settle() }
    expect(await page.locator('.gr-line').first().textContent()).toBe('INT. caf\u00e9')
    await cdp.send('Input.insertText', { text: 'caf\u00e9' }); await page.waitForTimeout(120)
    expect(await lines()).toEqual(['scene:INT. CAF\u00c9'])
    await page.keyboard.type(' - day'); expect(await lines()).toEqual(['scene:INT. CAF\u00c9 - DAY'])
  })

  test('Escape then Tab leaves the script', async () => {
    await caret(0); await press('Escape', 'Tab'); expect(await page.evaluate(() => document.activeElement?.classList.contains('gr-script'))).toBe(false); expect(await lines()).toEqual(['scene:'])
  })

  test('new scenes are numbered while numbering is on', async () => {
    await load([['scene', 'INT. A'], ['action', 'x'], ['scene', 'INT. B']], { numbering: { enabled: true, left: true, right: true, locked: false, start: 1 } })
    await caret(1); await press(mod + '+Shift+Enter'); await page.keyboard.type('ext. c'); await lines(); await settle()
    expect(await page.locator('[data-num]').evaluateAll(n => n.map(x => (x as HTMLElement).dataset.num))).toEqual(['1', '2', '3'])
  })
})

test('split panes share text and history but not scroll', async () => {
  await open('?split')
  const roots = page.locator('.gr-script'); expect(await roots.count()).toBe(2)
  await caret(3); const before = await page.locator('.gr-root').first().evaluate(e => e.scrollTop)
  await page.keyboard.type('Zebra'); await settle()
  for (const i of [0, 1]) expect(await roots.nth(i).textContent()).toContain('Zebra')
  const st = await page.locator('.gr-root').evaluateAll(r => r.map(e => e.scrollTop)); expect(Math.min(...st)).toBeLessThanOrEqual(before + 1)
})

test('typewriter and focus', async () => {
  await open()
  await page.evaluate(() => { const s = (window as any).app.getState(); s.setPrefs({ typewriter: true }); s.set({ focus: true }) })
  await caret(80); await page.keyboard.type('So'); await settle()
  const at = await page.evaluate(() => { const { view } = (window as any).__editor, c = view.view.coordsAtPos(view.view.state.selection.head), r = view.root.getBoundingClientRect(); return ((c.top + c.bottom) / 2 - r.top) / r.height })
  expect(Math.abs(at - 0.45)).toBeLessThan(0.03); expect(await page.locator('.gr-now').count()).toBe(1)
})

test('typing stays quick in a feature-length script', async () => {
  await open('?big=3200')
  await caret(1600); await settle()
  const cdp = await page.context().newCDPSession(page); await cdp.send('Performance.enable')
  const script = async () => (await cdp.send('Performance.getMetrics')).metrics.find(m => m.name === 'ScriptDuration')!.value
  const text = ' and rain keeps falling on dark roofs'
  const a = await script(); for (const ch of text) { await page.keyboard.type(ch); await page.waitForTimeout(40) } await settle()
  const ms = (await script() - a) * 1000 / text.length
  console.log(`script time per key, ${await page.evaluate(() => (window as any).app.getState().layout.pages.length)} pages: ${ms.toFixed(1)} ms`)
  // Shared build machines are several times slower than a writer's computer.
  expect(ms).toBeLessThan(process.env.CI ? 60 : 16)
})
