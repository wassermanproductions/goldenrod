/** The first page of real print output, scaled to fit. What you see is what the PDF contains. */
import { useEffect, useRef, useState } from 'react'
import type { ScriptDocument } from '@core/model'
import { printHtml, type PdfChoices } from '../files'

export function PrintPreview({ doc, choices, width, label }: { doc: ScriptDocument; choices: PdfChoices; width: number; label: string }) {
  const [html, setHtml] = useState('')
  const key = JSON.stringify(choices)
  const seq = useRef(0)
  useEffect(() => {
    const n = ++seq.current
    const t = setTimeout(() => { printHtml(choices, doc).then(h => { if (n === seq.current) setHtml(h.replace('</head>', '<style>html{overflow:hidden}</style></head>')) }, () => undefined) }, html ? 140 : 0)
    return () => clearTimeout(t)
  }, [doc, key])
  const scale = width / (doc.page.width * 96)
  return <div role="img" aria-label={label} style={{ width, height: doc.page.height * 96 * scale, overflow: 'hidden', borderRadius: 3, background: '#fff', boxShadow: 'var(--shadow-sm)', flex: 'none' }}>
    {html && <iframe title={label} aria-hidden="true" tabIndex={-1} sandbox="" srcDoc={html} style={{ width: doc.page.width * 96, height: doc.page.height * 96, border: 0, transform: `scale(${scale})`, transformOrigin: '0 0', pointerEvents: 'none', display: 'block', colorScheme: 'light' }} />}
  </div>
}
