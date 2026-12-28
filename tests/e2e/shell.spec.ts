/**
 * The desktop shell on its own, driven through a tiny stand-in page so these
 * tests do not depend on the real interface. Needs out/main and out/preload
 * (`npm run build`, or `node scripts/build-shell.mjs`).
 */
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { endApp, removeDir } from '../fixtures/electron'

const root = resolve(import.meta.dirname, '../..')
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Shell</title></head><body style="background:#15130f;color:#eee">
<textarea id="t"></textarea><script src="app.js"></script></body></html>`
const SCRIPT = `
window.log = { commands: [], paths: [], closes: 0, inline: false, evaled: true }
try { new Function('return 1')() } catch { log.evaled = false }
window.answer = 'none'
goldenrod.onCommand(id => log.commands.push(id))
goldenrod.onOpenPath(p => log.paths.push(p))
window.off = goldenrod.onCloseRequest(() => { log.closes++; if (answer !== 'none') goldenrod.allowClose(answer) })
goldenrod.ready()`

let dir: string
let app: ElectronApplication | null = null
const userData = () => join(dir, 'user data')

async function launch(env: Record<string, string> = {}, args: string[] = []): Promise<Page> {
  app = await _electron.launch({
    args: ['.', ...args], cwd: root,
    env: { ...process.env as Record<string, string>, GOLDENROD_E2E: '1', GOLDENROD_USER_DATA: userData(), GOLDENROD_E2E_RENDERER: join(dir, 'page'), ...env },
  })
  const page = await app.firstWindow()
  await page.waitForLoadState('load')
  return page
}
/** Set a main-process test hook. */
const hook = (key: string, value: string) => app!.evaluate((_e, [k, v]) => { process.env[k!] = v }, [key, value])
/** Quit the way the menu does and wait for the process to end. */
async function quit(page: Page): Promise<void> {
  const a = app!
  const gone = a.waitForEvent('close')
  await page.evaluate(() => { (window as any).answer = true }).catch(() => undefined)
  await a.evaluate(({ app }) => { setImmediate(() => app.quit()) }).catch(() => undefined)
  await gone
  app = null
}

test.beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'goldenrod-e2e-'))
  mkdirSync(join(dir, 'page'))
  writeFileSync(join(dir, 'page', 'index.html'), PAGE)
  writeFileSync(join(dir, 'page', 'app.js'), SCRIPT)
})
test.afterEach(async () => {
  const a = app
  app = null
  if (a) await endApp(a.process())
  removeDir(dir)
})

test('launches an isolated page with the bridge and nothing else', async () => {
  const page = await launch()
  expect(page.url()).toBe('goldenrod://app/index.html')
  const r = await page.evaluate(async () => {
    const w = window as any
    const inline = document.createElement('script')
    inline.textContent = 'window.log.inline = true'
    document.body.append(inline)
    return {
      keys: Object.keys(w.goldenrod).sort(), version: w.goldenrod.version, platform: w.goldenrod.platform,
      node: [typeof w.require, typeof w.process, typeof w.module, typeof w.Buffer, typeof w.electron],
      inline: w.log.inline, evaled: w.log.evaled,
      remote: await fetch('https://example.com').then(() => true, () => false),
      popup: window.open('https://example.com') === null,
      escape: (await fetch('goldenrod://app/..%2fapp.js').catch(() => ({ status: 0 }))).status,
      mic: await navigator.mediaDevices.getUserMedia({ audio: true }).then(() => true, () => false),
      frames: await Promise.race([new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))), new Promise(r => setTimeout(() => r(false), 3000))]),
    }
  })
  expect(r.keys).toEqual(['addActivity', 'allowClose', 'backupFolder', 'backups', 'checkForUpdates', 'chooseBackupFolder', 'clearRecents', 'confirm', 'deleteTemplate', 'exportBack', 'first', 'getPrefs', 'linkFile', 'linkedFile', 'newWindow', 'onCloseRequest', 'onCommand', 'onContext', 'onContextPick', 'onOpenPath', 'onShared', 'open', 'openBackupFolder', 'openExternal',
    'pathForFile', 'platform', 'print', 'readBackup', 'readPath', 'ready', 'recents', 'recoveryClaim', 'recoveryClear', 'recoveryList', 'recoverySave', 'recoveryWindow', 'resetBackupFolder', 'revealPath', 'saveDialog', 'saveTemplate', 'setMenuState', 'setPrefs', 'setWindow', 'showIfOpen', 'showWindow', 'spelling', 'templates', 'toPdf', 'version', 'windows', 'write'])
  expect(r.platform).toBe(process.platform)
  expect(r.version).toBe(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version)
  expect(r.node).toEqual(Array(5).fill('undefined'))
  expect(r).toMatchObject({ inline: false, evaled: false, remote: false, popup: true, mic: false, frames: true })
  expect(r.escape).not.toBe(200)
  // Print previews are drawn in a sandboxed inline frame.
  await page.evaluate(() => { const f = document.createElement('iframe'); f.setAttribute('sandbox', ''); f.srcdoc = '<p id="in">preview</p>'; document.body.append(f) })
  await expect(page.frameLocator('iframe').locator('#in')).toHaveText('preview')
  await page.evaluate(() => { location.href = 'https://example.com/' })
  await page.waitForTimeout(300)
  expect(page.url()).toBe('goldenrod://app/index.html')
})

test('refuses paths nobody chose', async () => {
  const secret = join(dir, 'secret.goldenrod')
  writeFileSync(secret, 'private')
  const page = await launch()
  const r = await page.evaluate(async p => {
    const g = (window as any).goldenrod
    const why = (x: Promise<unknown>) => x.then(() => 'allowed', (e: Error) => e.message)
    return {
      read: await why(g.readPath(p)), write: await why(g.write(p, 'x')), reveal: await why(g.revealPath(p)), relative: await why(g.readPath('secret.goldenrod')),
      fake: g.pathForFile(new File(['x'], p)), http: await why(g.openExternal('http://example.com')), file: await why(g.openExternal('file:///etc/passwd')),
      kinds: await why(g.open(['nope'])), backup: await why(g.readBackup('a', '../../prefs.json')), size: await why(g.toPdf('x', { width: 0, height: 11, outline: false })),
    }
  }, secret)
  expect(r.read).toContain('does not have permission to open “secret.goldenrod”')
  expect(r.write).toContain('does not have permission to save')
  expect(r.fake).toBe('')
  for (const [k, v] of Object.entries(r)) if (k !== 'fake') expect(v, k).not.toBe('allowed')
  expect(readFileSync(secret, 'utf8')).toBe('private')
})

test('saves atomically with backups, recents and readable errors', async () => {
  const file = join(dir, 'My Script.goldenrod')
  const page = await launch({ GOLDENROD_DIALOG_PATH: file })
  const r = await page.evaluate(async () => {
    const g = (window as any).goldenrod
    const path = await g.saveDialog('My Script', 'goldenrod')
    await g.write(path, 'one', { backup: true, docId: 'doc1' })
    await g.write(path, new TextEncoder().encode('two'), { backup: true, docId: 'doc1' })
    await g.write(path, 'three', { backup: true, docId: 'doc1' })
    const list = await g.backups('doc1')
    const opened = await g.open(['goldenrod', 'fdx'])
    return { path, list, oldest: await g.readBackup('doc1', list.at(-1).file), opened: { ...opened, bytes: new TextDecoder().decode(opened.bytes) }, recents: await g.recents() }
  })
  expect(r.path).toBe(file)
  expect(readFileSync(file, 'utf8')).toBe('three')
  expect(r.list).toHaveLength(2)
  expect(r.oldest).toBe('one')
  expect(r.opened).toEqual({ path: file, name: 'My Script.goldenrod', ext: 'goldenrod', bytes: 'three' })
  expect(r.recents).toEqual([expect.objectContaining({ path: file, name: 'My Script.goldenrod', exists: true })])
  expect(readdirSync(dir).filter(n => n.includes('.tmp'))).toEqual([])
  expect(readdirSync(join(userData(), 'backups', 'doc1'))).toHaveLength(2)

  chmodSync(file, 0o444)
  expect(await page.evaluate(p => (window as any).goldenrod.write(p, 'x').catch((e: Error) => e.message), file)).toContain('read-only')
  chmodSync(file, 0o644)

  // A recent file stays available after a restart; clearing the list ends that.
  await quit(page)
  const again = await launch()
  expect(await again.evaluate(async p => (await (window as any).goldenrod.readPath(p)).bytes.length, file)).toBe(5)
  await again.evaluate(() => (window as any).goldenrod.clearRecents())
  expect(await again.evaluate(() => (window as any).goldenrod.recents())).toEqual([])
  await quit(again)
  const third = await launch()
  expect(await third.evaluate(p => (window as any).goldenrod.readPath(p).catch((e: Error) => e.message), file)).toContain('permission')
})

test('renders PDFs with the right pages, size and outline', async () => {
  const page = await launch()
  const font = readFileSync(join(root, 'src/renderer/public/fonts/CourierPrime-Regular.ttf')).toString('base64')
  const r = await page.evaluate(async font => {
    const g = (window as any).goldenrod
    const html = (n: number, w = 8.5, h = 11) => `<!doctype html><meta charset="utf-8"><title>T</title><style>
      @font-face{font-family:CP;src:url(data:font/ttf;base64,${font})}@page{size:${w}in ${h}in;margin:0}body{margin:0;font:12pt CP}
      .p{width:${w}in;height:${h}in;break-after:page;overflow:hidden}.p:last-child{break-after:auto}</style>
      ${Array.from({ length: n }, (_, i) => `<div class="p"><h1>Page ${i + 1}</h1>INT. HOUSE</div>`).join('')}<script>document.body.innerHTML=''</script>`
    const text = (b: Uint8Array) => { let s = ''; for (const x of b) s += String.fromCharCode(x); return s }
    const [a, b, big] = await Promise.all([
      g.toPdf(html(3), { width: 8.5, height: 11, outline: true }), g.toPdf(html(2, 8.27, 11.69), { width: 8.27, height: 11.69, outline: false }),
      g.toPdf(html(120) + `<!--${'x'.repeat(6_000_000)}-->`, { width: 8.5, height: 11, outline: true }),
    ])
    return { a: text(a), b: text(b), big: text(big), bytes: a instanceof Uint8Array }
  }, font)
  const pages = (s: string) => (s.match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length
  expect(r.bytes).toBe(true)
  for (const s of [r.a, r.b, r.big]) expect(s.startsWith('%PDF')).toBe(true)
  expect([pages(r.a), pages(r.b), pages(r.big)]).toEqual([3, 2, 120])
  expect(r.a).toMatch(/\/MediaBox\s*\[\s*0 0 612 792\s*\]/)
  expect(r.a).toContain('/Outlines')
  expect(r.a).toContain('CourierPrime')
  expect(r.b).not.toContain('/Outlines')
  expect(await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
  const temp = await app!.evaluate(({ app }) => app.getPath('temp'))
  expect(readdirSync(temp).filter(n => n.startsWith('goldenrod-print-'))).toEqual([])
})

test('remembers settings and recovery, and tolerates damage', async () => {
  let page = await launch()
  await page.evaluate(async () => {
    const g = (window as any).goldenrod
    await g.setPrefs({ theme: 'light', spellcheck: false, nested: { a: [1] } })
    await g.setPrefs({ zoom: 1.2 })
    await g.recoverySave({ id: 'd1', title: 'Draft', path: '/not/granted.goldenrod', json: '{"x":1}' })
  })
  expect(await app!.evaluate(({ nativeTheme, session }) => [nativeTheme.themeSource, session.defaultSession.isSpellCheckerEnabled()])).toEqual(['light', false])
  await quit(page)
  page = await launch()
  const r = await page.evaluate(async () => {
    const g = (window as any).goldenrod
    const before = await g.recoveryList()
    await g.recoveryClear('d1')
    return { prefs: await g.getPrefs(), before, after: await g.recoveryList(), update: await g.checkForUpdates() }
  })
  expect(r.prefs).toEqual({ theme: 'light', spellcheck: false, nested: { a: [1] }, zoom: 1.2 })
  expect(r.before).toEqual([expect.objectContaining({ id: 'd1', title: 'Draft', path: null, json: '{"x":1}' })])
  expect(r.after).toEqual([])
  expect(r.update).toMatchObject({ latest: null, available: false })
  await quit(page)
  writeFileSync(join(userData(), 'prefs.json'), '{oops')
  writeFileSync(join(userData(), 'window.json'), '[]')
  page = await launch()
  expect(await page.evaluate(() => (window as any).goldenrod.getPrefs())).toEqual({})
})

test('menu sends commands and shows marks', async () => {
  const page = await launch()
  await page.evaluate(() => (window as any).goldenrod.setMenuState({ checked: { 'view.navigator': true }, element: 'dialogue' }))
  const read = () => app!.evaluate(({ Menu }) => { const m = Menu.getApplicationMenu()!; return ['view.navigator', 'view.split', 'el.dialogue', 'el.action'].map(id => m.getMenuItemById(id)!.checked) })
  await expect.poll(read).toEqual([true, false, true, false])
  await app!.evaluate(({ Menu }) => { const m = Menu.getApplicationMenu()!; m.getMenuItemById('file.save')!.click(); m.getMenuItemById('view.split')!.click() })
  await expect.poll(() => page.evaluate(() => (window as any).log.commands)).toEqual(['file.save', 'view.split'])
  expect(await read()).toEqual([true, false, true, false])
})

test('opens files from the command line and the system', async () => {
  const a = join(dir, 'a.fountain'), b = join(dir, 'b.fdx')
  writeFileSync(a, 'INT. A'); writeFileSync(b, '<x/>')
  const page = await launch({}, [a])
  await app!.evaluate(({ app }, p) => { app.emit('open-file', { preventDefault() {} }, p); app.emit('open-file', { preventDefault() {} }, '/etc/passwd') }, b)
  await expect.poll(() => app!.windows().length).toBe(2)
  const other = app!.windows().find(w => w !== page)!
  const paths = (p: Page) => p.evaluate(() => (window as any).log?.paths)
  await expect.poll(() => paths(page)).toEqual([a])
  await expect.poll(() => paths(other)).toEqual([b])
  expect(await other.evaluate(async p => (await (window as any).goldenrod.readPath(p)).name, b)).toBe('b.fdx')
})

test('a window cannot reach what was opened in another', async () => {
  const a = join(dir, 'a.goldenrod'), b = join(dir, 'b.fdx')
  writeFileSync(a, '{"schema":1,"id":"script-a"}'); writeFileSync(b, '<x/>')
  const one = await launch({}, [a])
  await expect.poll(() => one.evaluate(() => (window as any).log.paths)).toEqual([a])
  // The first window holds the script and has linked an .fdx; the second knows both paths and ids.
  await app!.evaluate(({ app }, p) => { app.emit('open-file', { preventDefault() {} }, p) }, b)
  await expect.poll(() => app!.windows().length).toBe(2)
  const two = app!.windows().find(w => w !== one)!
  await expect.poll(() => two.evaluate(() => (window as any).log?.paths)).toEqual([b])
  await one.evaluate(async p => { const g = (window as any).goldenrod; await g.readPath(p); g.setWindow({ title: 'A', dirty: true, path: p, docId: 'script-a', fresh: false }); await g.recoverySave({ id: 'script-a', title: 'A', path: p, json: '{}' }) }, a)
  expect(await two.evaluate(async p => { const g = (window as any).goldenrod; await g.readPath(p); return (await g.linkFile('script-b', { path: p })).name }, b)).toBe('b.fdx')
  const why = (page: Page, call: string, ...args: unknown[]) => page.evaluate(([c, a]) => (window as any).goldenrod[c as string](...a as unknown[]).then((v: unknown) => v, (e: Error) => `refused: ${e.message}`), [call, args] as const)
  // It is in the recent list, which is shared, yet stays with its window while it is open there.
  expect(((await why(two, 'recents')) as { path: string }[]).map(r => r.path)).toContain(a)
  for (const [call, ...args] of [['readPath', a], ['write', a, 'x'], ['revealPath', a], ['newWindow', { json: '{}', docId: 'z', path: a, dirty: false, from: null, source: null }]] as const) expect(await why(two, call, ...args), call).toContain('refused')
  for (const [call, ...args] of [['readPath', b], ['exportBack', 'script-b', '<y/>', ''], ['linkFile', 'mine', { path: b }], ['linkFile', 'mine', { copyOf: 'script-b' }], ['linkedFile', 'script-b']] as const)
    if (call === 'readPath') continue; else expect(await why(one, call, ...args).then(v => v === null || String(v).includes('refused')), call).toBe(true)
  expect(await why(two, 'recoveryList')).toEqual([])
  expect(await why(two, 'recoveryClaim', 'script-a')).toBe(null)
  await two.evaluate(() => (window as any).goldenrod.recoveryClear('script-a'))
  expect(existsSync(join(userData(), 'recovery', 'script-a.json'))).toBe(true)
  // Choosing the file in a save dialog is the person's choice, but never while it is open elsewhere.
  await hook('GOLDENROD_DIALOG_PATH', a)
  expect(await why(two, 'saveDialog', 'a', 'goldenrod')).toContain('open in another window')
  expect([readFileSync(a, 'utf8'), readFileSync(b, 'utf8')]).toEqual(['{"schema":1,"id":"script-a"}', '<x/>'])
})

test('asks before closing, honours the answer, and quits after yes', async () => {
  const page = await launch()
  const close = () => app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close())
  const count = () => app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)
  await page.evaluate(() => { (window as any).answer = false })
  await close()
  await expect.poll(() => page.evaluate(() => (window as any).log.closes)).toBe(1)
  await app!.evaluate(({ app }) => app.quit())
  await expect.poll(() => page.evaluate(() => (window as any).log.closes)).toBe(2)
  expect(await count()).toBe(1)
  // A page that is still deciding is not treated as stuck.
  await page.evaluate(() => { (window as any).answer = 'none' })
  await app!.evaluate(({ app }) => app.quit())
  await page.waitForTimeout(5000)
  expect(await count()).toBe(1)
  const gone = app!.waitForEvent('close')
  await page.evaluate(() => { setTimeout(() => (window as any).goldenrod.allowClose(true), 50) })
  await gone
  app = null
})

test('a page that does not listen, hangs or crashes never traps the window', async () => {
  let page = await launch()
  let gone = app!.waitForEvent('close')
  await page.evaluate(() => (window as any).off())
  await app!.evaluate(({ app }) => { setImmediate(() => app.quit()) })
  await gone

  page = await launch({ GOLDENROD_CONFIRM: '1' })
  gone = app!.waitForEvent('close')
  void page.evaluate(() => { setTimeout(() => { for (;;); }, 50) }).catch(() => undefined)
  await page.waitForTimeout(500)
  await app!.evaluate(({ app }) => { setImmediate(() => app.quit()) })
  await gone

  await launch()
  await hook('GOLDENROD_CONFIRM', '1')
  gone = app!.waitForEvent('close')
  await app!.evaluate(({ BrowserWindow }) => { 
    const wc = BrowserWindow.getAllWindows()[0]!.webContents
    // Linux may spend minutes writing a crash report first, so there the page ends the way it does when memory runs out.
    setImmediate(() => { if (process.platform === 'linux') process.kill(wc.getOSProcessId(), 'SIGKILL'); else wc.forcefullyCrashRenderer() })
  })
  await gone
  app = null
})

test('a second launch hands its file to the first', async () => {
  const f = join(dir, 'later.goldenrod')
  writeFileSync(f, '{}')
  const page = await launch()
  const { spawn } = await import('node:child_process')
  const exe = await app!.evaluate(() => process.execPath)
  const code = await new Promise(r => {
    const p = spawn(exe, [root, f], { env: { ...process.env, GOLDENROD_E2E: '1', GOLDENROD_USER_DATA: userData(), GOLDENROD_E2E_RENDERER: join(dir, 'page') }, stdio: 'ignore' })
    p.on('exit', r)
  })
  expect(code).toBe(0)
  await expect.poll(() => page.evaluate(() => (window as any).log.paths)).toEqual([f])
})

test('the real interface loads under the content policy', async () => {
  test.skip(!existsSync(join(root, 'out/renderer/index.html')), 'interface not built')
  const page = await launch({ GOLDENROD_E2E_RENDERER: '' })
  const errors: string[] = []
  page.on('console', m => { if (/content security policy|refused to/i.test(m.text())) errors.push(m.text()) })
  page.on('pageerror', e => errors.push(e.message))
  await page.reload()
  await page.waitForTimeout(1500)
  expect(errors).toEqual([])
  expect(await page.evaluate(() => document.body.innerText.trim().length)).toBeGreaterThan(0)
})

test('keeps a copy of changes another program made before an autosave replaces them', async () => {
  const file = join(dir, 'Shared.goldenrod')
  const page = await launch({ GOLDENROD_DIALOG_PATH: file })
  const write = (text: string) => page.evaluate(([p, t]) => (window as any).goldenrod.write(p, t, { backup: false, docId: 'shared' }), [file, text])
  const backups = () => page.evaluate(async () => {
    const g = (window as any).goldenrod
    return Promise.all((await g.backups('shared')).map((b: { file: string }) => g.readBackup('shared', b.file)))
  })
  await page.evaluate(() => (window as any).goldenrod.saveDialog('Shared', 'goldenrod'))
  await write('one')
  await write('two')
  expect(await backups()).toEqual([])
  writeFileSync(file, 'changed elsewhere')
  await write('three')
  expect(readFileSync(file, 'utf8')).toBe('three')
  expect(await backups()).toEqual(['changed elsewhere'])
  await write('four')
  expect(await backups()).toHaveLength(1)
})
