/**
 * The planning views, driven like a writer would. Runs in the built desktop app
 * (`npm run build`), or against a page that exposes the store as `window.__app`
 * when GOLDENROD_BOARD_URL is set.
 */
import { _electron, chromium, expect, test, type Browser, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { el, newDocument, type ScriptDocument } from '../../src/core/model'
import { endApp, removeDir } from '../fixtures/electron'

const root = resolve(import.meta.dirname, '../..')
const url = process.env.GOLDENROD_BOARD_URL
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
let app: ElectronApplication | null = null
let browser: Browser | null = null
let page: Page
let dir = ''
const errors: string[] = []

const beat = (id: string, title: string, x: number, y: number, extra = {}) => ({ id, title, text: '', color: '#e0a526', x, y, w: 232, h: 148, ...extra })
function script(): ScriptDocument {
  const scene = (id: string, heading: string, summary: string) => [
    { ...el('scene', heading, { scene: { summary } }), id }, el('action', `${summary} `.repeat(30)),
    el('character', 'MARA'), el('dialogue', 'We said we would not come back.'), el('character', 'JONAH (O.S.)'), el('dialogue', 'And yet.'),
  ]
  return newDocument({
    title: 'Board test',
    elements: [{ ...el('act', 'ACT ONE'), id: 'act1' }, ...scene('s1', 'INT. HOUSE - DAY', 'They arrive.'), ...scene('s2', 'EXT. YARD - NIGHT', 'They argue.'),
      { ...el('act', 'ACT TWO'), id: 'act2' }, ...scene('s3', 'INT. BARN - DAY', 'They dig.'), ...scene('s4', 'EXT. ROAD - DAWN', 'They leave.')],
    beats: [beat('a', 'Arrival', 0, 0), beat('b', 'Argument', 300, 0, { page: 2 }), beat('c', 'Digging', 0, 240)],
    outline: [{ id: 'o1', laneId: 'acts', title: 'Setup', text: '', color: '#e0a526', start: 0, end: 10 }, { id: 'o2', laneId: 'acts', title: 'Conflict', text: '', color: '#5b8def', start: 10, end: 20 }],
    goals: { dailyPages: 3, dailyWords: 0, dailyMinutes: 0, targetPages: 40 },
  })
}
const doc = () => page.evaluate(() => (window as any).__app.getState().doc) as Promise<ScriptDocument>
const state = (fn: string) => page.evaluate(f => (0, eval)(`(${f})`)((window as any).__app.getState()), fn)
const undo = () => page.evaluate(() => (window as any).__app.getState().undoDoc())
async function open(view: string, split: string | null = null) {
  await page.evaluate(([d, v, s]) => {
    const store = (window as any).__app
    store.getState().load(d, null)
    store.getState().set({ view: v, split: s, dialog: null, toasts: [] })
  }, [script(), view, split] as const)
}
const box = async (l: Locator) => (await l.boundingBox())!
async function drag(from: { x: number; y: number }, to: { x: number; y: number }, up = true) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 })
  await page.mouse.move(to.x, to.y, { steps: 4 })
  await page.waitForTimeout(60)
  if (up) await page.mouse.up()
}
const card = (id: string) => page.locator(`[data-beat="${id}"]`)

test.beforeAll(async () => {
  if (url) {
    browser = await chromium.launch({ channel: 'chrome' })
    page = await browser.newPage({ viewport: { width: 1280, height: 820 } })
    await page.goto(url)
  } else {
    dir = mkdtempSync(join(tmpdir(), 'goldenrod-board-'))
    app = await _electron.launch({ args: ['.'], cwd: root, env: { ...process.env as Record<string, string>, GOLDENROD_E2E: '1', GOLDENROD_USER_DATA: dir } })
    page = await app.firstWindow()
    if (process.env.SMALL_WINDOW) await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1024, 700))
    await page.waitForLoadState('load')
    // The packaged page only exposes its store when asked to.
    await page.goto(`${page.url().split('?')[0]}?test`)
  }
  page.on('pageerror', e => errors.push(e.message))
  await page.waitForFunction(() => !!(window as any).__app)
})
test.afterAll(async () => {
  await browser?.close()
  if (app) await endApp(app.process())
  if (dir) removeDir(dir)
})
test.afterEach(() => { expect(errors.splice(0)).toEqual([]) })

