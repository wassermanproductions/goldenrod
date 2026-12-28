/** A locked script on its way to set: revision sets, page ranges, a new draft from outside, tracked changes and renames. */
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { endApp, removeDir } from '../fixtures/electron'

const root = resolve(import.meta.dirname, '../..')
let dir: string, app: ElectronApplication, page: Page
const errors: string[] = []
const menu = (id: string) => app.evaluate(({ Menu }, id) => { Menu.getApplicationMenu()!.getMenuItemById(id)!.click() }, id)
const env = (key: string, value: string) => app.evaluate((_e, [k, v]) => { process.env[k!] = v }, [key, value])
const file = async (name: string) => { const p = join(dir, name); await env('GOLDENROD_DIALOG_PATH', p); return p }
const dialog = () => page.locator('.g-dialog')
const button = (name: string) => dialog().getByRole('button', { name, exact: true })
const openDialog = async (id: string) => { await menu(id); await expect(dialog()).toBeVisible() }
const live = (e: any): string => e.runs.filter((r: any) => r.change?.kind !== 'del').map((r: any) => r.text).join('')
async function saved() {
  const p = await file('Kiln.goldenrod')
  await menu('file.save')
  await expect(page.locator('.g-doc-state')).toHaveText(/^Saved/)
  return JSON.parse(readFileSync(p, 'utf8'))
}
const draft = (extra = '') => Array.from({ length: 30 }, (_, i) => `INT. KILN ROOM ${i + 1} - DAY\n\nShelf ${i + 1} holds nine cracked bowls and a folded apron. Imogen counts them again.\n\nIMOGEN\nFiring number ${i + 1} went cold before dawn. Nobody touched the damper, and nobody will say who was here.\n${i === 9 ? extra : ''}`).join('\n')
async function typeAfterScene(n: number, lines: string[]) {
  await openDialog('edit.goto')
  await page.keyboard.type(String(n))
  await expect(dialog().getByRole('option').first()).toContainText(`${n}`)
  await page.keyboard.press('Enter')
  await expect(page.locator('.g-status')).toContainText(`Scene ${n}`)
  // Go to Scene leaves the caret at the start of the heading.
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End')
  for (const l of lines) { await page.keyboard.press('Enter'); await page.keyboard.insertText(l) }
}
async function lockAndRevise() {
  await openDialog('prod.sceneNumbers')
  await dialog().getByText('Number scenes').click()
  await dialog().getByText('Lock numbers').click()
  await button('Apply').click()
  await menu('prod.lockPages')
  await expect(page.locator('.g-toast').filter({ hasText: 'Pages locked' })).toBeVisible()
  await menu('prod.revisionMode')
}

test.beforeEach(async () => {
  errors.length = 0
  dir = mkdtempSync(join(tmpdir(), 'goldenrod-production-'))
  app = await _electron.launch({ args: ['.'], cwd: root, env: { ...process.env as Record<string, string>, GOLDENROD_E2E: '1', GOLDENROD_USER_DATA: join(dir, 'user data') } })
  page = await app.firstWindow()
  page.on('pageerror', e => errors.push(String(e.stack ?? e)))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await page.waitForSelector('.g-home')
  writeFileSync(join(dir, 'Kiln.fountain'), draft())
  await file('Kiln.fountain')
  await menu('file.import')
  await expect(page.locator('.g-toast').filter({ hasText: 'Imported Kiln.fountain' })).toBeVisible()
  await expect(page.locator('.g-scene').first()).toBeVisible()
})
test.afterEach(async () => {
  const p = app.process()
  await endApp(p)
  removeDir(dir)
})

test('a new draft comes in as a revision without unlocking anything', async () => {
  await lockAndRevise()
  await typeAfterScene(3, ['The blue bowl is missing.'])
  const before = await saved()
  writeFileSync(join(dir, 'second.fountain'), draft('\nA door closes somewhere below.\n'))
  await openDialog('tools.compare')
  await file('second.fountain')
  await button('Choose a file…').click()
  await button('Import as revision').click()
  await expect(dialog()).toHaveCount(0)
  const after = await saved()
  expect([after.id, after.numbering, after.lockedPages.length]).toEqual([before.id, before.numbering, before.lockedPages.length])
  expect(after.revisions.sets.map((s: any) => s.name)).toEqual(['Blue', 'Pink'])
  expect(after.elements.filter((e: any) => e.type === 'scene').map((e: any) => e.scene.number)).toEqual(Array.from({ length: 30 }, (_, i) => String(i + 1)))
  expect(after.elements.filter((e: any) => e.runs.some((r: any) => r.rev === 2)).map(live)).toEqual(['A door closes somewhere below.'])
  await menu('edit.undo')
  await expect(page.locator('.ProseMirror').first()).not.toContainText('A door closes')
  expect((await saved()).elements.map(live)).toEqual(before.elements.map(live))
  expect(errors).toEqual([])
})

test('revised pages can be limited to one set, and a page range has to exist', async () => {
  await lockAndRevise()
  await typeAfterScene(2, ['Blue: a tray of ash.'])
  await openDialog('prod.revisions')
  await button('Start Pink').click()
  await page.keyboard.press('Escape')
  await typeAfterScene(28, ['Pink: a second tray.'])
  await openDialog('file.exportPdf')
  await dialog().getByRole('radio', { name: 'Revised only' }).click()
  const foot = dialog().locator('.g-dfoot'), set = dialog().getByLabel('Revision set')
  await expect(set.locator('option:checked')).toHaveText('Pink')
  // The page Pink changed, and the A page its new line pushed text onto.
  await expect(foot).toContainText('2 revised pages')
  await set.selectOption({ label: 'Every set' })
  await expect(foot).toContainText('4 revised pages')
  await dialog().getByRole('radio', { name: 'Range' }).click()
  await dialog().getByLabel('From page').fill('90')
  await dialog().getByLabel('To page').fill('99')
  await page.keyboard.press('Tab')
  await expect(dialog()).toContainText('The script ends on page')
  await expect(button('Export…')).toBeDisabled()
  expect(errors).toEqual([])
})

test('a rename in revision mode is marked for the crew', async () => {
  await lockAndRevise()
  await openDialog('tools.renameCharacter')
  await dialog().getByLabel('New name').fill('Odette')
  await button('Rename').click()
  const d = await saved()
  const cues = d.elements.filter((e: any) => e.type === 'character')
  expect(cues).toHaveLength(30)
  expect(cues.every((e: any) => live(e) === 'ODETTE' && e.runs.some((r: any) => r.rev === 1))).toBe(true)
})

test('the review list keeps the keyboard after a change is resolved', async () => {
  await menu('prod.trackChanges')
  await typeAfterScene(4, ['A kettle.'])
  await menu('prod.reviewChanges')
  const bar = page.getByRole('region', { name: 'Review changes' })
  await bar.getByRole('button', { name: 'Accept', exact: true }).click()
  await expect(bar).toContainText('Nothing to review')
  expect(await bar.evaluate(b => b.contains(document.activeElement))).toBe(true)
  await page.keyboard.press('Escape')
  await expect(bar).toHaveCount(0)
})
