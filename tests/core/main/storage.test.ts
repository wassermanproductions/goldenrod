import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Backups, Links, PrefsStore, Recents, Recovery, atomicWrite, digest, digestOf, renameRetry, sameFile, settled } from '../../../src/main/storage'
import { Grants } from '../../../src/main/grants'

const posix = process.platform !== 'win32'
let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'goldenrod-test-')) })
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

describe('atomicWrite', () => {
  it('writes, replaces and leaves nothing behind', async () => {
    const f = join(dir, 'a.goldenrod')
    await atomicWrite(f, 'one')
    await atomicWrite(f, new Uint8Array([1, 2, 3]))
    expect([...readFileSync(f)]).toEqual([1, 2, 3])
    expect(readdirSync(dir)).toEqual(['a.goldenrod'])
  })
  it('keeps the last of many concurrent writes', async () => {
    const f = join(dir, 'a')
    await Promise.all(Array.from({ length: 20 }, (_, i) => atomicWrite(f, `v${i}`)))
    expect(readFileSync(f, 'utf8')).toBe('v19')
    expect(readdirSync(dir)).toEqual(['a'])
  })
  it.runIf(posix)('saves through links and keeps permissions', async () => {
    const real = join(dir, 'real'), link = join(dir, 'link'), dangling = join(dir, 'dangling')
    writeFileSync(real, 'old'); chmodSync(real, 0o640)
    symlinkSync('real', link); symlinkSync('later', dangling)
    await atomicWrite(link, 'new')
    await atomicWrite(dangling, 'made')
    expect(lstatSync(link).isSymbolicLink()).toBe(true)
    expect(readFileSync(real, 'utf8')).toBe('new')
    expect(statSync(real).mode & 0o777).toBe(0o640)
    expect(readFileSync(join(dir, 'later'), 'utf8')).toBe('made')
  })
  it('refuses read-only files, folders and missing places', async () => {
    const f = join(dir, 'ro'); writeFileSync(f, 'keep'); chmodSync(f, 0o444)
    await expect(atomicWrite(f, 'x')).rejects.toMatchObject({ code: 'READONLY' })
    expect(readFileSync(f, 'utf8')).toBe('keep')
    await expect(atomicWrite(dir, 'x')).rejects.toMatchObject({ code: 'EISDIR' })
    await expect(atomicWrite(join(dir, 'no', 'x'), 'x')).rejects.toMatchObject({ code: 'ENOENT' })
  })
  it('retries a busy rename', async () => {
    const busy = Object.assign(new Error('busy'), { code: 'EBUSY' })
    const rename = vi.fn().mockRejectedValueOnce(busy).mockRejectedValueOnce(busy).mockResolvedValue(undefined)
    await renameRetry('a', 'b', true, rename)
    expect(rename).toHaveBeenCalledTimes(3)
    await expect(renameRetry('a', 'b', false, vi.fn().mockRejectedValue(busy))).rejects.toBe(busy)
  })
})

