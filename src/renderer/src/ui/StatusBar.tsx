import { useEffect, useState } from 'react'
import { ELEMENT_LABELS } from '@core/model'
import { runtimeLabel } from '@core/reports'
import { useApp } from '../state/store'
import { useDerived, wordsIn } from '../state/derived'
import { todayOf } from '../state/session'
import { runCommand } from '../commands'
import { Icon } from '../icons'
import { plural } from './common'
import { openMenu } from './menu'

export const clock = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
export function useNow(on: boolean) {
  const [now, set] = useState(Date.now())
  useEffect(() => { if (!on) return; set(Date.now()); const t = setInterval(() => set(Date.now()), 500); return () => clearInterval(t) }, [on])
  return now
}
export function startSprint(minutes: number) {
  const { doc, set } = useApp.getState()
  if (doc) set({ sprint: { endsAt: Date.now() + minutes * 60_000, startedWords: wordsIn(doc), minutes } })
}
function Sprint() {
  const sprint = useApp(s => s.sprint)
  const now = useNow(!!sprint)
  useEffect(() => {
    if (!sprint || now < sprint.endsAt) return
    const s = useApp.getState()
    const n = s.doc ? wordsIn(s.doc) - sprint.startedWords : 0
    s.set({ sprint: null })
    s.toast(n > 0 ? `Sprint finished. You wrote ${plural(n, 'word')} in ${sprint.minutes} minutes.` : 'Sprint finished.', 'success', { label: 'Go again', run: () => startSprint(sprint.minutes) })
  }, [now, sprint])
  return <button type="button" data-tip={sprint ? 'Sprint' : 'Start a writing sprint'} aria-label={sprint ? `Sprint, ${clock(sprint.endsAt - now)} left` : 'Start a writing sprint'}
    onClick={e => sprint ? openMenu(e.currentTarget, [{ label: 'Add 5 minutes', icon: 'plus', run: () => useApp.getState().set({ sprint: { ...sprint, endsAt: sprint.endsAt + 300_000, minutes: sprint.minutes + 5 } }) }, { label: 'End sprint', icon: 'stop', run: () => useApp.getState().set({ sprint: null }) }])
      : openMenu(e.currentTarget, [{ head: 'Writing sprint' }, ...[10, 15, 25, 45].map(m => ({ label: `${m} minutes`, run: () => startSprint(m) })), { sep: true }, { label: 'Goals…', run: () => runCommand('tools.goals') }])}>
    <Icon name="timer" size={14} />{sprint && <span style={{ color: 'var(--accent-text)' }}>{clock(sprint.endsAt - now)}</span>}
  </button>
}

/** Share of today's goal, using whichever goals are set. Null when there are none. */
export function goalProgress(doc: NonNullable<ReturnType<typeof useApp.getState>['doc']>): { ratio: number; text: string } | null {
  const t = todayOf(doc), g = doc.goals
  const parts = [g.dailyPages > 0 && [t.pages / g.dailyPages, `${Math.round(t.pages * 10) / 10} of ${plural(g.dailyPages, 'page')}`], g.dailyWords > 0 && [t.words / g.dailyWords, `${t.words} of ${plural(g.dailyWords, 'word')}`],
    g.dailyMinutes > 0 && [t.minutes / g.dailyMinutes, `${t.minutes} of ${plural(g.dailyMinutes, 'minute')}`]].filter(Boolean) as [number, string][]
  return parts.length ? { ratio: Math.min(1, Math.min(...parts.map(p => p[0]))), text: parts.map(p => p[1]).join(', ') } : null
}
export function Ring({ ratio, size = 15, width = 2.5 }: { ratio: number; size?: number; width?: number }) {
  const r = (size - width) / 2, c = 2 * Math.PI * r
  return <svg width={size} height={size} aria-hidden="true" style={{ transform: 'rotate(-90deg)' }}>
    <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--hair-strong)" strokeWidth={width} />
    <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={ratio >= 1 ? 'var(--ok)' : 'var(--accent)'} strokeWidth={width} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - ratio)} opacity={ratio ? 1 : 0} />
  </svg>
}

export function StatusBar() {
  const doc = useApp(s => s.doc!)
  const page = useApp(s => s.selection.page)
  const type = useApp(s => s.selection.type)
  const sceneId = useApp(s => s.selection.sceneId)
  const zoom = useApp(s => s.prefs.zoom)
  const d = useDerived()
  const scene = d.scenes.find(s => s.element.id === sceneId)
  const pages = d.layout?.pages.length ?? 1
  const goal = goalProgress(doc)
  return <footer className="g-status">
    <button type="button" data-tip="Go to scene or page" onClick={() => runCommand('edit.goto')}>Page {page} of {d.layout?.pages[pages - 1]?.label ?? pages}</button>
    <span className="g-status-scene">{scene ? <><span className="g-ellipsis">Scene {scene.number}{scene.heading && `, ${scene.heading}`}</span></> : plural(d.scenes.length, 'scene')}</span>
    <span className="g-grow" />
    {type && <span className="g-hide-sm">{ELEMENT_LABELS[type]}</span>}
    <span>{plural(d.words, 'word')}</span>
    <span className="g-hide-sm" data-tip="Estimated running time, one minute a page">{runtimeLabel((d.layout?.eighths ?? 0) / 8)}</span>
    <Sprint />
    <button type="button" aria-label={goal ? `Today: ${goal.text}` : 'Set a daily goal'} data-tip={goal ? `Today: ${goal.text}` : 'Set a daily goal'} onClick={() => runCommand('tools.goals')}>{goal ? <Ring ratio={goal.ratio} /> : <Icon name="goal" size={14} />}</button>
    <span style={{ padding: '0 0 0 6px' }}>
      <input type="range" aria-label="Zoom" min={50} max={200} step={5} value={Math.round(zoom * 100)} onChange={e => useApp.getState().setPrefs({ zoom: +e.target.value / 100 })} />
    </span>
    <button type="button" style={{ minWidth: 48, justifyContent: 'flex-end' }} data-tip="Actual size" onClick={() => runCommand('view.zoomReset')}>{Math.round(zoom * 100)}%</button>
  </footer>
}
