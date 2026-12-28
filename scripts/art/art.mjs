// Goldenrod brand art: every image is drawn here as layered SVG, then rasterised by render.mjs.
// Coordinates are on a 1024 canvas with the macOS icon grid (824 body, 100 margin).

/** Continuous-corner rounded square. */
export function squircle(x, y, s, r) {
  const e = x + s, b = y + s
  const k = [1.528665, 1.088493, 0.868407, 0.669934, 0.065496, 0.631494, 0.074911, 0.372824, 0.169059].map((v) => +(v * r).toFixed(3))
  const [a, c, d, f, g, h, i, j, l] = k
  const corner = (px, py, ux, uy, vx, vy) => {
    // (px,py) is the corner; u points back along the incoming edge, v along the outgoing edge
    const p = (m, n) => `${(px + ux * m + vx * n).toFixed(2)} ${(py + uy * m + vy * n).toFixed(2)}`
    return `L${p(a, 0)}C${p(c, 0)} ${p(d, 0)} ${p(f, g)}L${p(h, i)}C${p(j, l)} ${p(l, j)} ${p(i, h)}C${p(0, d)} ${p(0, c)} ${p(0, a)}`
  }
  return `M${x + a} ${y}` + corner(e, y, -1, 0, 0, 1) + corner(e, b, 0, -1, -1, 0) + corner(x, b, 1, 0, 0, -1) + corner(x, y, 0, 1, 1, 0) + 'Z'
}

const f = (n) => +n.toFixed(2)

/** Page outline with the lower-right corner lifted: the sheet that remains and the flap that folds over. */
function peel(w, h, cutX, cutY, r = 7, lift = 0.94) {
  const A = [w, h - cutY], B = [w - cutX, h]
  const dx = B[0] - A[0], dy = B[1] - A[1], len2 = dx * dx + dy * dy
  const t = ((w - A[0]) * dx + (h - A[1]) * dy) / len2
  const foot = [A[0] + t * dx, A[1] + t * dy]
  const T = [foot[0] + (foot[0] - w) * lift, foot[1] + (foot[1] - h) * lift]
  const n = [(T[0] - w), (T[1] - h)]
  const nl = Math.hypot(...n); n[0] /= nl; n[1] /= nl
  const bow = 0.06 * Math.sqrt(len2)
  // crease bows outward so that the paper reads as curled, not creased
  const m = [(A[0] + B[0]) / 2 - n[0] * bow, (A[1] + B[1]) / 2 - n[1] * bow]
  const sheet = `M${r} 0H${w - r}Q${w} 0 ${w} ${r}V${f(A[1])}Q${f(m[0])} ${f(m[1])} ${f(B[0])} ${h}H${r}Q0 ${h} 0 ${h - r}V${r}Q0 0 ${r} 0Z`
  const mix = (p, q, k) => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]
  const a1 = mix(A, T, 0.55), b1 = mix(B, T, 0.55)
  const s = 0.05 * Math.sqrt(len2)
  const a2 = mix(A, T, 0.94), b2 = mix(B, T, 0.94)
  const flap = `M${f(A[0])} ${f(A[1])}Q${f(a1[0] - n[0] * -s * 0.2)} ${f(a1[1] - s * 0.9)} ${f(a2[0])} ${f(a2[1])}Q${f(T[0])} ${f(T[1])} ${f(b2[0])} ${f(b2[1])}Q${f(b1[0] - s * 0.9)} ${f(b1[1])} ${f(B[0])} ${h}Q${f(m[0])} ${f(m[1])} ${f(A[0])} ${f(A[1])}Z`
  return { sheet, flap, A, B, T, foot, m }
}

const W = 492, H = 636

const INK = '#40230a'
const LINES = [
  // x, y, width, height  (screenplay shape: heading, action, cue, dialogue, action, cue, dialogue)
  [98, 72, 262, 30],
  [98, 136, 336, 15], [98, 168, 286, 15],
  [208, 222, 124, 17], [160, 255, 218, 15], [160, 287, 176, 15],
  [98, 341, 336, 15], [98, 373, 232, 15],
  [208, 427, 104, 17], [160, 460, 148, 15], [160, 492, 112, 15]
]

