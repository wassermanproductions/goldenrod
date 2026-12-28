import type { MenuItemConstructorOptions } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { COMMANDS } from '../../../src/core/commands'
import { NO_STATE, accelerators, buildMenu, type MenuContext } from '../../../src/main/menu'

type Item = MenuItemConstructorOptions
const make = (over: Partial<MenuContext> = {}) => {
  const ctx: MenuContext = { platform: 'darwin', dev: false, recents: [], state: NO_STATE, windows: [], showWindow: vi.fn(), command: vi.fn(), openRecent: vi.fn(), clearRecents: vi.fn(), ...over }
  return { ctx, menu: buildMenu(ctx) }
}
const flat = (items: Item[]): Item[] => items.flatMap(i => [i, ...(Array.isArray(i.submenu) ? flat(i.submenu) : [])])
const sub = (m: Item[], label: string) => m.find(i => i.label === label)!.submenu as Item[]

describe.each(['darwin', 'win32', 'linux'] as const)('menu on %s', platform => {
  it('contains every command once', () => {
    const ids = flat(make({ platform }).menu).map(i => i.id).filter(i => i && i !== 'recent')
    expect([...ids].sort()).toEqual(COMMANDS.map(c => c.id).sort())
  })
  it('has no duplicate shortcuts', () => {
    for (const dev of [false, true]) {
      const dupes = [...accelerators(make({ platform, dev }).menu, platform === 'darwin')].filter(([, users]) => users.length > 1)
      expect(dupes).toEqual([])
    }
  })
  it('hides developer items in packaged builds', () => {
    const roles = (dev: boolean) => flat(make({ platform, dev }).menu).map(i => i.role)
    expect(roles(false)).not.toContain('toggleDevTools')
    expect(roles(false)).not.toContain('reload')
    expect(roles(true)).toContain('toggleDevTools')
  })
  it('never starts, ends or doubles a separator', () => {
    for (const m of [{ submenu: make({ platform }).menu }, ...flat(make({ platform }).menu)]) {
      if (!Array.isArray(m.submenu) || !m.submenu.length) continue
      const t = m.submenu.map(i => i.type === 'separator')
      expect(t[0] || t.at(-1) || t.some((s, i) => s && t[i + 1])).toBe(false)
    }
  })
})

it('orders menus and places platform items', () => {
  expect(make().menu.map(m => m.label)).toEqual(['Goldenrod', 'File', 'Edit', 'View', 'Format', 'Insert', 'Tools', 'Production', 'Window', 'Help'])
  const win = make({ platform: 'win32' }).menu
  expect(sub(win, 'Edit').at(-1)!.id).toBe('app.settings')
  expect(sub(win, 'Help').at(-1)!.id).toBe('app.about')
  expect(sub(win, 'File').at(-1)!.role).toBe('quit')
  expect(sub(win, 'File').find(i => i.id === 'file.history')!.label).toBe('Snapshots && Backups…')
})

it('shows marks and leaves toggling to the renderer', () => {
  const { ctx, menu } = make({ state: { ...NO_STATE, checked: { 'view.focus': true }, element: 'action' } })
  const get = (id: string) => flat(menu).find(i => i.id === id)!
  expect(get('view.focus').checked).toBe(true)
  expect(get('el.action').checked).toBe(true)
  expect(get('el.scene').checked).toBe(false)
  const mi = { checked: true }
  get('el.scene').click!(mi as never, undefined, {} as never)
  expect(mi.checked).toBe(false)
  expect(ctx.command).toHaveBeenCalledWith('el.scene')
})

it('lists recent files and tells twins apart', () => {
  const { ctx, menu } = make({ recents: ['/a/one/s.fdx', '/a/two/s.fdx', '/a/z.goldenrod'] })
  const items = flat(menu).find(i => i.id === 'recent')!.submenu as Item[]
  expect(items.map(i => i.label)).toEqual(['s.fdx — one', 's.fdx — two', 'z.goldenrod', undefined, 'Clear Menu'])
  items[0]!.click!({} as never, undefined, {} as never)
  expect(ctx.openRecent).toHaveBeenLastCalledWith('/a/one/s.fdx', false)
  items[0]!.click!({} as never, undefined, { ctrlKey: true } as never)
  expect(ctx.openRecent).toHaveBeenLastCalledWith('/a/one/s.fdx', true)
})

it('lists open scripts, marks the one in front and names the file to export back to', () => {
  const windows = [{ id: 4, label: 'Salt & Iron', current: false }, { id: 7, label: 'Home Screen', current: true }]
  const { ctx, menu } = make({ platform: 'win32', windows, state: { ...NO_STATE, disabled: [], labels: { 'file.exportBack': 'Export Back to Salt & Iron.fdx' } } })
  const items = sub(menu, 'Window').slice(-2)
  expect(items.map(i => [i.id, i.label, i.checked])).toEqual([['window:4', 'Salt && Iron', false], ['window:7', 'Home Screen', true]])
  items[0]!.click!({} as never, undefined, {} as never)
  expect(ctx.showWindow).toHaveBeenCalledWith(4)
  expect(sub(menu, 'File').find(i => i.id === 'file.exportBack')).toMatchObject({ label: 'Export Back to Salt && Iron.fdx', enabled: true })
  expect(sub(make().menu, 'File').find(i => i.id === 'file.exportBack')).toMatchObject({ enabled: false })
})
