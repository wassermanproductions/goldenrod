/** Native menu, built from the command table. Returns a plain template so it can be tested. */
import type { MenuItemConstructorOptions } from 'electron'
import { basename } from 'node:path'
import { COMMANDS, type CommandDef } from '@core/commands'

export interface MenuState { checked: Record<string, boolean>; element: string | null; disabled: string[]; labels: Record<string, string> }
/** The menu with no script in front. */
export const NO_STATE: MenuState = { checked: {}, element: null, disabled: ['file.exportBack'], labels: {} }
export interface MenuContext {
  platform: NodeJS.Platform
  /** Adds reload and developer tools. Never set in packaged builds. */
  dev: boolean
  recents: string[]
  state: MenuState
  /** Every open window, in the order they were opened. */
  windows: { id: number; label: string; current: boolean }[]
  command(id: string): void
  showWindow(id: number): void
  openRecent(path: string, newWindow: boolean): void
  clearRecents(): void
}
type Item = MenuItemConstructorOptions
const MENUS = ['File', 'Edit', 'View', 'Format', 'Insert', 'Tools', 'Production', 'Window', 'Help'] as const
const sep: Item = { type: 'separator' }

export const isElementCommand = (id: string) => id.startsWith('el.')
export const isCheckable = (c: CommandDef) => !!c.check || isElementCommand(c.id)
export const isChecked = (id: string, s: MenuState) => (isElementCommand(id) ? s.element === id.slice(3) || s.element === id : !!s.checked[id])

export function buildMenu(ctx: MenuContext): Item[] {
  const mac = ctx.platform === 'darwin'
  const amp = (s: string) => (mac ? s : s.replace(/&/g, '&&'))
  const item = (c: CommandDef): Item => ({
    id: c.id, label: amp(ctx.state.labels[c.id] ?? c.label), accelerator: c.keys, enabled: !ctx.state.disabled.includes(c.id),
    ...(isCheckable(c) ? { type: 'checkbox' as const, checked: isChecked(c.id, ctx.state) } : {}),
    // The renderer owns the state: undo the automatic toggle and wait for setMenuState.
    click: mi => { if (isCheckable(c)) mi.checked = isChecked(c.id, ctx.state); ctx.command(c.id) },
  })
  const find = (id: string) => COMMANDS.filter(c => c.id === id).map(item)

  /** Extra native items, placed after the command group with that number. */
  const extras: Record<string, Partial<Record<number, Item[]>>> = {
    File: { 1: [{ label: 'Open Recent', id: 'recent', submenu: recentMenu(ctx) }], ...(mac ? {} : { 99: [{ role: 'quit', label: 'Exit' }] }) },
    Edit: {
      2: [{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'pasteAndMatchStyle', label: 'Paste and Match Style' }, { role: 'selectAll' }],
      ...(mac ? {} : { 99: find('app.settings') }),
    },
    View: {
      98: [{ role: 'togglefullscreen' }],
      ...(ctx.dev ? { 99: [{ role: 'reload', accelerator: 'CmdOrCtrl+Alt+Shift+R' }, { role: 'toggleDevTools', accelerator: 'F12' }] } : {}),
    },
    Window: {
      1: [{ role: 'minimize' }, { role: 'zoom' }], ...(mac ? { 3: [{ role: 'front' }] } : {}),
      ...(ctx.windows.length ? { 4: ctx.windows.map((w): Item => ({
        id: `window:${w.id}`, label: amp(w.label), type: 'checkbox', checked: w.current,
        // The system flips the mark on every click; the window that comes forward decides it.
        click: mi => { mi.checked = true; ctx.showWindow(w.id) },
      })) } : {}),
    },
    Help: mac ? {} : { 99: find('app.about') },
  }

  const menus = MENUS.map((name): Item => {
    const cmds = COMMANDS.filter(c => c.menu === name)
    const extra = extras[name] ?? {}
    const groups = [...new Set([...cmds.map(c => c.group ?? 0), ...Object.keys(extra).map(Number)])].sort((a, b) => a - b)
    const submenu: Item[] = []
    for (const g of groups) {
      const out: Item[] = []
      const subs = new Map<string, Item[]>()
      for (const c of cmds.filter(c => (c.group ?? 0) === g)) {
        if (!c.sub) { out.push(item(c)); continue }
        let list = subs.get(c.sub)
        if (!list) { subs.set(c.sub, (list = [])); out.push({ label: amp(c.sub), submenu: list }) }
        list.push(item(c))
      }
      if (extra[g]) {
        const after = name === 'File' && g === 1 ? out.findIndex(i => i.id === 'file.open') + 1 : out.length
        out.splice(after, 0, ...extra[g])
      }
      if (submenu.length && out.length) submenu.push(sep)
      submenu.push(...out)
    }
    return { label: name, submenu, ...(name === 'Window' ? { role: 'window' as const } : name === 'Help' ? { role: 'help' as const } : {}) }
  })
  if (!mac) return menus
  return [{
    label: 'Goldenrod',
    submenu: [...find('app.about'), sep, ...find('app.settings'), sep, { role: 'services' }, sep,
      { role: 'hide', label: 'Hide Goldenrod' }, { role: 'hideOthers' }, { role: 'unhide' }, sep, { role: 'quit', label: 'Quit Goldenrod' }],
  }, ...menus]
}

function recentMenu(ctx: MenuContext): Item[] {
  if (!ctx.recents.length) return [{ label: 'No Recent Scripts', enabled: false }]
  const names = ctx.recents.map(p => basename(p))
  return [
    ...ctx.recents.map((path, i): Item => {
      const twin = names.filter(n => n === names[i]).length > 1
      const label = twin ? `${names[i]} — ${basename(path.slice(0, -names[i]!.length - 1))}` : names[i]!
      return { label: ctx.platform === 'darwin' ? label : label.replace(/&/g, '&&'), click: (_mi, _win, e) => ctx.openRecent(path, !!(e?.metaKey || e?.ctrlKey)) }
    }),
    sep, { label: 'Clear Menu', click: () => ctx.clearRecents() },
  ]
}

/** Default accelerators Electron gives the roles used above. */
const ROLE_KEYS: Record<string, [mac: string, other: string]> = {
  cut: ['Cmd+X', 'Ctrl+X'], copy: ['Cmd+C', 'Ctrl+C'], paste: ['Cmd+V', 'Ctrl+V'], selectall: ['Cmd+A', 'Ctrl+A'],
  pasteandmatchstyle: ['Cmd+Alt+Shift+V', 'Ctrl+Shift+V'], minimize: ['Cmd+M', 'Ctrl+M'], togglefullscreen: ['Ctrl+Cmd+F', 'F11'],
  hide: ['Cmd+H', ''], hideothers: ['Cmd+Alt+H', ''], quit: ['Cmd+Q', ''],
}
/** Every accelerator in a template, normalised, with the labels that use it. */
export function accelerators(items: Item[], mac: boolean, out = new Map<string, string[]>()): Map<string, string[]> {
  for (const i of items) {
    if (Array.isArray(i.submenu)) accelerators(i.submenu, mac, out)
    const key = (i.accelerator as string | undefined) ?? (i.role && ROLE_KEYS[i.role.toLowerCase()]?.[mac ? 0 : 1])
    if (!key) continue
    const norm = key.replace(/CmdOrCtrl|CommandOrControl/gi, mac ? 'Cmd' : 'Ctrl').toLowerCase().split('+').sort().join('+')
    out.set(norm, [...(out.get(norm) ?? []), i.label ?? i.role ?? '?'])
  }
  return out
}
