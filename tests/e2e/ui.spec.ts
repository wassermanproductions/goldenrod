/**
 * The finished interface inside the real app: writing, files, every dialog and the prompts that protect work.
 * Needs a full build (`npm run build`). Commands go through the application menu, as they do for a writer.
 */
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { endApp, removeDir } from '../fixtures/electron'

const root = resolve(import.meta.dirname, '../..')
let dir: string, app: ElectronApplication | null = null, page: Page
const errors: string[] = []

async function launch() {
  app = await _electron.launch({ args: ['.'], cwd: root, env: { ...process.env as Record<string, string>, GOLDENROD_E2E: '1', GOLDENROD_USER_DATA: join(dir, 'user data') } })
  page = await app.firstWindow()
  page.on('pageerror', e => errors.push(String(e.stack ?? e)))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await page.waitForSelector('.g-home, .g-titlebar')
}
async function kill() {
  const a = app
  app = null
  if (!a) return
  await endApp(a.process())
}
const menu = (id: string) => app!.evaluate(({ Menu }, id) => { Menu.getApplicationMenu()!.getMenuItemById(id)!.click() }, id)
const env = (key: string, value: string) => app!.evaluate((_e, [k, v]) => { process.env[k!] = v }, [key, value])
/** The next open or save panel answers with this path. */
const file = async (name: string) => { const p = join(dir, name); await env('GOLDENROD_DIALOG_PATH', p); return p }
/** The next question is answered with this button. */
const answer = (n: number) => env('GOLDENROD_CONFIRM', String(n))
const dialog = () => page.locator('.g-dialog')
/** Menu commands arrive a moment later, so wait for the dialog before typing into it. */
const openDialog = async (id: string) => { await menu(id); await expect(dialog()).toBeVisible() }
const script = () => page.locator('.ProseMirror').first()
const state = (p: Page) => p.locator('.g-doc-state')
async function blank() {
  await page.getByRole('button', { name: 'New script' }).click()
  await expect(script()).toBeFocused()
}
async function write() {
  await blank()
  await menu('el.scene')
  await page.keyboard.type('INT. PUMP ROOM - NIGHT')
  await page.keyboard.press('Escape'); await page.keyboard.press('Enter')
  await page.keyboard.type('Water ticks from a loose valve.')
  await menu('el.action')
  await page.keyboard.press('Enter')
  await menu('el.character')
  await page.keyboard.type('OTTILIE')
  await page.keyboard.press('Escape'); await page.keyboard.press('Enter')
  await page.keyboard.type('It was dry on Tuesday.')
  await expect(script()).toContainText('It was dry on Tuesday.')
}
async function sample() { await menu('help.sample'); await expect(page.locator('.g-scene').first()).toBeVisible() }

test.beforeEach(async () => { errors.length = 0; dir = mkdtempSync(join(tmpdir(), 'goldenrod-ui-')); await launch() })
test.afterEach(async () => { await kill(); removeDir(dir) })

test('write, save, close and reopen', async () => {
  await write()
  await expect(state(page)).toContainText('Not saved')
  const path = await file('Pump Room.goldenrod')
  await menu('file.save')
  await expect(state(page)).toHaveText(/^Saved/)
  const saved = JSON.parse(readFileSync(path, 'utf8'))
  expect(saved.elements.map((e: any) => [e.type, e.runs.map((r: any) => r.text).join('')])).toEqual([
    ['scene', 'INT. PUMP ROOM - NIGHT'], ['action', 'Water ticks from a loose valve.'], ['character', 'OTTILIE'], ['dialogue', 'It was dry on Tuesday.']])
  await menu('file.close')
  await expect(page.locator('.g-recent')).toContainText('Pump Room')
  await page.locator('.g-recent').click()
  await expect(script()).toContainText('Water ticks from a loose valve.')
  await expect(state(page)).not.toContainText('Not saved')
  expect(errors).toEqual([])
})

test('a failed save says so and keeps the work marked unsaved', async () => {
  test.skip(process.platform === 'win32', 'folder permissions work differently')
  await write()
  const path = await file('Locked.goldenrod')
  await menu('file.save')
  await expect(state(page)).toHaveText(/^Saved/)
  await page.keyboard.type(' Twice.')
  chmodSync(dir, 0o500)
  try {
    await menu('file.save')
    await expect(page.getByRole('alert')).toContainText('Could not save')
    await expect(state(page)).toContainText('Not saved')
  } finally { chmodSync(dir, 0o700) }
  expect(readFileSync(path, 'utf8')).not.toContain('Twice.')
  await menu('file.save')
  await expect(state(page)).toHaveText(/^Saved/)
  expect(readFileSync(path, 'utf8')).toContain('Twice.')
})