function brad(cx, cy, r) {
  return `<g transform="translate(${cx} ${cy})">
    <ellipse cx="${r * 0.22}" cy="${r * 0.36}" rx="${r * 1.12}" ry="${r * 1.08}" fill="#3a1c02" opacity=".62" filter="url(#b7)"/>
    <circle r="${r}" fill="url(#brRim)"/>
    <circle r="${r * 0.93}" fill="url(#brDome)"/>
    <circle r="${r * 0.93}" fill="url(#brEdge)"/>
    <circle r="${r * 0.985}" fill="none" stroke="#2f1903" stroke-opacity=".75" stroke-width="${r * 0.05}"/>
    <path d="M${-r * 0.74} ${r * 0.3}A${r * 0.8} ${r * 0.8} 0 0 0 ${r * 0.74} ${r * 0.3}" fill="none" stroke="#ffd98a" stroke-opacity=".6" stroke-width="${r * 0.07}" stroke-linecap="round" filter="url(#b1)"/>
    <ellipse cx="${-r * 0.3}" cy="${-r * 0.38}" rx="${r * 0.36}" ry="${r * 0.22}" transform="rotate(-38 ${-r * 0.3} ${-r * 0.38})" fill="#fffbe6" opacity=".95" filter="url(#b2)"/>
  </g>`
}

const defs = `
  <linearGradient id="body" x1=".2" y1="0" x2=".75" y2="1"><stop offset="0" stop-color="#4a433b"/><stop offset=".35" stop-color="#2a2623"/><stop offset="1" stop-color="#100e0d"/></linearGradient>
  <linearGradient id="rim" x1=".15" y1="0" x2=".85" y2="1"><stop offset="0" stop-color="#ffe2a6" stop-opacity=".95"/><stop offset=".22" stop-color="#b98b45" stop-opacity=".45"/><stop offset=".55" stop-color="#000" stop-opacity=".2"/><stop offset=".85" stop-color="#e79a24" stop-opacity=".35"/><stop offset="1" stop-color="#ffb83d" stop-opacity=".85"/></linearGradient>
  <radialGradient id="well" cx=".46" cy=".42" r=".72"><stop offset="0" stop-color="#4a3010"/><stop offset=".6" stop-color="#2a1d10"/><stop offset="1" stop-color="#0d0b0a"/></radialGradient>
  <linearGradient id="wellRim" x1=".2" y1="0" x2=".8" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".9"/><stop offset=".5" stop-color="#000" stop-opacity=".3"/><stop offset="1" stop-color="#ffd48a" stop-opacity=".5"/></linearGradient>
  <linearGradient id="gold" x1=".05" y1="0" x2=".8" y2="1"><stop offset="0" stop-color="#ffd55c"/><stop offset=".36" stop-color="#ffc02b"/><stop offset=".78" stop-color="#f6a417"/><stop offset="1" stop-color="#e18c0a"/></linearGradient>
  <radialGradient id="goldLight" cx=".22" cy=".12" r=".8"><stop offset="0" stop-color="#fff0a0" stop-opacity=".62"/><stop offset=".5" stop-color="#ffe07a" stop-opacity=".2"/><stop offset="1" stop-color="#ffe28a" stop-opacity="0"/></radialGradient>
  <linearGradient id="pink" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffc4cc"/><stop offset="1" stop-color="#ee7f95"/></linearGradient>
  <linearGradient id="blue" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b9dcf5"/><stop offset="1" stop-color="#5fa3d8"/></linearGradient>
  <linearGradient id="white" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fbf6ea"/><stop offset="1" stop-color="#cfc5b2"/></linearGradient>
  <linearGradient id="gutter" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7a4200" stop-opacity=".16"/><stop offset=".16" stop-color="#7a4200" stop-opacity=".05"/><stop offset=".19" stop-color="#fff" stop-opacity=".12"/><stop offset=".24" stop-color="#fff" stop-opacity="0"/></linearGradient>
  <linearGradient id="ink" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a2809"/><stop offset="1" stop-color="#311a05"/></linearGradient>
  <radialGradient id="brDome" cx=".35" cy=".28" r=".85"><stop offset="0" stop-color="#fff0b8"/><stop offset=".22" stop-color="#eebd58"/><stop offset=".52" stop-color="#a86f1e"/><stop offset=".8" stop-color="#5f390a"/><stop offset="1" stop-color="#3a2004"/></radialGradient>
  <linearGradient id="brRim" x1=".2" y1="0" x2=".8" y2="1"><stop offset="0" stop-color="#ffe9ae"/><stop offset=".5" stop-color="#8a5814"/><stop offset="1" stop-color="#3b2104"/></linearGradient>
  <radialGradient id="brEdge" cx=".5" cy=".5" r=".5"><stop offset=".78" stop-color="#2c1602" stop-opacity="0"/><stop offset="1" stop-color="#2c1602" stop-opacity=".55"/></radialGradient>
  ${[1, 2, 4, 7, 12, 20, 36].map((s) => `<filter id="b${s}" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="${s}"/></filter>`).join('')}
  <filter id="grain" color-interpolation-filters="sRGB" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".5 .62" numOctaves="2" seed="7"/><feColorMatrix values="0 0 0 0 .32  0 0 0 0 .17  0 0 0 0 .02  .9 .5 0 0 -.56"/></filter>
  <filter id="fibre" color-interpolation-filters="sRGB" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".022 .028" numOctaves="4" seed="3"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 .95  0 0 0 0 .75  1.1 .4 0 0 -.66"/></filter>
  <filter id="metal" color-interpolation-filters="sRGB" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="2" seed="11"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 .9  0 0 0 0 .8  .5 .4 0 0 -.4"/></filter>`

