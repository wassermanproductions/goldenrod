/** The review bars, finding by format, printing the plan, character arcs, the backup folder and hidden notes. */
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { endApp, removeDir } from '../fixtures/electron'

const root = resolve(import.meta.dirname, '../..')
let dir: string, app: ElectronApplication, page: Page
const errors: string[] = []
const env = (key: string, value: string) => app.evaluate((_e, [k, v]) => { process.env[k!] = v }, [key, value])
const file = async (name: string) => { const p = join(dir, name); await env('GOLDENROD_DIALOG_PATH', p); return p }
const menu = (id: string) => app.evaluate(({ Menu }, id) => { Menu.getApplicationMenu()!.getMenuItemById(id)!.click() }, id)
const script = () => page.locator('.ProseMirror').first()
const doc = () => page.evaluate(() => { const g = (window as any).__app; g.getState().editor?.flush(); return JSON.parse(JSON.stringify(g.getState().doc)) })
const text = (e: any): string => e.runs.map((r: any) => r.text).join('')
const mac = process.platform === 'darwin', end = mac ? 'Meta+ArrowRight' : 'End', undo = mac ? 'Meta+z' : 'Control+z'

const SCENE = (n: number, extra = '') => `INT. LAMP ROOM ${n} - NIGHT\n\nThe keeper counts ${n} lamps and writes the number down twice.\n\nODILE\nThat makes ${n}.\n${extra}\n`
async function open(fountain: string) {
  writeFileSync(await file('Lamps.fountain'), fountain)
  await menu('file.import')
  await expect(script()).toContainText('LAMP ROOM')
}
const long = () => open(Array.from({ length: 24 }, (_, i) => SCENE(i + 1)).join('\n'))
/** Whether an element is inside the part of the page that is showing. */
const inView = (selector: string) => page.locator(selector).first().evaluate(e => { const r = e.getBoundingClientRect(), b = e.closest('.gr-root')!.getBoundingClientRect(); return r.top >= b.top && r.bottom <= b.bottom })
/** The end of a line, by way of its last row: a wrapped line has more than one. */
const endOf = async (words: string) => {
  const line = script().locator('.gr-line', { hasText: words }).first(); await line.scrollIntoViewIfNeeded()
  await line.click({ position: { x: 12, y: (await line.boundingBox())!.height - 6 } }); await page.keyboard.press(end)
}

test.beforeEach(async () => {
  errors.length = 0
  dir = mkdtempSync(join(tmpdir(), 'goldenrod-review-'))
  app = await _electron.launch({ args: ['.'], cwd: root, env: { ...process.env as Record<string, string>, GOLDENROD_E2E: '1', GOLDENROD_USER_DATA: join(dir, 'user data') } })
  page = await app.firstWindow()
  await page.waitForLoadState('load')
  await page.goto(`${page.url().split('?')[0]}?test`)
  page.on('pageerror', e => errors.push(String(e.stack ?? e)))
  await page.waitForFunction(() => !!(window as any).__app)
  await page.waitForSelector('.g-home, .g-titlebar')
})
test.afterEach(async () => { await endApp(app.process()); removeDir(dir); expect(errors).toEqual([]) })

test('tracked changes are reviewed one after another from the keyboard, with the script still in reach', async () => {
  await long()
  await menu('prod.trackChanges')
  for (const [at, words] of [['counts 2 lamps', ' First.'], ['counts 12 lamps', ' Second.'], ['counts 23 lamps', ' Third.']]) { await endOf(at); await page.keyboard.insertText(words) }
  await script().locator('.gr-line').first().click()
  await menu('prod.reviewChanges')
  const bar = page.getByRole('region', { name: 'Review changes' }), now = script().locator('.gr-spot')
  await expect(bar).toContainText('1 of 3')
  await expect(now).toHaveText(' First.')
  await expect(bar.getByRole('button', { name: 'Accept', exact: true })).toBeFocused()
  await page.keyboard.press('ArrowRight'); await expect(now).toHaveText(' Second.'); expect(await inView('.gr-spot')).toBe(true)
  await page.keyboard.press('ArrowRight'); await expect(now).toHaveText(' Third.'); expect(await inView('.gr-spot')).toBe(true)
  await page.keyboard.press('ArrowRight'); await expect(bar).toContainText('1 of 3')
  await page.keyboard.press('ArrowLeft'); await expect(bar).toContainText('3 of 3')
  await page.keyboard.press('ArrowLeft')

  // The page can be written on while the bar stays where it was.
  await endOf('counts 12 lamps'); await page.keyboard.insertText(' Kept going.')
  await expect(bar).toContainText('2 of 3')
  await menu('prod.reviewChanges')
  await expect(bar.getByRole('button', { name: 'Accept', exact: true })).toBeFocused()
  await page.keyboard.press('r')
  await expect(bar).toContainText('2 of 2'); await expect(now).toHaveText(' Third.')
  expect((await doc()).elements.map(text)).toContain('The keeper counts 12 lamps and writes the number down twice.')
  await page.keyboard.press('a')
  await expect(bar).toContainText('1 of 1')
  const accepted = (await doc()).elements.find((e: any) => text(e).endsWith(' Third.'))
  expect(accepted.runs.some((r: any) => r.change)).toBe(false)
  await page.keyboard.press(undo)
  await expect(bar).toContainText('of 2')

  await bar.getByRole('button', { name: 'Show list' }).click()
  await expect(bar.getByRole('listitem')).toHaveCount(2)
  await bar.getByRole('listitem').first().getByRole('button').click()
  await expect(now).toHaveText(' First.')
  await bar.getByRole('button', { name: 'Accept all' }).click()
  await expect(bar).toContainText('Nothing to review')
  await expect(now).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(bar).toHaveCount(0); await expect(script()).toBeFocused()
})

