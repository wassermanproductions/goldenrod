/**
 * The beat board and the outline timeline on paper. Both come out dark on light
 * whatever theme the app is in, on one sheet or spread over several. Words are
 * never set smaller than can be read: a label with no room for its words gets a
 * number instead, and the words are listed on a sheet that follows.
 */
import type { Beat, FlowLine, OutlineItem, OutlineLane } from './model'
import { boundsOf, isActEnd, laneOf, packRows, routeLine, tickStep, type ScriptBlock } from './planning'
import { clean, color, documentHtml, n, SANS, type SheetOptions } from './print'

export type PlanFit = 'one' | 'tiled'
export interface PlanSheets { html: string; /** Drawing sheets, without the list that may follow. */ sheets: number; /** Entries on the list. */ listed: number; /** Paper in inches, as it is to be printed. */ width: number; height: number }

/** Smallest type on the sheet, in points. */
const LEAST = 6.5
/** CSS pixels: 96 to the inch, 0.75 of a point each. */
const IN = 96, PT = 0.75
const MARGIN = 0.4 * IN, TOP = 0.28 * IN
const PLAIN = '#b9b2a2'

interface Listed { no: number; title: string; about: string; text: string; color: string }

/** Whether words set at `size` points can be expected to fit a box measured in points. */
export function wordsFit(text: string, w: number, h: number, size: number, bold = false): boolean {
  const ch = size * (bold ? 0.58 : 0.53)
  const longest = Math.max(0, ...text.split(/\s+/).map(x => x.length))
  const lines = text.split('\n').reduce((sum, l) => sum + Math.max(1, Math.ceil(l.length * ch * 1.1 / w)), 0)
  return longest * ch <= w && lines * size * 1.25 <= h
}

const stock = (c: string | undefined) => `--c:${color(c) ?? PLAIN}`
const CSS = `*{box-sizing:border-box}
html,body{margin:0;background:#fff;color:#161616;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font:9pt/1.3 ${SANS}}
.sheet{position:relative;overflow:hidden;contain:size layout paint}
.sheet:not(:last-child),.list:not(:last-child){break-after:page}
.top{position:absolute;left:${MARGIN}px;right:${MARGIN}px;top:${n(MARGIN * 0.7)}px;height:${n(TOP)}px;display:flex;justify-content:space-between;gap:12pt;font-size:8pt;color:#555;white-space:nowrap}
.top b{color:#161616;overflow:hidden;text-overflow:ellipsis}
.area{position:absolute;left:${MARGIN}px;top:${n(MARGIN + TOP)}px;overflow:hidden}
.no{display:inline-block;min-width:1.5em;padding:0 .3em;border-radius:1em;background:#161616;color:#fff;font-weight:700;text-align:center;line-height:1.4}
.list{columns:2;column-gap:.35in;font-size:8.5pt}
.list h1{column-span:all;font-size:12pt;margin:0 0 8pt}
.list article{break-inside:avoid;padding:0 0 7pt 24pt;position:relative;overflow-wrap:anywhere;white-space:pre-wrap}
.list .no{position:absolute;left:0;top:0}
.list i{font-style:normal;color:#555}
.list article>div{break-inside:auto}`

function sheets(title: string, list: string, drawn: { area: string; label: string }[], css: string, listed: Listed[], w: number, h: number): PlanSheets {
  const body = drawn.map(d => `<section class="sheet" style="width:${n(w)}in;height:${n(h)}in"><header class="top"><b>${clean(title)}</b><span>${clean(d.label)}</span></header><div class="area" style="width:${n(w * IN - 2 * MARGIN)}px;height:${n(h * IN - 2 * MARGIN - TOP)}px">${d.area}</div></section>`).join('')
    + (listed.length ? `<section class="list"><h1>${clean(list)}</h1>${listed.map(l => `<article><span class="no">${l.no}</span><b>${clean(l.title)}</b>${l.about ? ` <i>${clean(l.about)}</i>` : ''}${l.text ? `<div>${clean(l.text)}</div>` : ''}</article>`).join('')}</section>` : '')
  // Only the list runs over pages by itself, so only its pages need margins.
  return { html: documentHtml(title, `@page{size:${n(w)}in ${n(h)}in;margin:0}@page list{margin:.5in .5in .55in}.list{page:list}${CSS}${css}`, body), sheets: drawn.length, listed: listed.length, width: w, height: h }
}
const paper = (o: SheetOptions, landscape: boolean): [number, number] => {
  const a = o.width ?? 8.5, b = o.height ?? 11
  return landscape ? [Math.max(a, b), Math.min(a, b)] : [Math.min(a, b), Math.max(a, b)]
}
const areaOf = ([w, h]: [number, number]) => ({ w: w * IN - 2 * MARGIN, h: h * IN - 2 * MARGIN - TOP })

