/** A writer's day in the real app: typing, pasting, restructuring, revising and losing power. */
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { chmodSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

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
  if (!p || p.exitCode !== null || p.signalCode !== null) return
  const ended = new Promise(r => p.once('exit', r))
  p.kill('SIGKILL')
  await ended
}
const menu = (id: string) => app!.evaluate(({ Menu }, id) => { Menu.getApplicationMenu()!.getMenuItemById(id)!.click() }, id)
const env = (key: string, value: string) => app!.evaluate((_e, [k, v]) => { process.env[k!] = v }, [key, value])
const press = async (...keys: string[]) => { for (const k of keys) await page.keyboard.press(k) }
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
const script = () => page.locator('.ProseMirror').first()
/** What the document holds, once the editor has handed over its last keystroke. */
const lines = () => page.evaluate(() => {
  const s = (window as any).__app.getState(); s.editor?.flush()
  return (window as any).__app.getState().doc.elements.map((e: any) => `${e.type}:${e.runs.map((r: any) => r.text).join('')}`) as string[]
})
const marked = () => page.evaluate(() => (window as any).__app.getState().doc.elements.flatMap((e: any, i: number) => [...(e.revDeleted ? [`${i}^`] : []), ...(e.runs.some((r: any) => r.rev) ? [`${i}`] : [])]))
const paste = (data: Record<string, string>) => page.evaluate(d => {
  const t = new DataTransfer()
  for (const [k, v] of Object.entries(d)) t.setData(k, v)
  document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: t, bubbles: true, cancelable: true }))
}, data)
const copy = () => page.evaluate(() => {
  const t = new DataTransfer()
  document.activeElement!.dispatchEvent(new ClipboardEvent('copy', { clipboardData: t, bubbles: true, cancelable: true }))
  return Object.fromEntries(t.types.map(k => [k, t.getData(k)]))
})
async function blank() { await page.getByRole('button', { name: 'New script' }).click(); await expect(script()).toBeFocused() }
/** Real keys only: \n is Return, \t is Tab. */
async function write(text: string) { for (const c of text) await (c === '\n' ? press('Enter') : c === '\t' ? press('Tab') : page.keyboard.type(c)) }
const PIERS = ['int. lamp room - night\n', 'The keeper counts the seconds between two flashes and writes down a third.\n', "\tkeeper\nThat's one too many.\n",
  'ext. rock stair - dawn\n', 'Forty wet steps. Someone has swept them.\n', 'int. boat shed - day\n', 'The dinghy is dry. Its oars are not.'].join('')
const DRAFT = ['scene:INT. LAMP ROOM - NIGHT', 'action:The keeper counts the seconds between two flashes and writes down a third.', 'character:KEEPER', "dialogue:That's one too many.",
  'scene:EXT. ROCK STAIR - DAWN', 'action:Forty wet steps. Someone has swept them.', 'scene:INT. BOAT SHED - DAY', 'action:The dinghy is dry. Its oars are not.']

test.beforeEach(async () => { errors.length = 0; dir = mkdtempSync(join(tmpdir(), 'goldenrod-writer-')); await launch() })
test.afterEach(async () => { await kill(); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); expect(errors).toEqual([]) })

test('a script typed from nothing with the keyboard alone, undone and redone in full', async () => {
  await blank(); await write(PIERS)
  expect(await lines()).toEqual(DRAFT)
  for (let i = 0; i < 40; i++) await press(`${mod}+z`)
  expect((await lines()).join('')).not.toContain('KEEPER')
  for (let i = 0; i < 40; i++) await press(`${mod}+Shift+z`)
  expect(await lines()).toEqual(DRAFT)
})

test('a transition typed on an empty heading, and quick typing after Return', async () => {
  await blank(); await write('int. shed - day\nRain.\n\n')
  expect((await lines()).at(-1)).toBe('scene:')
  await write('cut to:')
  expect((await lines()).at(-1)).toBe('transition:CUT TO:')
  await write('\n')
  // Return on an empty heading offers a list a frame later. Letters already typed must not be taken as its shortcuts.
  await page.evaluate(() => { const raf = window.requestAnimationFrame; window.requestAnimationFrame = f => raf(() => raf(() => raf(f))) })
  await page.keyboard.press('Enter'); await page.keyboard.type('the pat')
  await page.waitForTimeout(150)
  await page.keyboard.type('h')
  expect((await lines()).at(-1)).toBe('scene:THE PATH')
})

test('text copied out as plain text comes back as the same script', async () => {
  await blank(); await write(PIERS)
  await press(`${mod}+a`)
  const data = await copy()
  await press('Backspace')
  await paste({ 'text/plain': data['text/plain'] })
  await expect.poll(lines).toEqual(DRAFT)
  await press(`${mod}+a`); await press('Backspace')
  await paste(data)
  await expect.poll(lines).toEqual(DRAFT)
})

test('go to scene leaves the heading unselected, and Select Scene then Delete takes the whole scene', async () => {
  await blank(); await write(PIERS)
  await expect(page.locator('.g-scene')).toHaveCount(3)
  await menu('edit.goto'); await expect(page.locator('.g-dialog')).toBeVisible()
  await page.keyboard.type('2'); await press('Enter')
  await expect(page.locator('.g-status')).toContainText('Scene 2')
  await page.keyboard.type('x')
  expect((await lines())[4]).toBe('scene:XEXT. ROCK STAIR - DAWN')
  await press(`${mod}+z`)
  await press(`${mod}+Shift+a`, 'Backspace')
  expect(await lines()).toEqual(DRAFT.filter((_, i) => i !== 4 && i !== 5))
  await press(`${mod}+z`)
  expect(await lines()).toEqual(DRAFT)
})

