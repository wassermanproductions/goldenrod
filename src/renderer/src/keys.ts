/** Shortcut labels for the current platform, from the shared command table. */
import { COMMANDS } from '@core/commands'

export const isMac = (window.goldenrod?.platform ?? (/Mac/.test(navigator.platform) ? 'darwin' : 'win32')) === 'darwin'
const byId = new Map(COMMANDS.map(c => [c.id, c]))
export const commandDef = (id: string) => byId.get(id)

export function formatKeys(keys: string): string {
  const parts = keys.split('+')
  if (keys.endsWith('+') || parts[parts.length - 1] === '') { parts.pop(); parts[parts.length - 1] = '+' }
  const names: Record<string, string> = isMac
    ? { CmdOrCtrl: '⌘', Cmd: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Return: '↩' }
    : { CmdOrCtrl: 'Ctrl', Return: 'Enter' }
  const order = ['Ctrl', 'Alt', 'Shift', 'CmdOrCtrl', 'Cmd']
  const mods = parts.slice(0, -1).sort((a, b) => order.indexOf(a) - order.indexOf(b))
  if (!isMac) mods.sort((a, b) => (a === 'CmdOrCtrl' ? -1 : b === 'CmdOrCtrl' ? 1 : 0))
  return [...mods, parts[parts.length - 1]].map(p => names[p] ?? p).join(isMac ? '' : '+')
}
export const keysFor = (id: string): string | undefined => { const k = byId.get(id)?.keys; return k ? formatKeys(k) : undefined }

/** Does this keyboard event match an Electron accelerator? */
export function matches(e: KeyboardEvent, keys: string): boolean {
  const parts = keys.split('+'), key = parts[parts.length - 1]
  const ctrl = isMac ? e.metaKey : e.ctrlKey
  if (ctrl !== parts.includes('CmdOrCtrl') || e.altKey !== parts.includes('Alt') || e.shiftKey !== parts.includes('Shift')) return false
  if (isMac && e.ctrlKey) return false
  if (/^F\d+$/.test(key)) return e.key === key
  if (key === 'Return') return e.key === 'Enter'
  if (/^[A-Z]$/.test(key)) return e.code === 'Key' + key
  if (/^\d$/.test(key)) return e.code === 'Digit' + key
  const codes: Record<string, string> = { '=': 'Equal', '-': 'Minus', '\\': 'Backslash', '/': 'Slash', ',': 'Comma' }
  return e.code === codes[key]
}
