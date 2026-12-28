/** Ending a test app without leaving anything behind, on every system. */
import { spawnSync } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { rmSync } from 'node:fs'

/** Stop the app at once, as a crash would. On Windows its helper processes have to be ended with it. */
export async function endApp(p: ChildProcess): Promise<void> {
  if (p.exitCode !== null || p.signalCode !== null) return
  const ended = new Promise<void>(r => p.once('exit', () => r()))
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { stdio: 'ignore' })
  else p.kill('SIGKILL')
  await ended
}
/** Remove a test folder. A helper process can hold a cache file a moment longer; a leftover temporary folder is not a failure. */
export function removeDir(dir: string): void {
  try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 }) } catch { /* the system clears its temporary folder */ }
}