test('closing asks once, and Cancel, Save and Don’t Save all do as they say', async () => {
  await write()
  await answer(2)
  await menu('file.close')
  await expect(script()).toContainText('Water ticks')
  const path = await file('Kept.goldenrod')
  await answer(0)
  await menu('file.close')
  await expect(page.locator('.g-home')).toBeVisible()
  expect(readFileSync(path, 'utf8')).toContain('Water ticks')
  await blank()
  await page.keyboard.type('Throw this away')
  await answer(1)
  await menu('file.close')
  await expect(page.locator('.g-home')).toBeVisible()
  await expect(page.getByText('Recovered work')).toHaveCount(0)
})

test('work survives a crash', async () => {
  await write()
  await expect.poll(() => existsSync(join(dir, 'user data')) && readdirSync(join(dir, 'user data'), { recursive: true }).some(f => /recover/i.test(String(f)) && /\.\w+$/.test(String(f))), { timeout: 12000 }).toBe(true)
  await kill()
  await launch()
  await page.getByRole('button', { name: 'Recover', exact: true }).click()
  await expect(script()).toContainText('It was dry on Tuesday.')
  await expect(state(page)).toContainText('Not saved')
})

test('undo belongs to whatever has the cursor', async () => {
  await sample()
  const find = page.getByPlaceholder('Find a scene')
  await find.click()
  await page.keyboard.type('salt')
  await expect(find).toHaveValue('salt')
  await menu('edit.undo')
  await expect(find).not.toHaveValue('salt')
  await expect(state(page)).toContainText('Not saved yet')
  await find.fill('')
  await openDialog('edit.goto')
  await page.keyboard.type('2'); await page.keyboard.press('Enter')
  await expect(page.locator('.g-status')).toContainText('Scene 2')
  await page.keyboard.press('End')
  await page.keyboard.type('XYLO')
  await expect(script()).toContainText('XYLO')
  await menu('edit.undo')
  await expect(script()).not.toContainText('XYLO')
})

test('exports every format and imports them back', async () => {
  test.slow()
  await write()
  for (const [label, ext] of [['Screenplay exchange (.fdx)', 'fdx'], ['Fountain', 'fountain'], ['Word document', 'docx'], ['Rich text', 'rtf'], ['Plain text', 'txt'], ['Web page', 'html'], ['Cork Board project', 'json'], ['Dialogue spreadsheet', 'csv'], ['PDF', 'pdf']] as const) {
    const path = await file(`out.${ext}`)
    await openDialog('file.export')
    await dialog().getByRole('radio', { name: label, exact: true }).click()
    await dialog().getByRole('button', { name: 'Export…' }).click()
    await expect(dialog(), ext).toHaveCount(0, { timeout: 20000 })
    const bytes = readFileSync(path)
    expect(bytes.length, ext).toBeGreaterThan(50)
    if (ext === 'pdf') expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
    if (ext === 'csv') expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
  }
  await answer(1)
  for (const ext of ['fdx', 'fountain', 'docx', 'txt', 'pdf']) {
    await file(`out.${ext}`)
    // The script that is open keeps its window, so each import arrives in a new one.
    const opened = app!.waitForEvent('window')
    await menu('file.import')
    page = await opened
    await expect(page.locator('.g-toast').filter({ hasText: `Imported out.${ext}` }), ext).toBeVisible({ timeout: 20000 })
    await expect(page.locator('.g-scene-h'), ext).toHaveText(/INT\. PUMP ROOM - NIGHT/)
    await expect(script(), ext).toContainText('It was dry on Tuesday.')
  }
  expect(errors).toEqual([])
})

test('a file that cannot be read is explained and leaves the script alone', async () => {
  await write()
  writeFileSync(join(dir, 'bad.pdf'), 'not a pdf')
  await file('bad.pdf')
  await menu('file.import')
  await expect(page.locator('.g-toast').filter({ hasText: 'bad.pdf' })).toBeVisible()
  await expect(script()).toContainText('Water ticks')
})

test('every dialog opens, holds focus and closes with Escape', async () => {
  await sample()
  for (const [id, title] of [
    ['file.newTemplate', 'New from template'], ['file.export', 'Export'], ['file.print', 'Print'], ['file.history', 'Snapshots and backups'], ['edit.goto', ''], ['edit.palette', ''],
    ['fmt.elements', 'Page and element styles'], ['fmt.headers', 'Headers, footers and watermark'], ['ins.titlePage', 'Title page'],
    ['tools.smart', 'Autocomplete lists'], ['tools.macros', 'Shortcuts and autocorrect'], ['tools.renameCharacter', 'Rename character'], ['tools.reports', 'Reports'], ['tools.compare', 'Compare scripts'],
    ['tools.goals', 'Writing goals'], ['tools.readAloud', 'Table read'], ['prod.sceneNumbers', 'Scene numbers'], ['prod.revisions', 'Revisions'],
    ['help.shortcuts', 'Keyboard shortcuts'], ['app.about', 'About Goldenrod'], ['app.settings', 'Settings']]) {
    await menu(id)
    await expect(dialog(), id).toBeVisible()
    if (title) await expect(dialog().getByRole('heading', { level: 2 }).first(), id).toHaveText(title)
    expect(await dialog().evaluate(d => d.contains(document.activeElement)), id).toBe(true)
    for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+Tab')
    expect(await dialog().evaluate(d => d.contains(document.activeElement)), id).toBe(true)
    await page.keyboard.press('Escape')
    await expect(dialog(), id).toHaveCount(0)
  }
  await expect(state(page)).toContainText('Not saved yet')
  expect(errors).toEqual([])
})

