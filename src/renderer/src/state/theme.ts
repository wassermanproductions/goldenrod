/** Applies theme and accent, keeping accent text readable whatever colour is chosen. */
import type { Prefs } from './store'

const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
const lum = (c: number[]) => { const [r, g, b] = c.map(v => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
export const contrast = (a: string, b: string) => { const x = lum(rgb(a)), y = lum(rgb(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
const mix = (a: string, b: string, t: number) => '#' + rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * t).toString(16).padStart(2, '0')).join('')

const GROUND = { light: '#e4e1da', dark: '#2a261e', midnight: '#161d2c' }
export function readable(hex: string, theme: Prefs['theme'], ratio = 4.6): string {
  const to = theme === 'light' ? '#000000' : '#ffffff'
  for (let t = 0; t <= 1; t += 0.04) { const c = mix(hex, to, t); if (contrast(c, GROUND[theme]) >= ratio) return c }
  return to
}
export function applyTheme(p: Pick<Prefs, 'theme' | 'accent'>) {
  const root = document.documentElement
  const theme = GROUND[p.theme] ? p.theme : 'dark'
  const accent = /^#[0-9a-f]{6}$/i.test(p.accent) ? p.accent : '#e0a526'
  root.dataset.theme = theme
  root.style.setProperty('--accent', accent)
  root.style.setProperty('--accent-text', readable(accent, theme))
  root.style.setProperty('--on-accent', contrast(accent, '#1a1406') >= contrast(accent, '#ffffff') ? '#1a1406' : '#ffffff')
}
