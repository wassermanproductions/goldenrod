import { useEffect, useState, type ComponentType } from 'react'
import ScriptEditor from './editor/ScriptEditor'
import BeatBoard from './board/BeatBoard'
import OutlineTimeline from './board/OutlineTimeline'
import IndexCards from './board/IndexCards'
import InsightsView from './board/InsightsView'
import { useApp, type View } from './state/store'
import { applyTheme } from './state/theme'
import { startDerived } from './state/derived'
import { startSessions } from './state/session'
import { checkUpdates, runCommand, startCommands } from './commands'
import { startFiles } from './files'
import { isMac } from './keys'
import { Titlebar, VIEWS } from './ui/Titlebar'
import { Toolbar } from './ui/Toolbar'
import { FindBar } from './ui/FindBar'
import { ReviewBar } from './ui/ReviewBar'
import { Navigator } from './ui/Navigator'
import { Inspector } from './ui/Inspector'
import { ToolPanel } from './ui/ToolPanel'
import { startWords } from './state/words'
import { StatusBar } from './ui/StatusBar'
import { Home } from './ui/Home'
// Not lazy: while a dialog loads, typing would go through to the script behind it.
import Dialogs from './dialogs'
import { Toasts } from './ui/Toasts'
import { ErrorBoundary } from './ui/ErrorBoundary'
import { AppMenuButton } from './ui/AppMenu'
import { MenuHost } from './ui/menu'
import { IconButton, Resizer, TooltipHost } from './ui/common'

const PANES: Record<View, ComponentType<{ secondary?: boolean }>> = { script: ScriptEditor, cards: IndexCards, board: BeatBoard, outline: OutlineTimeline, stats: InsightsView }

function Center() {
  const view = useApp(s => s.view)
  const split = useApp(s => s.split)
  const ratio = useApp(s => s.prefs.splitRatio)
  const session = useApp(s => s.session)
  const [box, setBox] = useState<HTMLElement | null>(null)
  const width = box?.clientWidth ?? 1000
  const set = (splitRatio: number, done: boolean) => done ? useApp.getState().setPrefs({ splitRatio }) : useApp.setState(s => ({ prefs: { ...s.prefs, splitRatio } }))
  const name = (v: View) => VIEWS.find(x => x[0] === v)![1].toLowerCase()
  const First = PANES[view], Second = split ? PANES[split] : null
  return <main className="g-center" ref={setBox}>
    <section className="g-pane" data-pane="1" aria-label={name(view)} style={{ flex: Second ? `${ratio} 1 0` : '1 1 0' }}>
      <ErrorBoundary name={`${name(view)} view`} resetKey={session + view}><First key={session + view} /></ErrorBoundary>
    </section>
    {Second && <>
      <div className="g-split-bar"><Resizer label="Split position" value={ratio * width} min={Math.min(320, width * 0.4)} max={Math.max(width - 320, width * 0.6)} side={1} reset={width * 0.55} onChange={(px, done) => set(px / width, done)} /></div>
      <section className="g-pane" data-pane="2" aria-label={name(split!)} style={{ flex: `${1 - ratio} 1 0` }}>
        <ErrorBoundary name={`${name(split!)} view`} resetKey={`${session}${split}`}><Second key={`${session}${split}`} secondary /></ErrorBoundary>
      </section>
    </>}
  </main>
}

