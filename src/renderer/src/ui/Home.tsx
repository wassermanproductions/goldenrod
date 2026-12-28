import { useEffect, useMemo, useState } from 'react'
import type { RecentFile, RecoveryItem, TemplateItem } from '@core/bridge'
import { el, type ScriptDocument } from '@core/model'
import { documentFromTemplate, TEMPLATES } from '@core/templates'
import { dayKey, daysBefore, sessionHistory } from '@core/insights'
import { useApp } from '../state/store'
import { fromSaved, fromTemplate, openPath, recover, start } from '../files'
import { runCommand } from '../commands'
import { Icon } from '../icons'
import { Button, Empty, IconButton, plural } from './common'
import { openMenu } from './menu'

const FEATURED = ['screenplay', 'short-film', 'drama-pilot', 'half-hour-single', 'stage-play', 'three-act']
/** A tiny page drawn from the template itself: each bar is an element at its real indent. */
export function Sheet({ id, json }: { id?: string; json?: string }) {
  const bars = useMemo(() => {
    let doc: ScriptDocument | undefined
    try { doc = json ? documentFromTemplate(json) : TEMPLATES.find(t => t.id === id)?.create() } catch { /* a damaged template still gets its blank page */ }
    if (!doc) return []
    const w = doc.page.width - 2.2
    // Short templates are filled out with typical lines so the page shape can be recognized.
    const typical = ([['scene', 26], ['action', 58], ['action', 41], ['character', 8], ['dialogue', 33], ['dialogue', 24], ['action', 60], ['character', 7], ['dialogue', 30], ['action', 47], ['action', 22]] as const).map(([type, len]) => el(type, 'x'.repeat(len)))
    const { styles } = doc, own = doc.elements.filter(e => e.runs.length)
    return [...own, ...(own.length < 4 ? typical : [])].slice(0, 12).map((e, i) => {
      const s = styles[e.type], n = Math.max(4, e.runs.reduce((a, r) => a + r.text.length, 0))
      const room = (s.right - s.left) / w, len = Math.min(room, n / 10 / w), align = e.align ?? s.align
      const left = Math.max(0, (s.left - 1.2) / w) + (align === 'center' ? (room - len) / 2 : align === 'right' ? room - len : 0)
      return { left: Math.min(0.9, left), len: Math.max(0.08, Math.min(len, 1 - Math.min(0.9, left))), dark: e.type === 'scene' || e.type === 'act', gap: s.spaceBefore > 0 && i > 0 }
    })
  }, [id, json])
  return <span className="g-sheet" aria-hidden="true">{bars.map((b, i) => <i key={i} style={{ marginLeft: `${b.left * 100}%`, width: `${b.len * 100}%`, marginTop: b.gap ? '9%' : 0, background: b.dark ? '#6d6350' : undefined }} />)}</span>
}
export const ago = (iso: string) => {
  const t = new Date(iso), m = (Date.now() - t.getTime()) / 60_000
  if (!Number.isFinite(m)) return ''
  if (m < 1) return 'Just now'
  if (m < 60) return `${plural(Math.floor(m), 'minute')} ago`
  if (dayKey(t) === dayKey(new Date())) return `Today, ${t.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
  if (dayKey(t) === dayKey(daysBefore(new Date(), 1))) return 'Yesterday'
  return t.toLocaleDateString([], { month: 'short', day: 'numeric', ...(t.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) })
}

export function Home() {
  const [recents, setRecents] = useState<RecentFile[] | null>(null)
  const [recovery, setRecovery] = useState<RecoveryItem[]>([])
  const [mine, setMine] = useState<TemplateItem[]>([])
  const activity = useApp(s => s.prefs.activity)
  const toast = useApp(s => s.toast)
  const dialog = useApp(s => s.dialog), preferred = useApp(s => s.prefs.defaultTemplate)
  // Templates can change while their dialog is up.
  useEffect(() => { if (!dialog) window.goldenrod.templates().then(setMine, () => setMine([])) }, [dialog])
  const refresh = () => {
    window.goldenrod.recents().then(setRecents, () => setRecents([]))
    window.goldenrod.recoveryList().then(l => setRecovery([...l].sort((a, b) => b.at.localeCompare(a.at))), () => setRecovery([]))
  }
  useEffect(() => {
    refresh(); addEventListener('focus', refresh)
    const off = window.goldenrod.onShared(c => { if (c.recents || c.recovery) refresh() })
    return () => { removeEventListener('focus', refresh); off() }
  }, [])
  const missing = (r: RecentFile) => toast(`“${r.name}” is no longer at ${r.path}. It may have been moved, renamed or deleted.`, 'error', { label: 'Find it…', run: () => runCommand('file.open') })
  const open = (r: RecentFile, alone = false) => r.exists ? void openPath(r.path, alone) : missing(r)
  const history = useMemo(() => sessionHistory({ sessions: activity ?? [], goals: { dailyMinutes: 0, dailyPages: 0, dailyWords: 0, targetPages: 0 } }, new Date(), 7), [activity])
  const most = Math.max(1, ...history.days.map(d => d.words))
  const discard = async (r: RecoveryItem) => {
    const n = await window.goldenrod.confirm({ message: `Discard the recovered copy of “${r.title}”?`, detail: 'This cannot be undone.', buttons: ['Discard', 'Keep'], cancelId: 1 })
    if (n === 0) { await window.goldenrod.recoveryClear(r.id); refresh() }
  }
  return <main className="g-home"><div className="g-home-in">
    <div className="g-home-top">
      <img src="/logo-mark.svg" width={76} height={76} alt="" draggable={false} />
      <div className="g-grow"><h1>Goldenrod</h1><p>The screenwriting studio for filmmakers.</p></div>
      <div className="g-home-acts">
        <Button v="primary" icon="plus" onClick={() => runCommand('file.new')}>New script</Button>
        <Button icon="folder" onClick={() => runCommand('file.open')}>Open…</Button>
      </div>
    </div>

    {recovery.length > 0 && <section aria-labelledby="h-rec"><div className="g-home-h"><h2 id="h-rec">Recovered work</h2>{recovery.length > 1 && <Button s="sm" v="primary" style={{ marginRight: 0 }} data-tip="Each script opens in its own window" onClick={() => void recover(...recovery)}>Recover all {recovery.length}</Button>}</div>
      <ul className="g-list" style={{ background: 'var(--panel)' }}>{recovery.map(r => <li key={r.id}><Icon name="history" style={{ color: 'var(--accent-text)', flex: 'none' }} />
        <div className="g-grow"><strong>{r.title}</strong><div className="g-hint g-ellipsis">Unsaved changes from {ago(r.at).replace(/^(Today|Yesterday|Just)/, m => m.toLowerCase())}{r.path && ` in ${r.path.split(/[\\/]/).pop()}`}</div></div>
        <Button s="sm" v="quiet" onClick={() => void discard(r)}>Discard</Button><Button s="sm" v={recovery.length > 1 ? undefined : 'primary'} aria-label={recovery.length > 1 ? `Recover ${r.title}` : undefined} onClick={() => void recover(r)}>Recover</Button></li>)}</ul>
    </section>}

    {mine.length > 0 && <section aria-labelledby="h-mine"><div className="g-home-h"><h2 id="h-mine">My templates</h2><Button s="sm" v="quiet" onClick={() => runCommand('file.newTemplate')}>{mine.length > 6 ? `All ${mine.length}` : 'Manage'}<Icon name="chevronRight" size={13} /></Button></div>
      <div className="g-tpls">{mine.slice(0, 6).map(t => <button key={t.id} type="button" className="g-tpl" onClick={() => void start(() => fromSaved(t))}><Sheet json={t.json} /><b className="g-ellipsis">{t.name}</b>{t.id === preferred && <small className="g-hint">Used for new scripts</small>}</button>)}</div>
    </section>}

    <section aria-labelledby="h-tpl"><div className="g-home-h"><h2 id="h-tpl">Start from a template</h2><Button s="sm" v="quiet" onClick={() => runCommand('file.newTemplate')}>All {TEMPLATES.length} templates<Icon name="chevronRight" size={13} /></Button></div>
      <div className="g-tpls">{FEATURED.map(id => { const t = TEMPLATES.find(t => t.id === id); return t && <button key={id} type="button" className="g-tpl" data-tip={t.blurb} onClick={() => void start(() => fromTemplate(id))}><Sheet id={id} /><b>{t.name}</b></button> })}</div>
    </section>

    <div className="g-home-cols">
      <section aria-labelledby="h-recents"><div className="g-home-h"><h2 id="h-recents">Recent scripts</h2>{!!recents?.length && <Button s="sm" v="quiet" onClick={() => void window.goldenrod.clearRecents().then(refresh)}>Clear</Button>}</div>
        {recents && !recents.length && <Empty icon="file" title="Nothing here yet" action={<Button s="sm" onClick={() => runCommand('help.sample')}>Open the sample script</Button>}>Scripts you save or open are listed here.</Empty>}
        {recents?.map(r => <div key={r.path} className="g-recent-row"><button type="button" className="g-recent" aria-disabled={!r.exists || undefined} style={r.exists ? undefined : { opacity: 0.6 }}
          onClick={e => open(r, e.metaKey || e.ctrlKey)}
          onContextMenu={e => { e.preventDefault(); openMenu(e.clientX || e.clientY ? e : e.currentTarget, [{ label: 'Open', run: () => open(r) }, { label: 'Open in New Window', run: () => open(r, true) }]) }}>
          <Icon name={r.exists ? 'file' : 'warning'} style={{ gridArea: '1 / 1 / 3 / 2' }} /><span className="g-ellipsis" style={{ fontWeight: 500 }}>{r.name.replace(/\.goldenrod$/i, '')}</span><small style={{ gridArea: '1 / 3 / 3 / 4' }}>{r.exists ? ago(r.at) : 'Missing'}</small>
          <small className="g-ellipsis" style={{ gridArea: '2 / 2' }}>{r.path.replace(/[\\/][^\\/]*$/, '')}</small></button>
          {r.exists && <IconButton s="sm" icon="window" label={`Open ${r.name} in a new window`} onClick={() => open(r, true)} />}</div>)}
      </section>
      <aside className="g-stack" style={{ gap: 28 }}>
        <section aria-labelledby="h-streak"><div className="g-home-h"><h2 id="h-streak">{history.streak ? `${plural(history.streak, 'day')} in a row` : 'This week'}</h2></div>
          <div className="g-week">{history.days.slice(-7).map(d => <div key={d.date} data-tip={`${plural(d.words, 'word')}, ${plural(d.minutes, 'minute')}`}><i data-on={d.words > 0 || d.minutes > 0 || undefined} style={{ height: `${d.words ? Math.max(8, d.words / most * 100) : d.minutes ? 8 : 0}%` }} />{new Date(d.date + 'T12:00').toLocaleDateString([], { weekday: 'narrow' })}</div>)}</div>
          <p className="g-hint" style={{ marginTop: 10 }}>{history.totalWords ? `${plural(history.days.slice(-7).reduce((n, d) => n + d.words, 0), 'word')} this week` : 'Write a little today and your streak starts here.'}</p>
        </section>
        <section>{!!recents?.length && <><Button v="quiet" style={{ marginLeft: -12 }} icon="page" onClick={() => runCommand('help.sample')}>Open the sample script</Button><br /></>}
          <Button v="quiet" style={{ marginLeft: -12 }} icon="import" onClick={() => runCommand('file.import')}>Import a script</Button><br />
          <Button v="quiet" style={{ marginLeft: -12 }} icon="gear" onClick={() => runCommand('app.settings')}>Settings</Button></section>
      </aside>
    </div>
  </div></main>
}