describe('stores', () => {
  it('merges preferences and survives damage', async () => {
    const p = new PrefsStore(dir)
    await p.merge({ theme: 'dark', a: 1 })
    await p.merge(JSON.parse('{"a":2,"__proto__":{"x":1}}'))
    expect(await new PrefsStore(dir).get()).toEqual({ theme: 'dark', a: 2 })
    writeFileSync(join(dir, 'prefs.json'), '{broken')
    const again = new PrefsStore(dir)
    expect(await again.get()).toEqual({})
    expect(existsSync(join(dir, 'prefs.json.damaged'))).toBe(true)
    await again.merge({ ok: true })
    expect(await new PrefsStore(dir).get()).toEqual({ ok: true })
  })
  it('keeps 20 recents, newest first, without repeats', async () => {
    const r = new Recents(dir)
    for (let i = 0; i < 25; i++) await r.add(`/x/${i}.goldenrod`)
    await r.add('/x/10.goldenrod')
    const l = await new Recents(dir).list()
    expect(l).toHaveLength(20)
    expect(l[0]!.path).toBe('/x/10.goldenrod')
    expect(new Set(l.map(x => x.path)).size).toBe(20)
    expect((await r.described())[0]).toMatchObject({ name: '10.goldenrod', exists: false })
    await r.clear()
    expect(await r.list()).toEqual([])
  })
  it('keeps backups, skips identical ones, and stays in its folder', async () => {
    const b = new Backups(join(dir, 'backups')), f = join(dir, 's.goldenrod')
    const at = new Date('2026-12-27T10:00:00Z')
    for (const t of ['one', 'one', 'two', 'three']) { writeFileSync(f, t); await b.keep('../../doc', f, at) }
    const l = await b.list('../../doc')
    expect(l).toHaveLength(3)
    expect((await Promise.all(l.map(i => b.read('../../doc', i.file)))).sort()).toEqual(['one', 'three', 'two'])
    expect(readdirSync(dir).sort()).toEqual(['backups', 's.goldenrod'])
    await expect(b.read('../../doc', '../../s.goldenrod')).rejects.toThrow('not a backup')
    expect(await b.list('unknown')).toEqual([])
  })
  it('uses the folder the writer chose, and still finds backups in every earlier one', async () => {
    const home = join(dir, 'backups'), f = join(dir, 's.goldenrod'), a = join(dir, 'a'), c = join(dir, 'c')
    mkdirSync(a); mkdirSync(c); writeFileSync(join(a, 'mine.txt'), 'x')
    const b = new Backups(home), keep = async (t: string, n: number) => { writeFileSync(f, t); await b.keep('doc', f, new Date(Date.UTC(2026, 11, 27, 10, n))) }
    await keep('one', 1)
    await b.choose(a); await keep('two', 2)
    await b.choose(c); await keep('three', 3)
    expect(readdirSync(a).sort()).toEqual(['Goldenrod Backups', 'mine.txt'])
    const again = new Backups(home), l = await again.list('doc')
    expect(await Promise.all(l.map(i => again.read('doc', i.file)))).toEqual(['three', 'two', 'one'])
    expect(await again.place()).toEqual({ path: join(c, 'Goldenrod Backups'), chosen: true, ok: true })
    await again.choose(null)
    expect((await again.place()).chosen).toBe(false)
    expect(await again.list('doc')).toHaveLength(3)
  })
  it('falls back to its own folder when the chosen one is missing, and never makes it up', async () => {
    const f = join(dir, 's.goldenrod'), away = join(dir, 'drive'), b = new Backups(join(dir, 'backups'))
    writeFileSync(f, 'one')
    await expect(b.choose(away)).rejects.toThrow('cannot be reached')
    await expect(b.choose(f)).rejects.toThrow('cannot be reached')
    mkdirSync(away); await b.choose(away); rmSync(away, { recursive: true })
    await b.keep('doc', f)
    expect(existsSync(away)).toBe(false)
    expect(await b.list('doc')).toHaveLength(1)
    expect((await b.place()).ok).toBe(false)
    expect(await b.shown()).toBe(join(dir, 'backups'))
  })
  it.runIf(posix && process.getuid?.() !== 0)('refuses a folder that cannot be written to', async () => {
    const shut = join(dir, 'shut'), b = new Backups(join(dir, 'backups'))
    mkdirSync(shut, { mode: 0o500 })
    await expect(b.choose(shut)).rejects.toThrow('cannot save files')
    expect((await b.place()).chosen).toBe(false)
  })
  it('saves, lists and clears recovery, ignoring damaged files', async () => {
    const r = new Recovery(join(dir, 'recovery'))
    await r.save({ id: 'a', title: 'A', path: null, json: '{}' }, new Date(1000))
    await r.save({ id: '../b', title: 'B', path: '/x', json: '{"b":1}' }, new Date(2000))
    writeFileSync(join(dir, 'recovery', 'bad.json'), '{"id":')
    expect((await r.list()).map(i => i.id)).toEqual(['../b', 'a'])
    void r.save({ id: 'a', title: 'A2', path: null, json: '{}' })
    await r.clear('a')
    await settled()
    expect((await r.list()).map(i => i.id)).toEqual(['../b'])
  })
})

