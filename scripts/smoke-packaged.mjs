/** Launch the packaged app for this platform and prove the real interface works. */
import { existsSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from '@playwright/test'

const candidates = {
  darwin: ['release/mac-universal/Goldenrod.app/Contents/MacOS/Goldenrod', 'release/mac-arm64/Goldenrod.app/Contents/MacOS/Goldenrod'],
  win32: ['release/win-unpacked/Goldenrod.exe', 'release/win-arm64-unpacked/Goldenrod.exe'],
  linux: ['release/linux-unpacked/goldenrod', 'release/linux-arm64-unpacked/goldenrod'],
}[process.platform]
const executablePath = candidates.map(p => resolve(p)).find(existsSync)
if (!executablePath) throw new Error(`No packaged app in release/: ${readdirSync('release')}`)

const app = await _electron.launch({ executablePath, timeout: 60000,
  env: { ...process.env, GOLDENROD_E2E: '1', GOLDENROD_USER_DATA: mkdtempSync(join(tmpdir(), 'goldenrod-smoke-')) } })
const errors = []
const page = await app.firstWindow()
page.on('pageerror', e => errors.push(String(e)))
await page.waitForFunction(() => document.querySelector('#root')?.childElementCount > 0, null, { timeout: 30000 })
const info = await page.evaluate(async () => {
  const pdf = await window.goldenrod.toPdf('<!doctype html><p>smoke</p>', { width: 8.5, height: 11, outline: false })
  return { platform: window.goldenrod.platform, version: window.goldenrod.version, pdf: String.fromCharCode(...pdf.slice(0, 4)), node: typeof window.require }
})
await page.waitForTimeout(1000)
await app.close()
if (info.pdf !== '%PDF' || info.node !== 'undefined' || errors.length) throw new Error(JSON.stringify({ info, errors }))
console.log('Packaged app OK', info)
