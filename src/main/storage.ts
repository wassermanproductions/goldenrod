/** Everything the shell keeps on disk. Plain Node, no Electron. */
import { createHash, randomBytes } from 'node:crypto'
import { constants, promises as fs } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import type { BackupItem, DaySession, RecentFile, RecoveryItem } from '@core/bridge'
import { pathKey } from './grants'
import { addToHistory, backupDate, backupName, backupsToDrop, compareBackups, extOf, fileError, isBackupName, safeId } from './util'

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))
const codeOf = (e: unknown) => (e as NodeJS.ErrnoException)?.code

/** Runs tasks with the same key one after another. */
const queues = new Map<string, Promise<unknown>>()
export function serial<T>(key: string, task: () => Promise<T>): Promise<T> {
  const run = (queues.get(key) ?? Promise.resolve()).then(task, task)
  const tail = run.catch(() => undefined)
  queues.set(key, tail)
  void tail.then(() => { if (queues.get(key) === tail) queues.delete(key) })
  return run
}
/** Resolves when every queued write has landed. */
export async function settled(): Promise<void> { while (queues.size) await Promise.all(queues.values()) }

/** Antivirus and sync tools on Windows briefly hold new files open, so a rename may need a few tries. */
export async function renameRetry(from: string, to: string, retry = process.platform === 'win32', rename = fs.rename): Promise<void> {
  for (let i = 0; ; i++) {
    try { return await rename(from, to) } catch (e) {
      if (!retry || i >= 10 || !['EPERM', 'EBUSY', 'EACCES'].includes(codeOf(e) ?? '')) throw e
      await sleep(Math.min(20 * 2 ** i, 500))
    }
  }
}

/** Follow links, so saving through a link updates the file it points at. */
async function realTarget(path: string): Promise<string> {
  try { return await fs.realpath(path) } catch (e) {
    if (codeOf(e) === 'ELOOP') throw e
  }
  // Missing file, a link whose target is missing, or a Windows drive (RAM disk, some network
  // shares) that cannot resolve real paths but reads and writes normally.
  let p = path
  for (let i = 0; i < 40; i++) {
    let link: string
    try { link = await fs.readlink(p) } catch { return p }
    p = resolve(dirname(p), link)
  }
  throw Object.assign(new Error('Too many links'), { code: 'ELOOP' })
}

/**
 * Replace a file in one step: readers see the old bytes or the new bytes, never half of each.
 * `before` runs with the resolved target once it is known to be writable.
 */
export function atomicWrite(path: string, data: string | Uint8Array, before?: (target: string) => Promise<void>): Promise<void> {
  return serial(resolve(path), async () => {
    const target = await realTarget(path)
    let mode: number | undefined
    try {
      const st = await fs.stat(target)
      if (st.isDirectory()) throw Object.assign(new Error('Is a directory'), { code: 'EISDIR' })
      mode = st.mode & 0o777
      // A rename would silently replace a read-only file, so ask first.
      await fs.access(target, constants.W_OK).catch((e: unknown) => { throw codeOf(e) === 'EROFS' ? e : Object.assign(new Error('Read-only'), { code: 'READONLY' }) })
    } catch (e) { if (codeOf(e) !== 'ENOENT') throw e }
    if (mode !== undefined && before) await before(target)
    const tmp = join(dirname(target), `.goldenrod-${randomBytes(6).toString('hex')}.tmp`)
    try {
      const h = await fs.open(tmp, 'wx', mode ?? 0o666)
      try {
        await h.writeFile(data)
        if (mode !== undefined && process.platform !== 'win32') await h.chmod(mode).catch(() => undefined)
        // Some network volumes do not implement fsync.
        await h.sync().catch((e: unknown) => { if (!['EINVAL', 'ENOTSUP', 'ENOSYS', 'EOPNOTSUPP'].includes(codeOf(e) ?? '')) throw e })
      } finally { await h.close() }
      await renameRetry(tmp, target)
    } catch (e) {
      await fs.rm(tmp, { force: true }).catch(() => undefined)
      throw e
    }
    if (process.platform !== 'win32') {
      const d = await fs.open(dirname(target), 'r').catch(() => null)
      await d?.sync().catch(() => undefined)
      await d?.close().catch(() => undefined)
    }
  })
}

export const digest = (data: string | Uint8Array): string => createHash('sha256').update(data).digest('hex')
/** What is in a file now, as a fingerprint. Null when it is not there. */
export async function digestOf(path: string): Promise<string | null> {
  try { return digest(await fs.readFile(path)) } catch (e) { if (['ENOENT', 'ENOTDIR'].includes(codeOf(e) ?? '')) return null; throw e }
}
/** True when two paths lead to one file, also through a link or, where the disk ignores them, other capitals. */
export async function sameFile(a: string, b: string): Promise<boolean> {
  if (pathKey(a) === pathKey(b)) return true
  const [x, y] = await Promise.all([a, b].map(p => fs.stat(p, { bigint: true }).catch(() => null)))
  return !!x && !!y && x.ino !== 0n && x.ino === y.ino && x.dev === y.dev
}

