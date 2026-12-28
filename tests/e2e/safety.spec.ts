/** What once lost or changed work without saying so, tried the way a writer would meet it. */
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { endApp, removeDir } from '../fixtures/electron'

const root = resolve(import.meta.dirname, '../..')
let dir: string, app: ElectronApplication | null = null, page: Page
const errors: string[] = []
const data = () => join(dir, 'user data')
const watch = (p: Page) => { p.on('pageerror', e => errors.push(String(e.stack ?? e))); return p }
/** Stop the app as a crash would, and start it again. */
async function restart(prefs: object = {}) { const p = app!.process(); app = null; await endApp(p); await launch(prefs) }
async function launch(prefs: object = {}) {
  writeFileSync(join(data(), 'prefs.json'), JSON.stringify({ checkUpdates: false, autosaveSeconds: 0, ...prefs }))
  app = await _electron.launch({ args: ['.'], cwd: root, env: { ...process.env as Record<string, string>, GOLDENROD_E2E: '1', GOLDENROD_USER_DATA: data() } })
  page = watch(await app.firstWindow()); await page.waitForSelector('.g-home, .g-titlebar')
}
const hook = (key: string, value: string) => app!.evaluate((_e, [k, v]) => { process.env[k!] = v }, [key, value])
const file = async (name: string) => { const p = join(dir, name); await hook('GOLDENROD_DIALOG_PATH', p); return p }
const answer = (n: number | string) => hook('GOLDENROD_CONFIRM', String(n))
const menu = (id: string) => app!.evaluate(({ Menu }, id) => { Menu.getApplicationMenu()!.getMenuItemById(id)!.click() }, id)
async function opens(act: () => Promise<unknown>): Promise<Page> {
  const next = app!.waitForEvent('window'); await act()
  const p = watch(await next); await p.waitForSelector('.g-home, .g-titlebar'); return p
}
const script = (p = page) => p.locator('.ProseMirror').first()
const state = (p = page) => p.locator('.g-doc-state')
const toast = (p = page) => p.locator('.g-toast')
async function write(text: string, p = page) {
  if (await p.locator('.g-home').count()) await p.getByRole('button', { name: 'New script' }).click()
  await expect(script(p)).toBeFocused(); await p.keyboard.press('ControlOrMeta+2'); await p.keyboard.type(text); await expect(script(p)).toContainText(text)
}
async function saved(text: string, name: string, p = page) { await write(text, p); const f = await file(name); await menu('file.save'); await expect(state(p)).toHaveText('Saved'); return f }
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
const text = (path: string) => read(path).elements.map((e: any) => e.runs.map((r: any) => r.text).join('')).join('|')
const recovered = () => (existsSync(join(data(), 'recovery')) ? readdirSync(join(data(), 'recovery')).filter(f => f.endsWith('.json')).map(f => readFileSync(join(data(), 'recovery', f), 'utf8')) : [])
const change = (path: string, from: string, to: string) => writeFileSync(path, readFileSync(path, 'utf8').replace(from, to))

test.beforeEach(() => { errors.length = 0; dir = mkdtempSync(join(tmpdir(), 'goldenrod-safety-')); mkdirSync(data()) })
test.afterEach(async () => { const p = app?.process(); app = null; if (p) await endApp(p); removeDir(dir); expect(errors).toEqual([]) })

test('a note still being typed is saved, asked about, and kept on Escape', async () => {
  await launch()
  const f = await saved('Rain.', 'Notes.goldenrod')
  await menu('ins.note')
  const note = page.locator('.g-inspector textarea, .g-panel textarea').last()
  await note.click(); await note.pressSequentially('Ask Mara')
  await menu('file.save')
  await expect.poll(() => read(f).notes.map((n: any) => n.text)).toEqual(['Ask Mara'])
  await note.click(); await note.press('End'); await note.pressSequentially(' again')
  await answer(2); await menu('file.close')
  await expect(state()).toHaveText('Edited')
  await note.click(); await note.press('End'); await note.pressSequentially(' soon'); await note.press('Escape')
  await expect(note).toHaveValue('Ask Mara again soon')
  await expect(script()).toBeFocused()
})

