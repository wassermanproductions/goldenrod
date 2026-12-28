/** Asks GitHub for the newest release, only when the app requests it. Sends nothing about the person or the machine. */
import { app, net } from 'electron'
import type { UpdateInfo } from '@core/bridge'
import { E2E } from './env'
import { RELEASES as PAGE, REPO, readRelease } from './util'

let cached: { at: number; info: UpdateInfo } | null = null

export async function checkForUpdates(): Promise<UpdateInfo> {
  const current = app.getVersion()
  if (cached && Date.now() - cached.at < 3_600_000) return cached.info
  const offline: UpdateInfo = { current, latest: null, url: PAGE, available: false }
  if (E2E) return offline
  try {
    const res = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { 'User-Agent': 'goldenrod', Accept: 'application/vnd.github+json' },
      credentials: 'omit', signal: AbortSignal.timeout(10_000),
    })
    // 404 means there is no release yet: a real answer, worth caching.
    if (!res.ok && res.status !== 404) return offline
    const info = res.ok ? readRelease(current, await res.json()) : offline
    cached = { at: Date.now(), info }
    return info
  } catch { return offline }
}