/* ------------------------------------------------------------------ beat board */

const BOARD = `.world{position:absolute;left:0;top:0;transform-origin:0 0}
.world svg{position:absolute;left:0;top:0;overflow:visible}
.world path,.world polyline{fill:none;stroke:color-mix(in srgb,var(--c,#666) 80%,#000);stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.label{position:absolute;transform:translate(-50%,-50%);background:#fff;border:1px solid #999;border-radius:5px;padding:1px 6px;white-space:nowrap}
.card{position:absolute;overflow:hidden;display:flex;flex-direction:column;border:1px solid color-mix(in srgb,var(--c) 70%,#555);border-top:6px solid var(--c);border-radius:4px;background:color-mix(in srgb,var(--c) 14%,#fff)}
.card img{width:100%;flex:1 1 0;min-height:0;object-fit:cover}
.in{padding:7px 10px;overflow:hidden;flex:1 0 auto;max-height:100%;overflow-wrap:anywhere}
.card img+.in{flex:none;max-height:60%}
.in b{display:block}
.in div{white-space:pre-wrap;display:-webkit-box;-webkit-box-orient:vertical;overflow:hidden}
.in i{font-style:normal;color:#444}
.cut{outline:1px dashed #bbb;outline-offset:-1px}`
/** Cards on tiled sheets are a little under screen size: 14 px titles come out at 8.4 points. */
const TILE = 0.8
const PICTURE = /^data:image\/(png|jpe?g|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/

export function renderBoardHtml(board: { title: string; beats: Beat[]; flowLines: FlowLine[]; sceneNumbers?: ReadonlyMap<string, string> }, fit: PlanFit, opts: SheetOptions = {}): PlanSheets {
  const { beats, flowLines } = board
  const byId = new Map(beats.map(b => [b.id, b]))
  const lines = flowLines.flatMap((l, i) => {
    const a = byId.get(l.from), b = byId.get(l.to)
    return a && b ? [{ line: l, route: routeLine(a, b, beats.filter(c => c !== a && c !== b), laneOf(i)) }] : []
  })
  const edge = 12
  const ink = boundsOf([...beats, ...lines.flatMap(l => l.route.points.map(p => ({ ...p, w: 0, h: 0 })))]) ?? { x: 0, y: 0, w: 1, h: 1 }
  const box = { x: ink.x - edge, y: ink.y - edge, w: ink.w + 2 * edge, h: ink.h + 2 * edge }
  const plan = (landscape: boolean) => {
    const size = paper(opts, landscape), area = areaOf(size)
    const one = Math.min(1, area.w / box.w, area.h / box.h), k = fit === 'one' ? one : Math.max(one, TILE)
    return { size, area, k, cols: Math.max(1, Math.ceil(box.w * k / area.w - 1e-6)), rows: Math.max(1, Math.ceil(box.h * k / area.h - 1e-6)) }
  }
  const [tall, wide] = [plan(false), plan(true)]
  const p = fit === 'one' ? (tall.k > wide.k ? tall : wide) : tall.cols * tall.rows < wide.cols * wide.rows ? tall : wide
  const { k, area, cols, rows } = p
  // World pixels that come out at no less than the smallest readable size.
  const least = LEAST / PT / k, big = Math.max(14, least), small = Math.max(12.5, least)
  const listed: Listed[] = []
  const drawn = beats.map(b => {
    const title = b.title || (b.text || b.image ? '' : 'Untitled beat')
    const about = [b.page !== undefined ? `p. ${b.page}` : '', b.sceneId && board.sceneNumbers?.get(b.sceneId) ? `Scene ${board.sceneNumbers.get(b.sceneId)}` : ''].filter(Boolean).join(', ')
    const picture = b.image && PICTURE.test(b.image) ? b.image : ''
    const w = b.w - 22, room = (b.h - 21) * (picture ? 0.6 : 1) - (about ? small * 1.35 : 0)
    // Measured in world pixels throughout, so the ratio is all that counts.
    const headed = !title || wordsFit(title, w, room, big, true)
    const used = title && headed ? Math.ceil(title.length * big * 0.64 / w) * big * 1.3 : 0
    const left = Math.floor((room - used) / (small * 1.35))
    const whole = headed && (!b.text || wordsFit(b.text, w, left * small * 1.35, small))
    if (!whole) listed.push({ no: listed.length + 1, title: b.title || 'Untitled beat', about, text: b.text, color: b.color })
    const no = whole ? '' : `<span class="no" style="font-size:${n(least)}px">${listed.length}</span> `
    const words = headed ? `${title ? `<b style="font-size:${n(big)}px">${no}${clean(title)}</b>` : no}${b.text && left > 0 ? `<div style="font-size:${n(small)}px;-webkit-line-clamp:${left}">${clean(b.text)}</div>` : ''}${about ? `<i style="font-size:${n(small)}px">${clean(about)}</i>` : ''}`
      : `<div style="font-size:${n(big)}px;font-weight:700;-webkit-line-clamp:${Math.max(1, Math.floor(room / (big * 1.35)))}">${no}${clean(title)}</div>`
    return { b, html: `<div class="card" style="${stock(b.color)};left:${n(b.x)}px;top:${n(b.y)}px;width:${n(b.w)}px;height:${n(b.h)}px">${picture ? `<img src="${picture}" alt="">` : ''}<div class="in">${words}</div></div>` }
  })
  const paths = lines.map(({ line, route: { d, end, angle } }) => {
    const [a, b] = [0.42, -0.42].map(o => `${n(end.x - 9 * Math.cos(angle + o))},${n(end.y - 9 * Math.sin(angle + o))}`)
    return `<g${line.color ? ` style="${stock(line.color)}"` : ''}><path d="${d}"/><polyline points="${a} ${n(end.x)},${n(end.y)} ${b}"/></g>`
  }).join('')
  const labels = lines.filter(l => l.line.label).map(({ line, route: { mid } }) => `<div class="label" style="left:${n(mid.x)}px;top:${n(mid.y)}px;font-size:${n(Math.max(12, least))}px">${clean(line.label!)}</div>`).join('')
  const out: { area: string; label: string }[] = []
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const seen = { x: box.x + c * area.w / k, y: box.y + r * area.h / k, w: area.w / k, h: area.h / k }
    const inside = (o: { x: number; y: number; w: number; h: number }) => o.x < seen.x + seen.w && o.x + o.w > seen.x && o.y < seen.y + seen.h && o.y + o.h > seen.y
    // A sheet with nothing on it is left out.
    if (cols * rows > 1 && !beats.some(inside) && !lines.some(l => l.route.points.some(q => inside({ ...q, w: 0, h: 0 })))) continue
    // One sheet is centered; tiles line up edge to edge.
    const dx = cols * rows === 1 ? (area.w - box.w * k) / 2 : 0
    out.push({
      label: cols * rows > 1 ? `Row ${r + 1} of ${rows}, column ${c + 1} of ${cols}` : '',
      area: `<div class="world" style="transform:translate(${n(dx)}px,0) scale(${n(k)}) translate(${n(-seen.x)}px,${n(-seen.y)}px)"><svg width="1" height="1">${paths}</svg>${drawn.filter(d => inside(d.b)).map(d => d.html).join('')}${labels}</div>${cols * rows > 1 ? '<div class="cut" style="position:absolute;inset:0"></div>' : ''}`,
    })
  }
  if (!out.length) out.push({ area: '', label: '' })
  return sheets(`${board.title}: beat board`, 'Beats in full', out, BOARD, listed, ...p.size)
}