test('the unsaved work of a window that crashed is kept and offered again', async () => {
  await launch()
  const a = await saved('The tide goes out.', 'Tide.goldenrod')
  const other = await opens(() => menu('file.newWindow'))
  await script().click(); await page.keyboard.press('End'); await page.keyboard.type(' PRECIOUS.')
  await expect.poll(() => recovered().join(), { timeout: 15_000 }).toContain('PRECIOUS')
  await answer(1)
  await app!.evaluate(({ BrowserWindow }, t) => { 
    const wc = BrowserWindow.getAllWindows().find(w => w.getTitle().includes(t))!.webContents
    // Linux may spend minutes writing a crash report first, so there the page ends the way it does when memory runs out.
    if (process.platform === 'linux') process.kill(wc.getOSProcessId(), 'SIGKILL'); else wc.forcefullyCrashRenderer()
  }, 'Tide')
  await expect.poll(() => app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
  await file('Tide.goldenrod'); await menu('file.open')
  await expect(script(other)).toContainText('The tide goes out.')
  await expect(toast(other).filter({ hasText: 'unsaved work' })).toBeVisible()
  // Writing on does not touch the copy that waits, and the offer stays until it is answered.
  await other.waitForTimeout(9500)
  await script(other).click(); await other.keyboard.press('End'); await other.keyboard.type(' New.')
  await expect.poll(() => recovered().length, { timeout: 15_000 }).toBe(2)
  expect(recovered().join()).toContain('PRECIOUS')
  await menu('file.save'); await expect(state(other)).toHaveText('Saved')
  await toast(other).getByRole('button', { name: 'Open It' }).click()
  await expect(script(other)).toContainText('PRECIOUS')
  await menu('file.save'); await expect(state(other)).toHaveText('Saved')
  expect(text(a)).toBe('The tide goes out. PRECIOUS.')
})

test('a file another program changed is never replaced without asking', async () => {
  await launch({ autosaveSeconds: 5 })
  const a = await saved('Mine.', 'Shared.goldenrod')
  change(a, 'Mine.', 'Their version.')
  await page.keyboard.type(' More.')
  await expect(toast().filter({ hasText: 'Another program changed' })).toBeVisible({ timeout: 15_000 })
  expect(text(a)).toBe('Their version.')
  await answer(2); await menu('file.save'); await page.waitForTimeout(1500)
  expect(text(a)).toBe('Their version.'); await expect(state()).not.toHaveText('Saved')
  await answer(0); await menu('file.save')
  const seen = async () => `${await state().textContent()} | ${(await toast().allTextContents()).join(' / ')} | ${text(a)}`
  await expect.poll(seen, { timeout: 20_000 }).toMatch(/^Saved \|/)
  expect(text(a)).toBe('Mine. More.')
  const kept = readdirSync(join(data(), 'backups'), { recursive: true }).map(String).filter(f => f.endsWith('.goldenrod')).map(f => text(join(data(), 'backups', f)))
  expect(kept).toContain('Their version.')
})

test('their version stays when it cannot be backed up', async () => {
  test.skip(process.platform === 'win32' || process.getuid?.() === 0, 'needs a folder that refuses writing')
  await launch()
  const a = await saved('Mine.', 'Shared.goldenrod')
  change(a, 'Mine.', 'Their version.')
  mkdirSync(join(data(), 'backups'), { recursive: true }); chmodSync(join(data(), 'backups'), 0o555)
  await page.keyboard.type(' More.'); await answer(0); await menu('file.save')
  await expect(toast().filter({ hasText: 'nothing was replaced' })).toBeVisible()
  chmodSync(join(data(), 'backups'), 0o755)
  expect(text(a)).toBe('Their version.')
})

test('a Save As that fails changes nothing, and one that works keeps the caret and undo', async () => {
  await launch()
  const a = await saved('One.', 'A.goldenrod'), id = read(a).id
  await page.keyboard.type(' Two.')
  mkdirSync(join(dir, 'B.goldenrod')); await file('B.goldenrod'); await answer(0); await menu('file.saveAs')
  await expect(toast().filter({ hasText: 'Could not save' })).toBeVisible()
  await menu('file.save'); await expect(state()).toHaveText('Saved')
  expect(read(a).id).toBe(id)
  const c = await file('C.goldenrod'); await menu('file.saveAs')
  await expect.poll(() => existsSync(c)).toBe(true); await expect(state()).toHaveText('Saved')
  expect(read(c).id).not.toBe(id)
  await page.keyboard.type(' Three.')
  await expect(script()).toContainText('One. Two. Three.')
  await menu('edit.undo'); await expect(script()).not.toContainText('Three.')
  await menu('edit.undo'); await expect(script()).not.toContainText('Two.')
  expect(text(a)).toBe('One. Two.')
})

test('work the writer chose not to save is not saved while another window is still asking', async () => {
  await launch({ autosaveSeconds: 5 })
  const a = await saved('Keep.', 'A.goldenrod')
  const other = await opens(() => menu('file.newWindow'))
  await write('Second.', other)
  await script().click(); await page.keyboard.press('End'); await page.keyboard.type(' Rejected.')
  // The first question is answered with Don't Save; the second one stays open.
  await app!.evaluate(({ dialog }) => { (globalThis as any).asked = 0; dialog.showMessageBox = (() => { (globalThis as any).asked++; return new Promise(() => {}) }) as never })
  await answer(1)
  const ok = page.evaluate(() => new Promise(r => setTimeout(r, 0)))
  await ok
  await app!.evaluate(({ BrowserWindow }) => { for (const w of BrowserWindow.getAllWindows()) if (w.getTitle().includes('A')) w.webContents.send('gr:close-request', false) })
  await page.waitForTimeout(8000)
  expect(text(a)).toBe('Keep.')
})

test('a copy made in the file manager keeps its own backups', async () => {
  await launch()
  const a = await saved('Original.', 'A.goldenrod'), b = join(dir, 'Copy.goldenrod'), id = read(a).id
  copyFileSync(a, b)
  await file('Copy.goldenrod')
  const copy = await opens(() => menu('file.open'))
  await script(copy).click(); await copy.keyboard.press('End'); await copy.keyboard.type(' Copied.')
  await expect(state(copy)).toHaveText('Edited'); await menu('file.save'); await expect(state(copy)).toHaveText('Saved')
  expect(text(b)).toBe('Original. Copied.')
  expect(read(b).id).not.toBe(id); expect(read(a).id).toBe(id)
})

test('scene numbers from an .fdx survive opening and exporting back', async () => {
  await launch()
  const f = await file('Numbers.fdx')
  writeFileSync(f, `<?xml version="1.0" encoding="UTF-8"?><FinalDraft DocumentType="Script" Template="No" Version="5"><Content>${['1', '2', '2A', '5'].map(n => `<Paragraph Type="Scene Heading" Number="${n}"><Text>INT. ROOM ${n} - DAY</Text></Paragraph><Paragraph Type="Action"><Text>Rain.</Text></Paragraph>`).join('')}</Content></FinalDraft>`)
  await menu('file.open'); await expect(script()).toContainText('ROOM 2A')
  await script().click(); await page.keyboard.type('x'); await page.waitForTimeout(500)
  await answer(0); await menu('file.exportBack')
  await expect(toast().filter({ hasText: 'Updated' })).toBeVisible()
  expect([...readFileSync(f, 'utf8').matchAll(/Type="Scene Heading"[^>]*Number="([^"]+)"|Number="([^"]+)"[^>]*Type="Scene Heading"/g)].map(m => m[1] ?? m[2])).toEqual(['1', '2', '2A', '5'])
})

test('a waiting crash copy outlives Save As', async () => {
  await launch(); await saved('Tide.', 'A.goldenrod'); await page.keyboard.type(' PRECIOUS.')
  await expect.poll(() => recovered().join(), { timeout: 15_000 }).toContain('PRECIOUS')
  await restart(); await file('A.goldenrod'); await menu('file.open'); await expect(script()).toContainText('Tide.')
  await expect(toast().filter({ hasText: 'unsaved work' })).toBeVisible()
  const b = await file('B.goldenrod'); await menu('file.saveAs'); await expect.poll(() => existsSync(b)).toBe(true); await page.waitForTimeout(500)
  expect(recovered().join()).toContain('PRECIOUS')
})

test('recovered work never replaces a file that has moved on without asking', async () => {
  await launch(); const a = await saved('Mine.', 'A.goldenrod'); await page.keyboard.type(' More.')
  await expect.poll(() => recovered().join(), { timeout: 15_000 }).toContain('More')
  await restart({ autosaveSeconds: 5 }); change(a, 'Mine.', 'Newer.')
  await page.getByRole('button', { name: 'Recover', exact: true }).first().click(); await expect(script()).toContainText('Mine. More.')
  await page.waitForTimeout(7000); expect(text(a)).toBe('Newer.')
  await answer(2); await menu('file.save'); await page.waitForTimeout(800); expect(text(a)).toBe('Newer.')
  await answer(0); await menu('file.save'); await expect.poll(() => text(a)).toBe('Mine. More.')
})

test('saving halfway through a new name does not add a second person', async () => {
  await launch(); const a = await saved('Rain.', 'A.goldenrod')
  await page.getByRole('tab', { name: 'People' }).or(page.getByRole('button', { name: 'People', exact: true })).first().click()
  await page.getByRole('button', { name: 'Add character' }).click(); await page.keyboard.type('Mar'); await menu('file.save'); await page.waitForTimeout(500)
  await page.keyboard.type('iana'); await page.keyboard.press('Enter'); await menu('file.save')
  await expect.poll(() => read(a).characters.map((c: any) => c.name)).toEqual(['MARIANA'])
})
