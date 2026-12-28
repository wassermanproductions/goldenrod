/** Scene changes from the navigator on a script with acts. An act heading is never part of the scene above it. */
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
const line = (id: string, type: string, text: string, scene?: object) => ({ id, type, runs: [{ text }], ...(scene ? { scene } : {}) })
const elements = [
  line('a1', 'act', 'ACT ONE'),
  line('s1', 'scene', 'INT. FERRY - DAY', {}), line('t1', 'action', 'The ferry turns.'),
  line('s2', 'scene', 'EXT. PIER - DUSK', { color: '#4f86e0' }), line('t2', 'action', 'A rope snaps.'), line('t2b', 'action', 'Nobody looks up.'),
  line('a2', 'act', 'ACT TWO'),
  line('s3', 'scene', 'INT. CUSTOMS SHED - NIGHT', {}), line('t3', 'action', 'One lamp.'),
]
let dir: string, app: ElectronApplication | null = null, page: Page, path: string

const menu = (id: string) => app!.evaluate(({ Menu }, id) => { Menu.getApplicationMenu()!.getMenuItemById(id)!.click() }, id)
const read = () => JSON.parse(readFileSync(path, 'utf8')).elements as { id: string; type: string; runs: { text: string }[]; scene?: { number?: string } }[]
const texts = (list = read()) => list.map(e => e.runs.map(r => r.text).join(''))
/** Save through the menu and give back what is in the file. */
async function saved() {
  const state = page.locator('.g-doc-state')
  await menu('file.save')
  await expect(state).toHaveText(/^Saved/)
  return read()
}
const row = (heading: string) => page.locator(`.g-scene[data-tip="${heading}"]`)
async function choose(heading: string, item: string) {
  await row(heading).first().click({ button: 'right' })
  await page.locator('.g-menu').getByRole('menuitem', { name: item }).click()
  await expect(page.locator('.g-doc-state')).toHaveText('Edited')
}
/** One undo puts every element back exactly as it was. */
async function undone(before: unknown) {
  await menu('edit.undo')
  await expect.poll(async () => JSON.stringify(await saved())).toBe(JSON.stringify(before))
}

test.beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'goldenrod-acts-'))
  path = join(dir, 'Two Acts.goldenrod')
  writeFileSync(path, JSON.stringify({ schema: 1, id: 'two-acts', title: 'Two Acts', elements, numbering: { enabled: true, left: true, right: true, locked: false, start: 1 } }))
  app = await _electron.launch({ args: ['.'], cwd: root, env: { ...process.env as Record<string, string>, GOLDENROD_E2E: '1', GOLDENROD_USER_DATA: join(dir, 'user data'), GOLDENROD_DIALOG_PATH: path } })
  page = await app.firstWindow()
  await page.waitForSelector('.g-home')
  await menu('file.open')
  await expect(page.locator('.g-scene')).toHaveCount(3)
  // Scenes are numbered just after opening; a save before that would not match a later one.
  await expect.poll(async () => (await saved()).filter(e => e.type === 'scene').map(e => e.scene?.number)).toEqual(['1', '2', '3'])
})
test.afterEach(async () => {
  const p = app!.process()
  app = null
  if (p.exitCode === null && p.signalCode === null) { const ended = new Promise(r => p.once('exit', r)); p.kill('SIGKILL'); await ended }
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
})

test('deleting the last scene of an act leaves the next act heading', async () => {
  const before = await saved()
  await choose('EXT. PIER - DUSK', 'Delete scene')
  expect(texts(await saved())).toEqual(['ACT ONE', 'INT. FERRY - DAY', 'The ferry turns.', 'ACT TWO', 'INT. CUSTOMS SHED - NIGHT', 'One lamp.'])
  await undone(before)
})

test('duplicating the last scene of an act copies only the scene', async () => {
  const before = await saved()
  await choose('EXT. PIER - DUSK', 'Duplicate scene')
  const after = await saved()
  expect(texts(after)).toEqual(['ACT ONE', 'INT. FERRY - DAY', 'The ferry turns.', 'EXT. PIER - DUSK', 'A rope snaps.', 'Nobody looks up.', 'EXT. PIER - DUSK', 'A rope snaps.', 'Nobody looks up.', 'ACT TWO', 'INT. CUSTOMS SHED - NIGHT', 'One lamp.'])
  expect(new Set(after.map(e => e.id)).size).toBe(after.length)
  expect(after.filter(e => e.type === 'scene').map(e => e.scene?.number)).toEqual(['1', '2', '3', '4'])
  await undone(before)
})

test('moving scenes past an act heading leaves the heading in place', async () => {
  const before = await saved()
  const drag = async (heading: string, to: string, edge: 'top' | 'bottom') => {
    const a = (await row(heading).boundingBox())!, b = (await row(to).boundingBox())!
    await page.mouse.move(a.x + 60, a.y + 10); await page.mouse.down()
    await page.mouse.move(b.x + 60, b.y + b.height / 2, { steps: 4 })
    await page.mouse.move(b.x + 60, edge === 'top' ? b.y + 2 : b.y + b.height + 30, { steps: 3 })
    await page.mouse.up()
    await expect(page.locator('.g-doc-state')).toHaveText('Edited')
  }
  await drag('EXT. PIER - DUSK', 'INT. FERRY - DAY', 'top')
  expect(texts(await saved())).toEqual(['ACT ONE', 'EXT. PIER - DUSK', 'A rope snaps.', 'Nobody looks up.', 'INT. FERRY - DAY', 'The ferry turns.', 'ACT TWO', 'INT. CUSTOMS SHED - NIGHT', 'One lamp.'])
  await undone(before)
  await expect(page.locator('.g-scene-h').nth(1)).toContainText('PIER')
  await drag('EXT. PIER - DUSK', 'INT. CUSTOMS SHED - NIGHT', 'bottom')
  expect(texts(await saved())).toEqual(['ACT ONE', 'INT. FERRY - DAY', 'The ferry turns.', 'ACT TWO', 'INT. CUSTOMS SHED - NIGHT', 'One lamp.', 'EXT. PIER - DUSK', 'A rope snaps.', 'Nobody looks up.'])
  await undone(before)
})

test('omitting and restoring the last scene of an act leaves the next act heading', async () => {
  const before = await saved()
  await choose('EXT. PIER - DUSK', 'Omit')
  expect(texts(await saved())).toEqual(['ACT ONE', 'INT. FERRY - DAY', 'The ferry turns.', 'OMITTED', 'ACT TWO', 'INT. CUSTOMS SHED - NIGHT', 'One lamp.'])
  await undone(before)
})
