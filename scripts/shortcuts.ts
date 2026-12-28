/** Prints the shortcut table in docs/USAGE.md: npx esbuild scripts/shortcuts.ts --bundle --platform=node | node */
import { COMMANDS, keysOn } from '../src/core/commands'
const mac = (k: string) => k.replace('CmdOrCtrl', '⌘').replace('Shift', '⇧').replace('Alt', '⌥').replace('Return', '↩').replaceAll('+', ' ').replace(/ $/, '+')
const win = (k: string) => k.replace('CmdOrCtrl', 'Ctrl').replace('Return', 'Enter')
console.log('| Command | macOS | Windows and Linux |\n|---|---|---|')
for (const c of COMMANDS) if (c.keys) console.log(`| ${c.label.replace(/…$/, "")} | ${mac(c.keys)} | ${win(keysOn(c.keys, false))} |`)
