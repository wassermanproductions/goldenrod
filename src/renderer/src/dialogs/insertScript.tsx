import { useMemo, useState } from 'react'
import { insertScript } from '@core/combine'
import { liveTextOf, printing, type ScriptDocument } from '@core/model'
import { sceneList } from '@core/numbering'
import { useApp } from '../state/store'
import { jumpTo, undoStructural } from '../state/actions'
import { Button, Check, Field, Input, plural, Segmented } from '../ui/common'
import { closeDialog, Dialog } from './Dialog'

const listed = (x: string[]) => x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')}${x.length > 2 ? ',' : ''} and ${x.at(-1)}`

/** `picked` is the chosen script, already read. */
export function InsertScriptDialog({ arg: picked }: { arg?: unknown }) {
  const arg = picked as { doc: ScriptDocument; name: string }
  const doc = useApp(s => s.doc!)
  const [cursor] = useState(() => useApp.getState().selection.elementId)
  const [place, setPlace] = useState<'here' | 'end'>(cursor ? 'here' : 'end'), [pageBreak, setBreak] = useState(true), [heading, setHeading] = useState('')
  const scene = useMemo(() => { const at = doc.elements.findIndex(e => e.id === cursor); return sceneList(doc).findLast(s => s.heading && s.firstElementIndex <= at && s.lastElementIndex >= at)?.heading }, [doc, cursor])
  const opts = { after: place === 'here' ? cursor : null, pageBreak, heading }
  const plan = useMemo(() => insertScript(doc, arg.doc, { after: null, pageBreak: false, heading: '' }), [doc, arg.doc])
  const words = useMemo(() => printing(arg.doc.elements).reduce((n, e) => n + (liveTextOf(e).match(/\S+/g)?.length ?? 0), 0), [arg.doc])
  const save = () => {
    const made = { first: '' }
    useApp.getState().update(d => { const r = insertScript(d, arg.doc, opts); made.first = r.first; return r.doc }, { whole: true })
    closeDialog()
    jumpTo(made.first, { from: 0 })
    useApp.getState().toast(`Inserted “${arg.name}”.${plan.skipped.length ? ` Left behind: ${listed(plan.skipped)}.` : ''}`, 'success', { label: 'Undo', run: undoStructural })
  }
  return <Dialog title="Insert script" about={`“${arg.name}”: ${plural(plan.scenes, 'scene')}, ${plural(words, 'word')}`} footer={<><span className="g-grow" /><Button onClick={closeDialog}>Cancel</Button><Button v="primary" data-autofocus onClick={save}>Insert script</Button></>}>
    <div className="g-stack">
      <div><Segmented label="Where to insert" value={place} onChange={setPlace} options={[['here', 'After this scene'], ['end', 'At the end']]} />
        <p className="g-hint" style={{ marginTop: 6 }}>{place === 'end' ? 'Goes after the last line of your script.' : scene ? `Goes after ${scene}.` : 'Goes before the next scene.'}</p></div>
      <Check label="Start on a new page" checked={pageBreak} onChange={setBreak} />
      <Field label="Heading above it (optional)"><Input value={heading} maxLength={200} placeholder="Episode 2" onChange={e => setHeading(e.target.value)} /></Field>
      <p className="g-hint">Characters, tags, notes, beats and word lists come along and join yours. Anything you already have is not added twice.</p>
      {plan.skipped.length > 0 && <p className="g-hint">Left behind: its {listed(plan.skipped)}. Your own stay as they are.</p>}
    </div>
  </Dialog>
}