test('scene changes from panels carry revision marks and undo with them', async () => {
  await blank(); await write(PIERS)
  await menu('prod.revisionMode')
  await expect.poll(() => page.evaluate(() => (window as any).__app.getState().doc.revisions.mode)).toBe(true)
  const scenes = page.locator('.g-scene')
  await scenes.nth(1).click()
  await menu('prod.omit')
  await expect.poll(marked).toEqual(['4'])
  await expect.poll(() => page.evaluate(() => (window as any).__app.getState().layout.pages[0].rev)).toBe(1)
  await menu('edit.undo')
  await expect.poll(marked).toEqual([])
  await scenes.nth(1).focus(); await press('Delete')
  await expect.poll(marked).toEqual(['4^'])
  await scenes.first().click(); await menu('edit.undo')
  await expect.poll(lines).toEqual(DRAFT)
  await menu('view.cards')
  await page.locator('.ic-card').nth(0).focus(); await press('Alt+ArrowRight')
  await expect.poll(async () => (await lines())[0]).toBe('scene:EXT. ROCK STAIR - DAWN')
  expect((await marked()).length).toBeGreaterThan(1)
  await menu('edit.undo')
  await expect.poll(marked).toEqual([])
  expect(await lines()).toEqual(DRAFT)
})

test('the revision mark stands clear of the right-hand scene number', async () => {
  await blank(); await write(PIERS)
  await page.evaluate(() => (window as any).__app.getState().update((d: any) => ({ ...d, numbering: { ...d.numbering, enabled: true, left: true, right: true, start: 125 } })))
  await menu('prod.revisionMode')
  await page.locator('.gr-line').nth(4).click(); await page.keyboard.type('x')
  await expect(page.locator('.gr-star')).toHaveCount(1)
  const gap = await page.evaluate(() => {
    const line = document.querySelectorAll<HTMLElement>('.gr-line')[4], ch = line.getBoundingClientRect().width / parseFloat(getComputedStyle(line).width)
    const css = getComputedStyle(line, '::after'), right = line.getBoundingClientRect().right - parseFloat(css.right) * ch - parseFloat(css.width) * ch
    return document.querySelector('.gr-star')!.getBoundingClientRect().left - (right + 3 * 9.6 * ch)
  })
  expect(gap).toBeGreaterThan(0)
})

test('a numbered template opens with nothing to save', async () => {
  await menu('file.newTemplate')
  await page.locator('.g-dialog .g-tpl', { hasText: 'Multi-camera sitcom' }).dblclick()
  await expect(page.locator('.gr-line[data-num]').first()).toBeVisible()
  await page.waitForTimeout(300)
  expect(await page.evaluate(() => (window as any).__app.getState().dirty)).toBe(false)
  await script().click(); await page.keyboard.type('x')
  await expect.poll(() => page.evaluate(() => (window as any).__app.getState().dirty)).toBe(true)
})

test('Escape leaves Focus Mode with the cursor still in the script', async () => {
  await blank(); await write('int. shed - day\nRain.')
  const focus = () => page.evaluate(() => (window as any).__app.getState().focus)
  await menu('view.focus')
  await expect.poll(focus).toBe(true)
  await press('Escape')
  await expect.poll(focus).toBe(false)
  await expect(script()).toBeFocused()
  await page.keyboard.type(' Harder now.')
  expect((await lines()).at(-1)).toBe('action:Rain. Harder now.')
})

test('split view opens the script at the cursor', async () => {
  await blank()
  await page.evaluate(() => { const s = (window as any).__app.getState(); s.load({ ...s.doc, id: 'long', elements: Array.from({ length: 240 }, (_, i) => ({ id: `l${i}`, type: i % 4 ? 'action' : 'scene', runs: [{ text: i % 4 ? `The tide turns for the ${i}th time.` : `INT. PIER ${i} - DAY` }], ...(i % 4 ? {} : { scene: {} }) })) }, null) })
  await page.waitForFunction(() => (window as any).__app.getState().layout?.pages.length > 4)
  await script().click(); await press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await menu('view.split'); await menu('view.cards')
  const last = page.locator('[data-pane="2"] .gr-line').last()
  await expect(last).toBeInViewport()
})

test('autosave reports a folder it cannot write to, recovers, and a crash loses nothing', async () => {
  test.skip(process.platform === 'win32', 'folder permissions work differently')
  await blank(); await write(PIERS)
  await page.evaluate(() => (window as any).__app.getState().setPrefs({ autosaveSeconds: 1 }))
  const path = join(dir, 'Lamp.goldenrod')
  await env('GOLDENROD_DIALOG_PATH', path); await menu('file.save')
  await expect(page.locator('.g-doc-state')).toHaveText(/^Saved/)
  chmodSync(dir, 0o500)
  try {
    await page.keyboard.type(' Nor is the floor.')
    await expect(page.getByRole('alert')).toContainText('Could not save', { timeout: 8000 })
  } finally { chmodSync(dir, 0o700) }
  await expect.poll(() => readFileSync(path, 'utf8'), { timeout: 8000 }).toContain('Nor is the floor.')
  await page.evaluate(() => (window as any).__app.getState().setPrefs({ autosaveSeconds: 0 }))
  await page.keyboard.type(' Or the rope.')
  await page.waitForTimeout(6500)
  await kill(); await launch()
  await page.getByRole('button', { name: 'Recover', exact: true }).click()
  await expect(script()).toContainText('Or the rope.')
})