/** The stack of pages in its own 1024 space. */
function stack(texture) {
  const top = peel(W, H, 196, 184)
  const mid = peel(W, H, 104, 98)
  const back = `M7 0H${W - 7}Q${W} 0 ${W} 7V${H - 7}Q${W} ${H} ${W - 7} ${H}H7Q0 ${H} 0 ${H - 7}V7Q0 0 7 0Z`
  const place = (rot, dx, dy) => `translate(${512 - W / 2 + dx} ${512 - H / 2 + dy}) rotate(${rot} ${W / 2} ${H / 2})`
  const under = (tf, d, fill, extra = '') => `<g transform="${tf}">
      <path d="${d}" transform="translate(6 14)" fill="#000" opacity=".6" filter="url(#b12)"/>
      <path d="${d}" transform="translate(1.5 3)" fill="#3a2a1c"/>
      <path d="${d}" fill="url(#${fill})"/>
      <path d="${d}" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="2"/>${extra}</g>`
  const topTf = place(-6, -12, -4)
  const grad = (id, p, stops) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f(p.foot[0] + (p.foot[0] - p.T[0]) * 0.12)}" y1="${f(p.foot[1] + (p.foot[1] - p.T[1]) * 0.12)}" x2="${f(p.T[0])}" y2="${f(p.T[1])}">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`
  return `<defs>
      ${grad('curl', top, [[0, '#a8620a'], [0.14, '#e9a42a'], [0.34, '#fff0b4'], [0.55, '#ffd363'], [0.82, '#e59f24'], [1, '#c67d10']])}
      ${grad('curlP', mid, [[0, '#b4506a'], [0.2, '#f29aac'], [0.42, '#fff0f2'], [0.7, '#ffc3cd'], [1, '#e58b9d']])}
      <clipPath id="cpTop"><path d="${top.sheet}"/></clipPath>
      <clipPath id="cpMid"><path d="${mid.sheet}"/></clipPath>
    </defs>
    ${under(place(9, 22, 6), back, 'white')}
    ${under(place(4, 14, 5), back, 'blue')}
    ${under(place(-1, 4, 4), mid.sheet, 'pink', `
      <path d="${mid.flap}" transform="translate(8 12)" fill="#3a0f1c" opacity=".5" filter="url(#b7)"/>
      <path d="${mid.flap}" fill="url(#curlP)"/>`)}
    <g transform="${topTf}">
      <path d="${top.sheet}" transform="translate(4 10)" fill="#2a1200" opacity=".7" filter="url(#b12)"/>
      <path d="${top.sheet}" transform="translate(1.5 3.5)" fill="#8a5208"/>
      <path d="${top.sheet}" fill="url(#gold)"/>
      <g clip-path="url(#cpTop)">
        <rect width="${W}" height="${H}" fill="url(#goldLight)"/>
        <rect width="${W}" height="${H}" filter="url(#fibre)" opacity=".26"/>
        ${texture ? `<rect width="${W}" height="${H}" filter="url(#grain)" opacity=".22"/>` : ''}
        <rect width="${W}" height="${H}" fill="url(#gutter)"/>
        ${LINES.map(([x, y, w, h]) => `<rect x="${x}" y="${y + 2.5}" width="${w}" height="${h}" rx="${h > 20 ? 5 : h / 2}" fill="#fff3bf" opacity=".6"/><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h > 20 ? 5 : h / 2}" fill="url(#ink)"/>`).join('')}
        ${[348.5, 380.5].map((y) => `<g transform="translate(464 ${y})" stroke="#7d2413" stroke-width="5.4" stroke-linecap="round">${[0, 60, 120].map((d) => `<path d="M0 -11V11" transform="rotate(${d})"/>`).join('')}</g>`).join('')}
        <path d="${top.flap}" transform="translate(-9 -5)" fill="#5a2c00" opacity=".55" filter="url(#b12)"/>
      </g>
      <path d="${top.sheet}" fill="none" stroke="#fff3c0" stroke-opacity=".8" stroke-width="2.2"/>
      <circle cx="50" cy="${H / 2}" r="14.5" fill="#fff2b8" opacity=".75" transform="translate(1 2.2)"/>
      <circle cx="50" cy="${H / 2}" r="14" fill="#3c1f06"/>
      <circle cx="51.5" cy="${H / 2 + 4}" r="11" fill="#b9657a"/>
      ${brad(50, 88, 29)}
      ${brad(50, H - 88, 29)}
      <path d="${top.flap}" transform="translate(12 16)" fill="#2a0d00" opacity=".55" filter="url(#b12)"/>
      <path d="${top.flap}" fill="url(#curl)"/>
      <path d="${top.flap}" fill="none" stroke="#fff4c4" stroke-opacity=".7" stroke-width="1.6"/>
    </g>`
}

function body(texture) {
  const outer = squircle(100, 100, 824, 185)
  const well = squircle(134, 134, 756, 154)
  return `<g>
    <path d="${outer}" fill="url(#body)"/>
    ${texture ? '<g clip-path="url(#cpBody)"><rect x="100" y="100" width="824" height="824" filter="url(#metal)" opacity=".05"/></g>' : ''}
    <g clip-path="url(#cpBody)">
      <path d="${outer}" fill="none" stroke="#fff0cf" stroke-opacity=".34" stroke-width="14" transform="translate(0 5)" filter="url(#b4)"/>
      <path d="${outer}" fill="none" stroke="#000" stroke-opacity=".75" stroke-width="16" transform="translate(0 -7)" filter="url(#b7)" />
      <path d="${outer}" fill="none" stroke="url(#rim)" stroke-width="9"/>
    </g>
    <path d="${well}" fill="url(#well)"/>
    <g clip-path="url(#cpWell)">
      <rect x="246" y="180" width="520" height="664" rx="40" transform="rotate(-3 512 512)" fill="#ff9a10" opacity=".62" filter="url(#b36)"/>
      <path d="${well}" fill="none" stroke="#000" stroke-width="30" opacity=".75" transform="translate(3 9)" filter="url(#b12)"/>
    </g>
    <path d="${well}" fill="none" stroke="url(#wellRim)" stroke-width="3"/>
  </g>`
}

const bodyClips = `<clipPath id="cpBody"><path d="${squircle(100, 100, 824, 185)}"/></clipPath><clipPath id="cpWell"><path d="${squircle(134, 134, 756, 154)}"/></clipPath>`
const dropShadow = `<path d="${squircle(100, 100, 824, 185)}" transform="translate(0 12)" fill="#000" opacity=".42" filter="url(#b12)"/>`

/** `texture: false` leaves out the fine noise, which keeps large opaque PNGs small. */
export function iconSvg({ viewBox = '0 0 1024 1024', shadow = true, size = 1024, texture = true } = {}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${viewBox}">
  <title>Goldenrod</title>
  <defs>${defs}${bodyClips}</defs>
  ${shadow ? dropShadow : ''}
  ${body(texture)}
  ${stack(texture)}
</svg>`
}

