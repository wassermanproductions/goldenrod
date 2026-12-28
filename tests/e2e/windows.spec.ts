/** Several scripts open at once: every window keeps its own work, and what they share stays in step. */
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { endApp, removeDir } from '../fixtures/electron'

const root = resolve(import.meta.dirname, '../..')
let dir: string, app: ElectronApplication | null = null, page: Page
const errors: string[] = []
const data = () => join(dir, 'user data')
const env = () => ({ ...process.env as Record<string, string>, GOLDENROD_E2E: '1', GOLDENROD_USER_DATA: data() })

const watch = (p: Page) => { p.on('pageerror', e => errors.push(String(e.stack ?? e))); return p }
async function launch(...files: string[]) {
  app = await _electron.launch({ args: ['.', ...files], cwd: root, env: env() })
  page = watch(await app.firstWindow())
  await page.waitForSelector('.g-home, .g-titlebar')
}
async function kill() { const p = app?.process(); app = null; if (p) await endApp(p) }
const hook = (key: string, value: string) => app!.evaluate((_e, [k, v]) => { process.env[k!] = v }, [key, value])
const file = async (name: string) => { const p = join(dir, name); await hook('GOLDENROD_DIALOG_PATH', p); return p }
const answer = (n: number) => hook('GOLDENROD_CONFIRM', String(n))
const menu = (id: string) => app!.evaluate(({ Menu }, id) => { Menu.getApplicationMenu()!.getMenuItemById(id)!.click() }, id)
/** Do something that opens a window, and wait for it. */
async function opens(act: () => Promise<unknown>): Promise<Page> {
  const next = app!.waitForEvent('window')
  await act()
  const p = watch(await next)
  await p.waitForSelector('.g-home, .g-titlebar')
  return p
}
const script = (p: Page) => p.locator('.ProseMirror').first()
const state = (p: Page) => p.locator('.g-doc-state')
async function write(p: Page, text: string) {
  if (await p.locator('.g-home').count()) await p.getByRole('button', { name: 'New script' }).click()
  await expect(script(p)).toBeFocused()
  await p.keyboard.press('ControlOrMeta+2')
  await p.keyboard.type(text)
  await expect(script(p)).toContainText(text)
}
const shown = () => app!.evaluate(({ Menu }) => Menu.getApplicationMenu()!.items.find(i => i.label === 'Window')!.submenu!.items.filter(i => i.id?.startsWith('window:')).map(i => (i.checked ? '> ' : '') + i.label))
/** Bring a script forward the way a writer does, from the Window menu. */
const front = async (label: string) => {
  await app!.evaluate(({ Menu }, l) => { Menu.getApplicationMenu()!.items.find(i => i.label === 'Window')!.submenu!.items.find(i => i.label === l && i.id?.startsWith('window:'))!.click() }, label)
  await expect.poll(shown).toContain(`> ${label}`)
}
const system = (path: string) => app!.evaluate(({ app }, p) => { app.emit('open-file', { preventDefault() {} }, p) }, path)
const text = (path: string) => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')).elements.map((e: any) => e.runs.map((r: any) => r.text).join('')).join('|') : '')
const recovered = () => (existsSync(join(data(), 'recovery')) ? readdirSync(join(data(), 'recovery')).filter(f => f.endsWith('.json')).map(f => readFileSync(join(data(), 'recovery', f), 'utf8')) : [])
/** Two saved scripts, each in its own window, the second in front. */
async function two(): Promise<[Page, Page, string, string]> {
  await write(page, 'The tide goes out.')
  const a = await file('Tide.goldenrod'); await menu('file.save'); await expect(state(page)).toHaveText('Saved')
  const other = await opens(() => menu('file.newWindow'))
  await write(other, 'The lamp comes on.')
  const b = await file('Lamp.goldenrod'); await menu('file.save'); await expect(state(other)).toHaveText('Saved')
  return [page, other, a, b]
}
const quit = () => app!.evaluate(({ app }) => { setImmediate(() => app.quit()) })

