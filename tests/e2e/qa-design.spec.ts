/** Layout, contrast, keyboard reach and platform wording, checked in the running app. */
import { test, expect, _electron, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { COMMANDS, keysOn } from '../../src/core/commands'
import { removeDir } from '../fixtures/electron'

const root = resolve(import.meta.dirname, '../..')
let app: ElectronApplication, page: Page, dir: string
const errors: string[] = []
const command = (id: string) => app.evaluate(({ Menu }, id) => { Menu.getApplicationMenu()!.getMenuItemById(id)!.click() }, id)
const store = <T,>(fn: (s: any) => T) => page.evaluate(`(${fn})(window.__app.getState())`) as Promise<T>
const prefs = (p: object) => page.evaluate(p => (window as any).__app.getState().setPrefs(p), p)
const size = async (w: number, h: number) => {
  // Without a window manager, as on Linux build machines, a window does not take a new size.
  if (process.platform === 'linux') await (await page.context().newCDPSession(page)).send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
  else await app.evaluate(({ BrowserWindow }, [w, h]) => { const b = BrowserWindow.getAllWindows()[0]; b.setMinimumSize(200, 200); b.setContentSize(w, h) }, [w, h])
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(w)
}

test.beforeEach(async () => {
  errors.length = 0
  dir = mkdtempSync(join(tmpdir(), 'goldenrod-design-'))
  app = await _electron.launch({ args: ['.'], cwd: root, env: { ...process.env as Record<string, string>, GOLDENROD_E2E: '1', GOLDENROD_USER_DATA: join(dir, 'user data') } })
  page = await app.firstWindow()
  page.on('pageerror', e => errors.push(String(e)))
  await page.waitForLoadState('load')
  await page.goto(page.url().split('?')[0] + '?test')
  await page.waitForSelector('.g-home')
  await command('help.sample')
  await page.locator('.ProseMirror').waitFor()
})
test.afterEach(async () => {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => undefined)
  await app.close().catch(() => undefined)
  removeDir(dir)
  expect(errors).toEqual([])
})

/** Every piece of visible text that falls short of 4.5:1 against what is painted behind it. */
const faint = () => page.evaluate(() => {
  const g = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })!
  const seen = new Map<string, number[]>()
  const rgba = (c: string) => { if (!seen.has(c)) seen.set(c, read(c)); return seen.get(c)! }
  const read = (c: string) => { g.clearRect(0, 0, 1, 1); g.fillStyle = c; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255] }
  const over = (a: number[], b: number[]) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1)
  const lum = (c: number[]) => { const [r, gr, b] = c.map(v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * gr + 0.0722 * b }
  const out: string[] = []
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (walk.nextNode()) {
    const text = walk.currentNode.textContent!.trim(), e = walk.currentNode.parentElement!, r = e.getBoundingClientRect()
    if (!text || !r.width || r.bottom < 0 || r.top > innerHeight || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || e.closest('.ProseMirror, :disabled, [aria-disabled=true], .pl-sr')) continue
    const layers: number[][] = []
    let image = false
    for (let n: Element | null = e; n; n = n.parentElement) { const c = getComputedStyle(n); if (c.backgroundImage !== 'none') image = true; const b = rgba(c.backgroundColor); if (b[3]) layers.push(b); if (b[3] === 1) break }
    if (image) continue
    const back = layers.reverse().reduce((under, l) => over(l, under), [255, 255, 255, 1])
    const a = lum(over(rgba(getComputedStyle(e).color), back)), b = lum(back)
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
    if (ratio < 4.45) out.push(`${ratio.toFixed(2)} ${text.slice(0, 30)}`)
  }
  return out
})

test('text is readable in every view and theme', async () => {
  test.slow()
  await prefs({ inspector: true })
  for (const theme of ['light', 'dark', 'midnight']) {
    await prefs({ theme })
    for (const view of ['script', 'cards', 'board', 'outline', 'stats']) {
      await command('view.' + view)
      await expect.poll(faint, { message: `${view} in ${theme}`, timeout: 20000 }).toEqual([])
    }
  }
})

