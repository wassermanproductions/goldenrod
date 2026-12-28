/** Split view: the script fits its pane, and can sit beside itself. */
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

let dir: string, app: ElectronApplication, page: Page
const menu = (id: string) => app.evaluate(({ Menu }, id) => { Menu.getApplicationMenu()!.getMenuItemById(id)!.click() }, id)
test.beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'goldenrod-split-'))
  const path = join(dir, 'Ferry.fountain')
  writeFileSync(path, Array.from({ length: 12 }, (_, i) => `INT. FERRY DECK ${i + 1} - NIGHT\n\nThe rail is wet and the lamps along it have been out since the storm. Odile counts the ropes, loses her place, and starts over.\n`).join('\n'))
  app = await _electron.launch({ args: ['.'], cwd: resolve(import.meta.dirname, '../..'), env: { ...process.env as Record<string, string>, GOLDENROD_E2E: '1', GOLDENROD_USER_DATA: join(dir, 'user data'), GOLDENROD_DIALOG_PATH: path } })
  page = await app.firstWindow()
  await page.waitForSelector('.g-home')
  await menu('file.import')
  await expect(page.locator('.g-scene').first()).toBeVisible()
})
test.afterEach(async () => {
  const p = app.process()
  if (p.exitCode === null && p.signalCode === null) { const ended = new Promise(r => p.once('exit', r)); p.kill('SIGKILL'); await ended }
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
})
/** How far each pane's action lines run outside the pane, in pixels. */
const outside = () => page.evaluate(() => [...document.querySelectorAll('.gr-root')].map(root => {
  const box = root.getBoundingClientRect(), line = root.querySelector('.gr-line[data-type="action"]')!.getBoundingClientRect()
  return Math.max(0, box.left - line.left, line.right - (box.left + root.clientWidth))
}))
const scale = () => page.evaluate(() => +getComputedStyle(document.querySelector('.gr-zoom')!).zoom)

test('script text fits a narrow pane and grows back', async () => {
  expect(await scale()).toBe(1)
  await menu('view.split')
  await expect(page.locator('[data-pane="2"]')).toBeVisible()
  await expect.poll(async () => Math.max(...await outside())).toBeLessThan(1)
  expect(await scale()).toBeLessThan(1)
  await menu('view.split')
  await expect.poll(scale).toBe(1)
})
test('the script sits beside itself and both panes show the same edit', async () => {
  await menu('view.splitScript')
  const panes = page.locator('.gr-root')
  await expect(panes).toHaveCount(2)
  await expect.poll(async () => Math.max(...await outside())).toBeLessThan(1)
  await panes.nth(1).locator('.gr-line[data-type="action"]').first().click()
  await page.keyboard.type('Bell. ')
  await expect(panes.nth(0)).toContainText('Bell.')
  await menu('edit.undo')
  await expect(panes.nth(0)).not.toContainText('Bell.')
  await menu('view.cards')
  await expect(panes).toHaveCount(1)
  await expect(page.locator('.ic-cell').first()).toBeVisible()
})
