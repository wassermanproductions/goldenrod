/** The main and preload targets only. Used by build-shell.mjs. */
import { defineConfig, type UserConfig } from 'electron-vite'
import full from '../electron.vite.config'

const { main, preload } = full as UserConfig
export default defineConfig({ main, preload })