/** A JSON file that survives being damaged: a broken file is set aside and the default used. */
export class JsonFile<T extends object> {
  private value: T | null = null
  constructor(readonly path: string, private readonly init: () => T, private readonly check: (v: unknown) => T | null) {}
  async get(): Promise<T> {
    if (this.value) return this.value
    let text: string | null = null
    try { text = await fs.readFile(this.path, 'utf8') } catch { /* first run, or unreadable */ }
    let parsed: T | null = null
    if (text !== null) {
      try { parsed = this.check(JSON.parse(text)) } catch { /* damaged */ }
      if (!parsed) await fs.rename(this.path, `${this.path}.damaged`).catch(() => undefined)
    }
    return (this.value ??= parsed ?? this.init())
  }
  async set(value: T): Promise<void> {
    this.value = value
    await fs.mkdir(dirname(this.path), { recursive: true })
    await atomicWrite(this.path, JSON.stringify(value, null, 2))
  }
}

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

export type Prefs = Record<string, unknown>
export class PrefsStore {
  private readonly file: JsonFile<Prefs>
  constructor(dir: string) { this.file = new JsonFile<Prefs>(join(dir, 'prefs.json'), () => ({}), v => (isRecord(v) ? v : null)) }
  async get(): Promise<Prefs> { return { ...(await this.file.get()) } }
  /** Merge: keys that are not mentioned keep their value. */
  async merge(patch: object): Promise<Prefs> {
    // A round trip drops functions, undefined and prototype tricks.
    const clean = Object.entries(JSON.parse(JSON.stringify(patch)) as Prefs).filter(([k]) => k !== '__proto__')
    const next = { ...(await this.file.get()), ...Object.fromEntries(clean) }
    await this.file.set(next)
    return { ...next }
  }
  /** Add to today's writing. Done here because several windows count at once. */
  async addActivity(day: DaySession): Promise<DaySession[]> {
    const next = { ...(await this.file.get()) }
    const list = addToHistory(next.activity, day)
    next.activity = list
    await this.file.set(next)
    return list
  }
}

/** The .fdx file a script came from, by script. Kept outside the script, so a file someone sends cannot name a path. */
export interface FileLink { path: string; /** Its contents when last read or written here. */ hash: string; /** The writer has agreed to replace it. */ confirmed: boolean; at: string }
const MAX_LINKS = 300
export class Links {
  private readonly file: JsonFile<Record<string, FileLink>>
  constructor(dir: string) {
    this.file = new JsonFile<Record<string, FileLink>>(join(dir, 'links.json'), () => ({}), v => (isRecord(v)
      ? Object.fromEntries(Object.entries(v).filter((e): e is [string, FileLink] => isRecord(e[1]) && typeof e[1].path === 'string' && typeof e[1].hash === 'string' && typeof e[1].at === 'string')) : null))
  }
  async get(docId: string): Promise<FileLink | null> {
    const all = await this.file.get()
    return Object.hasOwn(all, docId) ? all[docId]! : null
  }
  async set(docId: string, link: Omit<FileLink, 'at'>, now = new Date()): Promise<void> {
    const all = { ...(await this.file.get()), [docId]: { ...link, at: now.toISOString() } }
    await this.file.set(Object.fromEntries(Object.entries(all).sort((a, b) => (a[1].at < b[1].at ? 1 : -1)).slice(0, MAX_LINKS)))
  }
}

interface RecentEntry { path: string; at: string }
export const MAX_RECENTS = 20
export class Recents {
  private readonly file: JsonFile<RecentEntry[]>
  constructor(dir: string) {
    this.file = new JsonFile<RecentEntry[]>(join(dir, 'recents.json'), () => [], v => Array.isArray(v)
      ? v.filter((r): r is RecentEntry => isRecord(r) && typeof r.path === 'string' && typeof r.at === 'string').slice(0, MAX_RECENTS) : null)
  }
  async list(): Promise<RecentEntry[]> { return [...(await this.file.get())] }
  async has(path: string): Promise<boolean> { return (await this.file.get()).some(r => r.path === path) }
  async add(path: string, now = new Date()): Promise<void> {
    const rest = (await this.file.get()).filter(r => r.path !== path)
    await this.file.set([{ path, at: now.toISOString() }, ...rest].slice(0, MAX_RECENTS))
  }
  clear(): Promise<void> { return this.file.set([]) }
  async described(): Promise<RecentFile[]> {
    return Promise.all((await this.list()).map(async r => ({
      path: r.path, name: basename(r.path), at: r.at,
      // A sleeping network volume must not hold up the home screen.
      exists: await Promise.race([fs.access(r.path).then(() => true, () => false), sleep(1500).then(() => false)]),
    })))
  }
}

