/** The whole menu behind one button, for Windows, where the title bar hides the native one. */
import { COMMANDS, type CommandDef } from '@core/commands'
import type { WindowInfo } from '@core/bridge'
import { canRun, labelOf, menuState, runCommand } from '../commands'
import { formatKeys } from '../keys'
import { IconButton } from './common'
import { openMenu, type MenuItem } from './menu'

function build(open: WindowInfo[]): MenuItem[] {
  const state = menuState()
  const item = (c: CommandDef): MenuItem => ({ label: labelOf(c), hint: c.keys && formatKeys(c.keys), disabled: !canRun(c.id), run: () => runCommand(c.id),
    checked: c.check ? !!state.checked[c.id] : c.id.startsWith('el.') ? state.element === c.id.slice(3) : undefined })
  const menus = [...new Set(COMMANDS.map(c => c.menu))].filter(m => m !== 'App')
  const top = menus.map((m): MenuItem => {
    const out: MenuItem[] = [], subs = new Map<string, MenuItem[]>()
    let group: number | undefined
    for (const c of COMMANDS.filter(c => c.menu === m)) {
      if (group !== undefined && c.group !== group) out.push({ sep: true })
      group = c.group
      if (!c.sub) { out.push(item(c)); continue }
      let list = subs.get(c.sub)
      if (!list) { subs.set(c.sub, (list = [])); out.push({ label: c.sub, sub: list }) }
      list.push(item(c))
    }
    if (m === 'Window' && open.length) out.push({ sep: true }, ...open.map((w): MenuItem => ({ label: w.label, checked: w.current, run: () => window.goldenrod.showWindow(w.id) })))
    return { label: m, sub: out }
  })
  return [...top, { sep: true }, ...COMMANDS.filter(c => c.menu === 'App').map(item), { label: 'Exit', hint: 'Alt+F4', run: () => window.close() }]
}
export const AppMenuButton = () => window.goldenrod.platform === 'win32'
  ? <IconButton icon="menu" label="Menu" aria-haspopup="menu" onClick={e => { const at = e.currentTarget; void window.goldenrod.windows().then(open => openMenu(at, build(open))) }} /> : null
