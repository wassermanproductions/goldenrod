/** The main features, each used the way a writer would and checked by what it changes. */
import { expect, test, _electron } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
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
async function kill() {
  const p = app?.process()
  app = null
  if (p) await endApp(p)
}
const menu = (id: string) => app!.evaluate(({ Menu }, id) => { Menu.getApplicationMenu()!.getMenuItemById(id)!.click() }, id)
const press = async (...keys: string[]) => { for (const k of keys) await page.keyboard.press(k) }
const script = () => page.locator('.ProseMirror').first()
/** What the document holds, once the editor has handed over its last keystroke. */
const lines = () => page.evaluate(() => {
  const s = (window as any).__app.getState(); s.editor?.flush()
  return (window as any).__app.getState().doc.elements.map((e: any) => `${e.type}:${e.runs.map((r: any) => r.text).join('')}`) as string[]
})

async function blank() { await page.getByRole('button', { name: 'New script' }).click(); await expect(script()).toBeFocused() }
async function write(text: string) { for (const c of text) await (c === '\n' ? press('Enter') : c === '\t' ? press('Tab') : page.keyboard.type(c)) }
/** The document, once the editor has handed over its last keystroke. */
const doc = () => page.evaluate(() => { const g = (window as any).__app; g.getState().editor?.flush(); return JSON.parse(JSON.stringify(g.getState().doc)) })
const last = async () => (await doc()).elements.at(-1)
const offered = () => page.evaluate(() => { const p = [...document.querySelectorAll<HTMLElement>('.gr-pop')].find(e => !e.hidden); return p ? [...p.querySelectorAll('[role=option]')].map(o => o.textContent) : [] })
/** The keys that go to the start and end of a line, which differ on a Mac. */
const mac = process.platform === 'darwin', home = mac ? 'Meta+ArrowLeft' : 'Home', end = mac ? 'Meta+ArrowRight' : 'End', toEnd = mac ? 'Meta+Shift+ArrowRight' : 'Shift+End'
const dialog = () => page.getByRole('dialog')
const SCENES = 'int. lamp room - night\nThe keeper counts.\n\tadam\nOne too many.\n\talice\nCount again.\n'

test.beforeEach(async () => { errors.length = 0; dir = mkdtempSync(join(tmpdir(), 'goldenrod-features-')); await launch(); await blank() })
test.afterEach(async () => { await kill(); removeDir(dir); expect(errors).toEqual([]) })

test('names, extensions, places and times fill in from the first letters', async () => {
  await write(SCENES)
  await press('Tab'); await expect.poll(offered).toEqual(['ADAM', 'ALICE'])
  await write('a'); await expect.poll(offered).toEqual(['ADAM', 'ALICE'])
  await write('d'); await expect.poll(offered).toEqual(['ADAM'])
  await press('Enter')
  expect((await doc()).elements.slice(-2).map((e: any) => [e.type, e.runs.map((r: any) => r.text).join('')])).toEqual([['character', 'ADAM'], ['dialogue', '']])
  await write('Fine.\n\tal'); await press('Tab'); await write(' (v'); await expect.poll(offered).toEqual(['(V.O.)'])
  await press('Enter'); await write('Goodnight.\n')
  await write('\tMARGUERITE\nHello.\n\tm'); await expect.poll(offered).toEqual(['MARGUERITE'])
  await press('ArrowDown', 'Enter'); await write('Goodbye.\n')
  await write('ext. l'); await expect.poll(offered).toEqual(['LAMP ROOM'])
  await press('Tab'); await write(' - n'); await expect.poll(offered).toEqual(['NIGHT'])
  await press('Enter')
  const l = await lines()
  expect(l).toContain('character:ALICE (V.O.)')
  expect(l.filter(x => x === 'character:MARGUERITE')).toHaveLength(2)
  expect(l.at(-1)).toMatch(/^(scene:EXT\. LAMP ROOM - NIGHT|action:)$/)
  expect(l).toContain('scene:EXT. LAMP ROOM - NIGHT')
})

