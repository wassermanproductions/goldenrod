/** Templates of one's own, outline text, custom elements, inserting scripts and full title pages. */
import { expect, test, _electron } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { endApp, removeDir } from '../fixtures/electron'

const root = resolve(import.meta.dirname, '../..')
let dir: string, app: ElectronApplication | null = null, page: Page
const errors: string[] = []

async function launch() {
  app = await _electron.launch({ args: ['.'], cwd: root, env: { ...process.env as Record<string, string>, GOLDENROD_E2E: '1', GOLDENROD_USER_DATA: join(dir, 'user data') } })
  page = await app.firstWindow()
  await page.waitForLoadState('load')
  await page.goto(`${page.url().split('?')[0]}?test`)
  page.on('pageerror', e => errors.push(String(e.stack ?? e)))
  await page.waitForFunction(() => !!(window as any).__app)
  await page.waitForSelector('.g-home, .g-titlebar')
}
async function kill() { const p = app?.process(); app = null; if (p) await endApp(p) }
const menu = (id: string) => app!.evaluate(({ Menu }, id) => { Menu.getApplicationMenu()!.getMenuItemById(id)!.click() }, id)
const pick = (path: string, confirm = '0') => app!.evaluate((_e, [p, c]) => { process.env.GOLDENROD_DIALOG_PATH = p; process.env.GOLDENROD_CONFIRM = c }, [path, confirm])
const press = async (...keys: string[]) => { for (const k of keys) await page.keyboard.press(k) }
const script = () => page.locator('.ProseMirror').first()
const dialog = () => page.getByRole('dialog')
const doc = () => page.evaluate(() => { const g = (window as any).__app; g.getState().editor?.flush(); return JSON.parse(JSON.stringify(g.getState().doc)) })
const lines = async () => (await doc()).elements.map((e: any) => `${e.type}:${e.runs.map((r: any) => r.text).join('')}`) as string[]
async function blank() { await page.getByRole('button', { name: 'New script' }).click(); await expect(script()).toBeFocused() }
async function write(text: string) { for (const c of text) await (c === '\n' ? press('Enter') : c === '\t' ? press('Tab') : page.keyboard.type(c)) }
/** Pictures for a person to look at, only when a folder is named. */
async function shot(name: string) {
  const to = process.env.GOLDENROD_SHOTS
  if (!to) return
  for (const theme of ['light', 'dark']) {
    await page.evaluate(t => (window as any).__app.getState().setPrefs({ theme: t }), theme)
    await page.waitForTimeout(250)
    await page.screenshot({ path: join(to, `${name}-${theme}.png`) })
  }
}

test.beforeEach(async () => { errors.length = 0; dir = mkdtempSync(join(tmpdir(), 'goldenrod-content-')); await launch() })
test.afterEach(async () => { await kill(); removeDir(dir); expect(errors).toEqual([]) })

test('a script is saved as a template, starts others, and can be renamed, shared and deleted', async () => {
  await blank(); await write('int. pier - day\nGulls.')
  await page.evaluate(() => (window as any).__app.getState().update((d: any) => ({ ...d, styles: { ...d.styles, action: { ...d.styles.action, left: 2 } }, macros: [{ id: 'm', trigger: 'gg', text: 'Gulls' }] })))
  await menu('file.saveTemplate')
  await dialog().getByLabel('Name').fill('Harbor'); await dialog().getByLabel('Include the script’s text').check(); await dialog().getByLabel('Use for new scripts').check()
  await shot('save-template')
  await press('Enter'); await expect(dialog()).toHaveCount(0)
  await app!.evaluate(() => { process.env.GOLDENROD_CONFIRM = '1' })
  await menu('file.new')
  await expect.poll(lines).toEqual(['scene:INT. PIER - DAY', 'action:Gulls.'])
  let d = await doc(); expect(d.styles.action.left).toBe(2); expect(d.macros[0].text).toBe('Gulls')

  await menu('file.newTemplate')
  const card = dialog().getByRole('button', { name: /^Harbor/ })
  await card.click(); await expect(dialog().getByLabel('Use for new scripts')).toBeChecked()
  await shot('templates')
  const name = dialog().getByRole('textbox', { name: 'Template name' })
  await name.fill('Harbor pilot'); await name.press('Enter')
  await expect(dialog().getByRole('button', { name: /^Harbor pilot/ })).toBeVisible()
  const out = join(dir, 'shared.json')
  await pick(out); await dialog().getByRole('button', { name: 'Export…' }).click(); await expect.poll(() => existsSync(out)).toBe(true)
  expect(JSON.parse(readFileSync(out, 'utf8')).name).toBe('Harbor pilot')
  await dialog().getByRole('button', { name: 'Import a template…' }).click()
  await expect(dialog().getByRole('button', { name: /^Harbor pilot 2/ })).toHaveAttribute('aria-pressed', 'true')
  await app!.evaluate(() => { process.env.GOLDENROD_CONFIRM = '1' })
  await dialog().getByRole('button', { name: 'Delete…' }).click(); await expect(dialog().getByRole('button', { name: /^Harbor pilot 2/ })).toBeVisible()
  await app!.evaluate(() => { process.env.GOLDENROD_CONFIRM = '0' })
  await dialog().getByRole('button', { name: 'Delete…' }).click(); await expect(dialog().getByRole('button', { name: /^Harbor pilot 2/ })).toHaveCount(0)
  await press('Escape'); await app!.evaluate(() => { process.env.GOLDENROD_CONFIRM = '1' })
  await menu('file.home')
  await expect(page.getByRole('heading', { name: 'My templates' })).toBeVisible()
  await shot('home-templates')
  await page.getByRole('button', { name: /^Harbor pilot/ }).click()
  await expect.poll(lines).toEqual(['scene:INT. PIER - DAY', 'action:Gulls.'])
})
