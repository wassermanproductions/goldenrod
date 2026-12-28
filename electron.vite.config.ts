import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

const alias = { '@core': resolve('src/core') }
export default defineConfig({
  main: { resolve: { alias }, build: { outDir: 'out/main', rollupOptions: { input: 'src/main/index.ts' } } },
  preload: { build: { outDir: 'out/preload', rollupOptions: { input: 'src/preload/index.ts', output: { format: 'cjs', entryFileNames: 'index.cjs' } } } },
  renderer: { root: 'src/renderer', envDir: resolve('src/renderer'), resolve: { alias }, plugins: [react()], build: { outDir: resolve('out/renderer'), rollupOptions: { input: resolve('src/renderer/index.html') } } },
})
