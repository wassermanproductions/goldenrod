import { useEffect, useRef } from 'react'
import { useApp } from '../state/store'
import { controllerFor } from './controller'
import { ScriptView } from './view'
import './editor.css'

/**
 * The script. React only mounts it; typing never re-renders this component.
 * A second instance (`secondary`) shows the same text and history in a split pane.
 */
export function ScriptEditor({ secondary = false }: { secondary?: boolean }) {
  const host = useRef<HTMLDivElement>(null)
  const docId = useApp(s => s.doc?.id)
  const hideNotes = useApp(s => s.prefs.hideNotes)
  useEffect(() => {
    if (!docId || !host.current) return
    const ctl = controllerFor(docId)
    const view = new ScriptView(host.current, ctl, secondary)
    ctl.attach(view)
    if (import.meta.env.DEV) (window as any).__editor = { ctl, view }
    return () => { ctl.detach(view); view.destroy() }
  }, [docId, secondary])
  return docId ? <div className="gr-root" ref={host} data-secondary={secondary || undefined} data-hidenotes={hideNotes || undefined} /> : null
}
export default ScriptEditor
