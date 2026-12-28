import { useEffect, useState } from 'react'
import { useApp, type View } from '../state/store'
import { runCommand } from '../commands'
import { save } from '../files'
import { AppMenuButton } from './AppMenu'
import { Button, CommitInput, IconButton, rove, tip } from './common'

export const VIEWS: readonly (readonly [View, string])[] = [['script', 'Script'], ['cards', 'Cards'], ['board', 'Board'], ['outline', 'Outline'], ['stats', 'Insights']]

function SaveState() {
  const path = useApp(s => s.path), dirty = useApp(s => s.dirty), saving = useApp(s => s.saving)
  const saveError = useApp(s => s.saveError), importedFrom = useApp(s => s.importedFrom)
  const [slow, setSlow] = useState(false)
  useEffect(() => { if (!saving) return setSlow(false); const t = setTimeout(() => setSlow(true), 400); return () => clearTimeout(t) }, [saving])
  if (saveError) return <button type="button" className="g-doc-state g-ellipsis" data-error data-tip={saveError} onClick={() => void save()}>Not saved. Try again</button>
  const text = slow ? 'Saving' : !path ? (importedFrom ? `Imported from ${importedFrom}` : 'Not saved yet') : dirty ? 'Edited' : 'Saved'
  return <span className="g-doc-state g-ellipsis" role="status" data-tip={path ?? undefined}>{text}</span>
}

export function Titlebar() {
  const title = useApp(s => s.doc!.title)
  const view = useApp(s => s.view)
  const split = useApp(s => s.split)
  const findOpen = useApp(s => s.findOpen)
  const nav = useApp(s => s.prefs.navigator)
  const insp = useApp(s => s.prefs.inspector)
  const [naming, setNaming] = useState(false)
  return <header className="g-titlebar">
    <div className="g-doc">
      <AppMenuButton />
      <IconButton icon="panelLeft" label="Navigator" command="view.navigator" aria-pressed={nav} onClick={() => runCommand('view.navigator')} />
      {naming
        ? <CommitInput autoFocus aria-label="Script name" value={title} style={{ maxWidth: 260 }} onFocus={e => e.target.select()} onBlurCapture={() => setTimeout(() => setNaming(false))}
          onCommit={v => { if (v.trim()) useApp.getState().update(d => ({ ...d, title: v.trim() })) }} />
        : <button type="button" className="g-doc-name g-ellipsis" style={{ marginLeft: 0 }} {...tip('Rename script')} aria-label={`Rename script, ${title}`} onClick={() => setNaming(true)}>{title}</button>}
      <SaveState />
    </div>
    <div className="g-views" role="tablist" aria-label="View" onKeyDown={rove}>
      {VIEWS.map(([v, l]) => <button key={v} type="button" role="tab" aria-selected={view === v} tabIndex={view === v ? 0 : -1} data-tip={l} data-keys={tip('', `view.${v}`)['data-keys']} onClick={() => runCommand(`view.${v}`)}>{l}</button>)}
    </div>
    <div className="g-tb-right">
      <IconButton icon="search" label="Find and replace" command="edit.find" aria-pressed={findOpen} onClick={() => findOpen ? useApp.getState().set({ findOpen: false }) : runCommand('edit.find')} />
      <IconButton icon="split" label="Split view" command="view.split" aria-pressed={!!split} onClick={() => runCommand('view.split')} />
      <IconButton icon="focus" label="Focus mode" command="view.focus" onClick={() => runCommand('view.focus')} />
      <IconButton icon="panelRight" label="Inspector" command="view.inspector" aria-pressed={insp} onClick={() => runCommand('view.inspector')} />
      <Button s="sm" {...tip('Export', 'file.export')} aria-label={undefined} onClick={() => runCommand('file.export')}>Export</Button>
    </div>
  </header>
}
