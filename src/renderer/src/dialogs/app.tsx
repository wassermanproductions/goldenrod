import { useEffect, useMemo, useState } from 'react'
import type { BackupFolder, SpellingState } from '@core/bridge'
import { COMMANDS } from '@core/commands'
import { useApp, DEFAULT_PREFS, type Prefs, type Theme } from '../state/store'
import { checkUpdates, REPO, SUPPORT } from '../commands'
import { formatKeys } from '../keys'
import { Icon } from '../icons'
import { languageName } from '../ui/ToolPanel'
import { Button, Check, Empty, Field, Input, PALETTE, Search, Segmented, Select, Swatches, Toggle } from '../ui/common'
import { closeDialog, Dialog } from './Dialog'

const EDITOR_KEYS: [string, string][] = [['Next element', 'Return'], ['Change element, or indent', 'Tab'], ['Line break inside an element', 'Shift+Return'], ['Accept a suggestion and move on', 'Return'], ['Accept a suggestion only', 'Tab'], ['Close a suggestion', 'Esc'], ['Choose an element, on an empty scene heading', 'Return'], ['Move between the script and the panels', 'F6'], ['Move a scene in the navigator', 'Alt+Up or Down']]
export function ShortcutsDialog() {
  const [q, setQ] = useState('')
  const t = q.trim().toLowerCase()
  const groups = useMemo(() => [...new Set(COMMANDS.map(c => c.menu))].map(m => ({ m, list: COMMANDS.filter(c => c.menu === m && c.keys).map(c => [c.label.replace('…', ''), formatKeys(c.keys!)] as [string, string]) })).concat({ m: 'While writing', list: EDITOR_KEYS.map(([a, b]) => [a, formatKeys(b)] as [string, string]) })
    .map(g => ({ ...g, list: g.list.filter(x => !t || `${x[0]} ${x[1]} ${g.m}`.toLowerCase().includes(t)) })).filter(g => g.list.length), [t])
  return <Dialog title="Keyboard shortcuts" width={860} height={660}><div style={{ position: 'sticky', top: -4, background: 'var(--panel)', padding: '4px 0 14px', display: 'flex' }}><Search data-autofocus value={q} onChange={setQ} placeholder="Find a shortcut" /></div>
    {!groups.length && <Empty icon="search" title="No shortcut matches" />}
    <div style={{ columns: 2, columnGap: 36 }}>{groups.map(g => <section key={g.m} style={{ breakInside: 'avoid', marginBottom: 20 }}><h3 className="g-h3" style={{ marginBottom: 6 }}>{g.m}</h3>{g.list.map(([l, k]) => <div key={l} className="g-row" style={{ minHeight: 28, borderBottom: '1px solid var(--hair)' }}><span className="g-grow">{l}</span><kbd className="g-kbd">{k}</kbd></div>)}</section>)}</div>
  </Dialog>
}

export function AboutDialog() {
  const open = (url: string) => () => void window.goldenrod.openExternal(url)
  const link = (label: string, url: string) => <li style={{ minHeight: 40, padding: '4px 10px 4px 14px' }}><span className="g-grow">{label}</span><Button s="sm" v="quiet" onClick={open(url)} aria-label={`Open ${label}`}><Icon name="external" /></Button></li>
  const [notices, setNotices] = useState(false), [license, setLicense] = useState('')
  useEffect(() => { if (notices) fetch('/thesaurus/WordNet-LICENSE.txt').then(r => r.text()).then(setLicense, () => setLicense('The license is in the NOTICE file that comes with Goldenrod.')) }, [notices])
  if (notices) return <Dialog key="notices" title="WordNet license" width={560} footer={<><span className="g-grow" /><Button v="primary" onClick={() => setNotices(false)}>Back</Button></>}><p style={{ whiteSpace: 'pre-wrap' }}>{license.replace(/([^\n])\n(?=[^\n])/g, '$1 ')}</p></Dialog>
  return <Dialog title="About Goldenrod" width={480}>
    <div style={{ textAlign: 'center', padding: '4px 0 18px' }}><img src="/about-logo.png" alt="" width={136} height={136} style={{ objectFit: 'contain' }} draggable={false} />
      <div style={{ font: '600 26px var(--font-display)', marginTop: 6 }}>Goldenrod</div><p className="g-muted">Version {window.goldenrod.version}</p>
      <p style={{ margin: '12px auto 0', maxWidth: '44ch' }}>The screenwriting studio for filmmakers. Free and open source. Your scripts never leave your computer.</p><p style={{ marginTop: 12 }}>Created by <strong>Sam Wasserman</strong></p></div>
    <ul className="g-list">{link('wassermanproductions.com', 'https://wassermanproductions.com')}{link('wasserman.ai', 'https://wasserman.ai')}{link('More filmmaker tools in the suite', 'https://github.com/wassermanproductions')}{link('Source code', REPO)}</ul>
    <div className="g-row" style={{ justifyContent: 'center', margin: '18px 0 14px' }}><Button v="primary" icon="heart" onClick={open(SUPPORT)}>Support this work</Button><Button onClick={() => { closeDialog(); void checkUpdates(true) }}>Check for updates</Button></div>
    <p className="g-hint" style={{ textAlign: 'center' }}>Copyright 2026 Sam Wasserman. Apache License 2.0. Includes the Courier Prime typeface under the SIL Open Font License, and thesaurus entries from WordNet 3.1, copyright 2011 Princeton University. <button type="button" className="g-link" onClick={() => setNotices(true)}>Read the WordNet license</button></p>
  </Dialog>
}

