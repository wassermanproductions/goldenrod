import { createRoot } from 'react-dom/client'
import type { Prefs } from './state/store'
import './theme.css'

async function boot() {
  const browser = !window.goldenrod
  if (browser) (await import('./state/mockBridge')).installMockBridge()
  const [{ App }, { DEFAULT_PREFS, useApp }, { applyTheme }] = await Promise.all([import('./App'), import('./state/store'), import('./state/theme')])
  const saved = await window.goldenrod.getPrefs<Prefs>().catch(() => ({}))
  const prefs = { ...DEFAULT_PREFS, ...saved }
  useApp.setState({ prefs })
  applyTheme(prefs)
  await (await import('./files')).openFirst()
  if (browser || import.meta.env.DEV || new URLSearchParams(location.search).has('test')) (window as unknown as { __app: unknown }).__app = useApp
  createRoot(document.getElementById('root')!).render(<App browser={browser} />)
}
boot().catch(e => {
  console.error(e)
  document.getElementById('root')!.textContent = 'Goldenrod could not start. Please restart the app.'
})
