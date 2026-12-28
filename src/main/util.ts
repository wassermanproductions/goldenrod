/** Pure helpers for the shell. No Electron and no disk access, so they are unit-tested directly. */
import { createHash } from 'node:crypto'
import { extname, isAbsolute, resolve, sep } from 'node:path'
import type { DaySession, FileKind, UpdateInfo } from '@core/bridge'

export const KIND_FILTERS: Record<FileKind, { name: string; extensions: string[] }> = {
  goldenrod: { name: 'Goldenrod Script', extensions: ['goldenrod'] },
  fdx: { name: 'Screenplay XML', extensions: ['fdx'] },
  fdr: { name: 'Older Screenplay Files', extensions: ['fdr', 'fdxt'] },
  fountain: { name: 'Fountain', extensions: ['fountain', 'spmd'] },
  txt: { name: 'Plain Text', extensions: ['txt'] },
  pdf: { name: 'PDF', extensions: ['pdf'] },
  html: { name: 'Web Page', extensions: ['html', 'htm'] },
  rtf: { name: 'Rich Text', extensions: ['rtf'] },
  docx: { name: 'Word Document', extensions: ['docx'] },
  csv: { name: 'CSV Spreadsheet', extensions: ['csv'] },
  json: { name: 'JSON', extensions: ['json'] },
  image: { name: 'Image', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] },
}
export const isKind = (k: unknown): k is FileKind => typeof k === 'string' && Object.hasOwn(KIND_FILTERS, k)

/** Extensions that belong in Open Recent. */
const SCRIPT_EXTS = new Set(['goldenrod', 'fdx', 'fountain'])
/** Extensions accepted from the operating system (double click, dock drop, command line). */
const OPENABLE_EXTS = new Set(['goldenrod', 'fdx', 'fdr', 'fdxt', 'fountain', 'spmd', 'txt', 'rtf', 'docx', 'pdf', 'html', 'htm'])

export const extOf = (path: string) => extname(path).slice(1).toLowerCase()
export const isScriptPath = (path: string) => SCRIPT_EXTS.has(extOf(path))
export const isOpenable = (path: string) => OPENABLE_EXTS.has(extOf(path))

/** Files named on a command line, ignoring switches and the executable. */
export function filesFromArgv(argv: string[], cwd: string): string[] {
  return argv.slice(1)
    .filter(a => a && !a.startsWith('-') && !/^[a-z][a-z0-9+.-]+:\/\//i.test(a) && isOpenable(a))
    .map(a => (isAbsolute(a) ? a : resolve(cwd, a)))
}

/** A document id that is safe as a single path segment. Clean ids are kept, anything else is replaced and hashed. */
export function safeId(id: string): string {
  if (/^[A-Za-z0-9_-]{1,100}$/.test(id) && !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(id)) return id
  const hash = createHash('sha256').update(id).digest('hex').slice(0, 16)
  const stem = id.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 40)
  return `x${stem}-${hash}`
}

/** A name that every desktop file system accepts. */
export function safeFileName(name: string, fallback = 'Untitled'): string {
  let n = name.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+/, '').replace(/[. ]+$/, '')
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n)) n = `_${n}`
  if (n.length > 180) { const e = extname(n); n = e.length > 16 ? n.slice(0, 180).trim() : n.slice(0, 180 - e.length).trim() + e }
  return n || fallback
}

/** Append the extension for `kind` unless the path already has one of them. */
export function withExtension(path: string, kind: FileKind): string {
  const exts = KIND_FILTERS[kind].extensions
  return exts.includes(extOf(path)) ? path : `${path}.${exts[0]}`
}

const BACKUP_RE = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z(?:-\d{1,3})?\.[a-z0-9]{1,12}$/
export const isBackupName = (name: string) => BACKUP_RE.test(name)
export const backupName = (date: Date, ext: string, n = 0) =>
  `${date.toISOString().replace(/[:.]/g, '-')}${n ? `-${n}` : ''}.${/^[a-z0-9]{1,12}$/.test(ext) ? ext : 'bak'}`