function BackupPlace() {
  const [at, setAt] = useState<BackupFolder | null>(null)
  const [problem, setProblem] = useState('')
  const ask = async (fn: () => Promise<BackupFolder | null | void>) => {
    setProblem('')
    try { const p = await fn(); if (p) setAt(p) } catch (e) { setProblem(e instanceof Error ? e.message : String(e)) }
  }
  useEffect(() => { void ask(() => window.goldenrod.backupFolder()) }, [])
  return <div className="g-field" role="group" aria-label="Backup folder">
    <span className="g-label">Backup folder</span>
    <output style={{ overflowWrap: 'anywhere', userSelect: 'text' }}>{at?.path ?? ''}</output>
    <div className="g-row g-wrap" style={{ margin: '4px 0' }}><Button s="sm" icon="folder" onClick={() => void ask(() => window.goldenrod.chooseBackupFolder())}>Change…</Button>
      <Button s="sm" onClick={() => void ask(() => window.goldenrod.openBackupFolder())}>Open folder</Button>
      {at?.chosen && <Button s="sm" v="quiet" onClick={() => void ask(() => window.goldenrod.resetBackupFolder())}>Use the standard folder</Button>}</div>
    {(problem || at?.ok === false) && <span role="alert" style={{ color: 'var(--danger)', fontSize: 12 }}>{problem || 'This folder cannot be reached right now. Backups go to the standard folder until it is back.'}</span>}
    <span className="g-hint">A copy of the last version is kept here each time you save. Backups you already have stay where they are and are still listed under Snapshots and backups.</span>
  </div>
}

export function SettingsDialog({ arg }: { arg?: { tab?: 'spelling' } }) {
  const p = useApp(s => s.prefs), set = useApp(s => s.setPrefs)
  const [tab, setTab] = useState<'look' | 'writing' | 'spelling' | 'files'>(arg?.tab ?? 'look')
  const flag = (k: keyof Prefs, label: string, hint?: string) => <Toggle label={label} hint={hint} checked={!!p[k]} onChange={v => set({ [k]: v } as Partial<Prefs>)} />
  return <Dialog title="Settings" width={720} height={520} flush footer={<><span className="g-grow">Changes apply right away.</span><Button v="primary" onClick={closeDialog}>Done</Button></>}>
    <div className="g-side"><nav aria-label="Settings sections">{([['look', 'Appearance'], ['writing', 'Writing'], ['spelling', 'Spelling'], ['files', 'Files and you']] as const).map(([k, l]) => <button key={k} type="button" className="g-item" aria-current={tab === k} onClick={() => setTab(k)}>{l}</button>)}</nav>
      <div className="g-stack" style={{ gap: 18 }}>
        {tab === 'look' && <><div className="g-field"><span className="g-label">Theme</span><Segmented<Theme> label="Theme" value={p.theme} onChange={theme => set({ theme })} options={[['light', 'Daylight'], ['dark', 'Night'], ['midnight', 'Midnight']]} /></div>
          <div className="g-field"><span className="g-label">Accent</span><Swatches label="Accent" value={p.accent} colors={PALETTE.slice(0, 9)} onChange={c => set({ accent: c ?? DEFAULT_PREFS.accent })} /></div>
          <div className="g-field"><span className="g-label">Script layout</span><Segmented label="Script layout" value={p.mode} onChange={mode => set({ mode })} options={[['pages', 'Pages'], ['draft', 'Continuous']]} /></div>
          <div>{flag('paperInDark', 'White paper in dark themes', 'Shows the page as it prints.')}{flag('typewriter', 'Typewriter scrolling', 'Keeps the line you are writing in the middle of the window.')}</div></>}
        {tab === 'writing' && <div>{flag('autocomplete', 'Suggest names, places and headings')}
          {p.autocomplete && <div style={{ paddingLeft: 20 }}>{([['character', 'Character names'], ['extension', 'Extensions, such as (V.O.)'], ['intro', 'INT. and EXT.'], ['location', 'Locations'], ['time', 'Times of day'], ['transition', 'Transitions']] as const).map(([k, l]) => {
            const kinds: string[] = k === 'location' ? ['location', 'sublocation'] : [k]
            return <Toggle key={k} label={l} checked={!p.suggestOff.includes(k)} onChange={v => set({ suggestOff: v ? p.suggestOff.filter(x => !kinds.includes(x)) : [...p.suggestOff, ...kinds] })} />
          })}{!p.suggestOff.includes('character') && flag('guessSpeaker', 'Guess who speaks next', 'In a conversation, Return on an empty character line picks the other person.')}</div>}
          <div style={{ padding: '10px 0' }}><Field label="Tab after a character name"><Select value={p.tabAfterName} options={[['parenthetical', 'Starts a parenthetical'], ['extension', 'Adds an extension, such as (V.O.)']]} onChange={tabAfterName => set({ tabAfterName })} /></Field></div>{flag('autoCapitalize', 'Capitalize the first word of a sentence')}{flag('smartQuotes', 'Curly quotes', 'Straight quotes are the screenplay standard.')}</div>}
        {tab === 'spelling' && <SpellingSettings />}
        {tab === 'files' && <><Field label="Your name" hint="Used on title pages, notes and tracked changes."><Input value={p.author} onChange={e => set({ author: e.target.value })} /></Field>
          <Field label="Save automatically" hint="Works once a script has been saved to a file. Unsaved scripts are always kept for recovery."><Select value={String(p.autosaveSeconds)} options={[...new Set([0, 10, 20, 60, 300, p.autosaveSeconds])].sort((a, b) => a - b).map(n => [String(n), n === 0 ? 'Never' : n < 60 ? `Every ${n} seconds` : n === 60 ? 'Every minute' : `Every ${Math.round(n / 60)} minutes`] as const)} onChange={v => set({ autosaveSeconds: +v })} /></Field>
          <Field label="Paper for new scripts"><Select value={p.defaultPaper} options={[['letter', 'US Letter'], ['a4', 'A4']]} onChange={defaultPaper => set({ defaultPaper })} /></Field><BackupPlace />{flag('checkUpdates', 'Check for updates when Goldenrod starts')}</>}
      </div></div>
  </Dialog>
}