/** What a file looked like when the app last read or wrote it, to notice changes made by another program. */
export class DiskVersions {
  private readonly seen = new Map<string, string>()
  private async look(path: string): Promise<string | null> {
    const st = await fs.stat(path).catch(() => null)
    return st && `${st.mtimeMs}:${st.size}`
  }
  /** Call before reading or right after writing. */
  async note(path: string): Promise<void> {
    const v = await this.look(path)
    if (v) this.seen.set(path, v); else this.seen.delete(path)
  }
  /** True only when the file was seen before and is different now. */
  async changed(path: string): Promise<boolean> {
    const was = this.seen.get(path), now = was && await this.look(path)
    return !!now && now !== was
  }
  /** A script moving to another window takes along what is known about its file. */
  copy(path: string, from: DiskVersions): void { const v = from.seen.get(path); if (v) this.seen.set(path, v) }
}

export class Backups {
  constructor(private readonly dir: string) {}
  private folder(docId: string) { return join(this.dir, safeId(docId)) }
  /** Copy `source` into the document's backup folder, then thin out old copies. */
  async keep(docId: string, source: string, now = new Date()): Promise<void> {
    const dir = this.folder(docId)
    await fs.mkdir(dir, { recursive: true })
    const names = (await fs.readdir(dir)).filter(isBackupName).sort(compareBackups)
    const bytes = await fs.readFile(source)
    const last = names.at(-1)
    if (last) {
      const prev = await fs.readFile(join(dir, last)).catch(() => null)
      if (prev && prev.length === bytes.length && digest(prev) === digest(bytes)) return
    }
    let name = backupName(now, extOf(source))
    for (let n = 1; names.includes(name); n++) name = backupName(now, extOf(source), n)
    await atomicWrite(join(dir, name), bytes)
    for (const old of backupsToDrop([...names, name], now)) await fs.rm(join(dir, old), { force: true }).catch(() => undefined)
  }
  async list(docId: string): Promise<BackupItem[]> {
    const dir = this.folder(docId)
    const names = (await fs.readdir(dir).catch(() => [] as string[])).filter(isBackupName)
    const items = await Promise.all(names.map(async file => {
      const st = await fs.stat(join(dir, file)).catch(() => null)
      return st?.isFile() ? { file, at: backupDate(file)!.toISOString(), size: st.size } : null
    }))
    return items.filter(i => i !== null).sort((a, b) => compareBackups(b.file, a.file))
  }
  async read(docId: string, file: string): Promise<string> {
    if (!isBackupName(file)) throw new Error('That is not a backup.')
    try {
      const b = await fs.readFile(join(this.folder(docId), file))
      return b[0] === 0xff && b[1] === 0xfe ? b.toString('utf16le', 2) : b.toString('utf8')
    } catch (e) { throw fileError(e, 'open', file) }
  }
}

/** `key` names the copy. It is the script's id unless two copies of one script are open or waiting. */
export type StoredRecovery = RecoveryItem & { key: string }
export class Recovery {
  constructor(private readonly dir: string) {}
  private file(key: string) { return join(this.dir, `${safeId(key)}.json`) }
  async save(item: Omit<RecoveryItem, 'at'>, now = new Date(), key = item.id): Promise<void> {
    // Queued by copy so a clear can never be overtaken by an earlier save.
    await serial(`recovery:${key}`, async () => {
      await fs.mkdir(this.dir, { recursive: true })
      await atomicWrite(this.file(key), JSON.stringify({ ...item, key, at: now.toISOString() } satisfies StoredRecovery))
    })
  }
  clear(key: string): Promise<void> {
    return serial(`recovery:${key}`, () => fs.rm(this.file(key), { force: true }))
  }
  async list(): Promise<StoredRecovery[]> {
    const names = (await fs.readdir(this.dir).catch(() => [] as string[])).filter(n => n.endsWith('.json'))
    const items = await Promise.all(names.map(async n => {
      try {
        const v: unknown = JSON.parse(await fs.readFile(join(this.dir, n), 'utf8'))
        if (!isRecord(v) || typeof v.id !== 'string' || typeof v.json !== 'string' || typeof v.at !== 'string') return null
        return { id: v.id, key: typeof v.key === 'string' ? v.key : v.id, title: typeof v.title === 'string' ? v.title : 'Untitled', path: typeof v.path === 'string' ? v.path : null, at: v.at, json: v.json }
      } catch { return null }
    }))
    return items.filter(i => i !== null).sort((a, b) => (a.at < b.at ? 1 : -1))
  }
  async find(key: string): Promise<StoredRecovery | null> { return (await this.list()).find(i => i.key === key) ?? null }
}
