/** Turns print HTML into PDF bytes or paper, in a hidden window that cannot run scripts or reach the network. */
import { BrowserWindow, app, session, type Session } from 'electron'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { PdfOptions } from '@core/bridge'
import { serial } from './storage'

const LOAD_LIMIT = 120_000

let jailed: Session | null = null
/** In-memory session where only the print file itself and inline data load. */
function jail(): Session {
  if (jailed) return jailed
  jailed = session.fromPartition('goldenrod-print')
  jailed.setPermissionRequestHandler((_wc, _p, cb) => cb(false))
  jailed.setPermissionCheckHandler(() => false)
  jailed.webRequest.onBeforeRequest((d, cb) => {
    const ok = d.url.startsWith('data:') || (d.resourceType === 'mainFrame' && d.url.startsWith('file:') && d.url.endsWith('/print.html'))
    cb({ cancel: !ok })
  })
  return jailed
}

const within = <T>(work: Promise<T>, ms: number, message: string) => {
  let timer: NodeJS.Timeout
  return Promise.race([work, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error(message)), ms) })]).finally(() => clearTimeout(timer))
}

async function withPage<T>(html: string, use: (win: BrowserWindow) => Promise<T>): Promise<T> {
  const dir = await fs.mkdtemp(join(app.getPath('temp'), 'goldenrod-print-'))
  let win: BrowserWindow | null = null
  try {
    const file = join(dir, 'print.html')
    await fs.writeFile(file, html, { mode: 0o600 })
    win = new BrowserWindow({
      show: false, width: 900, height: 1200, skipTaskbar: true, title: 'Goldenrod',
      webPreferences: { session: jail(), javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, spellcheck: false, backgroundThrottling: false },
    })
    win.removeMenu?.()
    const page = win
    page.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    page.webContents.on('will-navigate', e => e.preventDefault())
    const crashed = new Promise<never>((_, no) => page.webContents.once('render-process-gone', () => no(new Error('The page renderer stopped unexpectedly. Try again.'))))
    crashed.catch(() => undefined)
    const ready = (async () => {
      await page.loadURL(pathToFileURL(file).href)
      // The page itself cannot run scripts; this runs in a separate world of ours.
      await Promise.race([
        page.webContents.executeJavaScriptInIsolatedWorld(999, [{ code: 'document.fonts.ready.then(() => document.fonts.size)' }]).catch(() => undefined),
        new Promise(r => setTimeout(r, 5000)),
      ])
    })()
    await within(Promise.race([ready, crashed]), LOAD_LIMIT, 'Preparing the pages took too long.')
    return await Promise.race([use(page), crashed])
  } finally {
    if (win && !win.isDestroyed()) win.destroy()
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined)
  }
}

/** One at a time: long scripts use a lot of memory while they are laid out. */
export function renderPdf(html: string, opts: PdfOptions): Promise<Uint8Array> {
  return serial('pdf', () => withPage(html, async win => {
    const pdf = await win.webContents.printToPDF({
      pageSize: { width: opts.width, height: opts.height },
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      printBackground: true, preferCSSPageSize: true,
      generateDocumentOutline: opts.outline, generateTaggedPDF: opts.outline,
    })
    return new Uint8Array(pdf)
  }))
}

export function printPages(html: string, opts: PdfOptions): Promise<void> {
  return withPage(html, win => new Promise<void>((yes, no) => {
    win.webContents.print({
      silent: false, printBackground: true, margins: { marginType: 'none' },
      pageSize: { width: Math.round(opts.width * 25_400), height: Math.round(opts.height * 25_400) },
    }, (ok, reason) => (ok || /cancel/i.test(reason) ? yes() : no(new Error(`Printing failed. ${reason}`))))
  }))
}