test('format check results are fixed, skipped and visited from the bar', async () => {
  await open(`${Array.from({ length: 12 }, (_, i) => SCENE(i + 1)).join('\n')}\nLAMP ROOM\n\nOdile  waits by the  door.\n\nThe lamp ( still lit.\n`)
  await page.evaluate(() => { const g = (window as any).__app; g.getState().update((d: any) => ({ ...d, elements: d.elements.map((e: any) => (e.type === 'dialogue' && e.runs[0].text === 'That makes 3.' ? { ...e, runs: [{ text: 'That  makes 3.' }] } : e)) })) })
  await script().locator('.gr-line').first().click()
  await menu('tools.reformat')
  const bar = page.getByRole('region', { name: 'Format check' }), now = script().locator('.gr-spot-line')
  await expect(now).toHaveText('That  makes 3.')
  const count = async () => Number((await bar.locator('.g-review-n').textContent())!.split(' of ')[1])
  const start = await count()
  await page.keyboard.press('f')
  await expect.poll(count).toBe(start - 1)
  await expect(script()).toContainText('That makes 3.')
  await expect(now).not.toHaveText('That makes 3.'); expect(await inView('.gr-spot-line')).toBe(true)
  await page.keyboard.press('i')
  await expect.poll(count).toBe(start - 2)
  expect(await bar.evaluate(b => b.contains(document.activeElement))).toBe(true)

  // Escape leaves the cursor at the place that was showing.
  const line = await now.textContent()
  await page.keyboard.press('Escape')
  await expect(script()).toBeFocused()
  await page.keyboard.insertText('X')
  expect((await doc()).elements.map(text)).toContain(`X${line}`)
  await page.keyboard.press(undo)

  await menu('tools.reformat')
  await bar.getByRole('button', { name: /^Fix all/ }).click()
  await expect(page.locator('.g-toast').filter({ hasText: 'Fixed' })).toBeVisible()
  await expect.poll(async () => (await doc()).elements.some((e: any) => /\S {2}\S/.test(text(e)))).toBe(false)
  await page.keyboard.press(undo)
  await expect.poll(async () => (await doc()).elements.some((e: any) => /\S {2}\S/.test(text(e)))).toBe(true)
})