test.beforeEach(async () => {
  errors.length = 0; dir = mkdtempSync(join(tmpdir(), 'goldenrod-windows-'))
  mkdirSync(data()); writeFileSync(join(data(), 'prefs.json'), JSON.stringify({ checkUpdates: false, autosaveSeconds: 0 }))
  await launch()
})
test.afterEach(async () => { await kill(); removeDir(dir); expect(errors).toEqual([]) })

test('two scripts are edited and saved on their own, and the menu follows the one in front', async () => {
  const [one, other, a, b] = await two()
  expect(await shown()).toEqual(['Tide', '> Lamp'])
  await other.keyboard.type(' It stays on.')
  await expect(state(other)).toHaveText('Edited')
  await expect(state(one)).toHaveText('Saved')
  await front('Tide')
  await one.keyboard.type(' It comes back.')
  await menu('file.save')
  await expect(state(one)).toHaveText('Saved')
  expect(text(a)).toBe('The tide goes out. It comes back.')
  await expect(state(other)).toHaveText('Edited')
  expect(text(b)).toBe('The lamp comes on.')
  const marks = () => app!.evaluate(({ Menu }) => ['view.focus', 'el.scene', 'el.action'].map(id => Menu.getApplicationMenu()!.getMenuItemById(id)!.checked))
  await menu('el.scene'); await menu('view.focus')
  await expect.poll(marks).toEqual([true, true, false])
  await front('Lamp')
  await expect.poll(marks).toEqual([false, false, true])
  await menu('edit.undo')
  await expect(script(other)).not.toContainText('It stays on.')
  await expect(script(one)).toContainText(/it comes back\./i)
  // Next Window goes round.
  await menu('window.next'); await expect.poll(shown).toEqual(['> Tide', 'Lamp'])
  await menu('window.next'); await expect.poll(shown).toEqual(['Tide', '> Lamp'])
  // They sit side by side as a cascade, not on top of each other.
  const { at, room } = await app!.evaluate(({ BrowserWindow, screen }) => {
    const all = BrowserWindow.getAllWindows(), b = all[0].getBounds(), area = screen.getDisplayMatching(b).workArea
    return { at: all.map(w => w.getPosition()), room: Math.max(area.width - b.width, area.height - b.height) }
  })
  // A window that fills a small screen leaves nowhere to step to.
  if (room >= 28) expect(at[0]).not.toEqual(at[1])
})

test('autosave and recovery run in every window', async () => {
  const [one, other, a, b] = await two()
  await menu('app.settings'); await other.getByRole('button', { name: 'Files and you' }).click()
  await other.getByLabel('Save automatically').selectOption('10'); await other.keyboard.press('Escape')
  await script(other).click(); await other.keyboard.press('End'); await other.keyboard.type(' On its own.')
  await script(one).click(); await one.keyboard.press('End'); await one.keyboard.type(' By itself.')
  // The setting made in one window holds in both.
  await expect.poll(() => [text(a), text(b)], { timeout: 20_000 }).toEqual([expect.stringContaining('By itself.'), expect.stringContaining('On its own.')])
})

