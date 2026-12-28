/** Templates of one's own, outline text, custom elements, inserting scripts and full title pages. */
import { expect, test, _electron } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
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
async function kill() { const p = app?.process(); app = null; if (p) await endApp(p) }
const menu = (id: string) => app!.evaluate(({ Menu }, id) => { Menu.getApplicationMenu()!.getMenuItemById(id)!.click() }, id)
const pick = (path: string, confirm = '0') => app!.evaluate((_e, [p, c]) => { process.env.GOLDENROD_DIALOG_PATH = p; process.env.GOLDENROD_CONFIRM = c }, [path, confirm])
const press = async (...keys: string[]) => { for (const k of keys) await page.keyboard.press(k) }
const script = () => page.locator('.ProseMirror').first()
const dialog = () => page.getByRole('dialog')
const doc = () => page.evaluate(() => { const g = (window as any).__app; g.getState().editor?.flush(); return JSON.parse(JSON.stringify(g.getState().doc)) })
const lines = async () => ((await doc())?.elements ?? []).map((e: any) => `${e.type}:${e.runs.map((r: any) => r.text).join('')}`) as string[]
async function blank() { await page.getByRole('button', { name: 'New script' }).click(); await expect(script()).toBeFocused() }
async function write(text: string) { for (const c of text) await (c === '\n' ? press('Enter') : c === '\t' ? press('Tab') : page.keyboard.type(c)) }
/** A script that is open keeps its window, so the next one arrives in a window of its own. */
async function opens(act: () => Promise<unknown>) {
  const next = app!.waitForEvent('window'); await act(); page = await next
  page.on('pageerror', e => errors.push(String(e.stack ?? e)))
  await page.waitForLoadState('load'); await page.goto(`${page.url().split('?')[0]}?test`)
  await page.waitForFunction(() => !!(window as any).__app); await page.waitForSelector('.g-home, .g-titlebar')
}
/** Pictures for a person to look at, only when a folder is named. */
async function shot(name: string) {
  const to = process.env.GOLDENROD_SHOTS
  if (!to) return
  for (const theme of ['light', 'dark']) {
    await page.evaluate(t => (window as any).__app.getState().setPrefs({ theme: t }), theme)
    await page.waitForTimeout(250)
    await page.screenshot({ path: join(to, `${name}-${theme}.png`) })
  }
}

test.beforeEach(async () => { errors.length = 0; dir = mkdtempSync(join(tmpdir(), 'goldenrod-content-')); await launch() })
test.afterEach(async () => { await kill(); removeDir(dir); expect(errors).toEqual([]) })

test('a script is saved as a template, starts others, and can be renamed, shared and deleted', async () => {
  await blank(); await write('int. pier - day\nGulls.')
  await page.evaluate(() => (window as any).__app.getState().update((d: any) => ({ ...d, styles: { ...d.styles, action: { ...d.styles.action, left: 2 } }, macros: [{ id: 'm', trigger: 'gg', text: 'Gulls' }] })))
  await menu('file.saveTemplate')
  await dialog().getByLabel('Name').fill('Harbor'); await dialog().getByLabel('Include the script’s text').check(); await dialog().getByLabel('Use for new scripts').check()
  await shot('save-template')
  await press('Enter'); await expect(dialog()).toHaveCount(0)
  await app!.evaluate(() => { process.env.GOLDENROD_CONFIRM = '1' })
  await opens(() => menu('file.new'))
  await expect.poll(lines).toEqual(['scene:INT. PIER - DAY', 'action:Gulls.'])
  let d = await doc(); expect(d.styles.action.left).toBe(2); expect(d.macros[0].text).toBe('Gulls')

  await menu('file.newTemplate')
  const card = dialog().getByRole('button', { name: /^Harbor/ })
  await card.click(); await expect(dialog().getByLabel('Use for new scripts')).toBeChecked()
  await shot('templates')
  const name = dialog().getByRole('textbox', { name: 'Template name' })
  await name.fill('Harbor pilot'); await name.press('Enter')
  await expect(dialog().getByRole('button', { name: /^Harbor pilot/ })).toBeVisible()
  const out = join(dir, 'shared.json')
  await pick(out); await dialog().getByRole('button', { name: 'Export…' }).click(); await expect.poll(() => existsSync(out)).toBe(true)
  expect(JSON.parse(readFileSync(out, 'utf8')).name).toBe('Harbor pilot')
  await dialog().getByRole('button', { name: 'Import a template…' }).click()
  await expect(dialog().getByRole('button', { name: /^Harbor pilot 2/ })).toHaveAttribute('aria-pressed', 'true')
  await app!.evaluate(() => { process.env.GOLDENROD_CONFIRM = '1' })
  await dialog().getByRole('button', { name: 'Delete…' }).click(); await expect(dialog().getByRole('button', { name: /^Harbor pilot 2/ })).toBeVisible()
  await app!.evaluate(() => { process.env.GOLDENROD_CONFIRM = '0' })
  await dialog().getByRole('button', { name: 'Delete…' }).click(); await expect(dialog().getByRole('button', { name: /^Harbor pilot 2/ })).toHaveCount(0)
  await press('Escape'); await app!.evaluate(() => { process.env.GOLDENROD_CONFIRM = '1' })
  await menu('file.home')
  await expect(page.getByRole('heading', { name: 'My templates' })).toBeVisible()
  await shot('home-templates')
  await page.getByRole('button', { name: /^Harbor pilot/ }).click()
  await expect.poll(lines).toEqual(['scene:INT. PIER - DAY', 'action:Gulls.'])
})

