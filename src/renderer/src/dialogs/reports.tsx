import { useMemo, useState } from 'react'
import { castReport, characterReport, dialogueReport, locationReport, notesReport, reportToCsv, sceneReport, scriptReport, statistics, tagsReport, type Report } from '@core/reports'
import { renderTableHtml } from '@core/print'
import type { ScriptDocument } from '@core/model'
import type { Layout } from '@core/layout'
import { useApp } from '../state/store'
import { freshLayout, useDerived } from '../state/derived'
import { jumpTo } from '../state/actions'
import { writeExport } from '../files'
import { Button, Check, DataTable, Empty, Select } from '../ui/common'
import { closeDialog, Dialog } from './Dialog'

type Opts = { character: string; cards: boolean; context: boolean; byScene: boolean }
const REPORTS: [string, string, (d: ScriptDocument, l: Layout, o: Opts) => Report][] = [
  ['statistics', 'Statistics', statistics], ['scenes', 'Scenes', (d, l, o) => sceneReport(d, l, { cards: o.cards })], ['locations', 'Locations', locationReport], ['characters', 'Characters', characterReport],
  ['cast', 'Cast by scene', castReport], ['dialogue', 'Dialogue sides', (d, l, o) => dialogueReport(d, o.character, l, { context: o.context })], ['tags', 'Tag breakdown', (d, l, o) => tagsReport(d, l, { by: o.byScene ? 'scene' : 'category' })], ['notes', 'Notes', notesReport], ['script', 'Full breakdown', scriptReport],
]
export function ReportsDialog({ arg }: { arg?: { report?: string; character?: string } }) {
  const doc = useApp(s => s.doc!)
  const people = useDerived(s => s.characters)
  const [id, setId] = useState(arg?.report ?? 'statistics')
  const [o, setO] = useState<Opts>({ character: arg?.character ?? people[0]?.name ?? '', cards: false, context: true, byScene: false })
  const put = (p: Partial<Opts>) => setO(s => ({ ...s, ...p }))
  const report = useMemo(() => { const layout = freshLayout(doc); return layout && REPORTS.find(r => r[0] === id)![2](doc, layout, o) }, [doc, id, o])
  const rows = useMemo(() => report?.rows.map(r => report.columns.map(c => r[c.key] ?? '')) ?? [], [report])
  const file = `${doc.title} - ${report?.title ?? ''}`
  const copy = async () => {
    const tsv = [report!.columns.map(c => c.label), ...rows].map(r => r.map(v => String(v).replace(/[\t\n]+/g, ' ')).join('\t')).join('\n')
    try { await navigator.clipboard.writeText(tsv); useApp.getState().toast('Copied. Paste it into any spreadsheet.', 'success') } catch { useApp.getState().toast('The report could not be copied.', 'error') }
  }
  const pdf = () => writeExport(file, 'pdf', () => {
    const { width, height } = doc.page, landscape = report!.columns.length > 6
    return window.goldenrod.toPdf(renderTableHtml(report!.title, [report!.subtitle, report!.summary.map(s => `${s.label}: ${s.value}`).join('  \u00b7  ')].filter(Boolean).join('\n'), report!.columns.map(c => c.label), rows, { width, height, landscape }), { width: landscape ? height : width, height: landscape ? width : height, outline: false })
  })
  return <Dialog title="Reports" width={1040} height={700} flush footer={<><span className="g-grow">{rows.length ? 'Click a column to sort. Double-click a row to go there.' : ''}</span><Button icon="copy" disabled={!rows.length} onClick={() => void copy()}>Copy</Button><Button disabled={!rows.length} onClick={() => void writeExport(file, 'csv', () => '\uFEFF' + reportToCsv(report!))}>Export CSV…</Button><Button v="primary" disabled={!rows.length} onClick={() => void pdf()}>Export PDF…</Button></>}>
    <div className="g-side" style={{ gridTemplateColumns: '180px minmax(0,1fr)' }}><nav aria-label="Reports">{REPORTS.map(([k, n]) => <button key={k} type="button" className="g-item" aria-current={k === id} onClick={() => setId(k)}>{n}</button>)}</nav>
      <div style={{ padding: '0 0 16px' }}>
        <div className="g-row g-wrap" style={{ padding: '14px 20px 12px', gap: '10px 28px' }}>
          {report?.summary.map(s => <div key={s.label}><div className="g-hint">{s.label}</div><div style={{ font: '600 17px var(--font-display)' }}>{s.value}</div></div>)}<span className="g-grow" />
          {id === 'dialogue' && people.length > 0 && <><div style={{ width: 190 }}><Select aria-label="Character" value={o.character} options={people.map(p => [p.name, p.name] as const)} onChange={character => put({ character })} /></div><Check label="Show the line before" checked={o.context} onChange={context => put({ context })} /></>}
          {id === 'scenes' && <Check label="Card details" checked={o.cards} onChange={cards => put({ cards })} />}{id === 'tags' && <Check label="Group by scene" checked={o.byScene} onChange={byScene => put({ byScene })} />}
        </div>
        {report && rows.length ? <DataTable key={id + o.character + o.cards + o.byScene} columns={report.columns.map(c => c.label)} rows={rows} onRow={i => { const e = report.rows[i].elementId; if (typeof e === 'string' && e) { closeDialog(); setTimeout(() => jumpTo(e)) } }} /> : <Empty icon="table" title="Nothing to report yet">{id === 'tags' ? 'Tag props, vehicles and people in the script first.' : id === 'notes' ? 'Notes you add to the script are listed here.' : 'Write a scene and this fills in.'}</Empty>}
      </div></div>
  </Dialog>
}
