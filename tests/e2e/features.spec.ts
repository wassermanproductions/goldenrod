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
  app = await _electron.launch({ args: ['.'], cwd: root, env: { ...process.env as Record<string, string>, GOLDENROD_E2E: '1', GOLDENROD_E2E_QUERY: 'test', GOLDENROD_USER_DATA: join(dir, 'user data') } })
  page = await app.firstWindow()
  await page.waitForLoadState('load')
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

test('Return and Tab take the likely answer, and Escape or a setting leaves it alone', async () => {
  await write(SCENES)
  // Adam, then Alice: Adam is next, and Return says so.
  await press('Tab'); await expect.poll(offered).toEqual(['ADAM', 'ALICE'])
  await press('Enter'); await write('And again.\n')
  expect((await lines()).slice(-3)).toEqual(['character:ADAM', 'dialogue:And again.', 'action:'])
  // Tab takes a listed name too.
  await press('Tab'); await expect.poll(offered).toEqual(['ALICE', 'ADAM']); await press('Tab', 'Enter'); await write('Done.\n')
  expect((await lines()).slice(-3)).toEqual(['character:ALICE', 'dialogue:Done.', 'action:'])
  // Escape puts the guess away and Return carries on to action.
  await press('Tab'); await expect.poll(offered).toEqual(['ADAM', 'ALICE']); await press('Escape', 'Enter')
  expect((await lines()).at(-1)).toBe('action:')
  await page.evaluate(() => (window as any).__app.getState().setPrefs({ guessSpeaker: false }))
  await press('Tab'); await expect.poll(offered).toEqual(['ADAM', 'ALICE']); await press('Enter')
  expect((await lines()).at(-1)).toBe('action:')
})

test('a heading takes its time from Return, drops an unused dash, and Escape hides one list only', async () => {
  await write('int. lamp room - night\nQuiet.\next. la'); await press('Enter', 'Tab'); await expect.poll(async () => (await offered())[0]).toBe('NIGHT')
  await press('Enter'); expect((await lines()).slice(-2)).toEqual(['scene:EXT. LAMP ROOM - NIGHT', 'action:'])
  await write('Wind.\nint. boat shed'); await press('Tab'); await expect.poll(async () => (await offered()).length).toBeGreaterThan(3)
  await press('Escape', 'Enter'); expect((await lines()).slice(-2)).toEqual(['scene:INT. BOAT SHED', 'action:'])
  await write('Rope.\n'); await menu('el.scene'); await expect.poll(async () => (await last()).type).toBe('scene'); await write('i'); await expect.poll(async () => (await offered()).length).toBeGreaterThan(0)
  await press('Escape'); await expect.poll(offered).toEqual([]); await write('nt. '); await expect.poll(offered).toContain('BOAT SHED')
})

test('accents, brackets, extensions after a name, and entries the writer does not want', async () => {
  await write('int. lamp room - night\nQuiet.\n\tzoë\nHi.\n\tzoe'); await expect.poll(offered).toEqual(['ZOË'])
  await press('Enter'); await write('(softly)'); await press('Enter'); await write('Hello.\n')
  expect((await lines()).slice(-4)).toEqual(['character:ZOË', 'parenthetical:(softly)', 'dialogue:Hello.', 'action:'])
  await page.evaluate(() => (window as any).__app.getState().setPrefs({ tabAfterName: 'extension' }))
  await write('\tzo'); await press('Tab', 'Tab'); await expect.poll(offered).toContain('(O.S.)'); await write('o'); await press('Enter')
  expect((await lines()).slice(-2)).toEqual(['character:ZOË (O.S.)', 'dialogue:'])
  await menu('tools.smart'); await dialog().getByRole('button', { name: 'Stop suggesting ZOË' }).click(); await dialog().getByRole('button', { name: 'Save lists' }).click()
  await script().locator('.gr-line').last().click(); await write('Bye.\n\tz'); await page.waitForTimeout(200); expect(await offered()).toEqual([])
  await page.evaluate(() => (window as any).__app.getState().setPrefs({ suggestOff: ['location', 'sublocation'] }))
  await press('Backspace', 'Backspace', 'Enter'); await menu('el.scene'); await expect.poll(async () => (await last()).type).toBe('scene'); await write('int. l'); await expect.poll(offered).toEqual([]); await page.waitForTimeout(300); expect(await offered()).toEqual([])
})

test('a script can open on FADE IN', async () => {
  await write('fade in:\nint. house - day'); await press('Escape', 'Enter')
  expect((await lines()).slice(0, 2)).toEqual(['action:FADE IN:', 'scene:INT. HOUSE - DAY'])
})

test('the way writers really type: capitals, headings without a period, and FADE IN at the left', async () => {
  await page.evaluate(() => (window as any).__app.getState().update((d: any) => ({ ...d, macros: [{ id: 'm', trigger: 'teh', text: 'the' }] })))
  await write('int. shed - day'); await press('Escape', 'Enter'); await write('Teh cat. And teh dog. TEH END.\n')
  expect((await lines()).at(-2)).toBe('action:The cat. And the dog. THE END.')
  await write('fade in:'); await press('Enter')
  expect((await lines()).at(-2)).toBe('action:FADE IN:')
  await write('int bakery'); await press('Escape', 'Enter')
  expect((await lines()).at(-2)).toBe('scene:INT BAKERY')
  await write('Bread.\ncut to:'); await press('Enter')
  expect((await lines()).at(-2)).toBe('transition:CUT TO:')
})

test('the page makes room for panels, fits the width on request, and keeps its place', async () => {
  const drawn = () => page.evaluate(() => +getComputedStyle(document.querySelector('.gr-zoom')!).zoom)
  /** How far text runs past the right edge of the pane. */
  const over = () => page.evaluate(() => { const r = document.querySelector('.gr-root')!.getBoundingClientRect(); return Math.max(...[...document.querySelectorAll('.gr-line')].map(l => l.getBoundingClientRect().right)) - r.right })
  const pref = (patch: object) => page.evaluate(p => (window as any).__app.getState().setPrefs(p), patch)
  await write('int. lamp room - night\n'); for (let i = 0; i < 30; i++) { await page.keyboard.insertText(`Rain ${i} falls on the glass and nobody in the whole of the lamp room looks up to see it at all.`); await press('Enter') }
  await pref({ navigator: true, inspector: true }); await page.setViewportSize({ width: 900, height: 600 })
  await expect.poll(drawn).toBeLessThan(0.95); await expect.poll(over).toBeLessThanOrEqual(0)
  // A zoom chosen by hand is kept, and Fit Page Width follows the window.
  await menu('view.zoomReset'); await expect.poll(drawn).toBe(1)
  await menu('view.zoomFit'); await expect.poll(drawn).toBeLessThan(0.8)
  await pref({ navigator: false, inspector: false }); await page.setViewportSize({ width: 1280, height: 820 }); await expect.poll(drawn).toBeGreaterThan(1.2)
  await menu('view.zoomFit'); await expect.poll(drawn).toBe(1)
  // Going to Draft View and back leaves the same line on screen.
  const at = () => page.evaluate(() => { const l = [...document.querySelectorAll('.gr-line')].find(x => x.textContent!.startsWith('Rain 12 '))!.getBoundingClientRect(); return l.top > 60 && l.bottom < innerHeight - 20 })
  await script().locator('.gr-line', { hasText: 'Rain 12 ' }).click()
  for (const id of ['view.draft', 'view.pages', 'view.zoomIn', 'view.zoomOut']) { await menu(id); await page.waitForTimeout(150); expect(await at(), id).toBe(true) }
})
