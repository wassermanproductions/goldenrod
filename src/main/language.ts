/** Spelling dictionaries and the right-click menu for words. */
import { BrowserWindow, app, ipcMain, session, type MenuItemConstructorOptions, type WebContents } from 'electron'
import type { ContextWord, SpellingState } from '@core/bridge'
import { E2E } from './env'
import { spellLanguages } from './util'

/** Test hook: a made-up dictionary, so tests never use the network or the person's own word list. */
interface Stub { wrong: Record<string, string[]>; languages?: string[]; /** No dictionary has arrived. */ offline?: boolean }
export const spellStub: Stub | null = E2E && process.env.GOLDENROD_E2E_SPELLING ? JSON.parse(process.env.GOLDENROD_E2E_SPELLING) as Stub : null

/** macOS checks with its own dictionaries, in the languages chosen in System Settings. */
const system = process.platform === 'darwin' && !spellStub?.languages
const status: SpellingState['status'] = {}
let wanted: string[] = [], active: string[] = [], loaded = '', underline = true
/** Pages running a spelling check, which needs the checker even when underlines are off. */
const users = new Set<number>()

const available = () => (system ? [] : [...(spellStub?.languages ?? session.defaultSession.availableSpellCheckerLanguages)])
export const spellingState = (): SpellingState => ({ system, languages: active, automatic: !wanted.length, available: available(), status: { ...status } })
let told = ''
function tell(): void {
  const now = JSON.stringify(spellingState())
  if (now === told) return
  told = now
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('gr:spelling', spellingState())
}

function apply(): void {
  const s = session.defaultSession, on = underline || users.size > 0
  s.setSpellCheckerEnabled(on)
  if (system) return
  const all = available(), picked = wanted.filter(l => all.includes(l))
  active = picked.length ? picked : spellLanguages(app.getPreferredSystemLanguages(), all)
  // Setting a language fetches its dictionary, so a checker that is off asks for nothing.
  if (on && active.join() !== loaded) { loaded = active.join(); load() }
  tell()
}
function load(): void {
  for (const l of active) if (status[l] !== 'ready') status[l] = E2E ? spellStub?.offline ? 'failed' : 'ready' : 'loading'
  if (E2E) { session.defaultSession.setSpellCheckerLanguages([]); return }
  try { session.defaultSession.setSpellCheckerLanguages(active) } catch (e) { console.error('Could not set the spelling languages', e) }
}
export function setSpelling(on: boolean, languages: unknown): void {
  underline = on
  wanted = Array.isArray(languages) ? languages.filter((l): l is string => typeof l === 'string').slice(0, 8) : []
  apply()
}

export function useSpelling(wc: WebContents, on: boolean): SpellingState {
  const forget = () => { if (users.delete(wc.id)) apply() }
  if (on && !users.has(wc.id)) { users.add(wc.id); wc.once('destroyed', forget); wc.once('did-start-navigation', forget); apply() } else if (!on) forget()
  return spellingState()
}
/** Ask again for dictionaries that could not be fetched. */
export function retrySpelling(): void {
  for (const l of active) if (status[l] === 'failed') delete status[l]
  if (!system && !E2E) session.defaultSession.setSpellCheckerLanguages([])
  load()
  tell()
}
const learned = new Set<string>()
export function learnWord(word: string): boolean { return E2E ? !!learned.add(word) : session.defaultSession.addWordToSpellCheckerDictionary(word) }
export function forgetWord(word: string): boolean { return E2E ? learned.delete(word) : session.defaultSession.removeWordFromSpellCheckerDictionary(word) }

/** Call once, when the app is ready. */
export function watchDictionaries(): void {
  const s = session.defaultSession
  const mark = (to: 'ready' | 'loading' | 'failed') => (_e: unknown, lang: string) => { if (status[lang] === 'ready' && to === 'loading') return; status[lang] = to; tell() }
  s.on('spellcheck-dictionary-initialized', mark('ready'))
  s.on('spellcheck-dictionary-download-begin', mark('loading'))
  s.on('spellcheck-dictionary-download-success', mark('ready'))
  s.on('spellcheck-dictionary-download-failure', mark('failed'))
}

/* ── Right-click ───────────────────────────────────────────────────────── */

let asked = 0
/** What the page knows about the word under the pointer. A busy page does not hold the menu up. */
function askPage(wc: WebContents): Promise<ContextWord | null> {
  const id = ++asked
  return new Promise(done => {
    const finish = (v: ContextWord | null) => { clearTimeout(timer); ipcMain.off('gr:contextWord', hear); done(v) }
    const hear = (e: Electron.IpcMainEvent, reply: unknown, value: unknown) => {
      if (e.sender !== wc || reply !== id) return
      const v = value as ContextWord | null
      finish(v && typeof v.word === 'string' && (v.groups === null || Array.isArray(v.groups)) ? v : null)
    }
    const timer = setTimeout(() => finish(null), 400)
    ipcMain.on('gr:contextWord', hear)
    wc.send('gr:context', id)
  })
}
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
/** Label text is not a place for menu mnemonics. */
const label = (s: string) => (process.platform === 'darwin' ? s : s.replace(/&/g, '&&'))

/** Items for the word that was clicked, in groups to be set apart by separators. */
export async function wordItems(wc: WebContents, p: Electron.ContextMenuParams): Promise<MenuItemConstructorOptions[][]> {
  if (!p.isEditable) return []
  const at = await askPage(wc)
  if (wc.isDestroyed()) return []
  const pick = (action: string, value = '') => () => wc.send('gr:context-pick', action, value)
  const out: MenuItemConstructorOptions[][] = []
  if (p.misspelledWord) {
    const fixes: MenuItemConstructorOptions[] = p.dictionarySuggestions.slice(0, 6).map(s => ({ label: label(s), click: at?.word === p.misspelledWord ? pick('fix', s) : () => wc.replaceMisspelling(s) }))
    out.push(fixes.length ? fixes : [{ label: 'No Suggestions', enabled: false }])
    const word = p.misspelledWord
    out.push([
      { label: 'Add to Dictionary', click: () => { learnWord(word); wc.send('gr:context-pick', 'learned', word) } },
      ...(at ? [{ label: 'Ignore All in This Script', click: pick('ignore', word) }, { label: 'Check Spelling…', click: pick('spelling') }] : []),
    ])
  }
  if (at?.word) {
    const groups = (at.groups ?? []).slice(0, 4)
    out.push([{ label: 'Synonyms', submenu: [
      ...groups.flatMap((g): MenuItemConstructorOptions[] => [{ label: label(cut(g.title, 60)), enabled: false }, ...g.words.slice(0, 8).map(w => ({ label: label(w), click: pick('synonym', w) })), { type: 'separator' }]),
      ...(groups.length || !at.groups ? [] : [{ label: 'No Synonyms Found', enabled: false }, { type: 'separator' as const }]),
      { label: 'Open Thesaurus…', click: pick('thesaurus') },
    ] }])
  }
  return out
}
