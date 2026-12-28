/** Print or save the beat board or the outline, on one page or across several. */
import { useMemo } from 'react'
import type { PlanFit, PlanSheets } from '@core/printPlan'
import { writeExport } from '../files'
import { useApp } from '../state/store'
import { Icon, MenuItem, Popover } from './shared'

export function PrintPlan({ name, title, disabled, align = 'end', make }: { name: string; title: string; disabled?: boolean; align?: 'start' | 'end'; make: (fit: PlanFit) => PlanSheets }) {
  const sheet = (p: PlanSheets) => ({ width: p.width, height: p.height, outline: false })
  const print = async (fit: PlanFit) => {
    const p = make(fit)
    try { await window.goldenrod.print(p.html, sheet(p)) } catch (e) { useApp.getState().toast(`The ${name} could not be printed. ${e instanceof Error ? e.message : ''}`.trim(), 'error') }
  }
  const save = (fit: PlanFit) => { const p = make(fit); void writeExport(`${title} - ${name}`, 'pdf', () => window.goldenrod.toPdf(p.html, sheet(p))) }
  return <Popover label={`Print ${name}`} align={align} disabled={disabled} button={<Icon name="printer" />}>{close => <Choices make={make} onPrint={f => { close(); void print(f) }} onSave={f => { close(); save(f) }} name={name} />}</Popover>
}
function Choices({ name, make, onPrint, onSave }: { name: string; make: (fit: PlanFit) => PlanSheets; onPrint: (f: PlanFit) => void; onSave: (f: PlanFit) => void }) {
  const [one, tiled] = useMemo(() => [make('one'), make('tiled')], [])
  const picks: [PlanFit, string][] = tiled.sheets > 1 ? [['one', 'Fit on one page'], ['tiled', `Tile across ${tiled.sheets} pages`]] : [['one', 'Fit on one page']]
  return <>
    <h3>Print the {name}</h3>
    {picks.map(([f, label]) => <MenuItem key={f} icon="printer" onPick={() => onPrint(f)}>{label}</MenuItem>)}
    <h3>Save as PDF</h3>
    {picks.map(([f, label]) => <MenuItem key={f} icon="export" onPick={() => onSave(f)}>{label}</MenuItem>)}
    {one.listed > 0 && <p className="pl-note">Where words do not fit, a number stands in and the full text follows on its own page.</p>}
  </>
}