/**
 * Simplified drawings for small sizes: fewer, heavier shapes.
 * The 32 and 16 px versions are laid out on whole device pixels (32 and 64 units) so edges stay crisp.
 */
const SMALL = {
  64: { body: [96, 832], x: 250, y: 192, w: 496, h: 640, rot: -5, r: 10, cut: 192, rim: 14, brads: [58, 100, 34], under: [[24, 6, 8, 'blue'], [14, 4, 1.5, 'pink']],
    lines: [[124, 88, 272, 50], [124, 184, 320, 32], [124, 248, 240, 32], [186, 330, 196, 32], [186, 394, 140, 32], [124, 480, 130, 32]] },
  32: { body: [96, 832], x: 256, y: 192, w: 448, h: 640, rot: 0, r: 10, cut: 192, rim: 24, under: [[64, 0, 0, 'blue'], [32, 0, 0, 'pink']],
    lines: [[64, 96, 256, 64], [64, 224, 320, 32], [128, 320, 192, 32], [128, 384, 160, 32], [64, 480, 128, 32]] },
  24: { body: [0, 768], x: 160, y: 128, w: 384, h: 512, rot: 0, r: 0, cut: 160, rim: 24, under: [[64, 0, 0, 'blue'], [32, 0, 0, 'pink']],
    lines: [[64, 64, 224, 64], [64, 192, 256, 32], [128, 256, 160, 32], [64, 352, 128, 32]] },
  16: { body: [64, 896], x: 256, y: 192, w: 512, h: 640, rot: 0, r: 0, cut: 256, rim: 0, under: [[0, 0, 0, 'pink']],
    lines: [[64, 128, 384, 64], [64, 256, 256, 64], [64, 384, 192, 64]] }
}