test('the example shortcut for a close shot leaves one space', async () => {
  await open(SCENE(1))
  await menu('tools.macros')
  await page.getByRole('button', { name: 'Start with examples' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await endOf('counts 1 lamps'); await page.keyboard.press('Enter')
  await page.keyboard.type('cu the lamp')
  await expect.poll(async () => (await doc()).elements.map(text)).toContain('CLOSE ON the lamp')
})

test('the beat board and the outline are saved as PDF, on one page or tiled', async () => {
  await open(SCENE(1))
  await page.evaluate(() => { const g = (window as any).__app; g.getState().setPrefs({ theme: 'midnight' }); g.getState().update((d: any) => ({ ...d, goals: { ...d.goals, targetPages: 110 },
    beats: Array.from({ length: 40 }, (_, i) => ({ id: `b${i}`, title: `Beat ${i}`, text: 'The lamps go out one by one.', color: '#4a86e0', x: (i % 8) * 300, y: Math.floor(i / 8) * 220, w: 240, h: 150 })),
    outline: [{ id: 'o1', laneId: d.lanes[0].id, title: 'Lamps', text: '', color: '#5aa552', start: 0, end: 30 }] })) })
  const pagesOf = (p: string) => (readFileSync(p, 'latin1').match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length
  for (const [view, name] of [['view.board', 'beat board'], ['view.outline', 'outline']]) {
    await menu(view)
    for (const [i, tiled] of [[2, false], [3, true]] as const) {
      const out = await file(`${name} ${i}.pdf`), button = page.getByRole('button', { name: `Print ${name}` })
      await button.focus(); await page.keyboard.press('Enter')
      const picks = page.getByRole('group', { name: `Print ${name}` }).getByRole('button')
      await expect(picks).toHaveCount(4)
      const across = Number(/across (\d+) pages/.exec((await picks.nth(3).textContent())!)![1])
      await picks.nth(i).click()
      await expect.poll(() => (existsSync(out) ? pagesOf(out) : 0), { timeout: 15000 }).toBeGreaterThan(0)
      if (tiled) expect(pagesOf(out)).toBeGreaterThanOrEqual(across); else expect(pagesOf(out)).toBeLessThan(across)
    }
  }
})

test('a character arc is read and written scene by scene in Insights', async () => {
  await open([1, 2, 3].map(n => SCENE(n)).join('\n') + '\nINT. LAMP ROOM 4 - NIGHT\n\nDark.\n\nPIKE\nWho is there?\n')
  await menu('tools.arcs')
  const panel = page.locator('.in-panel').filter({ has: page.getByRole('heading', { name: 'Character arc' }) }), who = panel.getByRole('combobox', { name: 'Character' })
  await expect(who).toBeFocused(); await expect(who).toHaveValue('ODILE')
  await expect(panel).toContainText('Odile is in 3 of 4 scenes')
  const rows = panel.getByRole('listitem').filter({ has: page.getByRole('textbox') })
  await expect(rows).toHaveCount(4); await expect(rows.nth(0)).toContainText('1 line'); await expect(rows.nth(3)).toContainText('No lines')
  const second = panel.getByRole('textbox', { name: 'Odile, arc beat in scene 2' })
  await second.fill('Starts to doubt the count.'); await second.blur()
  const beats = async () => (await doc()).elements.filter((e: any) => e.type === 'scene').map((e: any) => e.scene?.arcBeats ?? {})
  await expect.poll(beats).toEqual([{}, { ODILE: 'Starts to doubt the count.' }, {}, {}])
  await expect(panel).toContainText('with an arc beat in 1')
  await who.selectOption('PIKE'); await expect(panel.getByRole('textbox', { name: /scene 2/ })).toHaveValue('')
  await panel.getByRole('radio', { name: 'Their scenes' }).click(); await expect(rows).toHaveCount(1)
  await panel.getByRole('textbox').fill('Turns up.'); await panel.getByRole('textbox').blur()
  await expect.poll(async () => (await beats())[3]).toEqual({ PIKE: 'Turns up.' })
  await menu('edit.undo'); await expect.poll(async () => (await beats())[3]).toEqual({})
  await menu('edit.undo'); await expect.poll(async () => (await beats())[1]).toEqual({})
  await rows.first().getByRole('button').click()
  await expect(script()).toBeFocused()
  await expect(page.locator('.g-status')).toContainText('Scene 4')
})

test('find looks for formatting, alone or with words, and replaces only that', async () => {
  await open(SCENE(1))
  await page.evaluate(() => { const g = (window as any).__app; g.getState().update((d: any) => ({ ...d, elements: d.elements.map((e: any) => (e.type === 'action' ? { ...e, runs: [{ text: 'A lamp, ' }, { text: 'a lamp', b: true }, { text: ' and a lamp.' }] } : e)) })) })
  await menu('edit.find')
  const bar = page.getByRole('search'), n = bar.locator('.g-find-n')
  await bar.getByRole('button', { name: 'Format: Any format' }).click()
  await page.getByRole('menuitemradio', { name: 'Bold' }).click()
  await expect(n).toHaveText('1 of 1')
  await expect(bar.getByRole('button', { name: 'Format: Bold' })).toBeVisible()
  await bar.getByRole('textbox', { name: 'Find' }).fill('lamp'); await expect(n).toHaveText('1 of 1')
  await bar.getByRole('textbox', { name: 'Replace with' }).fill('candle')
  await bar.getByRole('button', { name: 'All', exact: true }).click()
  await expect.poll(async () => (await doc()).elements.find((e: any) => e.type === 'action').runs.map((r: any) => [r.text, !!r.b])).toEqual([['A lamp, ', false], ['a candle', true], [' and a lamp.', false]])
})

test('backups go to a folder the writer chooses, and older ones stay in reach', async () => {
  await open(SCENE(1))
  const home = join(dir, 'user data', 'backups'), place = join(dir, 'My drive')
  mkdirSync(place)
  const files = (d: string): string[] => (existsSync(d) ? readdirSync(d, { recursive: true }).map(String).filter(f => f.endsWith('.goldenrod')) : [])
  const save = async (words: string) => { await endOf('counts 1 lamps'); await page.keyboard.insertText(words); await file('Lamps.goldenrod'); await menu('file.save'); await expect(page.locator('.g-doc-state')).toHaveText(/^Saved/) }
  await save(' One.'); await save(' Two.')
  await expect.poll(() => files(home).length).toBe(1)

  const settings = async () => { await menu('app.settings'); await page.getByRole('dialog').getByRole('button', { name: 'Files and you' }).click(); return page.getByRole('group', { name: 'Backup folder' }) }
  let box = await settings()
  await expect(box.getByRole('status')).toContainText('backups')
  await file('Not there'); await box.getByRole('button', { name: 'Change…' }).click()
  await expect(box.getByRole('alert')).toContainText('cannot be reached')
  await file('My drive'); await box.getByRole('button', { name: 'Change…' }).click()
  await expect(box.getByRole('status')).toContainText('My drive')
  await expect(box.getByRole('alert')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await save(' Three.')
  await expect.poll(() => files(place).length).toBe(1); expect(files(home)).toHaveLength(1)

  await menu('file.history')
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Open as copy' })).toHaveCount(2)
  await page.keyboard.press('Escape')

  // With the drive gone, the copy still lands somewhere safe and nothing is made in its place.
  removeDir(place)
  await save(' Four.')
  await expect.poll(() => files(home).length).toBe(2); expect(existsSync(place)).toBe(false)
  box = await settings()
  await expect(box.getByRole('alert')).toContainText('standard folder until it is back')
  await box.getByRole('button', { name: 'Use the standard folder' }).click()
  await expect(box.getByRole('alert')).toHaveCount(0)
})

test('script note marks can be left out of the page', async () => {
  await open(SCENE(1))
  await script().getByText('counts 1 lamps').dblclick({ position: { x: 20, y: 6 } })
  await menu('ins.note')
  const mark = script().locator('.gr-note'), chip = page.locator('.gr-nm')
  await expect(mark).toHaveCount(1); await expect(chip).toBeVisible()
  const plain = () => mark.evaluate(e => { const c = getComputedStyle(e); return c.boxShadow === 'none' && c.backgroundColor === 'rgba(0, 0, 0, 0)' })
  const ticked = () => app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.getMenuItemById('view.notes')!.checked)
  expect(await plain()).toBe(false); expect(await ticked()).toBe(true)
  await page.getByRole('tab', { name: 'Scenes' }).click()
  await menu('view.notes')
  await expect.poll(plain).toBe(true); await expect(chip).toBeHidden(); await expect.poll(ticked).toBe(false)
  await mark.click()
  await expect(page.getByRole('tab', { name: 'Scenes' })).toHaveAttribute('aria-selected', 'true')
  expect((await doc()).notes).toHaveLength(1)
  await menu('view.notes')
  await expect.poll(plain).toBe(false); await expect(chip).toBeVisible()
  await mark.click()
  await expect(page.getByRole('tab', { name: 'Notes' })).toHaveAttribute('aria-selected', 'true')
})

test('board toolbars keep every control in reach in a narrow pane', async () => {
  await long()
  await page.evaluate(() => { const g = (window as any).__app; g.getState().update((d: any) => ({ ...d, beats: [{ id: 'b', title: 'One', text: '', color: '#4a86e0', x: 0, y: 0, w: 240, h: 150 }], outline: [{ id: 'o', laneId: d.lanes[0].id, title: 'Lamps', text: '', color: '#5aa552', start: 0, end: 8 }] })) })
  for (const [w, h] of [[1360, 880], [980, 640]]) {
    await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w!, h!), [w, h])
    for (const view of ['cards', 'board', 'outline']) {
      await page.evaluate(v => (window as any).__app.getState().set({ view: 'script', split: v }), view)
      const pane = page.locator('[data-pane="2"]')
      if (view === 'board') await pane.locator('.bb-card').click()
      if (view === 'outline') await pane.locator('.ot-item').click()
      if (view === 'cards') await pane.locator('.ic-card').first().click()
      await page.waitForTimeout(250)
      const lost = await pane.evaluate(p => { const b = p.getBoundingClientRect(); return [...p.querySelectorAll('.pl-bar, .pl-float, .ot-inspect-tools')].flatMap(t => [...t.querySelectorAll('button, input:not([type=color]):not([type=file]), select')]).filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.left < b.left - 1 || r.right > b.right + 1 || r.top < b.top - 1 || r.bottom > b.bottom + 1) }).map(e => e.getAttribute('aria-label') || e.textContent) })
      expect(lost, `${view} at ${w}`).toEqual([])
    }
  }
})
