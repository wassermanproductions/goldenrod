/** Serves the packaged renderer from goldenrod://app/ with a strict content policy. */
import { protocol, session } from 'electron'
import { promises as fs } from 'node:fs'
import { extname } from 'node:path'
import { resolveAsset } from './util'

export const SCHEME = 'goldenrod'
export const APP_URL = `${SCHEME}://app/index.html`

export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  "connect-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.map': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2', '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
}

/** Must run before the app is ready. */
export function registerScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } }])
}

export function serveRenderer(root: string): void {
  session.defaultSession.protocol.handle(SCHEME, async req => {
    const file = req.method === 'GET' ? resolveAsset(root, req.url) : null
    if (file) {
      try {
        const body = await fs.readFile(file)
        return new Response(new Uint8Array(body), {
          headers: {
            'Content-Type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
            'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache',
          },
        })
      } catch { /* falls through */ }
    }
    return new Response('Not found', { status: 404, headers: { 'Content-Security-Policy': "default-src 'none'" } })
  })
}