/** Distance in pixels between the ink of each printed line and where its sheet puts it, outline text allowed for. */
const misplaced = () => page.evaluate(() => {
  const s = (window as any).__app.getState(), root = document.querySelector('.gr-root')!, z = s.prefs.zoom, line = 16
  const sheets = [...root.querySelectorAll('.gr-sheets > .gr-sheet')].map(x => x.getBoundingClientRect())
  const outline = [...root.querySelectorAll('.gr-line[data-type="outline"]')].filter(x => (x as HTMLElement).offsetParent).map(x => x.getBoundingClientRect())
  const bad: unknown[] = [], els = s.doc.elements, printed = els.filter((e: any) => e.type !== 'outline')
  s.layout.pages.forEach((p: any, i: number) => {
    const seen = new Set<string>()
    for (const l of p.lines) {
      if (l.kind !== 'text' || seen.has(l.elementId)) continue
      seen.add(l.elementId)
      if (i && s.layout.breaks.some((b: any) => b.elementId === l.elementId && b.offset && b.pageIndex === i)) continue
      const r = root.querySelector(`.gr-line[data-id="${l.elementId}"]`)!.getBoundingClientRect(), sheet = sheets[i]
      let extra = 0
      for (const o of outline) if (o.top > sheet.top && o.bottom <= r.top + 1) extra += o.height / z + line
      if (i === 0 && outline.length && els[0].type === 'outline') extra += line * (s.doc.styles[printed[0].type].spaceBefore - 1)
      const d = (r.top - sheet.top) / z - 96 - l.row * line - extra
      if (Math.abs(d) > 1.5) bad.push([i, l.row, Math.round(d)])
    }
  })
  // Outline text stays inside the sheet it was written on.
  for (const o of outline) if (!sheets.some(x => x.top + 90 * z < o.top + 1 && x.bottom - 90 * z > o.bottom - 1)) bad.push(['off the page', o.top])
  return { bad, pages: sheets.length }
})
const fill = (elements: { type: string; text: string; outline?: unknown; scene?: object; custom?: string }[], more: object = {}) => page.evaluate(([els, more]) => (window as any).__app.getState().update((d: any) => ({ ...d, ...more as object,
  elements: (els as any[]).map(({ text, ...e }, i) => ({ ...e, id: 'k' + i, runs: text ? [{ text }] : [] })) })), [elements, more] as const)
const long = () => Array.from({ length: 14 }, (_, i) => [
  { type: 'outline', text: `Turn ${i + 1}: the tide goes out`, outline: 1 + i % 3 }, ...(i % 2 ? [{ type: 'outline', text: 'What she wants here is to be left alone, and what she gets is company. '.repeat(2).trim() }] : []),
  { type: 'scene', text: `INT. HOLD ${i + 1} - DAY`, scene: {} }, { type: 'action', text: 'Ropes creak and water slaps the hull. '.repeat(7).trim() },
  { type: 'character', text: 'WREN' }, ...(i % 4 === 1 ? [{ type: 'outline', text: 'She is lying', outline: 'note' }] : []), { type: 'dialogue', text: 'The tide will not wait for us, and neither will he. '.repeat(5).trim() }]).flat()