export function backupDate(name: string): Date | null {
  const m = BACKUP_RE.exec(name)
  return m ? new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`) : null
}

/** Oldest first. Copies made in the same millisecond carry a counter that plain sorting would misplace. */
export function compareBackups(a: string, b: string): number {
  const count = (n: string) => +(/Z-(\d+)\./.exec(n)?.[1] ?? 0)
  return a.slice(0, 24) < b.slice(0, 24) ? -1 : a.slice(0, 24) > b.slice(0, 24) ? 1 : count(a) - count(b)
}

/** Names to delete: everything beyond the 30 newest, except the last one of each of the past 30 days. */
export function backupsToDrop(names: string[], now: Date, keepNewest = 30, keepDays = 30): string[] {
  const items = names.flatMap(name => { const d = backupDate(name); return d ? [{ name, d }] : [] })
    .sort((a, b) => compareBackups(b.name, a.name))
  const oldest = now.getTime() - keepDays * 86_400_000
  const days = new Set<string>()
  return items.filter(({ d }, i) => {
    const day = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
    const firstOfDay = !days.has(day)
    days.add(day)
    return i >= keepNewest && !(firstOfDay && d.getTime() >= oldest)
  }).map(x => x.name)
}

/** Semantic version order: negative when a < b. Unparseable versions compare as equal. */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const m = /^v?(\d+)\.(\d+)(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(v.trim())
    return m && { n: [+m[1]!, +m[2]!, +(m[3] ?? 0)], pre: m[4]?.split('.') ?? null }
  }
  const x = parse(a), y = parse(b)
  if (!x || !y) return 0
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i]! - y.n[i]!
  if (!x.pre || !y.pre) return x.pre ? -1 : y.pre ? 1 : 0
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i], q = y.pre[i]
    if (p === undefined) return -1
    if (q === undefined) return 1
    if (p === q) continue
    const pn = /^\d+$/.test(p), qn = /^\d+$/.test(q)
    if (pn && qn) return +p - +q
    if (pn !== qn) return pn ? -1 : 1
    return p < q ? -1 : 1
  }
  return 0
}

export interface Rect { x: number; y: number; width: number; height: number }
export const MIN_SIZE = { width: 980, height: 640 }
/** Fit a remembered window onto the displays that exist now. */
export function fitBounds(saved: Partial<Rect> | null | undefined, areas: Rect[], fallback = { width: 1360, height: 880 }): Rect {
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
  const primary = areas[0] ?? { x: 0, y: 0, ...fallback }
  const size = saved && num(saved.width) && num(saved.height) ? { width: saved.width, height: saved.height } : fallback
  const overlap = (a: Rect) => !saved || !num(saved.x) || !num(saved.y) ? 0
    : Math.max(0, Math.min(saved.x + size.width, a.x + a.width) - Math.max(saved.x, a.x)) *
      Math.max(0, Math.min(saved.y + size.height, a.y + a.height) - Math.max(saved.y, a.y))
  const best = areas.reduce((p, a) => (overlap(a) > overlap(p) ? a : p), primary)
  const width = Math.round(Math.max(MIN_SIZE.width, Math.min(size.width, best.width)))
  const height = Math.round(Math.max(MIN_SIZE.height, Math.min(size.height, best.height)))
  const visible = overlap(best) > 0
  const place = (v: number, start: number, room: number, len: number) => Math.round(Math.max(start, Math.min(v, start + room - len)))
  return {
    width, height,
    x: place(visible ? saved!.x! : best.x + (best.width - width) / 2, best.x, best.width, width),
    y: place(visible ? saved!.y! : best.y + (best.height - height) / 2, best.y, best.height, height),
  }
}

/** Where the next window goes: one step down and right of the last, starting over at the top when it would leave the screen. */
export function cascade(from: Rect, area: Rect, taken: Rect[] = [], step = 28): Rect {
  const width = Math.min(from.width, Math.max(MIN_SIZE.width, area.width)), height = Math.min(from.height, Math.max(MIN_SIZE.height, area.height))
  const roomX = Math.max(0, area.width - width), roomY = Math.max(0, area.height - height)
  let x = from.x - area.x, y = from.y - area.y
  const used = () => taken.some(t => Math.abs(t.x - area.x - x) < step / 2 && Math.abs(t.y - area.y - y) < step / 2)
  for (let i = 0; i < 50; i++) {
    x += step; y += step
    // Each edge starts over by itself, so a window as tall as the screen still moves sideways.
    if (x > roomX) x = roomX < step ? 0 : x % step
    if (y > roomY) y = roomY < step ? 0 : y % step
    if (!used()) break
  }
  return { x: Math.round(area.x + x), y: Math.round(area.y + y), width: Math.round(width), height: Math.round(height) }
}

/** Names for the Window menu. Scripts that share a title are told apart by file, then by number. */
export function windowLabels(list: { title: string; file: string | null }[]): string[] {
  const twins = (names: string[], i: number) => names.filter(n => n === names[i]).length > 1
  const titles = list.map(w => w.title)
  const named = list.map((w, i) => (twins(titles, i) && w.file ? `${w.title} (${w.file})` : w.title))
  return named.map((n, i) => { const nth = named.slice(0, i).filter(x => x === n).length; return nth ? `${n} (${nth + 1})` : n })
}

/** Add one stretch of writing to the day-by-day history, trusting nothing about what was stored. */
export function addToHistory(stored: unknown, add: DaySession): DaySession[] {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  const list = (Array.isArray(stored) ? stored : []).filter((d): d is DaySession => typeof d === 'object' && d !== null && typeof (d as DaySession).date === 'string')
  const had = list.find(d => d.date === add.date)
  const sum = (k: 'words' | 'pages' | 'minutes') => Math.max(0, n(had?.[k]) + n(add[k]))
  return [...list.filter(d => d !== had), { date: add.date, words: sum('words'), pages: sum('pages'), minutes: sum('minutes') }].slice(-400)
}

/** The id at the top of a saved script, without reading the rest. */
export const scriptId = (head: string): string | null => /^\uFEFF?\s*\{\s*(?:"schema"\s*:\s*\d+\s*,\s*)?"id"\s*:\s*"([^"\\]{1,512})"/.exec(head)?.[1] ?? null

/** The spelling dictionaries that best match the system languages. */
export function spellLanguages(preferred: string[], available: string[]): string[] {
  const out: string[] = []
  for (const p of preferred) {
    const base = p.split('-')[0]!.toLowerCase()
    const hit = available.find(a => a.toLowerCase() === p.toLowerCase())
      ?? available.find(a => a.toLowerCase() === base)
      ?? available.find(a => a.toLowerCase().startsWith(`${base}-`))
    if (hit && !out.includes(hit)) out.push(hit)
  }
  if (!out.length && available.includes('en-US')) out.push('en-US')
  return out.slice(0, 3)
}

/** Links the app may hand to the system: https and mailto only. */
export function externalUrl(url: unknown): string | null {
  if (typeof url !== 'string' || url.length > 8192) return null
  try {
    const u = new URL(url)
    if (u.protocol === 'mailto:') return u.href
    return u.protocol === 'https:' && !u.username && !u.password ? u.href : null
  } catch { return null }
}

export interface ShellTheme { source: 'light' | 'dark'; background: string; bar: string; symbol: string }
/** Matches --desk and --ink in the renderer's theme.css. */
const THEMES: Record<string, ShellTheme> = {
  light: { source: 'light', background: '#e4e1da', bar: '#e4e1da', symbol: '#26231d' },
  dark: { source: 'dark', background: '#15130f', bar: '#15130f', symbol: '#ece5d6' },
  midnight: { source: 'dark', background: '#05070c', bar: '#05070c', symbol: '#dfe6f3' },
}
export const TITLEBAR_HEIGHT = 44
export function shellTheme(pref: unknown, systemDark = true): ShellTheme {
  if (pref === 'system' || pref === 'auto') return systemDark ? THEMES.dark! : THEMES.light!
  return (typeof pref === 'string' && Object.hasOwn(THEMES, pref) && THEMES[pref]) || THEMES.dark!
}

/** What went wrong with a file, in words a writer can act on. */
export function fileError(e: unknown, action: 'open' | 'save', path: string): Error {
  const code = (e as NodeJS.ErrnoException)?.code ?? ''
  const name = path.split(/[\\/]/).pop() || path
  const why: Record<string, string> = {
    ENOENT: action === 'open' ? 'The file no longer exists. It may have been moved, renamed or deleted.' : 'The folder no longer exists. Use Save As to choose another place.',
    ENOTDIR: 'The folder no longer exists. Use Save As to choose another place.',
    EACCES: action === 'open' ? 'You do not have permission to read it.' : 'You do not have permission to write there. Use Save As to choose another place.',
    EPERM: action === 'open' ? 'The system refused access to it.' : 'The system refused access to that place. Use Save As to choose another place.',
    EROFS: 'The disk is read-only. Use Save As to choose another place.',
    ENOSPC: 'The disk is full. Free some space, or use Save As to choose another disk.',
    EDQUOT: 'Your storage quota is full. Free some space, or use Save As to choose another disk.',
    EFBIG: 'The file is too large for that disk.',
    EBUSY: 'Another program is using the file. Close it there and try again.',
    EISDIR: 'That is a folder, not a file.',
    ENAMETOOLONG: 'The file name is too long.',
    EMFILE: 'Too many files are open. Close some programs and try again.',
    ELOOP: 'The link points to itself.',
    READONLY: 'The file is read-only. Unlock it, or use Save As to keep your changes in a new file.',
  }
  const network = ['EIO', 'ENXIO', 'ETIMEDOUT', 'EHOSTDOWN', 'EHOSTUNREACH', 'ENETDOWN', 'ENETUNREACH', 'ENOTCONN', 'ESTALE', 'ECONNRESET', 'UNKNOWN', 'ENODEV']
  const reason = why[code] ?? (network.includes(code) ? 'The disk or network volume stopped responding. Check that it is still connected.' : (e as Error)?.message || 'Unknown error.')
  return Object.assign(new Error(`Could not ${action} “${name}”. ${reason}`), { code })
}

/** The file for a request, or null when it points outside `root`. */
export function resolveAsset(root: string, url: string): string | null {
  try {
    const u = new URL(url)
    if (u.host !== 'app') return null
    const path = resolve(root, `.${decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname)}`)
    return path.startsWith(resolve(root) + sep) && !path.includes('\0') ? path : null
  } catch { return null }
}

export const REPO = 'wassermanproductions/goldenrod'
export const RELEASES = `https://github.com/${REPO}/releases/latest`
/** Read a release from the GitHub API, trusting nothing about its shape. */
export function readRelease(current: string, body: unknown): UpdateInfo {
  const r = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>
  const tag = typeof r.tag_name === 'string' && /^v?\d+\.\d+/.test(r.tag_name) ? r.tag_name.replace(/^v/, '') : null
  const url = typeof r.html_url === 'string' && r.html_url.startsWith(`https://github.com/${REPO}/`) ? r.html_url : RELEASES
  return { current, latest: tag, url, available: !!tag && compareVersions(current, tag) < 0 }
}
