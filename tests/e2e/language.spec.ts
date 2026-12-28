/** Spelling, the thesaurus and names. The dictionary is made up, so nothing here needs the network or touches a real one. */
import { expect, test, _electron } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { endApp, removeDir } from '../fixtures/electron'

const root = resolve(import.meta.dirname, '../..')
const wrong = { recieve: ['receive', 'relieve'], Recieve: ['Receive'], wierd: ['weird'], lanturn: ['lantern'], Oyelaran: ['Oleander'] }
let dir: string, app: ElectronApplication | null = null, page: Page
const errors: string[] = []

async function launch(stub: object = {}) {
  app = await _electron.launch({ args: ['.'], cwd: root, env: { ...process.env as Record<string, string>, GOLDENROD_E2E: '1', GOLDENROD_USER_DATA: join(dir, 'user data'), GOLDENROD_E2E_SPELLING: JSON.stringify({ wrong, languages: ['en-US', 'en-GB', 'fr'], ...stub }) } })
  page = await app.firstWindow()
  await page.waitForLoadState('load')
  await page.goto(`${page.url().split('?')[0]}?test`)
  page.on('pageerror', e => errors.push(String(e.stack ?? e)))
  await page.waitForFunction(() => !!(window as any).__app)
  await page.getByRole('button', { name: 'New script' }).click()
  await expect(page.locator('.ProseMirror').first()).toBeFocused()
  await page.evaluate(() => {
    const g = (window as any).__app
    const lines = [['scene', 'INT. LAMP ROOM - NIGHT'], ['action', 'Mara Oyelaran lifts the lanturn. The wierd light walked along the wall.'], ['character', 'OYELARAN'], ['dialogue', 'You recieve it. I recieve it. Recieve it.']]
    g.getState().update((d: any) => ({ ...d, elements: lines.map(([type, text], i) => ({ id: `l${i}`, type, runs: [{ text }], ...(type === 'scene' ? { scene: {} } : {}) })) }))
  })
}
const doc = () => page.evaluate(() => { const g = (window as any).__app; g.getState().editor?.flush(); return JSON.parse(JSON.stringify(g.getState().doc)) })
const text = async (i: number) => (await doc()).elements[i].runs.map((r: any) => r.text).join('') as string
const select = (id: string, from: number, to: number) => page.evaluate(([id, a, b]) => { const ed = (window as any).__app.getState().editor; ed.selectWord(id, a, b); ed.focus() }, [id, from, to] as const)
const menu = (id: string) => app!.evaluate(({ Menu }, id) => { Menu.getApplicationMenu()!.getMenuItemById(id)!.click() }, id)
const word = () => page.locator('.g-tool-word')
const button = (name: string) => page.locator('.g-tool').getByRole('button', { name, exact: true })

test.beforeEach(() => { errors.length = 0; dir = mkdtempSync(join(tmpdir(), 'goldenrod-language-')) })
test.afterEach(async () => { const p = app?.process(); app = null; if (p) await endApp(p); removeDir(dir); expect(errors).toEqual([]) })