export function smallIconSvg(level, { viewBox = '0 0 1024 1024', size = 1024 } = {}) {
  const c = SMALL[level]
  const { w, h } = c
  const p = peel(w, h, c.cut, c.cut, Math.max(c.r, 0.01), 0.92)
  const outline = squircle(c.body[0], c.body[0], c.body[1], level === 16 ? 200 : level === 24 ? 170 : 186)
  const flat = { pink: '#fa8fa4', blue: '#6db4ec' }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${viewBox}">
  <defs>${defs}
    <clipPath id="cpSmall"><path d="${outline}"/></clipPath>
    <linearGradient id="bodyS" x1=".2" y1="0" x2=".7" y2="1"><stop offset="0" stop-color="#4a3a24"/><stop offset=".5" stop-color="#2c2116"/><stop offset="1" stop-color="#19130d"/></linearGradient>
    <linearGradient id="rimS" x1=".2" y1="0" x2=".8" y2="1"><stop offset="0" stop-color="#ffdf9c"/><stop offset=".4" stop-color="#8d6a38"/><stop offset=".7" stop-color="#6b4d22"/><stop offset="1" stop-color="#d9952c"/></linearGradient>
  </defs>
  ${level > 32 ? dropShadow : ''}
  <path d="${outline}" fill="url(#bodyS)"/>
  <g clip-path="url(#cpSmall)">
    <ellipse cx="${level === 24 ? 384 : 500}" cy="${level === 24 ? 384 : 510}" rx="330" ry="370" fill="#ffa81f" opacity="${level === 64 ? 0.4 : 0.16}" filter="url(#b36)"/>
    ${c.rim ? `<path d="${outline}" fill="none" stroke="url(#rimS)" stroke-width="${c.rim}" opacity=".85"/>` : ''}
  </g>
  ${c.under.map(([x, y, rot, fill]) => `<rect x="${c.x + x}" y="${c.y + y}" width="${w}" height="${h}" rx="${c.r}" transform="rotate(${rot} 512 512)" fill="${flat[fill]}"/>`).join('')}
  <g transform="translate(${c.x} ${c.y}) rotate(${c.rot} ${w / 2} ${h / 2})">
    <path d="${p.sheet}" fill="#ffbe2b"/>
    ${c.lines.map(([x, y, lw, lh]) => `<rect x="${x}" y="${y}" width="${lw}" height="${lh}" rx="${level === 64 ? 6 : 0}" fill="${INK}"/>`).join('')}
    <path d="${p.flap}" fill="#ffe894"/>
    ${c.brads ? [c.brads[1], h - c.brads[1]].map((y) => `<circle cx="${c.brads[0]}" cy="${y}" r="${c.brads[2]}" fill="#70430b"/><circle cx="${c.brads[0] - 6}" cy="${y - 7}" r="${c.brads[2] * 0.55}" fill="#ecb450"/>`).join('') : ''}
  </g>
</svg>`
}