/* ------------------------------------------------------------ outline timeline */

const OUTLINE = `.r{position:absolute;left:0;right:0;border-bottom:.5pt solid #ccc}
.h{position:absolute;left:0;font-weight:600;font-size:8pt;line-height:1.15;padding:3px 6px 0 0;overflow:hidden;overflow-wrap:anywhere}
.h span{border-left:4px solid var(--c);padding-left:5px;display:block;max-height:100%;overflow:hidden}
.t{position:absolute;font-size:7pt;color:#444;border-left:.5pt solid #ccc;padding-left:2px}
.g{position:absolute;border-left:1pt dashed #b87a06}
.a,.s,.o{position:absolute;overflow:hidden;white-space:nowrap}
.a{font-size:7pt;font-weight:600;border-left:1pt solid #161616;padding-left:3px;text-overflow:ellipsis}
.s,.o{border:.5pt solid color-mix(in srgb,var(--c) 70%,#555);background:color-mix(in srgb,var(--c) 22%,#fff)}
.s{font-size:${LEAST}pt;padding:0 2px;text-overflow:ellipsis}
.o{border-radius:3px;border-left:3px solid var(--c);padding:1px 4px;white-space:normal;line-height:1.25;overflow-wrap:break-word}
.o i{font-style:normal;color:#444;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}`
const LANE_HEAD = 104, RULER = 18, ACT = 15, SCENE = 24, ROW = 40, PAGE = 40