test('outline text is written on the page, hides, and never moves a printed line', async () => {
  await blank(); await write('int. hold - day\nRopes creak.\n')
  await menu('el.outline1'); await expect(page.locator('.g-elsel')).toHaveText('Outline 1'); await write('Act one\nShe leaves the harbor.')
  expect((await doc()).elements.slice(2).map((e: any) => [e.type, e.outline ?? null])).toEqual([['outline', 1], ['outline', null]])
  await expect(page.locator('.g-elsel')).toHaveText('Outline Text')
  await press('ArrowUp'); await expect(page.locator('.g-elsel')).toHaveText('Outline 1')
  await expect.poll(() => app!.evaluate(({ Menu }) => ['el.outline1', 'el.outline', 'view.outlineText'].map(id => Menu.getApplicationMenu()!.getMenuItemById(id)!.checked))).toEqual([true, false, true])
  await page.locator('.g-elsel').click(); await page.getByRole('menu').getByText('Outline 2', { exact: true }).click()
  await expect.poll(async () => (await doc()).elements[2].outline).toBe(2)

  const els = long()
  await fill(els); await expect.poll(() => page.locator('.gr-sheets > .gr-sheet').count()).toBeGreaterThan(4)
  const layout = () => page.evaluate(() => (window as any).__app.getState().layout.pages.map((p: any) => p.lines.map((l: any) => `${l.row}${l.runs.map((r: any) => r.text).join('')}`)))
  await page.waitForTimeout(200)
  expect((await misplaced()).bad).toEqual([])
  await page.evaluate(() => { const s = (window as any).__app.getState(); s.editor.scrollTo('k0', { select: true }) }); await shot('outline')
  await menu('view.outlineText'); await page.waitForTimeout(200)
  await expect(page.locator('.gr-line[data-type="outline"]:visible')).toHaveCount(0)
  expect((await misplaced()).bad).toEqual([])
  const hidden = await layout()
  await expect.poll(() => page.evaluate(() => (window as any).__app.getState().selection.type)).toBe('scene')
  await shot('outline-hidden')
  await fill(els.filter(e => e.type !== 'outline')); await expect.poll(layout).toEqual(hidden)
  await fill(els); await page.waitForTimeout(100)
  // Going to a hidden line brings outline text back.
  await page.evaluate(() => (window as any).__app.getState().editor.scrollTo('k0', { select: true }))
  await expect.poll(() => page.evaluate(() => (window as any).__app.getState().prefs.outlineText)).toBe(true)
  await page.waitForTimeout(200); expect((await misplaced()).bad).toEqual([])
})

test('an empty scene heading offers outline text in its list of elements', async () => {
  await blank(); await press('Enter'); await expect(page.getByRole('listbox', { name: 'Change element' })).toContainText('Outline 3'); await shot('picker'); await press('o')
  await write('A plan'); expect(await lines()).toEqual(['outline:A plan'])
})

test('elements a script brings along keep their name and look', async () => {
  const file = join(dir, 'ferry.fdx')
  writeFileSync(file, `<?xml version="1.0" encoding="UTF-8"?><FinalDraft DocumentType="Script" Version="5"><Content><Paragraph Type="Scene Heading"><Text>INT. FERRY - DAY</Text></Paragraph>
    <Paragraph Type="Text Message"><Text>where are you</Text></Paragraph><Paragraph Type="Action"><Text>She reads it twice.</Text></Paragraph></Content>
    <ElementSettings Type="Text Message"><FontSpec Style="Italic"/><ParagraphSpec Alignment="Center" LeftIndent="2.00" RightIndent="6.50" SpaceBefore="12" Spacing="1"/><Behavior PaginateAs="Action" ReturnKey="Text Message"/></ElementSettings></FinalDraft>`)
  await pick(file); await menu('file.import'); await expect(script()).toContainText('where are you')
  const line = page.locator('.gr-line[data-custom="Text Message"]')
  await expect(line).toHaveCSS('text-align', 'center'); await expect(line).toHaveCSS('font-style', 'italic')
  await line.click(); await expect(page.locator('.g-elsel')).toHaveText('Text Message'); await shot('custom')
  await press('End', 'Enter'); await write('here'); await expect(line).toHaveCount(2)
  await menu('el.action'); await expect(line).toHaveCount(1); await menu('edit.undo'); await expect(line).toHaveCount(2)
})

