/** Development page for the editor alone. ?big=3000 generates a long script, ?split shows two panes, ?blank starts empty. */
import { createRoot } from 'react-dom/client'
import { el, newDocument, type ScriptElement } from '@core/model'
import { sampleScript } from '@core/sample'
import '../../theme.css'
import { useApp } from '../../state/store'
import { ScriptEditor } from '../ScriptEditor'

const q = new URLSearchParams(location.search)
const WORDS = 'the kettle rattles while rain threads down the glass and somebody upstairs drags a heavy chair across bare boards until morning'.split(' ')
let seed = 7
const rnd = (n: number) => { seed = (seed * 16807) % 2147483647; return seed % n }
const prose = (n: number) => { const s = Array.from({ length: n }, () => WORDS[rnd(WORDS.length)]).join(' '); return s[0].toUpperCase() + s.slice(1) + '.' }
function big(n: number): ScriptElement[] {
  const out: ScriptElement[] = []
  while (out.length < n) {
    out.push(el('scene', `${rnd(2) ? 'INT' : 'EXT'}. ROOM ${rnd(40)} - ${rnd(2) ? 'DAY' : 'NIGHT'}`, { scene: {} }), el('action', prose(8 + rnd(24))))
    for (let i = 0; i < 6; i++) out.push(el('character', ['ODILE', 'BRAM', 'TESS'][rnd(3)]), el('dialogue', prose(4 + rnd(16))))
    out.push(el('action', prose(6 + rnd(20))))
  }
  return out
}
const doc = q.has('big') ? newDocument({ title: 'Long Script', elements: big(+q.get('big')! || 3000) }) : q.has('blank') ? newDocument() : sampleScript()
const app = useApp.getState()
useApp.setState({ prefs: { ...app.prefs, theme: (q.get('theme') as any) ?? 'dark', mode: (q.get('mode') as any) ?? 'pages', zoom: +(q.get('zoom') ?? 1) } })
document.documentElement.dataset.theme = q.get('theme') ?? 'dark'
app.load(doc, null)
Object.assign(window, { app: useApp, core: { el, newDocument } })
createRoot(document.getElementById('root')!).render(
  <div style={{ height: '100%', display: 'flex' }}>
    <div style={{ flex: 1, minWidth: 0 }}><ScriptEditor /></div>
    {q.has('split') && <div style={{ flex: 1, minWidth: 0 }}><ScriptEditor secondary /></div>}
  </div>)
