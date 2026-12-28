/** Stands in for the desktop when the interface runs in a plain browser during development. */
import type { BackupItem, GoldenrodBridge, OpenedFile, RecentFile, RecoveryItem, TemplateItem } from '@core/bridge'

const KEY = 'goldenrod-mock:'
const load = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(KEY + k) ?? '') as T } catch { return d } }
const keep = (k: string, v: unknown) => { try { localStorage.setItem(KEY + k, JSON.stringify(v)) } catch { /* full or blocked */ } }
const enc = new TextEncoder()
const SPELLING = { system: false, languages: ['en-US'], automatic: true, available: ['en-GB', 'en-US', 'fr'], status: { 'en-US': 'ready' as const } }

export function installMockBridge() {
  const files = new Map<string, Uint8Array>(Object.entries(load<Record<string, string>>('files', {})).map(([p, t]) => [p, enc.encode(t)]))
  const backups = new Map<string, { item: BackupItem; text: string }[]>()
  const commands = new Set<(id: string) => void>()
  const log: { prefs: object; window: object | null; menu: object | null; confirmAnswer: number | null; failWrites: boolean; external: string[]; files: typeof files } =
    { prefs: {}, window: null, menu: null, confirmAnswer: null, failWrites: false, external: [], files }
  const name = (p: string) => p.split('/').pop()!
  const opened = (path: string, bytes: Uint8Array): OpenedFile => ({ path, name: name(path), ext: (name(path).split('.').pop() ?? '').toLowerCase(), bytes })
  const remember = (path: string) => keep('recents', [{ path, name: name(path), at: new Date().toISOString(), exists: true }, ...load<RecentFile[]>('recents', []).filter(r => r.path !== path)].slice(0, 12))
  const params = new URLSearchParams(location.search)
  const bridge: GoldenrodBridge = {
    platform: (params.get('platform') as GoldenrodBridge['platform']) ?? (/Mac/.test(navigator.platform) ? 'darwin' : 'win32'),
    version: '1.0.0',
    open: () => new Promise(done => {
      const input = Object.assign(document.createElement('input'), { type: 'file' })
      input.onchange = async () => { const f = input.files?.[0]; done(f ? opened('/dropped/' + f.name, new Uint8Array(await f.arrayBuffer())) : null) }
      input.oncancel = () => done(null)
      input.click()
    }),
    readPath: async path => { const b = files.get(path); if (!b) throw new Error('That file could not be found.'); remember(path); return opened(path, b) },
    pathForFile: () => '',
    saveDialog: async (n, kind) => '/Scripts/' + (n.endsWith('.' + kind) ? n : `${n}.${kind}`),
    write: async (path, data, opts) => {
      await new Promise(r => setTimeout(r, 30))
      if (log.failWrites) throw new Error(`Could not save “${name(path)}”. The disk is full.`)
      const old = files.get(path)
      if (old && opts?.backup && opts.docId) backups.set(opts.docId, [{ item: { file: `${Date.now()}.goldenrod`, at: new Date().toISOString(), size: old.length }, text: new TextDecoder().decode(old) }, ...(backups.get(opts.docId) ?? [])])
      files.set(path, typeof data === 'string' ? enc.encode(data) : data)
      if (path.endsWith('.goldenrod')) { remember(path); keep('files', Object.fromEntries([...files].filter(([p]) => p.endsWith('.goldenrod')).map(([p, b]) => [p, new TextDecoder().decode(b)]))) }
      return 'saved'
    },
    recents: async () => load<RecentFile[]>('recents', []).map(r => ({ ...r, exists: files.has(r.path) })),
    clearRecents: async () => keep('recents', []),
    templates: async () => load<TemplateItem[]>('templates', []),
    saveTemplate: async item => keep('templates', [...load<TemplateItem[]>('templates', []).filter(t => t.id !== item.id), { ...item, at: new Date().toISOString() }].sort((a, b) => a.name.localeCompare(b.name))),
    deleteTemplate: async id => keep('templates', load<TemplateItem[]>('templates', []).filter(t => t.id !== id)),
    recoverySave: async item => keep('recovery', [{ ...item, at: new Date().toISOString() }, ...load<RecoveryItem[]>('recovery', []).filter(r => r.id !== item.id)]),
    recoveryClear: async id => keep('recovery', load<RecoveryItem[]>('recovery', []).filter(r => r.id !== id)),
    recoveryList: async () => load<RecoveryItem[]>('recovery', []),
    recoveryClaim: async id => load<RecoveryItem[]>('recovery', []).find(r => r.id === id) ?? null,
    recoveryWindow: async () => false,
    backups: async id => (backups.get(id) ?? []).map(b => b.item),
    readBackup: async (id, file) => backups.get(id)!.find(b => b.item.file === file)!.text,
    backupFolder: async () => ({ path: '/Goldenrod/backups', chosen: false, ok: true }),
    chooseBackupFolder: async () => null,
    resetBackupFolder: async () => ({ path: '/Goldenrod/backups', chosen: false, ok: true }),
    openBackupFolder: async () => undefined,
    toPdf: async html => enc.encode('%PDF-1.7\n%' + html.length),
    print: async html => { const f = document.createElement('iframe'); f.srcdoc = html; f.style.display = 'none'; document.body.append(f); f.onload = () => { f.contentWindow?.print(); setTimeout(() => f.remove(), 1000) } },
    getPrefs: async <T extends object>() => load<Partial<T>>('prefs', {}),
    setPrefs: async p => { log.prefs = { ...load<object>('prefs', {}), ...p }; keep('prefs', log.prefs) },
    addActivity: async () => undefined,
    // A browser tab is the only window there is.
    newWindow: async () => false, first: async () => null, showIfOpen: async () => null, windows: async () => [], showWindow: () => undefined,
    linkFile: async () => null, linkedFile: async () => null, exportBack: async () => 'cancelled', onShared: () => () => undefined,
    setWindow: s => { log.window = s; document.title = (s.dirty ? '• ' : '') + s.title },
    setMenuState: s => { log.menu = s },
    confirm: async o => log.confirmAnswer ?? (o.buttons.length > 2 ? (confirm(`${o.message}\n\nOK = ${o.buttons[0]}, Cancel = ${o.buttons[1]}`) ? 0 : 1) : confirm(o.message) ? 0 : 1),
    openExternal: async url => { log.external.push(url) },
    revealPath: async () => undefined,
    checkForUpdates: async () => ({ current: '1.0.0', latest: '1.0.0', url: 'https://github.com/wassermanproductions/goldenrod/releases', available: false }),
    spelling: {
      check: words => words.map(w => !/^(recieve|teh|wierd)$/i.test(w)), suggest: w => ({ recieve: ['receive', 'relieve'], teh: ['the'], wierd: ['weird'] })[w.toLowerCase()] ?? [],
      use: async () => SPELLING, state: async () => SPELLING, retry: async () => undefined, learn: async () => true, forget: async () => true, onChange: () => () => undefined,
    },
    onContext: () => () => undefined,
    onContextPick: () => () => undefined,
    onCommand: fn => { commands.add(fn); return () => { commands.delete(fn) } },
    onOpenPath: () => () => undefined,
    onCloseRequest: () => () => undefined,
    allowClose: () => undefined,
    ready: () => undefined,
  }
  window.goldenrod = bridge
  ;(window as unknown as { __mock: typeof log }).__mock = log
}