test('panels sit beside the script and nothing leaves a small window', async () => {
  await prefs({ inspector: true })
  await size(980, 640)
  const box = async (s: string) => (await page.locator(s).boundingBox())!
  const main = await page.locator('.g-main').evaluate(m => [...m.children].map(c => { const r = c.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)] }))
  for (let i = 1; i < main.length; i++) expect(main[i][0]).toBeGreaterThanOrEqual(main[i - 1][1] - 1)
  expect((await box('[data-side=right]')).width).toBeLessThan(300)

  // At 200 percent on a laptop the window is this narrow.
  await size(720, 450)
  const lost = await page.locator('.g-toolbar button, .g-titlebar button').evaluateAll(l => l.filter(b => { const r = b.getBoundingClientRect(); return r.width > 0 && (r.right > innerWidth + 1 || r.left < 0) }).map(b => b.getAttribute('aria-label') || b.textContent))
  expect(lost).toEqual([])
  const tabs = await page.locator('[data-side=left] [role=tab]').evaluateAll(l => l.map(t => { const r = document.createRange(); r.selectNodeContents(t); const b = r.getBoundingClientRect(); return [b.left, b.right] }))
  expect(tabs.length).toBe(5)
  for (let i = 1; i < tabs.length; i++) expect(tabs[i][0]).toBeGreaterThanOrEqual(tabs[i - 1][1])
})

test('F6 moves between the parts of the window and back to the page', async () => {
  await page.locator('.ProseMirror').focus()
  const where = () => page.evaluate(() => { const e = document.activeElement!; return e.closest('.ProseMirror') ? 'page' : e.closest('.g-titlebar') ? 'title' : e.closest('.g-toolbar') ? 'tools' : e.closest('[data-side=left]') ? 'navigator' : e.closest('.g-status') ? 'status' : e.tagName })
  const seen: string[] = []
  for (let i = 0; i < 5; i++) { await page.keyboard.press('F6'); seen.push(await where()) }
  expect(seen).toEqual(['status', 'title', 'tools', 'navigator', 'page'])
  await page.keyboard.press('Shift+F6')
  expect(await where()).toBe('navigator')
})

test('the board keeps fitting its pane until the writer moves it', async () => {
  await command('view.board')
  const view = () => page.getByRole('button', { name: /^Zoom \d+ percent/ }).textContent()
  await size(1500, 900)
  await expect.poll(async () => parseInt((await view())!)).toBeGreaterThan(20)
  const wide = await view()
  await size(980, 640)
  await expect.poll(view).not.toBe(wide)
  await page.getByRole('button', { name: 'Zoom in' }).click()
  const chosen = await view()
  await size(1500, 900)
  await page.waitForTimeout(200)
  expect(await view()).toBe(chosen)
})

test('shortcuts leave AltGr to the keyboard outside macOS', async () => {
  // Ctrl+Alt is how Windows reports AltGr, which types letters on many keyboards.
  const keys = COMMANDS.flatMap(c => c.keys ? [keysOn(c.keys, false)] : [])
  expect(keys.filter(k => k.includes('CmdOrCtrl') && k.includes('Alt'))).toEqual([])
  expect(new Set(keys).size).toBe(keys.length)
  expect(keysOn('CmdOrCtrl+Alt+1', true)).toBe('CmdOrCtrl+Alt+1')
  const item = await app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.getMenuItemById('view.cards')!.accelerator)
  expect(item).toBe(process.platform === 'darwin' ? 'CmdOrCtrl+Alt+2' : 'Alt+Shift+2')
  expect(await store(s => s.view)).toBe('script')
})

test('nothing moves when the system asks for less motion', async () => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const view of ['script', 'cards', 'board', 'outline', 'stats']) {
    await command('view.' + view)
    expect(await page.evaluate(() => [...document.querySelectorAll('*')].filter(e => {
      const c = getComputedStyle(e)
      return Math.max(...c.transitionDuration.split(',').map(parseFloat)) > 0.02 || (c.animationName !== 'none' && parseFloat(c.animationDuration) > 0.02)
    }).map(e => e.className))).toEqual([])
  }
})
