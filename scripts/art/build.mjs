// Regenerates every Goldenrod brand asset:  node scripts/art/build.mjs
// Needs only the project's own Electron; the .icns step uses iconutil (macOS) and is skipped elsewhere.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { squeeze } from './png.mjs'
import { bannerSvg, docSvg, docTinySvg, iconSvg, markSvg, smallIconSvg, socialSvg } from './brand.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../..')
const tmp = mkdtempSync(join(tmpdir(), 'goldenrod-art-'))
const jobs = []

/** Queue an SVG for rasterising. px = output width; scale = device pixels per CSS pixel. */
function shot(name, svg, width, height, scale = 1) {
  const html = join(tmp, `${name}.html`), out = join(tmp, `${name}.png`)
  writeFileSync(html, `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent;overflow:hidden}svg{display:block}</style>${svg}`)
  jobs.push({ html, out, width, height, scale })
  return out
}
/** Draw large, then let a second pass scale the bitmap down smoothly. */
const reduced = []
function reduce(name, from, px) { reduced.push([name, from, px]); return join(tmp, `${name}.png`) }

function render() {
  const list = join(tmp, 'jobs.json')
  writeFileSync(list, JSON.stringify(jobs.splice(0)))
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const outs = JSON.parse(readFileSync(list, 'utf8')).map((j) => j.out)
  execFileSync(createRequire(import.meta.url)('electron'), ['--force-color-profile=srgb', join(here, 'render.mjs'), list], { stdio: ['ignore', 'inherit', 'pipe'], env, timeout: 180000 })
  for (const o of outs) writeFileSync(o, squeeze(readFileSync(o), o === banner))
}

const TIGHT = '88 88 848 848' // crops the macOS margin for Windows, favicon and in-app use
const master = shot('master', iconSvg(), 1024, 1024, 2)
const masterT = shot('masterT', iconSvg({ viewBox: '78 84 868 868' }), 1024, 1024, 2)
const docMaster = shot('docMaster', docSvg(), 1024, 1024, 2)
const mac = {}, win = {}, doc = {}
for (const px of [16, 32, 64]) {
  mac[px] = shot(`mac${px}`, smallIconSvg(px, { size: px }), px, px)
  doc[px] = shot(`doc${px}`, px < 64 ? docTinySvg(px) : docSvg({ small: true, size: px }), px, px)
}
// Windows small sizes: whole-pixel crops of the same drawings
for (const [px, level, box] of [[16, 16, '0 0 1024 1024'], [24, 24, '0 0 768 768'], [32, 32, '0 0 1024 1024'], [48, 64, TIGHT], [64, 64, TIGHT]]) {
  win[px] = shot(`win${px}`, smallIconSvg(level, { size: px, viewBox: box }), px, px)
}
doc[24] = shot('doc24', docTinySvg(24), 24, 24)
doc[48] = shot('doc48', docSvg({ small: true, size: 48 }), 48, 48)
const banner = shot('banner', bannerSvg(), 1214, 490, 2)
const social = shot('social', socialSvg(), 1280, 640, 1)
for (const px of [128, 256, 512, 1024]) { mac[px] = reduce(`mac${px}`, master, px); doc[px] = reduce(`doc${px}`, docMaster, px) }
for (const px of [128, 256]) win[px] = reduce(`win${px}`, masterT, px)
const about = reduce('about', masterT, 512)
render()
for (const [name, from, px] of reduced) {
  shot(name, `<img src="file://${from}" width="${px}" height="${px}" style="display:block;image-rendering:auto">`, px, px)
}
render()

function icns(files, out) {
  if (process.platform !== 'darwin') return console.warn(`skipped ${out} (needs macOS)`)
  const set = join(tmp, `${out.replace(/\W/g, '_')}.iconset`)
  mkdirSync(set)
  for (const s of [16, 32, 128, 256, 512]) {
    copyFileSync(files[s], join(set, `icon_${s}x${s}.png`))
    copyFileSync(files[s * 2], join(set, `icon_${s}x${s}@2x.png`))
  }
  execFileSync('iconutil', ['-c', 'icns', set, '-o', join(root, out)])
}
function ico(files, out) {
  const sizes = [16, 24, 32, 48, 64, 128, 256], data = sizes.map((s) => readFileSync(files[s]))
  const head = Buffer.alloc(6 + 16 * sizes.length)
  head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4)
  let at = head.length
  sizes.forEach((s, i) => {
    const o = 6 + 16 * i
    head[o] = head[o + 1] = s % 256
    head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6)
    head.writeUInt32LE(data[i].length, o + 8); head.writeUInt32LE(at, o + 12)
    at += data[i].length
  })
  writeFileSync(join(root, out), Buffer.concat([head, ...data]))
}

for (const d of ['build', 'docs/images', 'src/renderer/public']) mkdirSync(join(root, d), { recursive: true })
writeFileSync(join(root, 'build/icon.svg'), iconSvg())
writeFileSync(join(root, 'src/renderer/public/logo-mark.svg'), markSvg())
icns(mac, 'build/icon.icns'); icns(doc, 'build/doc-icon.icns')
ico(win, 'build/icon.ico'); ico(doc, 'build/doc-icon.ico')
const copies = [[mac[1024], 'build/icon.png'], [doc[512], 'build/doc-icon.png'], [banner, 'docs/images/logo.png'], [social, 'docs/images/social.png'], [about, 'src/renderer/public/about-logo.png'], [win[64], 'src/renderer/public/favicon.png']]
for (const [from, to] of copies) { copyFileSync(from, join(root, to)); console.log(to, `${Math.round(statSync(from).size / 1024)} KB`) }
if (process.env.KEEP_ART_TMP) console.log(tmp); else rmSync(tmp, { recursive: true, force: true })