function SpellingSettings() {
  const p = useApp(s => s.prefs), set = useApp(s => s.setPrefs)
  const [state, setState] = useState<SpellingState | null>(null)
  const [q, setQ] = useState('')
  useEffect(() => { const { spelling } = window.goldenrod; void spelling.state().then(setState); return spelling.onChange(setState) }, [])
  const toggle = <Toggle label="Check spelling while you write" hint="Underlines words that are not in the dictionary. Tools > Check Spelling works either way." checked={p.spellcheck} onChange={spellcheck => set({ spellcheck })} />
  if (!state) return toggle
  if (state.system) return <>{toggle}<div className="g-field"><span className="g-label">Languages</span><p className="g-hint">macOS does the checking and recognizes the language you write in. To add or remove languages, open System Settings, choose Keyboard, and edit the spelling choices under Text Input.</p></div></>
  const names = state.available.map(c => [c, languageName(c)] as const).sort((a, b) => a[1].localeCompare(b[1]))
  const chosen = p.spellLanguages.filter(c => state.available.includes(c)), t = q.trim().toLowerCase()
  const pick = (c: string, on: boolean) => set({ spellLanguages: on ? [...chosen, c] : chosen.filter(x => x !== c) })
  const said = { ready: 'Ready', loading: 'Downloading…', failed: 'Not downloaded' }
  const failed = p.spellcheck && state.languages.some(l => state.status[l] === 'failed')
  return <>{toggle}
    <div className="g-field"><span className="g-label">Languages</span>
      <p className="g-hint">Pick one or more. A word is right if any of them has it. {state.automatic && state.languages.length ? `With none picked, Goldenrod follows your system: ${state.languages.map(languageName).join(', ')}.` : ''} Each dictionary is downloaded once, the first time it is needed, and then works offline.</p>
      {failed && <div className="g-callout" role="alert"><Icon name="warning" /><span className="g-grow">A dictionary could not be downloaded. Connect to the internet and try again.</span><Button s="sm" onClick={() => void window.goldenrod.spelling.retry()}>Try again</Button></div>}
      <Search value={q} onChange={setQ} placeholder="Find a language" />
      <div className="g-languages" role="group" aria-label="Spelling languages">{names.filter(([c, n]) => !t || `${n} ${c}`.toLowerCase().includes(t)).map(([c, n]) => <div key={c} className="g-row"><span className="g-grow"><Check label={n} checked={chosen.includes(c)} disabled={chosen.length >= 5 && !chosen.includes(c)} onChange={on => pick(c, on)} /></span>{state.languages.includes(c) && state.status[c] && <span className="g-hint">{said[state.status[c]]}</span>}</div>)}</div>
    </div></>
}