test('every element, style and alignment command changes the line it is used on', async () => {
  await write('some words')
  for (const type of ['scene', 'action', 'character', 'parenthetical', 'dialogue', 'transition', 'shot', 'act', 'castlist', 'lyrics', 'general', 'action']) {
    await menu(`el.${type}`); await expect.poll(async () => (await last()).type, type).toBe(type)
  }
  await expect.poll(async () => (await last()).runs[0].text, 'capitals are not kept').toBe('Some words')
  await page.waitForTimeout(300); await press(home, toEnd); await expect.poll(() => page.evaluate(() => getSelection()!.toString())).toBe('Some words')
  for (const [id, key] of [['fmt.bold', 'b'], ['fmt.italic', 'i'], ['fmt.underline', 'u'], ['fmt.strike', 's']]) {
    const plain = JSON.stringify((await last()).runs)
    await menu(id!); await expect.poll(async () => JSON.stringify((await last()).runs), id).not.toBe(plain)
    expect(Object.keys((await last()).runs[0]).some(k => k.startsWith(key!) && k !== 'text'), id).toBe(true)
  }
  await menu('fmt.highlight'); await expect.poll(async () => Object.keys((await last()).runs[0]).length).toBeGreaterThan(5)
  await menu('fmt.clear'); await expect.poll(async () => Object.keys((await last()).runs[0])).toEqual(['text'])
  await menu('fmt.toggleCase'); await expect.poll(async () => (await last()).runs[0].text).not.toBe('Some words')
  for (const [id, want] of [['fmt.alignCenter', 'center'], ['fmt.alignRight', 'right'], ['fmt.alignLeft', 'left']]) {
    await menu(id!); await expect.poll(async () => (await last()).align ?? 'left', id).toBe(want)
  }
  await menu('fmt.pageBreak'); await expect.poll(async () => !!(await last()).pageBreak).toBe(true)
  await menu('edit.undo'); await expect.poll(async () => !!(await last()).pageBreak).toBe(false)
  await menu('edit.redo'); await expect.poll(async () => !!(await last()).pageBreak).toBe(true)
})

test('dual dialogue, notes, bookmarks, alternates and tags land in the script', async () => {
  await write(SCENES.slice(0, -1))
  await menu('fmt.dual'); await expect.poll(async () => (await doc()).elements.map((e: any) => e.dual).filter(Boolean)).toEqual(['left', 'left', 'right', 'right'])
  await menu('fmt.dual'); await expect.poll(async () => (await doc()).elements.some((e: any) => e.dual)).toBe(false)
  await menu('ins.alt'); await expect.poll(async () => (await doc()).elements.some((e: any) => e.alts?.length > 1)).toBe(true)
  await menu('ins.bookmark'); await expect.poll(async () => (await doc()).elements.some((e: any) => e.bookmark != null) || await dialog().count() > 0).toBe(true)
  if (await dialog().count()) { await write('Turn'); await press('Enter'); await expect.poll(async () => (await doc()).elements.some((e: any) => e.bookmark)).toBe(true) }
  await script().locator('.gr-line').nth(1).click(); await press(home, toEnd)
  await menu('ins.note'); await expect.poll(async () => (await doc()).notes.length).toBe(1)
})

test('production: scene numbers, omitting, revisions, locked pages and tracked changes', async () => {
  await write(`${SCENES}int. boat shed - day\nThe dinghy is dry.`)
  await menu('prod.sceneNumbers'); await dialog().getByRole('button', { name: 'Apply' }).click()
  await expect(script().locator('.gr-line[data-type=scene]').first()).toBeVisible()
  await press('Escape'); await expect(dialog()).toHaveCount(0)
  await script().locator('.gr-line').last().click()
  await menu('prod.omit'); await expect.poll(async () => (await doc()).elements.filter((e: any) => e.scene?.omitted).length).toBe(1)
  await menu('prod.omit'); await expect.poll(async () => (await doc()).elements.filter((e: any) => e.scene?.omitted).length).toBe(0)
  await menu('prod.lockPages'); await expect.poll(async () => (await doc()).lockedPages.length).toBeGreaterThan(0)
  await app!.evaluate(() => { process.env.GOLDENROD_CONFIRM = '0' })
  await menu('prod.lockPages')
  await expect.poll(async () => (await doc()).lockedPages.length).toBe(0)
  await menu('prod.revisionMode'); await script().locator('.gr-line').last().click(); await press(end); await write(' Quite dry.')
  await expect.poll(async () => (await doc()).elements.some((e: any) => e.runs.some((r: any) => r.rev))).toBe(true)
  await press(home, toEnd); await menu('prod.clearRevised')
  await expect.poll(async () => (await doc()).elements.some((e: any) => e.runs.some((r: any) => r.rev))).toBe(false)
  await menu('prod.markRevised'); await expect.poll(async () => (await last()).runs.some((r: any) => r.rev)).toBe(true)
  await menu('prod.revisionMode'); await menu('prod.trackChanges'); await expect.poll(async () => (await doc()).trackChanges).toBe(true)
  await press(end); await write(' Tracked.')
  await expect.poll(async () => (await last()).runs.length).toBeGreaterThan(1)
  await menu('prod.reviewChanges'); await expect(page.getByRole('region', { name: 'Review changes' })).toContainText('Tracked')
  await press('Escape')
})
