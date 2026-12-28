import { useState } from 'react'
import { dayKey, sessionHistory } from '@core/insights'
import type { Goals } from '@core/model'
import { useApp } from '../state/store'
import { useDerived } from '../state/derived'
import { todayOf } from '../state/session'
import { clock, goalProgress, Ring, startSprint, useNow } from '../ui/StatusBar'
import { Button, Field, Input, NumberInput, plural, Segmented } from '../ui/common'
import { closeDialog, Dialog } from './Dialog'

export function GoalsDialog() {
  const doc = useApp(s => s.doc!)
  const layout = useDerived(s => s.layout), words = useDerived(s => s.words)
  const sprint = useApp(s => s.sprint)
  const now = useNow(!!sprint)
  const [minutes, setMinutes] = useState('25')
  const g = doc.goals, put = (p: Partial<Goals>) => useApp.getState().update(d => ({ ...d, goals: { ...d.goals, ...p } }), { key: 'goals', undo: false })
  const today = todayOf(doc), progress = goalProgress(doc), h = sessionHistory(doc)
  const pages = (layout?.eighths ?? 0) / 8, left = Math.max(0, g.targetPages - pages)
  const days = g.deadline ? Math.round((new Date(g.deadline + 'T12:00').getTime() - new Date(dayKey(new Date()) + 'T12:00').getTime()) / 864e5) + 1 : 0
  const pace = !g.targetPages ? '' : left < 0.125 ? 'You have reached the target length.' : !g.deadline ? `${plural(Math.ceil(left), 'page')} to go.` : days <= 0 ? `The deadline has passed with ${plural(Math.ceil(left), 'page')} to go.`
    : `${plural(Math.ceil(left), 'page')} to go in ${plural(days, 'day')}${left / days >= 1 ? `, about ${plural(Math.ceil(left / days * 10) / 10, 'page')} a day` : Math.floor(days / left) > 1 ? `, about a page every ${Math.floor(days / left)} days` : ', about a page a day'}.`
  const most = Math.max(1, ...h.days.map(d => d.words))
  return <Dialog title="Writing goals" width={640} footer={<><span className="g-grow" /><Button v="primary" onClick={closeDialog}>Done</Button></>}>
    <section className="g-sect"><div className="g-row" style={{ gap: 18 }}><Ring ratio={progress?.ratio ?? 0} size={64} width={7} /><div className="g-grow"><div style={{ font: '600 18px var(--font-display)' }}>{progress ? (progress.ratio >= 1 ? 'Goal met today' : progress.text) : 'No daily goal'}</div>
      <p className="g-muted">Today: {plural(today.words, 'word')}, {plural(Math.round(today.pages * 10) / 10, 'page')}, {plural(today.minutes, 'minute')}{h.streak > 1 && `. ${h.streak} days in a row`}</p></div></div></section>
    <section className="g-sect"><h3>Each day</h3><div className="g-grid3"><Field label="Pages"><NumberInput value={g.dailyPages} max={200} step={0.5} onChange={dailyPages => put({ dailyPages })} /></Field><Field label="Words"><NumberInput value={g.dailyWords} max={100000} step={50} onChange={dailyWords => put({ dailyWords })} /></Field><Field label="Minutes"><NumberInput value={g.dailyMinutes} max={1440} step={5} onChange={dailyMinutes => put({ dailyMinutes })} /></Field></div><p className="g-hint" style={{ marginTop: 6 }}>Leave a goal at 0 to ignore it.</p></section>
    <section className="g-sect"><h3>The whole script</h3><div className="g-grid2"><Field label="Target length, pages"><NumberInput value={g.targetPages} max={2000} onChange={n => put({ targetPages: Math.round(n) })} /></Field><Field label="Deadline"><Input type="date" value={g.deadline ?? ''} onChange={e => put({ deadline: e.target.value || undefined })} /></Field></div>
      {!!g.targetPages && <div style={{ height: 6, borderRadius: 3, background: 'var(--field)', margin: '14px 0 8px', overflow: 'hidden' }}><i style={{ display: 'block', height: '100%', borderRadius: 3, background: 'var(--accent)', width: `${Math.min(100, pages / g.targetPages * 100)}%` }} /></div>}<p>{pace}</p></section>
    <section className="g-sect"><h3>Sprint</h3>{sprint ? <div className="g-row"><span style={{ font: '600 28px var(--font-display)', fontVariantNumeric: 'tabular-nums' }}>{clock(sprint.endsAt - now)}</span><span className="g-grow g-muted">{plural(Math.max(0, words - sprint.startedWords), 'word')} so far</span><Button onClick={() => useApp.getState().set({ sprint: null })}>End sprint</Button></div>
      : <div className="g-row"><Segmented label="Sprint length" value={minutes} onChange={setMinutes} options={[['10', '10 min'], ['15', '15 min'], ['25', '25 min'], ['45', '45 min']]} /><span className="g-grow" /><Button onClick={() => { startSprint(+minutes); closeDialog() }}>Start sprint</Button></div>}</section>
    <section className="g-sect"><h3>Last 30 days</h3>{h.activeDays ? <><div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 64 }} role="img" aria-label={`${plural(h.totalWords, 'word')} on ${plural(h.activeDays, 'day')}`}>{h.days.map(d => <i key={d.date} data-tip={`${new Date(d.date + 'T12:00').toLocaleDateString([], { month: 'short', day: 'numeric' })}: ${plural(d.words, 'word')}`} style={{ flex: 1, borderRadius: 2, height: `${Math.max(3, d.words / most * 100)}%`, background: d.goalMet ? 'var(--ok)' : d.words ? 'var(--accent)' : 'var(--hair-strong)' }} />)}</div>
      <p className="g-hint" style={{ marginTop: 8 }}>{plural(h.totalWords, 'word')} on {plural(h.activeDays, 'day')}. Best run: {plural(h.bestStreak, 'day')}.</p></> : <p className="g-muted">Your writing days show up here.</p>}</section>
  </Dialog>
}