test.describe('beat board', () => {
  test.beforeEach(async () => { await open('board'); await expect(card('a')).toBeVisible() })

  test('creates by double-click, types, and undoes in one step', async () => {
    const desk = await box(page.locator('.bb-desk'))
    await page.mouse.dblclick(desk.x + 30, desk.y + desk.height - 40)
    await page.keyboard.type('New idea')
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await doc()).beats.map(b => b.title)).toEqual(['Arrival', 'Argument', 'Digging', 'New idea'])
    await undo(); await undo()
    expect((await doc()).beats).toHaveLength(3)
  })
  test('edits an existing beat by double-click', async () => {
    await card('b').dblclick()
    await page.keyboard.type(' grows')
    await page.keyboard.press('Tab')
    await page.keyboard.type('They shout.')
    await page.keyboard.press('Escape')
    await expect.poll(async () => (await doc()).beats[1]).toMatchObject({ title: 'Argument grows', text: 'They shout.' })
    await expect(card('b').locator('textarea')).toHaveCount(0)
    expect((await doc()).beats).toHaveLength(3)
  })
  test('takes a wrapping flow line through the gutter with one arrowhead', async () => {
    await page.evaluate(() => (window as any).__app.getState().update((d: any) => {
      const [a, b, c] = d.beats
      return { ...d, beats: [{ ...a, x: 0, y: 0 }, { ...b, x: 260, y: 0 }, { ...c, x: 0, y: 176 }], flowLines: [{ id: 'f1', from: 'b', to: 'c', label: '', color: '#e0a526' }] }
    }))
    const line = page.locator('.bb-line')
    await expect(line).toHaveCount(1)
    const d = await line.locator('path').evaluateAll(ps => ps.map(p => p.getAttribute('d') ?? ''))
    const run = d.find(x => x.includes('Q'))!
    // Ends on the top edge of the lower card, near its middle (lines sharing a gutter sit 4px apart), and never bends into a curve behind it.
    expect(run).toMatch(/L(112|116|120) 176$/)
    expect(run).not.toContain('C')
  })
  test('drags a selection as one undo step and nudges with arrows', async () => {
    await card('a').click()
    await card('b').click({ modifiers: ['Shift'] })
    const b = await box(card('b')), z = b.width / 232
    await drag({ x: b.x + 60, y: b.y + 60 }, { x: b.x + 60 + 100 * z, y: b.y + 60 + 90 * z })
    const moved = (await doc()).beats
    expect(Math.abs(moved[0].x - 100)).toBeLessThan(12)
    expect(moved[1].x - moved[0].x).toBe(300)
    expect(moved[2].x).toBe(0)
    await undo()
    expect((await doc()).beats[0].x).toBe(0)
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    expect((await doc()).beats.map(x => x.x)).toEqual([16, 316, 0])
    await undo()
    expect((await doc()).beats[0].x).toBe(0)
  })
  test('connects cards from an edge, labels and deletes the line', async () => {
    await card('a').hover()
    await drag(await center(card('a').locator('[data-port=bottom]')), await center(card('c')))
    expect((await doc()).flowLines).toMatchObject([{ from: 'a', to: 'c' }])
    await page.getByRole('textbox', { name: 'Connection label' }).fill('because')
    await expect(page.locator('.bb-label')).toHaveText('because')
    await page.getByRole('button', { name: 'Delete connection' }).click()
    expect((await doc()).flowLines).toHaveLength(0)
  })
  test('selects with a marquee, copies, pastes, duplicates and deletes by keyboard', async () => {
    const a = await box(card('a')), b = await box(card('b'))
    await drag({ x: a.x - 20, y: a.y - 20 }, { x: b.x + 40, y: b.y + 40 })
    await expect(page.locator('.bb-card[data-selected]')).toHaveCount(2)
    await page.keyboard.press(`${mod}+c`)
    await page.keyboard.press(`${mod}+v`)
    await expect.poll(async () => (await doc()).beats.length).toBe(5)
    await page.keyboard.press(`${mod}+d`)
    expect((await doc()).beats).toHaveLength(7)
    await page.keyboard.press('Delete')
    expect((await doc()).beats).toHaveLength(5)
    await page.keyboard.press(`${mod}+a`)
    await page.keyboard.press('Backspace')
    expect((await doc()).beats).toHaveLength(0)
  })
  test('zooms at the pointer and pans', async () => {
    const before = await box(card('a'))
    const at = { x: before.x + 30, y: before.y + 30 }
    await page.mouse.move(at.x, at.y)
    await page.keyboard.down('Control'); await page.mouse.wheel(0, -120); await page.keyboard.up('Control')
    await expect.poll(async () => (await box(card('a'))).width).toBeGreaterThan(before.width * 1.1)
    const after = await box(card('a'))
    expect(Math.abs((at.x - after.x) / after.width - 30 / before.width)).toBeLessThan(0.02)
    await page.mouse.wheel(0, 100)
    await expect.poll(async () => Math.round((await box(card('a'))).y - after.y)).toBe(-100)
  })
  test('resizes from the corner and accepts a pasted image', async () => {
    await card('c').hover()
    const c = await center(card('c').locator('[data-corner]')), z = (await box(card('c'))).width / 232
    await drag(c, { x: c.x + 80 * z, y: c.y + 40 * z })
    const r = (await doc()).beats[2]
    expect(r.w).toBeGreaterThan(290); expect(r.h).toBeGreaterThan(170)
    await page.locator('.bb-desk').evaluate(async desk => {
      const cv = Object.assign(document.createElement('canvas'), { width: 2400, height: 1200 })
      cv.getContext('2d')!.fillRect(0, 0, 2400, 1200)
      const blob = await new Promise<Blob>(ok => cv.toBlob(b => ok(b!), 'image/png'))
      const data = new DataTransfer(); data.items.add(new File([blob], 'x.png', { type: 'image/png' }))
      desk.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    })
    await expect(card('c').locator('img')).toBeVisible()
    expect(await card('c').locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1200)
  })
  test('sends a beat to the script, then updates the same scene', async () => {
    await card('b').click()
    const send = page.getByRole('toolbar', { name: 'Selected beats' }).getByRole('button', { name: 'Send to', exact: true })
    await send.click()
    await page.locator('.pl-panel').getByRole('button', { name: 'New scene' }).click()
    let d = await doc()
    const made = d.elements.find(e => e.id === d.beats[1].sceneId)!
    expect(made.runs[0].text).toBe('ARGUMENT')
    await send.click()
    await page.getByRole('button', { name: /^Update scene/ }).click()
    d = await doc()
    expect(d.elements.filter(e => e.type === 'scene')).toHaveLength(5)
  })
  test('drops a beat into the outline in split view', async () => {
    await open('board', 'outline')
    const lane = page.locator('.ot-row[data-lane="beats"]')
    await expect(lane).toBeVisible()
    await page.getByRole('button', { name: 'Fit everything' }).click()
    await page.waitForTimeout(350)
    const l = await box(lane)
    const x = Math.min(l.x + 420, (await box(page.locator('.ot-scroll'))).x + (await box(page.locator('.ot-scroll'))).width - 60)
    await drag(await center(card('a')), { x, y: l.y + 20 }, false)
    await expect(page.locator('.ot-preview')).toBeVisible()
    await page.mouse.up()
    const d = await doc()
    expect(d.outline).toHaveLength(3)
    expect(d.outline[2]).toMatchObject({ laneId: 'beats', beatId: 'a', title: 'Arrival' })
    expect(d.beats[0].x).toBe(0)
  })
})
const center = async (l: Locator) => { const b = await box(l); return { x: b.x + b.width / 2, y: b.y + b.height / 2 } }