function Workspace() {
  const focus = useApp(s => s.focus)
  const nav = useApp(s => s.prefs.navigator), insp = useApp(s => s.prefs.inspector)
  const script = useApp(s => s.view === 'script' || s.split === 'script')
  const review = useApp(s => s.review)
  const find = useApp(s => s.findOpen), tool = useApp(s => !!s.tool)
  // The tools work on words in the script, so they leave with it.
  useEffect(() => { if (tool && !script) useApp.getState().set({ tool: null }) }, [tool, script])
  const [near, setNear] = useState(false)
  return <>
    {focus ? <><div className="g-focus-drag" onPointerEnter={() => setNear(true)} />
      <div className="g-focus-exit" data-show={near || undefined}><IconButton icon="focus" label="Leave focus mode" command="view.focus" onClick={() => runCommand('view.focus')} style={{ background: 'var(--raised)' }} /></div></>
      : <Titlebar />}
    {!focus && script && <Toolbar />}
    {find && script && <FindBar />}
    {review && script && <ReviewBar key={review} kind={review} />}
    <div className="g-main">
      {!focus && nav && <Navigator />}
      <Center />
      {tool && script ? <ToolPanel /> : !focus && insp && <Inspector />}
    </div>
    {!focus && <StatusBar />}
  </>
}

export function App({ browser }: { browser: boolean }) {
  const open = useApp(s => !!s.doc)
  const dialog = useApp(s => s.dialog)
  const theme = useApp(s => s.prefs.theme), accent = useApp(s => s.prefs.accent)
  const focus = useApp(s => s.focus)
  useEffect(() => { applyTheme({ theme, accent }) }, [theme, accent])
  useEffect(() => {
    document.documentElement.dataset.platform = window.goldenrod.platform
    const offs = [startSessions(), startDerived(), startFiles(), startCommands(browser), startWords()]
    window.goldenrod.ready()
    const t = useApp.getState().prefs.checkUpdates ? setTimeout(() => void checkUpdates(false), 4000) : undefined
    return () => { clearTimeout(t); offs.forEach(f => f()) }
  }, [browser])
  // Ctrl+Y is the other redo on Windows and Linux. The script and text boxes answer it themselves.
  useEffect(() => {
    if (isMac) return
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'KeyY' || !e.ctrlKey || e.altKey || e.shiftKey || e.metaKey || e.defaultPrevented || (e.target as HTMLElement).closest?.('input, textarea, [contenteditable=true]')) return
      e.preventDefault(); runCommand('edit.redo')
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [])
  // Tab belongs to the script on the page, so F6 is the way between the parts of the window.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'F6' || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('[role=dialog], [role=alertdialog], [role=menu]')) return
      const areas = [...document.querySelectorAll<HTMLElement>('.g-titlebar, .g-toolbar, .g-find, .g-review, .g-main > *, .g-status')]
      const at = areas.findIndex(a => a.contains(document.activeElement)), step = e.shiftKey ? -1 : 1
      e.preventDefault()
      for (let i = 1; i <= areas.length; i++) {
        const area = areas[((at < 0 && step < 0 ? 0 : at) + step * i + areas.length * 2) % areas.length]
        const stops = [...area.querySelectorAll<HTMLElement>('.ProseMirror, button, input, select, textarea, [tabindex]')].filter(x => (x.isContentEditable || x.tabIndex >= 0) && !x.matches(':disabled, [role=separator]') && x.getClientRects().length)
        const to = stops.find(x => x.matches('.ProseMirror')) ?? stops[0]
        if (to) { to.focus(); return }
      }
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [])
  useEffect(() => {
    if (!focus) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !useApp.getState().dialog) useApp.getState().set({ focus: false }) }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [focus])
  return <div className="g-app">
    <ErrorBoundary name="window" resetKey={open}>
      {open ? <Workspace /> : <><div className="g-focus-drag g-home-bar"><AppMenuButton /></div><Home /></>}
    </ErrorBoundary>
    {dialog && <ErrorBoundary name="dialog" resetKey={dialog} onReset={() => useApp.getState().set({ dialog: null })}><Dialogs /></ErrorBoundary>}
    <Dropzone /><MenuHost /><Toasts /><TooltipHost />
  </div>
}
function Dropzone() {
  const [on, setOn] = useState(false)
  useEffect(() => { const o = new MutationObserver(() => setOn(document.documentElement.hasAttribute('data-dropping'))); o.observe(document.documentElement, { attributes: true, attributeFilter: ['data-dropping'] }); return () => o.disconnect() }, [])
  return on ? <div className="g-dropzone">Drop to open</div> : null
}