test('another script goes in after the scene, and one undo takes all of it back', async () => {
  await blank(); await write('int. attic - day\nDust.\n\n'); await write('ext. lane - day\nMud.')
  await press('ArrowUp', 'ArrowUp')
  const file = join(dir, 'Second part.fountain')
  writeFileSync(file, 'Title: Second\n\nINT. PIER - NIGHT\n\nA lamp[[buy a lamp]] swings.\n')
  const before = await doc()
  await pick(file); await menu('file.insertScript')
  await expect(dialog()).toContainText('Goes after INT. ATTIC - DAY.')
  await dialog().getByLabel('Heading above it (optional)').fill('Part two'); await shot('insert-script')
  await dialog().getByRole('button', { name: 'Insert script' }).click(); await expect(dialog()).toHaveCount(0)
  const after = ['scene:INT. ATTIC - DAY', 'action:Dust.', 'act:Part two', 'scene:INT. PIER - NIGHT', 'action:A lamp swings.', 'scene:EXT. LANE - DAY', 'action:Mud.']
  expect(await lines()).toEqual(after); expect((await doc()).notes).toHaveLength(1)
  await expect(page.locator('.g-toasts, .g-toast').first()).toContainText('Left behind')
  await expect(script()).toBeFocused(); await write('x'); await menu('edit.undo')
  await expect.poll(lines).toEqual(after)
  await menu('edit.undo'); await expect.poll(lines).toEqual(before.elements.map((e: any) => `${e.type}:${e.runs.map((r: any) => r.text).join('')}`))
  expect((await doc()).notes).toEqual([])
  await menu('edit.redo'); await expect.poll(lines).toEqual(after); expect((await doc()).notes).toHaveLength(1)
  await menu('edit.undo'); await expect.poll(async () => (await doc()).notes).toEqual([]); expect((await lines()).length).toBe(4)
})

test('the title page has room for an episode and other credits', async () => {
  await blank(); await write('int. pier - day')
  await menu('ins.titlePage')
  const put = (label: string, text: string) => dialog().getByRole('textbox', { name: label, exact: true }).fill(text)
  await put('Title', 'SALT LINE'); await put('Episode', 'Episode 101\nPilot'); await dialog().getByRole('combobox', { name: 'Credit' }).fill('Written by'); await put('Author', 'R. Vale'); await put('Additional lines', 'Directed by T. Moss')
  await page.waitForTimeout(300); await shot('title-page')
  await dialog().getByRole('button', { name: 'Save title page' }).click()
  await expect(page.locator('.gr-t-main > span')).toHaveText(['SALT LINE', 'Episode 101\nPilot', 'Written by', 'R. Vale', 'Directed by T. Moss'])
  await page.evaluate(() => document.querySelector('.gr-root')!.scrollTo(0, 0)); await shot('title-on-page')
  const d = await doc(); expect(d.titlePage).toMatchObject({ episode: 'Episode 101\nPilot', extra: 'Directed by T. Moss' }); expect(d.title).toBe('SALT LINE')
})

test('a passing message steps aside when a dialog opens, and an error stays', async () => {
  await blank()
  const say = (kind: string) => page.evaluate(k => (window as any).__app.getState().toast('Hello', k), kind)
  await say('success'); await expect(page.locator('.g-toast')).toHaveCount(1)
  await menu('app.settings'); await expect(dialog()).toBeVisible(); await expect(page.locator('.g-toast')).toHaveCount(0)
  await press('Escape'); await say('error'); await menu('app.settings'); await expect(dialog()).toBeVisible()
  await expect(page.locator('.g-toast')).toHaveCount(1)
})