test.describe('outline timeline', () => {
  test.beforeEach(async () => { await open('outline'); await expect(page.locator('[data-item=o1]')).toBeVisible() })
  const ppp = async () => (await box(page.locator('[data-item=o1]'))).width / 9.9

  test('draws the real script', async () => {
    await expect(page.locator('.ot-scene')).toHaveCount(4)
    await expect(page.locator('.ot-act')).toHaveCount(2)
  })
  test('stretches an item with ripple pushing the next one', async () => {
    await page.getByRole('button', { name: 'Ripple' }).click()
    const e = await center(page.locator('[data-item=o1] [data-edge=end]')), p = await ppp()
    await drag(e, { x: e.x + 5 * p, y: e.y })
    expect((await doc()).outline.map(o => [o.start, o.end])).toEqual([[0, 15], [15, 25]])
    await undo()
    expect((await doc()).outline.map(o => [o.start, o.end])).toEqual([[0, 10], [10, 20]])
    await page.getByRole('button', { name: 'Ripple' }).click()
  })
  test('moves an item between lanes, and by keyboard', async () => {
    const o = await center(page.locator('[data-item=o2]')), lane = await center(page.locator('.ot-row[data-lane=sequences]')), p = await ppp()
    await drag(o, { x: o.x + 6 * p, y: lane.y })
    expect((await doc()).outline[1]).toMatchObject({ laneId: 'sequences', start: 16, end: 26 })
    await page.locator('[data-item=o2]').focus()
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowUp')
    expect((await doc()).outline[1]).toMatchObject({ laneId: 'acts', start: 15, end: 25 })
  })
  test('adds, renames, reorders and deletes lanes', async () => {
    await page.getByRole('button', { name: 'Add lane' }).click()
    await page.waitForTimeout(80)
    await page.keyboard.type('Theme')
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await doc()).lanes.map(l => l.name)).toEqual(['Acts', 'Sequences', 'Beats', 'Theme'])
    await page.getByRole('button', { name: 'Reorder Theme' }).focus()
    await page.keyboard.press('ArrowUp')
    expect((await doc()).lanes[2].name).toBe('Theme')
    const g = await center(page.getByRole('button', { name: 'Reorder Theme' })), top = await box(page.locator('.ot-row[data-lane=acts]'))
    await drag(g, { x: g.x, y: top.y + 6 })
    expect((await doc()).lanes[0].name).toBe('Theme')
    await page.getByRole('button', { name: 'Theme options' }).click()
    await page.getByRole('button', { name: 'Delete lane' }).click()
    expect((await doc()).lanes).toHaveLength(3)
  })
  test('draws a new item on a lane and turns it into a scene', async () => {
    const lane = await box(page.locator('.ot-row[data-lane=beats]')), p = await ppp()
    await drag({ x: lane.x + 176 + 4 * p, y: lane.y + 20 }, { x: lane.x + 176 + 9 * p, y: lane.y + 20 })
    await page.keyboard.type('Midpoint')
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await doc()).outline[2]).toMatchObject({ laneId: 'beats', title: 'Midpoint', start: 4, end: 9 })
    await page.getByRole('button', { name: 'Add to script' }).click()
    await page.getByRole('button', { name: /^Scene at page/ }).click()
    expect((await doc()).elements.filter(e => e.type === 'scene')).toHaveLength(5)
  })
  test('renames an item by double-click', async () => {
    await page.locator('[data-item=o1]').dblclick()
    await page.keyboard.type('Beginning')
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await doc()).outline.map(o => o.title)).toEqual(['Beginning', 'Conflict'])
  })
  test('shows the whole title of a narrow item on hover and focus', async () => {
    await page.evaluate(() => (window as any).__app.getState().update((d: any) => ({ ...d, outline: [{ ...d.outline[0], title: 'An extraordinarily complicated disagreement', end: 2 }] })))
    const full = page.locator('.ot-full')
    await expect(full).toBeHidden()
    await page.locator('[data-item=o1]').hover()
    await expect(full).toBeVisible()
    await expect(full).toHaveText('An extraordinarily complicated disagreement')
    await page.mouse.move(5, 5)
    await expect(full).toBeHidden()
    await page.locator('[data-item=o1]').focus()
    await page.keyboard.press('Shift')
    await expect(full).toBeVisible()
  })
  test('opens a scene in the script', async () => {
    await page.locator('.ot-scene').nth(2).click()
    await expect.poll(() => state('s => s.view')).toBe('script')
  })
})

