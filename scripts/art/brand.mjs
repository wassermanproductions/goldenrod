// Compositions built around the icon: banner, social card, document icon and the flat UI mark.
import { readFileSync } from 'node:fs'
import { iconSvg, smallIconSvg } from './art.mjs'

const L = JSON.parse(readFileSync(new URL('./lettering.json', import.meta.url), 'utf8'))
const PUNCT = '#eba328'

/** Lettering scaled so the whole line is `width` wide, baseline at y. */
function text(key, x, y, width, fill, { dots } = {}) {
  const t = L[key], k = width / t.width
  return `<g transform="translate(${x} ${y}) scale(${k.toFixed(5)})" fill="${fill}">${t.glyphs.map((g) => `<path d="${g.d}"${dots && g.c === '.' ? ` fill="${dots}"` : ''}/>`).join('')}</g>`
}

function wordmark(x, y, width) {
  const total = L.golden.width - 2.8 + L.rod.width, k = width / total
  const a = L.golden.width * k, b = (L.golden.width - 2.8) * k
  const both = (fillA, fillB) => text('golden', x, y, a, fillA) + text('rod', x + b, y, L.rod.width * k, fillB)
  return `<g transform="translate(0 ${(k * 4).toFixed(1)})" opacity=".85" filter="url(#wShadow)">${both('#000', '#000')}</g>
    <g transform="translate(0 -${(k * 0.55).toFixed(2)})">${both('#ffeeb0', '#ffffff')}</g>
    <g transform="translate(0 ${(k * 0.7).toFixed(2)})">${both('#7d4a06', '#7b7060')}</g>
    ${both('url(#wGold)', 'url(#wBone)')}`
}

const sceneDefs = (w, h) => `
  <radialGradient id="bg" gradientUnits="userSpaceOnUse" cx="${w * 0.3}" cy="${h * 0.32}" r="${w * 0.78}"><stop offset="0" stop-color="#1e1b18"/><stop offset=".5" stop-color="#131211"/><stop offset="1" stop-color="#0a0a0a"/></radialGradient>
  <radialGradient id="halo"><stop offset="0" stop-color="#f0a020" stop-opacity=".2"/><stop offset=".55" stop-color="#d07c10" stop-opacity=".06"/><stop offset="1" stop-color="#c07010" stop-opacity="0"/></radialGradient>
  <linearGradient id="wGold" gradientUnits="userSpaceOnUse" x1="0" y1="-76" x2="0" y2="22"><stop offset="0" stop-color="#ffd261"/><stop offset=".5" stop-color="#f8b22b"/><stop offset="1" stop-color="#d98712"/></linearGradient>
  <linearGradient id="wBone" gradientUnits="userSpaceOnUse" x1="0" y1="-76" x2="0" y2="4"><stop offset="0" stop-color="#fbf5e8"/><stop offset="1" stop-color="#d3c8b4"/></linearGradient>
  <linearGradient id="ruleL"><stop offset="0" stop-color="#eba328" stop-opacity="0"/><stop offset=".25" stop-color="#eba328" stop-opacity=".9"/><stop offset="1" stop-color="#eba328"/></linearGradient>
  <linearGradient id="ruleR"><stop offset="0" stop-color="#eba328"/><stop offset=".75" stop-color="#eba328" stop-opacity=".9"/><stop offset="1" stop-color="#eba328" stop-opacity="0"/></linearGradient>
  <radialGradient id="dot" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#ffeeb6"/><stop offset=".4" stop-color="#e0a03a"/><stop offset="1" stop-color="#6b400c"/></radialGradient>
  <filter id="wShadow" x="-10%" y="-40%" width="120%" height="200%"><feGaussianBlur stdDeviation="5"/></filter>`

const rule = (x, y, w) => `<rect x="${x}" y="${y - 0.75}" width="${w / 2 - 24}" height="1.5" fill="url(#ruleL)"/><rect x="${x + w / 2 + 24}" y="${y - 0.75}" width="${w / 2 - 24}" height="1.5" fill="url(#ruleR)"/><circle cx="${x + w / 2}" cy="${y}" r="5.5" fill="url(#dot)"/>`

/** The icon cropped to its body, drawn at (x,y) with the given body size. */
function placedIcon(x, y, s) {
  const k = 1024 / 824, full = s * k, m = s * (100 / 824)
  return `<svg x="${x - m}" y="${y - m}" width="${full}" height="${full}" viewBox="0 0 1024 1024">${iconSvg({ texture: false }).replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/<title>.*?<\/title>/, '')}</svg>`
}

export function bannerSvg() {
  const w = 1214, h = 490, x = 474, tw = 692
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>${sceneDefs(w, h)}</defs>
  <rect width="${w}" height="${h}" fill="url(#bg)"/>
  <ellipse cx="232" cy="250" rx="420" ry="330" fill="url(#halo)"/>
  ${placedIcon(38, 48, 394)}
  ${wordmark(x, 254, tw)}
  ${rule(x + 4, 306, tw - 4)}
  ${text('tag', x + 6, 358, tw - 12, '#d9cfbd', { dots: PUNCT })}
  ${text('sub', x + 96, 400, tw - 192, PUNCT)}
</svg>`
}

export function socialSvg() {
  const w = 1280, h = 640, x = 548, tw = 652
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>${sceneDefs(w, h)}</defs>
  <rect width="${w}" height="${h}" fill="url(#bg)"/>
  <ellipse cx="290" cy="325" rx="500" ry="420" fill="url(#halo)"/>
  ${placedIcon(76, 106, 424)}
  ${wordmark(x, 300, tw)}
  ${text('social', x + 5, 362, tw - 10, '#d9cfbd')}
  ${rule(x + 4, 410, tw - 4)}
  ${text('tag', x + 6, 458, tw - 12, '#d9cfbd', { dots: PUNCT })}
  ${text('sub', x + 90, 499, tw - 180, PUNCT)}
</svg>`
}

