/** Scripts from other software: open an older .fdr, send it on as .fdx, PDF, Word and Fountain, and open every one of those again. */
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { oldScript } from '../fixtures/fdr'

let dir: string, app: ElectronApplication, page: Page
const menu = (id: string) => app.evaluate(({ Menu }, id) => { Menu.getApplicationMenu()!.getMenuItemById(id)!.click() }, id)
const at = async (name: string) => { const p = join(dir, name); await app.evaluate((_e, v) => { process.env.GOLDENROD_DIALOG_PATH = v }, p); return p }
test.beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'goldenrod-exchange-'))
  writeFileSync(join(dir, 'Lamp.fdr'), oldScript())
  app = await _electron.launch({ args: ['.'], cwd: resolve(import.meta.dirname, '../..'), env: { ...process.env as Record<string, string>, GOLDENROD_E2E: '1', GOLDENROD_CONFIRM: '1', GOLDENROD_USER_DATA: join(dir, 'user data') } })
  page = await app.firstWindow()
  await page.waitForSelector('.g-home')
})
test.afterEach(async () => {
  const p = app.process()
  if (p.exitCode === null && p.signalCode === null) { const ended = new Promise(r => p.once('exit', r)); p.kill('SIGKILL'); await ended }
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
})
const script = () => page.locator('.gr-line').evaluateAll(l => l.map(e => [e.getAttribute('data-type'), (e.textContent ?? '').replace(/\u200b|\ufeff/g, '').trim().toUpperCase()]).filter(x => x[1]))

test('an older .fdr goes out as .fdx, PDF, Word and Fountain, and every one comes back the same', async () => {
  await at('Lamp.fdr'); await menu('file.import')
  await expect(page.locator('.g-scene')).toHaveCount(2)
  const original = await script()
  expect(original).toHaveLength(8)
  const made: string[] = []
  for (const [label, name] of [['Screenplay exchange (.fdx)', 'out.fdx'], ['PDF', 'out.pdf'], ['Word document', 'out.docx'], ['Fountain', 'out.fountain']]) {
    const path = await at(name)
    await menu('file.export')
    const box = page.locator('.g-dialog')
    await box.getByRole('radio', { name: label, exact: true }).click()
    await box.getByRole('button', { name: 'Export…' }).click()
    await expect(box).toHaveCount(0)
    await expect.poll(() => existsSync(path) && readFileSync(path).length > 200).toBe(true)
    made.push(name)
  }
  expect(readFileSync(join(dir, 'out.pdf')).subarray(0, 5).toString()).toBe('%PDF-')
  for (const name of made) {
    await at(name); await menu('file.import')
    await expect(page.locator('.g-doc-state')).toContainText(name)
    await expect.poll(script, { message: name }).toEqual(original)
  }
})