test.describe('index cards', () => {
  const cell = (id: string) => page.locator(`[data-scene="${id}"]`)
  const order = async () => (await doc()).elements.filter(e => e.type === 'scene' || e.type === 'act').map(e => e.id)
  test.beforeEach(async () => { await open('cards'); await expect(cell('s1')).toBeVisible() })

  test('shows scenes by act with their cast', async () => {
    await expect(page.locator('.ic-act h2')).toHaveText(['ACT ONE', 'ACT TWO'])
    await expect(cell('s1').locator('.ic-cast')).toHaveText('MaraJonah')
  })
  test('counts the cast that does not fit instead of clipping names', async () => {
    await page.evaluate(() => (window as any).__app.getState().update((d: any) => {
      const at = d.elements.findIndex((e: any) => e.id === 's2')
      const more = ['BARTHOLOMEW', 'CLEMENTINE', 'MAXIMILIAN', 'WILHELMINA'].flatMap((n, i) => [
        { ...d.elements[at + 2], id: `x${i}`, runs: [{ text: n }] }, { ...d.elements[at + 3], id: `y${i}` }])
      return { ...d, elements: [...d.elements.slice(0, at), ...more, ...d.elements.slice(at)] }
    }))
    const cast = cell('s1').locator('.ic-cast')
    await expect(cast.locator('[data-more] i')).toHaveText(/^(\+\d|\d cast)$/)
    await expect(cast.locator('[data-more]')).toHaveAttribute('title', /Wilhelmina/)
    await expect(cast.locator('.pl-sr')).toContainText('Wilhelmina')
    expect(await cast.locator('> span').evaluateAll(xs => xs.every(x => x.scrollWidth <= x.clientWidth + 1))).toBe(true)
    expect(await cast.evaluate(x => x.scrollWidth <= x.clientWidth + 1)).toBe(true)
  })
  test('drags a scene into another act and keeps act headings in place', async () => {
    const to = await box(cell('s3'))
    await drag(await center(cell('s1').locator('.ic-top')), { x: to.x + to.width - 20, y: to.y + 40 })
    expect(await order()).toEqual(['act1', 's2', 'act2', 's3', 's1', 's4'])
    await undo()
    expect(await order()).toEqual(['act1', 's1', 's2', 'act2', 's3', 's4'])
  })
  test('moves by keyboard', async () => {
    await cell('s1').locator('.ic-card').focus()
    await page.keyboard.press('Alt+ArrowRight')
    await page.waitForTimeout(50)
    expect(await order()).toEqual(['act1', 's2', 's1', 'act2', 's3', 's4'])
    await page.keyboard.press('Alt+ArrowRight')
    expect(await order()).toEqual(['act1', 's2', 'act2', 's3', 's1', 's4'])
  })
  test('edits a summary, filters, adds and deletes a scene', async () => {
    await cell('s2').locator('.ic-static').click()
    await page.keyboard.press(`${mod}+a`)
    await page.keyboard.type('It ends badly.')
    await page.keyboard.press('Escape')
    await expect.poll(async () => (await doc()).elements.find(e => e.id === 's2')!.scene!.summary).toBe('It ends badly.')
    await page.getByRole('searchbox', { name: 'Filter scenes' }).fill('badly')
    await expect(page.locator('.ic-cell')).toHaveCount(1)
    await page.getByRole('searchbox', { name: 'Filter scenes' }).fill('')
    await cell('s2').locator('.ic-card').press('n')
    await page.keyboard.type('int. cellar - night')
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await doc()).elements.filter(e => e.type === 'scene').map(e => e.runs[0]?.text)).toEqual(['INT. HOUSE - DAY', 'EXT. YARD - NIGHT', 'INT. CELLAR - NIGHT', 'INT. BARN - DAY', 'EXT. ROAD - DAWN'])
    await expect(page.locator('.ic-cell').filter({ hasText: 'CELLAR' }).locator('.ic-card')).toBeFocused()
    await page.keyboard.press('Delete')
    await expect.poll(order).toEqual(['act1', 's1', 's2', 'act2', 's3', 's4'])
  })
  test('prints one card per scene', async () => {
    await page.getByRole('button', { name: 'Print cards' }).click()
    const go = page.getByRole('button', { name: '4 on a page' })
    // The desktop bridge is frozen, so the printed page itself is only checked in a browser.
    if (!url) { await go.click(); await expect(page.getByText('could not be printed')).toHaveCount(0); return }
    await page.evaluate(() => { const w = window as any; w.goldenrod.print = async (html: string) => { w.__printed = html } })
    await go.click()
    await expect.poll(() => page.evaluate(() => ((window as any).__printed ?? '').match(/<article/g)?.length)).toBe(4)
  })
})

test.describe('insights', () => {
  test.beforeEach(async () => { await open('stats'); await expect(page.getByRole('heading', { name: 'Scene rhythm' })).toBeVisible() })
  test('reads bars by keyboard, shows a table twin and opens a scene', async () => {
    const chart = page.getByRole('group', { name: /^Scene lengths/ })
    await chart.focus()
    await page.keyboard.press('ArrowRight')
    await expect(chart.locator('.in-tip')).toContainText('INT. HOUSE - DAY')
    await expect(chart.getByRole('status')).toContainText('Scene 1')
    await page.getByRole('button', { name: 'Show Speaking share as a table' }).click()
    await expect(page.getByRole('region', { name: 'Speaking share, table' })).toContainText('Mara')
    await chart.focus()
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Enter')
    await expect.poll(() => state('s => s.view')).toBe('script')
  })
})
