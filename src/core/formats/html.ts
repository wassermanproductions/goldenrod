/** A single readable web page: no scripts, no outside resources. */
import { PRINTED_TYPES, styleOf } from '../model'
import type { Run, ScriptDocument, ScriptElement } from '../model'
import { blocksOf, htmlText, liveRuns } from './shared'

const hex = (c: string | undefined) => c && /^#[0-9a-f]{3,8}$/i.test(c) ? c : ''

function run(r: Run): string {
  const css = [hex(r.color) && `color:${hex(r.color)}`, hex(r.highlight) && `background:${hex(r.highlight)}`].filter(Boolean).join(';')
  let s = htmlText(r.text).replace(/\n/g, '<br>')
  if (r.s) s = `<s>${s}</s>`
  if (r.u) s = `<u>${s}</u>`
  if (r.i) s = `<em>${s}</em>`
  if (r.b) s = `<strong>${s}</strong>`
  return css ? `<span style="${css}">${s}</span>` : s
}

export function serializeHtml(doc: ScriptDocument): string {
  const tp = doc.titlePage
  let scene = 0
  const element = (e: ScriptElement): string => {
    const body = liveRuns(e).map(run).join('') || '<br>'
    const align = e.align ? ` style="text-align:${e.align === 'center' ? 'center' : e.align === 'right' ? 'right' : 'left'}"` : ''
    if (e.type === 'scene') {
      const n = doc.numbering.enabled && e.scene?.number ? `<span class="n">${htmlText(e.scene.number)}</span>` : ''
      return `<h2 class="scene" id="scene-${++scene}"${align}>${n}${body}</h2>`
    }
    if (e.type === 'act') return `<h1 class="act"${align}>${body}</h1>`
    if (e.custom) {
      const s = styleOf(doc, e), b = doc.styles[e.type]
      const css = [`text-align:${e.align ?? s.align}`, s.caps !== b.caps && `text-transform:${s.caps ? 'uppercase' : 'none'}`, s.bold !== b.bold && `font-weight:${s.bold ? 700 : 400}`,
        s.italic !== b.italic && `font-style:${s.italic ? 'italic' : 'normal'}`, s.underline !== b.underline && `text-decoration:${s.underline ? 'underline' : 'none'}`].filter(Boolean).join(';')
      return `<p class="${e.type}" style="${css}">${body}</p>`
    }
    return `<p class="${e.type}"${align}>${body}</p>`
  }
  const styles = PRINTED_TYPES.map(t => {
    const s = doc.styles[t]
    const css = [s.caps && 'text-transform:uppercase', s.bold && 'font-weight:700', s.italic && 'font-style:italic', s.underline && 'text-decoration:underline'].filter(Boolean).join(';')
    return css ? `.${t}{${css}}` : ''
  }).join('')
  const lines = (s: string) => htmlText(s).replace(/\n/g, '<br>')
  const cover = [tp.title && `<h1>${lines(tp.title)}</h1>`, tp.episode && `<p>${lines(tp.episode)}</p>`, tp.credit && `<p>${lines(tp.credit)}</p>`, tp.author && `<p>${lines(tp.author)}</p>`, tp.basedOn && `<p>${lines(tp.basedOn)}</p>`, tp.extra && `<p>${lines(tp.extra)}</p>`,
    ...[tp.draft, tp.date, tp.copyright, tp.contact].filter(Boolean).map(s => `<p class="foot">${lines(s)}</p>`)].filter(Boolean)
  const hasCover = !!(tp.title || tp.author || tp.episode || tp.extra)
  const body = blocksOf(doc.elements).map(b => b.kind === 'single' ? element(b.left[0])
    : `<div class="dual"><div>${b.left.map(element).join('\n')}</div><div>${b.right.map(element).join('\n')}</div></div>`).join('\n')
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${htmlText(doc.title)}</title>
<style>
:root{color-scheme:light dark;--paper:#fffdf8;--ink:#1d1a16;--desk:#ece7dc}
@media (prefers-color-scheme:dark){:root{--paper:#1c1a17;--ink:#ece6da;--desk:#121110}}
*{box-sizing:border-box}
body{margin:0;background:var(--desk);color:var(--ink);font:16px/1.25 "Courier Prime","Courier New",Courier,monospace}
main,header{max-width:61ch;margin:2rem auto;padding:3rem 3ch;background:var(--paper);box-sizing:content-box;overflow-wrap:break-word}
header{text-align:center;padding-block:8rem 3rem}header p{margin-top:1.25em}header .foot{text-align:left}
h1,h2{font:inherit;margin:0}p{margin:0;white-space:pre-wrap}h2{white-space:pre-wrap}
.scene{margin-top:2.5em;position:relative}.scene .n{position:absolute;right:100%;margin-right:1ch;opacity:.6}
.action,.general,.shot,.character{margin-top:1.25em}
.act{text-align:center;margin-top:2.5em}
.character{padding-left:20ch}.parenthetical{padding-left:15ch;max-width:41ch}
.dialogue,.lyrics{padding-left:10ch;max-width:46ch}
.transition{text-align:right;margin-top:1.25em}
.dual{display:grid;grid-template-columns:1fr 1fr;gap:3ch}
.dual .character{padding-left:6ch}.dual .parenthetical{padding-left:3ch}.dual .dialogue,.dual .lyrics{padding-left:0}
main>:first-child{margin-top:0}
${styles}
@media (max-width:600px){main,header{margin:0;padding:1.5rem 2ch}.character{padding-left:10ch}.parenthetical{padding-left:7ch}.dialogue,.lyrics{padding-left:4ch}.scene .n{position:static;margin-right:1ch}}
@media print{body{background:none}main,header{box-shadow:none;margin:0 auto;padding:0}header{break-after:page}.scene{break-after:avoid}}
</style>
</head>
<body>
${hasCover ? `<header>${cover.join('\n')}</header>\n` : ''}<main>
${body}
</main>
</body>
</html>
`
}