it('grants exact absolute paths only', () => {
  const g = new Grants()
  mkdirSync(join(dir, 'sub'))
  g.add(join(dir, 'a')); g.add('relative')
  expect(g.has(join(dir, 'a'))).toBe(true)
  expect(g.has(join(dir, 'sub', '..', 'a'))).toBe(true)
  expect(g.has(dir)).toBe(false)
  expect(g.has(join(dir, 'a', 'b'))).toBe(false)
  expect(g.has('relative')).toBe(false)
})

it('compares paths the way each system does', () => {
  const win = new Grants('win32')
  win.add('C:\\Scripts\\Tide.fdx')
  expect(['c:\\scripts\\TIDE.fdx', 'C:/Scripts/Tide.fdx', 'C:\\Scripts\\x\\..\\Tide.fdx'].every(p => win.has(p))).toBe(true)
  expect(['C:\\Scripts\\Tide2.fdx', 'D:\\Scripts\\Tide.fdx', 'Scripts\\Tide.fdx', '\\\\nas\\Scripts\\Tide.fdx'].some(p => win.has(p))).toBe(false)
  win.add('\\\\nas\\Scripts\\Tide.fdx')
  expect(win.has('\\\\NAS\\scripts\\tide.fdx')).toBe(true)
  const linux = new Grants('linux')
  linux.add('/s/Tide.fdx')
  expect([linux.has('/s/./Tide.fdx'), linux.has('/s/tide.fdx'), linux.has('C:\\s\\Tide.fdx')]).toEqual([true, false, false])
  linux.remove('/s/Tide.fdx')
  expect(linux.has('/s/Tide.fdx')).toBe(false)
})

it('knows one file by two names', async () => {
  const a = join(dir, 'a.fdx'), b = join(dir, 'b.fdx')
  writeFileSync(a, 'x'); writeFileSync(b, 'x')
  expect(await sameFile(a, join(dir, '.', 'a.fdx'))).toBe(true)
  expect(await sameFile(a, b)).toBe(false)
  expect(await sameFile(join(dir, 'gone'), join(dir, 'missing'))).toBe(false)
  if (posix) { symlinkSync(a, join(dir, 'link.fdx')); expect(await sameFile(join(dir, 'link.fdx'), a)).toBe(true) }
  expect(await digestOf(join(dir, 'gone'))).toBe(null)
  expect(await digestOf(a)).toBe(digest('x'))
})

it('keeps two recovery copies of one script apart', async () => {
  const r = new Recovery(join(dir, 'recovery'))
  await r.save({ id: 'a', title: 'A', path: null, json: '1' }, new Date(1000))
  await r.save({ id: 'a', title: 'A', path: '/copy', json: '2' }, new Date(2000), 'a.2')
  expect((await r.list()).map(i => [i.key, i.id, i.json])).toEqual([['a.2', 'a', '2'], ['a', 'a', '1']])
  await r.clear('a')
  expect(await r.find('a')).toBe(null)
  expect((await r.find('a.2'))!.json).toBe('2')
  // Copies written before they had names of their own.
  writeFileSync(join(dir, 'recovery', 'old.json'), JSON.stringify({ id: 'old', title: 'O', path: null, json: '3', at: 'x' }))
  expect((await r.find('old'))!.json).toBe('3')
})

it('remembers which .fdx a script came from and survives a damaged list', async () => {
  const l = new Links(dir)
  await l.set('d1', { path: '/a.fdx', hash: 'h', confirmed: false })
  expect(await new Links(dir).get('d1')).toMatchObject({ path: '/a.fdx', hash: 'h', confirmed: false })
  expect([await l.get('d2'), await l.get('constructor')]).toEqual([null, null])
  writeFileSync(join(dir, 'links.json'), '{"d1":{"path":4},"d3":')
  expect(await new Links(dir).get('d1')).toBe(null)
})
