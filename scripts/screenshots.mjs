/** README screenshots of the sample script: npm run build && node scripts/screenshots.mjs */
import { _electron } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..'), out = process.argv[2] ?? join(root, 'docs/images')
const data = mkdtempSync(join(tmpdir(), 'goldenrod-shots-'))
const app = await _electron.launch({ args: ['.'], cwd: root, env: { ...process.env, GOLDENROD_E2E: '1', GOLDENROD_USER_DATA: data } })
const page = await app.firstWindow()
const errors = []
page.on('pageerror', e => errors.push(String(e)))
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1600, 1000))
await page.waitForSelector('.g-home')
const menu = id => app.evaluate(({ Menu }, id) => { const m = Menu.getApplicationMenu().getMenuItemById(id); if (!m) throw new Error('No menu item ' + id); m.click() }, id)
const shot = async name => {
  await page.mouse.move(800, 996)
  await page.evaluate(() => document.fonts.ready)
  await page.locator('.g-toast button').last().click({ timeout: 300 }).catch(() => {})
  await page.waitForTimeout(500)
  await page.screenshot({ path: join(out, name + '.png') })
}
await page.getByRole('button', { name: /sample/i }).first().click()
await page.waitForSelector('.g-scene')
const scene = async n => { await page.locator('.g-scene').nth(n).click(); await page.waitForTimeout(300) }
const line = text => page.locator('.gr-line', { hasText: text }).first()
/** Put a line near the top of the script pane. */
const top = async (text, by = 90) => { await line(text).evaluate((el, by) => { const r = el.closest('.gr-root'); r.scrollTop += el.getBoundingClientRect().top - r.getBoundingClientRect().top - by }, by); await page.waitForTimeout(300) }
await menu('view.inspector')
await scene(1); await top('INT. WEIGHBRIDGE CABIN')
await shot('hero')
await menu('view.inspector')
// Suggestions from the first letter, then the thesaurus; undone afterward so the other pictures stay the same.
const last = process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End'
{ const l = line('The computer beside her'), { height } = await l.boundingBox(); await l.click({ position: { x: 20, y: height - 8 } }) }
await page.keyboard.press(last); await page.keyboard.press('Enter'); await menu('el.character')
await page.keyboard.press('Escape'); await page.keyboard.type('T'); await page.waitForSelector('.gr-suggest, [role=listbox]')
await shot('suggest')
await page.keyboard.press('Escape'); await page.keyboard.press('Backspace'); await page.keyboard.press('Backspace')
if (!/look at the computer\.$/.test((await line('The computer beside her').innerText()).trim().replace(/\s+/g, ' ')) || await line('She does not look at the computer.').count() !== 1) throw new Error('The sample was changed')
await line('Beside the plate, a cabin on stilts').evaluate(el => {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let n = w.nextNode(); n; n = w.nextNode()) { const i = n.textContent.indexOf('hesitate'); if (i >= 0) { getSelection().setBaseAndExtent(n, i, n, i + 8); return } }
})
await page.waitForTimeout(200); await menu('tools.thesaurus'); await page.waitForSelector('.g-sense'); await shot('thesaurus')
await page.locator('.g-tool').getByRole('button', { name: /close/i }).first().click()
await menu('view.cards'); await shot('cards')
await menu('view.board'); await shot('board')
await menu('view.outline'); await shot('outline')
await menu('view.theme.light')
await menu('view.stats'); await shot('insights')
await menu('view.script')
await menu('tools.reports'); await page.waitForSelector('.g-dialog')
await page.locator('.g-dialog').getByText('Scenes', { exact: true }).first().click(); await shot('reports'); await page.keyboard.press('Escape')
// Two colored sets on locked pages.
const end = process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End'
const add = async (after, text) => { const { height } = await line(after).boundingBox(); await line(after).click({ position: { x: 20, y: height - 8 } }); await page.keyboard.press(end); await page.keyboard.type(text) }
await menu('prod.lockPages'); await menu('prod.revisionMode')
await add('Beyond the light, salt', ' Nothing moves out there.')
await menu('prod.revisions'); await page.getByRole('button', { name: 'Start Pink' }).click(); await page.keyboard.press('Escape')
await add('The computer beside her', ' It blinks anyway.')
await top('EXT. BRANNOCK SALT DEPOT'); await shot('revisions')
await menu('view.theme.midnight')
await scene(2)
await menu('view.focus'); await shot('midnight')
if (errors.length) console.log(errors)
const p = app.process(), ended = new Promise(r => p.once('exit', r)); p.kill('SIGKILL'); await ended
rmSync(data, { recursive: true, force: true })