test('an open script keeps its window, a free window is used, and a file is only open once', async () => {
  const [one, other, a, b] = await two()
  const count = () => app!.windows().length
  // Already open: comes forward, from the dialog, the system, a link to it and the recent list.
  await file('Tide.goldenrod'); await menu('file.open'); await expect.poll(shown).toEqual(['> Tide', 'Lamp'])
  await system(b); await expect.poll(shown).toEqual(['Tide', '> Lamp'])
  if (process.platform !== 'win32') { symlinkSync(a, join(dir, 'Link.goldenrod')); await system(join(dir, 'Link.goldenrod')); await expect.poll(shown).toEqual(['> Tide', 'Lamp']) }
  await front('Lamp')
  await app!.evaluate(({ Menu }) => { Menu.getApplicationMenu()!.getMenuItemById('recent')!.submenu!.items.find(i => i.label === 'Tide.goldenrod')!.click() })
  await expect.poll(shown).toEqual(['> Tide', 'Lamp'])
  await menu('file.open'); await expect(one.locator('.g-toast', { hasText: 'already open in this window' })).toBeVisible()
  expect(count()).toBe(2)
  // The same file twice at once is still one window.
  const c = join(dir, 'Copy.goldenrod'); writeFileSync(c, readFileSync(a, 'utf8').replace('"title": "Tide"', '"title": "Copy"'))
  const third = await opens(() => app!.evaluate(({ app }, p) => { for (let i = 0; i < 3; i++) app.emit('open-file', { preventDefault() {} }, p) }, c))
  await expect(script(third)).toContainText('The tide goes out.')
  await expect.poll(shown).toEqual(['Tide', 'Lamp', '> Copy'])
  // New and templates leave the open script alone, too.
  const fourth = await opens(() => menu('file.new'))
  await expect(script(fourth)).toBeFocused()
  await expect(script(third)).toContainText('The tide goes out.')
  // An untouched script is a free window.
  const d = join(dir, 'Fourth.goldenrod'); writeFileSync(d, readFileSync(b, 'utf8').replace('"title": "Lamp"', '"title": "Fourth"').replace(/"id": "[^"]+"/, '"id": "fourth"'))
  await system(d); await expect(script(fourth)).toContainText('The lamp comes on.')
  expect(count()).toBe(4)
  // Saving over a script that is open elsewhere is refused.
  await file('Tide.goldenrod'); await menu('file.saveAs')
  await expect(fourth.getByRole('alert')).toContainText('open in another window')
  expect(text(a)).toBe('The tide goes out.')
  // Closing one of several scripts closes its window.
  await menu('file.close'); await expect.poll(count).toBe(3)
  await expect(other.locator('.g-titlebar')).toBeVisible()
})

test('a second launch opens a window beside the script that is open', async () => {
  const [, , a] = await two()
  const path = join(dir, 'Later.goldenrod')
  writeFileSync(path, readFileSync(a, 'utf8').replace('"title": "Tide"', '"title": "Later"').replace(/"id": "[^"]+"/, '"id": "later"'))
  const exe = await app!.evaluate(() => process.execPath)
  const again = (...files: string[]) => new Promise(r => spawn(exe, [root, ...files], { cwd: dir, env: env(), stdio: 'ignore' }).on('exit', r))
  // The path is relative to the folder of the second launch.
  const next = await opens(() => again('Later.goldenrod'))
  await expect(script(next)).toContainText('The tide goes out.')
  const home = await opens(() => again())
  await expect(home.locator('.g-home')).toBeVisible()
})

test('quitting asks about each unsaved script, and Cancel keeps everything', async () => {
  const [one, other, a, b] = await two()
  await one.locator('.ProseMirror').click(); await one.keyboard.press('End'); await one.keyboard.type(' Unsaved one.')
  await other.locator('.ProseMirror').click(); await other.keyboard.press('End'); await other.keyboard.type(' Unsaved two.')
  await answer(2); await quit()
  await one.waitForTimeout(600)
  expect(app!.windows()).toHaveLength(2)
  await expect(state(one)).toHaveText('Edited'); await expect(state(other)).toHaveText('Edited')
  // Don't Save for the first and Cancel for the second: the first is still there, unsaved, and still recoverable.
  await expect.poll(() => recovered().length, { timeout: 9000 }).toBe(2)
  await hook('GOLDENROD_CONFIRM', '1,2'); await quit()
  await one.waitForTimeout(600)
  expect(app!.windows()).toHaveLength(2)
  expect(recovered()).toHaveLength(2)
  await expect(state(one)).toHaveText('Edited'); await expect(state(other)).toHaveText('Edited')
  // It asks about both again, because the first answer was never carried out.
  await answer(0)
  const gone = app!.waitForEvent('close'); await quit(); await gone; app = null
  expect([text(a), text(b)]).toEqual(['The tide goes out. Unsaved one.', 'The lamp comes on. Unsaved two.'])
  expect(recovered()).toEqual([])
})

test('Don’t Save on quit lets both go and offers nothing afterwards', async () => {
  const [one, other, a] = await two()
  for (const p of [one, other]) { await p.locator('.ProseMirror').click(); await p.keyboard.press('End'); await p.keyboard.type(' Throw away.') }
  await expect.poll(() => recovered().length, { timeout: 9000 }).toBe(2)
  await answer(1)
  const gone = app!.waitForEvent('close'); await quit(); await gone; app = null
  expect(text(a)).toBe('The tide goes out.')
  await launch()
  await expect(page.getByText('Recovered work')).toHaveCount(0)
})

test('after a crash every unsaved script comes back, even two copies of one script', async () => {
  await write(page, 'The tide goes out.')
  const a = await file('Tide.goldenrod'); await menu('file.save'); await expect(state(page)).toHaveText('Saved')
  writeFileSync(join(dir, 'Tide copy.goldenrod'), readFileSync(a))
  const copy = await opens(() => system(join(dir, 'Tide copy.goldenrod')))
  const fresh = await opens(() => menu('file.new'))
  await expect(script(copy)).toContainText('The tide')
  for (const [p, t] of [[page, ' First.'], [copy, ' Second.'], [fresh, 'Third.']] as const) { await script(p).click(); await p.keyboard.press('End'); await p.keyboard.type(t) }
  await expect.poll(() => recovered().length, { timeout: 12_000 }).toBe(3)
  await kill(); await launch()
  // Opening the saved file instead does not cost the unsaved copy.
  await expect(page.getByText('Recovered work')).toBeVisible()
  const saved = await opens(() => page.locator('.g-recent', { hasText: 'Tide' }).last().click({ modifiers: ['ControlOrMeta'] }))
  await expect(script(saved)).toBeVisible(); await saved.close()
  await expect(page.locator('.g-list li')).toHaveCount(3)
  await page.getByRole('button', { name: 'Recover all 3' }).click()
  await expect.poll(async () => {
    const all = await Promise.all(app!.windows().map(w => script(w).textContent({ timeout: 1000 }).catch(() => '')))
    return ['First.', 'Second.', 'Third.'].map(t => all.filter(x => x!.toLowerCase().includes(t.toLowerCase())).length)
  }, { timeout: 10_000 }).toEqual([1, 1, 1])
  expect(app!.windows()).toHaveLength(3)
  for (const w of app!.windows()) await expect(state(w)).not.toHaveText('Saved')
  // Still safe if it all happens again right away.
  expect(recovered()).toHaveLength(3)
  await kill(); await launch()
  await expect(page.locator('.g-list li')).toHaveCount(3)
})

test('one window crashing leaves the others alone and comes back with its script', async () => {
  const [one, other] = await two()
  await other.keyboard.type(' Half a thought')
  await expect.poll(() => recovered().length, { timeout: 9000 }).toBe(1)
  await answer(0)
  await app!.evaluate(({ BrowserWindow }) => {
    const wc = BrowserWindow.getAllWindows().find(w => /Lamp/.test(w.getTitle()))!.webContents
    setImmediate(() => { if (process.platform === 'linux') process.kill(wc.getOSProcessId(), 'SIGKILL'); else wc.forcefullyCrashRenderer() })
  })
  await expect.poll(() => app!.evaluate(({ BrowserWindow }) => Promise.all(BrowserWindow.getAllWindows().map(w => w.webContents.executeJavaScript('document.querySelector(".ProseMirror")?.textContent ?? ""').catch(() => '')))), { timeout: 10_000 })
    .toEqual(expect.arrayContaining([expect.stringContaining('The tide goes out.'), expect.stringContaining('Half a thought')]))
  await expect(state(one)).toHaveText('Saved')
})

test('settings and recent scripts reach every window; panels and zoom stay with theirs', async () => {
  const home = await opens(() => menu('file.newWindow'))
  await write(page, 'The tide goes out.')
  await front('Untitled Screenplay')
  const theme = (p: Page) => p.evaluate(() => document.documentElement.dataset.theme)
  await menu('view.theme.light')
  await expect.poll(() => Promise.all([theme(page), theme(home)])).toEqual(['light', 'light'])
  await file('Tide.goldenrod'); await menu('file.save')
  // Says more than "not found" when it goes wrong.
  await expect.poll(async () => `${(await home.locator('.g-recent').allTextContents()).join()} | ${await state(page).textContent()} | ${JSON.stringify(await shown())}`).toMatch(/^[^|]*Tide/)
  await write(home, 'Another one.')
  await front('Tide')
  await expect(page.locator('.g-main > *')).toHaveCount(3 - 1)
  await menu('view.navigator')
  await expect(page.locator('.g-main > *')).toHaveCount(1)
  await expect(home.locator('.g-main > *')).toHaveCount(2)
})

test('copying and dragging between windows keeps element types and leaves notes behind', async () => {
  await page.getByRole('button', { name: 'New script' }).click(); await expect(script(page)).toBeFocused()
  await page.keyboard.type('int. boat shed - day')
  for (const [k, t] of [['Enter', 'The dinghy is dry.'], ['Enter', ''], ['Tab', 'OTTILIE'], ['Enter', 'It was wet on Tuesday.']] as const) { await page.keyboard.press(k); if (t) await page.keyboard.type(t) }
  const types = (p: Page) => p.locator('.gr-line').evaluateAll(l => l.map(e => `${e.getAttribute('data-type')}:${(e.textContent ?? '').replace(/\u200b|\ufeff/g, '').trim()}`).filter(x => !x.endsWith(':')))
  const all = await types(page)
  expect(all.map(x => x.split(':')[0])).toEqual(['scene', 'action', 'character', 'dialogue'])
  await page.keyboard.press('ControlOrMeta+a'); await menu('ins.note')
  await expect(page.locator('.gr-note').first()).toBeVisible()
  const other = await opens(() => menu('file.newWindow'))
  await write(other, 'Before.')
  /** Take what one window puts on the clipboard, or on a drag, over to the other. */
  const take = (type: 'copy' | 'dragstart') => page.evaluate(type => {
    const el = document.querySelector<HTMLElement>('.ProseMirror')!, line = el.querySelectorAll('.gr-line')[1]!, r = line.getBoundingClientRect()
    el.focus()
    const t = new DataTransfer(), at = { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 8 }
    line.dispatchEvent(type === 'copy' ? new ClipboardEvent('copy', { ...at, clipboardData: t }) : new DragEvent('dragstart', { ...at, dataTransfer: t }))
    return Object.fromEntries(t.types.map(k => [k, t.getData(k)]))
  }, type)
  const give = (type: 'paste' | 'drop', data: Record<string, string>) => other.evaluate(([type, data]) => {
    const t = new DataTransfer()
    for (const [k, v] of Object.entries(data)) t.setData(k, v)
    const el = document.querySelector<HTMLElement>('.ProseMirror')!, r = [...el.querySelectorAll('.gr-line')].at(-1)!.getBoundingClientRect()
    const at = { bubbles: true, cancelable: true, clientX: r.right - 4, clientY: r.top + r.height / 2 }
    el.focus()
    el.dispatchEvent(type === 'paste' ? new ClipboardEvent('paste', { ...at, clipboardData: t }) : new DragEvent('drop', { ...at, dataTransfer: t }))
  }, [type, data] as const)
  await page.locator('.ProseMirror').first().click(); await page.keyboard.press('ControlOrMeta+a')
  const copied = await take('copy'), dragged = await take('dragstart')
  expect(copied['application/x-goldenrod+json']).toBeTruthy()
  expect(dragged['application/x-goldenrod+json']).toBeTruthy()
  await other.keyboard.press('End')
  await give('paste', copied)
  await expect.poll(() => types(other)).toEqual(['action:Before.', ...all])
  await give('drop', dragged)
  await expect.poll(() => types(other)).toEqual(['action:Before.', ...all, ...all])
  await expect(other.locator('.gr-note')).toHaveCount(0)
  // It is one step to take back.
  await menu('edit.undo'); await expect.poll(() => types(other)).toEqual(['action:Before.', ...all])
  expect(await types(page)).toEqual(all)
})

test('an .fdx from a partner is written back with a question, a backup and a check for their changes', async () => {
  await write(page, 'The tide goes out.')
  const fdx = await file('Partner.fdx')
  await menu('file.export')
  await page.getByRole('dialog').getByRole('radio', { name: 'Screenplay exchange (.fdx)' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Export…' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const first = readFileSync(fdx, 'utf8')
  const item = () => app!.evaluate(({ Menu }) => { const i = Menu.getApplicationMenu()!.getMenuItemById('file.exportBack')!; return [i.label, i.enabled] })
  expect(await item()).toEqual(['Export Back to .fdx', false])
  let mine = await opens(() => menu('file.open'))
  await expect(state(mine)).toHaveText('Imported from Partner.fdx')
  await expect.poll(item).toEqual(['Export Back to Partner.fdx', true])
  // Opening it again leads back to the import.
  await system(fdx); expect(app!.windows()).toHaveLength(2)
  await script(mine).click(); await mine.keyboard.press('ControlOrMeta+ArrowDown'); await mine.keyboard.press('End'); await mine.keyboard.type(' My line.')
  await answer(1); await menu('file.exportBack')
  await mine.waitForTimeout(500)
  expect(readFileSync(fdx, 'utf8')).toBe(first)
  await answer(0); await menu('file.exportBack')
  await expect(mine.locator('.g-toast', { hasText: 'Updated Partner.fdx' })).toBeVisible()
  expect(readFileSync(fdx, 'utf8')).toContain('My line.')
  const kept = () => readdirSync(join(data(), 'backups'), { recursive: true }).map(String).filter(f => f.endsWith('.fdx')).map(f => readFileSync(join(data(), 'backups', f), 'utf8'))
  expect(kept()).toEqual([first])
  // The link outlasts saving as a Goldenrod script, closing and restarting.
  await file('Mine.goldenrod'); await menu('file.save'); await expect(state(mine)).toHaveText('Saved')
  await mine.close(); await kill(); await launch(join(dir, 'Mine.goldenrod')); mine = page
  await expect(script(mine)).toContainText('My line.')
  await expect.poll(item).toEqual(['Export Back to Partner.fdx', true])
  // Asked once: from now on it is one step, unless someone else changed the file.
  await answer(1)
  await script(mine).click(); await mine.keyboard.press('ControlOrMeta+ArrowDown'); await mine.keyboard.press('End'); await mine.keyboard.type(' Another.')
  await menu('file.exportBack')
  await expect.poll(() => readFileSync(fdx, 'utf8')).toContain('Another.')
  const theirs = readFileSync(fdx, 'utf8').replace('Another.', 'Their line.')
  writeFileSync(fdx, theirs)
  await answer(2); await menu('file.exportBack'); await mine.waitForTimeout(500)
  expect(readFileSync(fdx, 'utf8')).toBe(theirs)
  await answer(1)
  const other = await opens(() => menu('file.exportBack'))
  await expect(script(other)).toContainText('Their line.')
  expect(readFileSync(fdx, 'utf8')).toBe(theirs)
  // Two scripts with one title are told apart by their files.
  expect(await shown()).toEqual(['Partner (Mine.goldenrod)', '> Partner'])
  await front('Partner (Mine.goldenrod)')
  await answer(0); await menu('file.exportBack')
  await expect.poll(() => readFileSync(fdx, 'utf8')).toContain('Another.')
  expect(kept()).toContain(theirs)
  // The version that was replaced opens from Snapshots & Backups.
  await menu('file.history')
  const row = mine.getByRole('dialog').getByRole('listitem').filter({ hasText: '.fdx before it was replaced' }).first()
  const old = await opens(() => row.getByRole('button', { name: 'Open as copy' }).click())
  await expect(script(old)).toContainText('Their line.')
})