test('the spelling check walks the script, changes, ignores and undoes', async () => {
  await launch(); await select('l0', 0, 0)
  expect(await app!.evaluate(({ Menu }) => ['tools.spelling', 'tools.thesaurus'].map(id => Menu.getApplicationMenu()!.getMenuItemById(id)!.accelerator))).toEqual(['F7', 'Shift+F7'])
  await menu('tools.spelling')
  await expect(word()).toHaveText('lanturn')
  await expect(page.locator('.gr-hit-now')).toHaveText('lanturn')
  await expect(button('Change')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(word()).toHaveText('wierd'); expect(await text(1)).toContain('the lantern.')
  await button('Ignore all').click()
  await expect(word()).toHaveText('recieve'); expect((await doc()).ignoredWords).toEqual(['wierd'])
  await button('Change all').click()
  await expect(page.getByText('All done')).toBeVisible(); expect(await text(3)).toBe('You receive it. I receive it. Receive it.')
  await button('Undo last change').click()
  await expect(word()).toHaveText('recieve'); expect(await text(3)).toBe('You recieve it. I recieve it. Recieve it.')
  await button('Ignore').click(); await expect(page.locator('.g-tool .g-nav-foot')).toContainText('2 to look at')
  await button('Add to dictionary').click(); await expect(page.getByText('All done')).toBeVisible()
  await page.keyboard.press('Escape'); await expect(page.locator('.g-tool')).toHaveCount(0); await expect(page.locator('.ProseMirror').first()).toBeFocused()
})

test('it checks a selection only, and keeps to track changes', async () => {
  await launch(); await page.evaluate(() => (window as any).__app.getState().update((d: any) => ({ ...d, trackChanges: true })))
  await select('l1', 33, 48); await menu('tools.spelling')
  await expect(page.getByRole('radio', { name: 'Selection' })).toHaveAttribute('aria-checked', 'true')
  await expect(word()).toHaveText('wierd'); await button('Change').click()
  await expect(page.getByText('The selection has been checked.')).toBeVisible()
  const runs = (await doc()).elements[1].runs
  expect(runs.filter((r: any) => r.change).map((r: any) => [r.change.kind, r.text])).toEqual(expect.arrayContaining([['del', 'wierd'], ['ins', 'weird']]))
})

test('names and ignored words are not underlined', async () => {
  await launch()
  const quiet = () => page.locator('.ProseMirror [spellcheck=false]').allTextContents()
  await expect.poll(quiet).toEqual(['Oyelaran', 'OYELARAN'])
  await page.evaluate(() => (window as any).__app.getState().update((d: any) => ({ ...d, ignoredWords: ['wierd'] }), { undo: false }))
  await expect.poll(quiet).toEqual(['Oyelaran', 'wierd', 'OYELARAN'])
})

test('a missing dictionary is explained instead of passing everything', async () => {
  await launch({ offline: true }); await menu('tools.spelling')
  await expect(page.getByText('The dictionary could not be downloaded')).toBeVisible()
  await expect(button('Try again')).toBeVisible()
})

test('languages are chosen in Settings', async () => {
  await launch(); await page.evaluate(() => (window as any).__app.getState().set({ dialog: { id: 'settings', arg: { tab: 'spelling' } } }))
  await page.getByRole('checkbox', { name: 'French' }).check(); await page.getByRole('checkbox', { name: 'British English' }).check()
  expect(await page.evaluate(() => (window as any).__app.getState().prefs.spellLanguages)).toEqual(['fr', 'en-GB'])
  await expect(page.getByText('Ready')).toHaveCount(2)
})

test('the thesaurus puts a word in the same form, and undo takes it back', async () => {
  await launch(); await select('l1', 52, 52); await menu('tools.thesaurus')
  await expect(page.getByRole('searchbox', { name: 'Look up a word' })).toHaveValue('walked')
  await button('crept').first().click(); await button('Replace with “crept”').click()
  expect(await text(1)).toContain('light crept along')
  await button('Undo').click(); expect(await text(1)).toContain('light walked along')
  await page.keyboard.press('Escape'); await expect(page.locator('.g-tool')).toHaveCount(0)
})

test('a found name goes to People', async () => {
  await launch(); await page.evaluate(() => (window as any).__app.getState().set({ dialog: { id: 'names' } }))
  await page.getByLabel('First name starts with').selectOption('M')
  const add = page.getByRole('button', { name: /^Add M.* to People$/ }).first(), name = (await add.getAttribute('aria-label'))!.slice(4, -10)
  await add.click()
  expect((await doc()).characters.map((c: any) => c.name)).toContain(name.toUpperCase())
})

test('right-click offers synonyms, and ignores a word in this script', async () => {
  await launch()
  // Menus open outside the page, so the test holds on to the last one instead of showing it.
  await app!.evaluate(({ Menu }) => { Menu.prototype.popup = function () { (globalThis as any).lastMenu = this } })
  const pick = (...path: string[]) => expect.poll(() => app!.evaluate((_e, path) => {
    let m = (globalThis as any).lastMenu, item: any
    for (const l of path) { item = m?.items.find((i: any) => i.label === l); m = item?.submenu }
    item?.click(); if (item) (globalThis as any).lastMenu = null
    return !!item
  }, path)).toBe(true)
  await select('l1', 0, 0)
  const rightClick = async (word: string) => {
    const at = await page.evaluate(word => {
      const p = document.querySelectorAll('.ProseMirror p')[1], w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT)
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        const i = n.textContent!.indexOf(word); if (i < 0) continue
        const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + word.length); const b = r.getBoundingClientRect()
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
      }
      return null
    }, word)
    await page.mouse.click(at!.x, at!.y, { button: 'right' })
  }
  // The first click may come before the word list is read; the menu then offers only the thesaurus itself.
  await expect.poll(async () => { await rightClick('walked'); await page.waitForTimeout(400); return app!.evaluate(() => !!(globalThis as any).lastMenu?.items.find((i: any) => i.label === 'Synonyms')?.submenu.items.find((i: any) => i.label === 'marched')) }).toBe(true)
  await pick('Synonyms', 'marched')
  await expect.poll(() => text(1)).toContain('light marched along')
  // A correction is an edit like any other: tracked, and undone in one step.
  await menu('prod.trackChanges'); await expect.poll(async () => (await doc()).trackChanges).toBe(true)
  await rightClick('wierd')
  await app!.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].webContents.emit('context-menu', {}, { isEditable: true, misspelledWord: 'wierd', dictionarySuggestions: ['weird'], selectionText: '', editFlags: {} }) })
  await pick('weird')
  await expect.poll(async () => (await doc()).elements[1].runs.filter((r: any) => r.change).map((r: any) => [r.change.kind, r.text])).toEqual(expect.arrayContaining([['del', 'wierd'], ['ins', 'weird']]))
  await menu('edit.undo'); await expect.poll(async () => (await doc()).elements[1].runs.some((r: any) => r.change)).toBe(false)
  await app!.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].webContents.emit('context-menu', {}, { isEditable: true, misspelledWord: 'wierd', dictionarySuggestions: ['weird'], selectionText: '', editFlags: {} }) })
  await pick('Ignore All in This Script')
  await expect.poll(async () => (await doc()).ignoredWords).toEqual(['wierd'])
})

test('a word cut off at the side of a small window is brought into view', async () => {
  await launch(); await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(980, 640))
  await select('l1', 52, 52); await menu('tools.thesaurus')
  await expect.poll(() => page.evaluate(() => {
    const w = document.querySelector('.gr-hit-now')?.getBoundingClientRect(), p = document.querySelector('.g-tool')?.getBoundingClientRect()
    return !!w && !!p && w.right <= p.left
  })).toBe(true)
})