/** Flat mark, 64 unit square. No outlines or effects; holds on dark and light. */
const MARK = `<path fill="#5BA6DE" d="M20 6h32a4 4 0 0 1 4 4v44a4 4 0 0 1-4 4H20z"/>
  <path fill="#F0839A" d="M16 6h31a4 4 0 0 1 4 4v44a4 4 0 0 1-4 4H16z"/>
  <path fill="#F7B21F" d="M12 6h30a4 4 0 0 1 4 4v31L29 58H12a4 4 0 0 1-4-4V10a4 4 0 0 1 4-4z"/>
  <path fill="#FFE28A" d="M46 41 29 58V45a4 4 0 0 1 4-4z"/>
  <path fill="#40230A" d="M14 14h18v5H14zM14 24h26v3H14zM20 31.500h14v3H20zM14 39h13v3H14z"/>`

export const markSvg = () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="Goldenrod">
  ${MARK}
</svg>
`

/** Document icon for .goldenrod files. `small` drops texture and enlarges the mark. */
export function docSvg({ small = false, size = 1024 } = {}) {
  const x = small ? 128 : 176, y = small ? 32 : 78, w = 1024 - 2 * x, h = small ? 928 : 850, c = small ? 256 : 190, r = small ? 32 : 34
  const page = `M${x + r} ${y}H${x + w - c}L${x + w} ${y + c}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}H${x + r}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}Z`
  const fold = `M${x + w - c} ${y}L${x + w} ${y + c}H${x + w - c + r}Q${x + w - c} ${y + c} ${x + w - c} ${y + c - r}Z`
  const m = small ? 640 : 470
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024"><defs>
    <linearGradient id="dp" x1=".1" y1="0" x2=".8" y2="1"><stop offset="0" stop-color="#fffdf7"/><stop offset="1" stop-color="#e6dcc8"/></linearGradient>
    <linearGradient id="df" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#ffd970"/><stop offset=".45" stop-color="#f9b327"/><stop offset="1" stop-color="#c77f10"/></linearGradient>
    <filter id="d1" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="14"/></filter><clipPath id="dc"><path d="${page}"/></clipPath></defs>
  ${small ? '' : `<path d="${page}" transform="translate(0 14)" fill="#000" opacity=".42" filter="url(#d1)"/>`}
  <path d="${page}" fill="url(#dp)"/>
  ${small ? '' : `<g clip-path="url(#dc)"><path d="${fold}" transform="translate(-10 20)" fill="#3a2408" opacity=".5" filter="url(#d1)"/></g>`}
  <path d="${page}" fill="none" stroke="#8c7a5c" stroke-opacity="${small ? 0.7 : 0.45}" stroke-width="${small ? 14 : 3}"/>
  <path d="${fold}" fill="url(#df)"/>
  <svg x="${512 - m / 2}" y="${y + c * (small ? 0.62 : 1) + (h - c - m) / 2 + (small ? 40 : 6)}" width="${m}" height="${m}" viewBox="0 0 64 64">${MARK}</svg>
</svg>`
}

/** Document icon laid out on whole pixels for 16, 24 and 32 px. All numbers are pixels. */
export function docTinySvg(n) {
  const c = {
    16: { page: [2, 0, 12, 16], fold: 4, gold: [4, 6, 6, 8], band: 1, lines: [[1, 2, 4, 1], [1, 4, 3, 1]], cut: 2 },
    24: { page: [3, 0, 18, 24], fold: 6, gold: [6, 8, 9, 13], band: 1.5, lines: [[2, 2, 4, 2], [2, 6, 5, 1], [2, 8, 3, 1]], cut: 4 },
    32: { page: [4, 0, 24, 32], fold: 8, gold: [8, 11, 12, 17], band: 2, lines: [[2, 3, 6, 2], [2, 7, 8, 1], [4, 9, 5, 1], [2, 12, 4, 1]], cut: 5 }
  }[n]
  const [x, y, w, h] = c.page, [gx, gy, gw, gh] = c.gold, k = c.cut
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n}" height="${n}" viewBox="0 0 ${n} ${n}">
    <path fill="#b09e7e" d="M${x} ${y}h${w - c.fold}l${c.fold} ${c.fold}v${h - c.fold}h${-w}z"/>
    <path fill="#faf4e6" d="M${x + 1} ${y + 1}h${w - c.fold - 1.4}l${c.fold - 0.6} ${c.fold - 0.6}v${h - c.fold - 1.4}h${2 - w}z"/>
    <path fill="#f0a51c" d="M${x + w - c.fold} ${y}l${c.fold} ${c.fold}h${-c.fold}z"/>
    <path fill="#5ba6de" d="M${gx + gw + c.band} ${gy}h${c.band}v${gh}h${-c.band}z"/>
    <path fill="#f0839a" d="M${gx} ${gy}h${gw + c.band}v${gh}h${-gw - c.band}z"/>
    <path fill="#f7b21f" d="M${gx} ${gy}h${gw}v${gh - k}l${-k} ${k}h${k - gw}z"/>
    <path fill="#ffe28a" d="M${gx + gw} ${gy + gh - k}l${-k} ${k}v${-k}z"/>
    ${c.lines.map(([a, b, lw, lh]) => `<rect x="${gx + a}" y="${gy + b}" width="${lw}" height="${lh}" fill="${'#40230a'}"/>`).join('')}
  </svg>`
}

export { iconSvg, smallIconSvg }