test('the review and format check bars open beside the script, hold focus and close with Escape', async () => {
  await sample()
  for (const [id, title] of [['tools.reformat', 'Format check'], ['prod.reviewChanges', 'Review changes']]) {
    await menu(id)
    const bar = page.getByRole('region', { name: title, exact: true })
    await expect(bar, id).toBeVisible()
    await expect(dialog(), id).toHaveCount(0)
    expect(await bar.evaluate(d => d.contains(document.activeElement)), id).toBe(true)
    await page.keyboard.press('Escape')
    await expect(bar, id).toHaveCount(0)
    await expect(page.locator('.ProseMirror').first(), id).toBeFocused()
  }
  expect(errors).toEqual([])
})

test('dialogs change the script', async () => {
  await sample()
  await openDialog('tools.renameCharacter')
  await page.keyboard.type('MARLOW'); await page.keyboard.press('Enter')
  await page.getByRole('tab', { name: 'People' }).click()
  await expect(page.locator('.g-panel')).toContainText('MARLOW')
  await page.getByRole('tab', { name: 'Scenes' }).click()

  await openDialog('ins.titlePage')
  await dialog().getByRole('textbox', { name: 'Title', exact: true }).fill('A NEW NAME')
  await dialog().getByRole('button', { name: 'Save title page' }).click()
  await expect(page.locator('.gr-title')).toContainText('A NEW NAME')

  await openDialog('file.history')
  await page.keyboard.type('Before notes'); await page.keyboard.press('Enter')
  await expect.poll(() => dialog().locator('.g-list input').first().inputValue()).toBe('Before notes')
  await page.keyboard.press('Escape')

  await openDialog('prod.sceneNumbers')
  await dialog().getByLabel('Start at').fill('10')
  await dialog().getByRole('button', { name: 'Apply' }).click()
  await expect(page.locator('.g-scene-n').first()).toHaveText('10')

  const csv = await file('scenes.csv')
  await openDialog('tools.reports')
  await dialog().getByRole('button', { name: 'Scenes', exact: true }).click()
  await dialog().getByRole('button', { name: 'Export CSV…' }).click()
  await expect.poll(() => existsSync(csv)).toBe(true)
  expect(readFileSync(csv, 'utf8').startsWith('\uFEFF')).toBe(true)
  await page.keyboard.press('Escape')
  expect(errors).toEqual([])
})

test('find and replace', async () => {
  await write()
  await menu('edit.find')
  await expect(page.getByLabel('Find', { exact: true })).toBeFocused()
  await page.keyboard.type('valve')
  await expect(page.locator('.g-find-n')).toHaveText('1 of 1')
  await page.getByLabel('Replace with').fill('gasket')
  await page.getByRole('button', { name: 'All', exact: true }).click()
  await expect(script()).toContainText('loose gasket')
  await page.keyboard.press('Escape')
  await expect(page.locator('.g-find')).toHaveCount(0)
})

test('opens on the first script page, with the title page above', async () => {
  await sample()
  await expect(page.locator('.g-status')).toContainText('Page 1')
  await expect.poll(() => page.evaluate(() => {
    const r = [...document.querySelectorAll('.gr-line')].find(n => /FADE IN/.test(n.textContent ?? ''))?.getBoundingClientRect()
    return !!r && r.top > 80 && r.bottom < innerHeight
  })).toBe(true)
  await expect(page.locator('.g-scene').first()).toHaveAttribute('data-tip', 'EXT. BRANNOCK SALT DEPOT - NIGHT')
})

test('views, panels, theme and navigator width are remembered', async () => {
  await sample()
  for (const v of ['cards', 'board', 'outline', 'stats', 'script']) {
    await menu(`view.${v}`)
    await expect(page.locator('.g-views [aria-selected=true]')).toHaveCount(1)
  }
  await menu('view.inspector')
  await expect(page.getByRole('complementary', { name: 'Inspector' })).toBeVisible()
  const handle = page.getByRole('separator', { name: 'Navigator width' })
  const wide = async () => (await page.getByRole('complementary', { name: 'Navigator' }).boundingBox())!.width
  const before = await wide()
  await handle.focus()
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft')
  expect(await wide()).toBeLessThan(before)
  const after = await wide()
  await menu('view.theme.midnight')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'midnight')
  await expect.poll(() => readFileSync(join(dir, 'user data', 'prefs.json'), 'utf8')).toContain('midnight')
  await kill(); await launch()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'midnight')
  await sample()
  expect(Math.abs(await wide() - after)).toBeLessThan(2)
  expect(errors).toEqual([])
})
