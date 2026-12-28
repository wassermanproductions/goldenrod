/** Builds only the main and preload bundles, for working on the shell without the renderer. */
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'electron-vite'

const root = resolve(fileURLToPath(import.meta.url), '../..')
process.chdir(root)
await build({ configFile: 'scripts/shell.vite.config.ts', root })