export function renderOutlineHtml(plan: { title: string; lanes: OutlineLane[]; outline: OutlineItem[]; scenes: ScriptBlock[]; acts: ScriptBlock[]; /** Length of the ruler. */ pages: number; target: number }, fit: PlanFit, opts: SheetOptions = {}): PlanSheets {
  const size = paper(opts, true), area = areaOf(size), track = area.w - LANE_HEAD
  const pages = Math.max(1, plan.pages), acts = plan.acts.filter(a => !isActEnd(a.label)), one = track / pages
  const fixed = RULER + SCENE + (acts.length ? ACT : 0) + 4
  const rows = plan.lanes.flatMap(lane => {
    const items = plan.outline.filter(o => o.laneId === lane.id), packed = packRows(items)
    return Array.from({ length: packed.rows }, (_, r) => ({ lane, items: items.filter(o => packed.row.get(o.id) === r) }))
  })
  // Whole pages of script to a sheet, so the ruler starts afresh on a round number.
  const span = fit === 'one' || one >= PAGE ? pages : Math.floor(track / PAGE), ppp = track / span
  const cols = Math.ceil(pages / span)
  const deep = fit === 'one' ? Math.max(1, rows.length) : Math.max(1, Math.floor((area.h - fixed) / ROW))
  const rowH = fit === 'one' ? Math.min(ROW, (area.h - fixed) / deep) : ROW
  const type = rowH < 26 ? LEAST : 7.5
  const listed: Listed[] = [], numbers = new Map<string, number>()
  const fits = (o: OutlineItem, width: number) => wordsFit(o.title || 'Untitled', (width - 12) * PT, (rowH - 6) * PT, type, true)
  /** An item can run on to the next sheet. One part with room for the title is enough. */
  const roomy = (o: OutlineItem) => Array.from({ length: cols }, (_, c) => (Math.min(o.end, (c + 1) * span) - Math.max(o.start, c * span)) * ppp).some(width => width > 0 && fits(o, width))
  for (const { lane, items } of rows) for (const o of [...items].sort((a, b) => a.start - b.start)) {
    if (roomy(o)) continue
    numbers.set(o.id, listed.length + 1)
    const a = Math.floor(o.start + 1e-6) + 1, b = Math.max(a, Math.ceil(o.end - 1e-6))
    listed.push({ no: listed.length + 1, title: o.title || 'Untitled', about: `${lane.name}, ${a === b ? `page ${a}` : `pages ${a} to ${b}`}`, text: o.text, color: o.color })
  }
  const step = tickStep(ppp, 28)
  const out: { area: string; label: string }[] = []
  for (let r = 0; r < Math.max(1, rows.length); r += deep) for (let c = 0; c < cols; c++) {
    const from = c * span, to = from + span
    /** Left and width of a span, cut to this sheet. Null when it is elsewhere. */
    const at = (s: { start: number; end: number }) => s.start < to && s.end > from ? `left:${n(LANE_HEAD + (Math.max(s.start, from) - from) * ppp)}px;width:${n(Math.max(3, (Math.min(s.end, to) - Math.max(s.start, from)) * ppp - 1))}px` : null
    const wide = (s: { start: number; end: number }) => (Math.min(s.end, to) - Math.max(s.start, from)) * ppp
    const shown = rows.slice(r, r + deep), base = fixed + shown.length * rowH
    let html = ''
    for (let p = Math.ceil(from / step) * step; p < Math.min(to, pages); p += step) html += `<div class="t" style="left:${n(LANE_HEAD + (p - from) * ppp)}px;top:0;height:${n(base)}px">${p + 1}</div>`
    html += `<div class="r" style="top:0;height:${RULER}px"></div><div class="h" style="top:0;width:${LANE_HEAD}px">Pages</div>`
    let y = RULER
    if (acts.length) { for (const a of acts) { const s = at(a); if (s) html += `<div class="a" style="${s};top:${y}px;height:${ACT}px">${clean(a.label)}</div>` } y += ACT }
    for (const s of plan.scenes) { const b = at(s); if (b) html += `<div class="s" style="${b};${stock(s.color)};top:${y + 2}px;height:${SCENE - 4}px;line-height:${SCENE - 6}px">${wide(s) >= 9 + s.number.length * 5 ? clean(wide(s) > 60 ? `${s.number}. ${s.label}` : s.number) : ''}</div>` }
    html += `<div class="h" style="top:${y}px;width:${LANE_HEAD}px">Script</div><div class="r" style="top:${y}px;height:${SCENE}px"></div>`
    shown.forEach((row, i) => {
      const top = fixed + i * rowH, first = !i || shown[i - 1].lane !== row.lane
      let tall = 1
      while (shown[i + tall]?.lane === row.lane) tall++
      if (first) html += `<div class="h" style="${stock(row.lane.color)};top:${n(top)}px;width:${LANE_HEAD}px;height:${n(rowH * tall - 1)}px"><span>${clean(row.lane.name)}</span></div>`
      if (shown[i + 1]?.lane !== row.lane) html += `<div class="r" style="top:${n(top)}px;height:${n(rowH)}px"></div>`
      for (const o of row.items) {
        const b = at(o)
        if (!b) continue
        const no = numbers.get(o.id), title = o.title || 'Untitled'
        const words = no ? `<span class="no" style="font-size:${LEAST}pt">${no}</span>` : !fits(o, wide(o)) ? '' : `<b>${clean(title)}</b>${o.text && rowH >= 30 && wordsFit(title, (wide(o) - 12) * PT, type * 1.3, type, true) ? `<i>${clean(o.text.replace(/\s+/g, ' '))}</i>` : ''}`
        html += `<div class="o" style="${b};${stock(o.color)};top:${n(top + 2)}px;height:${n(rowH - 4)}px;font-size:${type}pt${no ? ';padding:1px 0' : ''}">${words}</div>`
      }
    })
    if (plan.target > from && plan.target <= to) html += `<div class="g" style="left:${n(LANE_HEAD + (plan.target - from) * ppp)}px;top:0;height:${n(base)}px"></div>`
    out.push({ area: html, label: cols > 1 || rows.length > deep ? `Pages ${from + 1} to ${Math.min(to, pages)}` : '' })
  }
  return sheets(`${plan.title}: outline`, 'Items in full', out, OUTLINE, listed, ...size)
}
