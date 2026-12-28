/** One window and everything that belongs to the script in it. */
import { dialog, type BrowserWindow } from 'electron'
import type { FirstScript } from '@core/bridge'
import { E2E, e2eConfirm } from './env'
import { Grants } from './grants'
import { NO_STATE, type MenuState } from './menu'
import { DiskVersions } from './storage'

type Channel = 'gr:command' | 'gr:open-path'
let count = 0

export class ScriptWindow {
  readonly id = ++count
  readonly grants = new Grants()
  readonly versions = new DiskVersions()
  /** Contents of the .fdx files read here, to notice later that someone changed them. */
  readonly read = new Map<string, string>()
  /** Scripts this window was given, by id. Only their .fdx links can be used from here. */
  readonly known = new Set<string>()
  /** Which recovery copy holds each script. */
  readonly recovery = new Map<string, string>()

  title = 'Goldenrod'
  path: string | null = null
  docId: string | null = null
  dirty = false
  /** Nothing here would be lost or hidden by opening a script. */
  fresh = true
  /** A file on its way into this window. */
  reserved: string | null = null
  menu: MenuState = NO_STATE
  /** When this window last came to the front. */
  at = 0
  /** Taken by the page as it starts. */
  first: FirstScript | null = null
  private ready = false
  private queue: [Channel, string][] = []

  constructor(readonly win: BrowserWindow) {}
  get gone(): boolean { return this.win.isDestroyed() }

  /** Deliver now, or hold until the page calls ready(). */
  deliver(channel: Channel, value: string): void {
    if (this.ready && !this.gone) this.win.webContents.send(channel, value)
    else this.queue.push([channel, value])
  }
  pageReady(): void {
    this.ready = true
    // A page that did not take its first script the usual way still gets the path.
    if (this.first?.path && !this.first.json) this.queue.unshift(['gr:open-path', this.first.path])
    this.first = null
    for (const [channel, value] of this.queue.splice(0)) this.win.webContents.send(channel, value)
    // Asked to close while it was still loading.
    if (this.asking) this.win.webContents.send('gr:close-request', false)
  }
  pageLeft(): void { this.ready = false }

  // -------------------------------------------------------------- closing
  // Asks the page before closing, without ever trapping the person in a window that cannot answer.

  allowed = false
  dead = false
  /** The person chose to close a window that had stopped responding. */
  forced = false
  /** The page itself agreed to close, so nothing in it needs recovering. */
  agreed = false
  private asking: Promise<boolean> | null = null
  private settle: ((ok: boolean) => void) | null = null
  private ackTimer: NodeJS.Timeout | undefined
  private hungDialog: AbortController | null = null

  mayClose(): boolean { return this.allowed || this.dead }
  /** True when this window may go. `quitting` gives up at once when the person decides to wait for a stuck window. */
  ask(quitting: boolean, again = false): Promise<boolean> {
    if (this.gone || this.dead) return Promise.resolve(true)
    this.agreed = false
    this.asking ??= new Promise<boolean>(r => { this.settle = r }).finally(() => { this.asking = this.settle = null })
    this.win.webContents.send('gr:close-request', again)
    if (!this.ackTimer && !this.hungDialog) this.ackTimer = setTimeout(() => { this.ackTimer = undefined; void this.hung(quitting) }, 4000)
    return this.asking
  }
  /** The page is alive. `handled` is false when nothing in it listens for close requests, e.g. it failed to start. */
  ack(handled: boolean): void { if (!this.asking) return; this.acked(); if (!handled) this.settle?.(true) }
  answer(ok: boolean): void {
    if (!this.settle) return
    this.acked()
    this.agreed = ok
    this.settle(ok)
  }
  acked(): void { clearTimeout(this.ackTimer); this.ackTimer = undefined; this.hungDialog?.abort(); this.hungDialog = null }
  crashed(): void { this.dead = true; this.ready = false; this.acked(); this.settle?.(true) }
  revived(): void { this.dead = this.allowed = this.forced = this.agreed = false }

  private async hung(quitting: boolean): Promise<void> {
    if (this.gone) return
    const abort = (this.hungDialog = new AbortController())
    const choice = E2E ? e2eConfirm(2, 0) : (await dialog.showMessageBox(this.win, {
      type: 'warning', message: `“${this.title}” is not responding.`,
      detail: 'You can wait for it to finish, or close it now. Recent work is kept in crash recovery and offered the next time you open the app.',
      buttons: ['Wait', 'Close Anyway'], defaultId: 0, cancelId: 0, noLink: true, signal: abort.signal,
    })).response
    if (this.hungDialog === abort) this.hungDialog = null
    if (abort.signal.aborted) return
    if (choice === 1) { this.forced = true; this.settle?.(true) } else if (quitting) this.settle?.(false)
  }
}
