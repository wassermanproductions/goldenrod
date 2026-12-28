/** One door in, one door out: every file format the app can open or save. */
import { printing, normalizeDocument, liveTextOf, uid, type ScriptDocument } from '../model'
import { renumberScenes } from '../numbering'
import { characterName, collectSmart } from '../smart'
import { exportCorkBoard, isCorkBoard, parseCorkBoard } from './corkboard'
import { parseDocx, serializeDocx } from './docx'
import { isFdr, parseFdr } from './fdr'
import { parseFdx, serializeFdx } from './fdx'
import { looksLikeFountain, parseFountain, serializeFountain } from './fountain'
import { serializeHtml } from './html'
import { importPdf, setPdfWorker } from './pdf'
import { serializeRtf } from './rtf'
import { parseText, serializeText } from './text'

export { exportCorkBoard, importPdf, parseCorkBoard, parseDocx, parseFdr, parseFdx, parseFountain, parseText, serializeDocx, serializeFdx, serializeFountain, serializeHtml, serializeRtf, serializeText, setPdfWorker }

export type ExportFormat = 'fdx' | 'fountain' | 'txt' | 'docx' | 'rtf' | 'html' | 'corkboard' | 'csv-dialogue'

export const EXPORTS: { id: ExportFormat; label: string; ext: string; blurb: string }[] = [
  { id: 'fdx', label: 'Screenplay exchange (.fdx)', ext: 'fdx', blurb: 'Opens in most professional screenwriting and scheduling software, with notes, tags and revisions.' },
  { id: 'fountain', label: 'Fountain', ext: 'fountain', blurb: 'Plain-text screenplay markup you can read and edit anywhere.' },
  { id: 'docx', label: 'Word document', ext: 'docx', blurb: 'Formatted pages with a paragraph style for every element.' },
  { id: 'rtf', label: 'Rich text', ext: 'rtf', blurb: 'Formatted text for any word processor.' },
  { id: 'txt', label: 'Plain text', ext: 'txt', blurb: 'Standard screenplay columns using spaces.' },
  { id: 'html', label: 'Web page', ext: 'html', blurb: 'One readable page to share or post online.' },
  { id: 'corkboard', label: 'Cork Board project', ext: 'json', blurb: 'Scenes become index cards, acts become columns.' },
  { id: 'csv-dialogue', label: 'Dialogue spreadsheet', ext: 'csv', blurb: 'Every line of dialogue by scene and character, for dubbing or casting sides.' },
]

export function exportFile(full: ScriptDocument, format: ExportFormat): string | Uint8Array {
  // Only the two script formats have a place for outline text. Anywhere else it would read as part of the script.
  const doc = { ...full, elements: printing(full.elements) }
  switch (format) {
    case 'fdx': return serializeFdx(full)
    case 'fountain': return serializeFountain(full)
    case 'txt': return serializeText(doc)
    case 'docx': return serializeDocx(doc)
    case 'rtf': return serializeRtf(doc)
    case 'html': return serializeHtml(doc)
    case 'corkboard': return exportCorkBoard(doc)
    case 'csv-dialogue': return dialogueCsv(doc)
    default: throw new Error(`Goldenrod cannot export to "${String(format)}".`)
  }
}

function dialogueCsv(doc: ScriptDocument): string {
  const cell = (v: string) => {
    // A leading quote stops spreadsheets from running text as a formula.
    const s = /^[=+\-@\t\r]/.test(v) ? "'" + v : v
    return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const rows = [['#', 'Scene', 'Scene heading', 'Character', 'Extension', 'Direction', 'Dialogue']]
  let heading = '', number = '', ordinal = doc.numbering.start, who = '', extension = '', direction = '', n = 0
  for (const e of doc.elements) {
    const text = liveTextOf(e).trim()
    if (e.type === 'scene') { heading = text.toUpperCase(); number = e.scene?.number || String(ordinal); ordinal++; who = '' }
    else if (e.type === 'act') { heading = number = who = '' }
    else if (e.type === 'character') { who = characterName(text); extension = (text.match(/\([^()]*\)/g) ?? []).join(' '); direction = '' }
    else if (e.type === 'parenthetical') direction = text
    else if ((e.type === 'dialogue' || e.type === 'lyrics') && text) { rows.push([String(++n), number, heading, who, extension, direction, text]); direction = '' }
  }
  return '\uFEFF' + rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n'
}

// ---- Opening ---------------------------------------------------------------

/** Decode text of unknown encoding: byte-order marks, bare UTF-16, UTF-8, then Western single-byte. */
export function decodeText(bytes: Uint8Array): string {
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b)
  if (starts(0xef, 0xbb, 0xbf)) return new TextDecoder('utf-8').decode(bytes.subarray(3))
  if (starts(0xff, 0xfe)) return new TextDecoder('utf-16le').decode(bytes.subarray(2))
  if (starts(0xfe, 0xff)) return new TextDecoder('utf-16be').decode(bytes.subarray(2))
  const head = bytes.subarray(0, 2000)
  let even = 0, odd = 0
  head.forEach((b, i) => { if (!b) { if (i % 2) odd++; else even++ } })
  if (odd > head.length * 0.2 && even < head.length * 0.05) return new TextDecoder('utf-16le').decode(bytes)
  if (even > head.length * 0.2 && odd < head.length * 0.05) return new TextDecoder('utf-16be').decode(bytes)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { return new TextDecoder('windows-1252').decode(bytes) }
}

const OPENABLE = 'Goldenrod opens .fdx, .fdr, .fountain, .docx, .pdf, .txt and Cork Board files.'

export async function importFile(name: string, bytes: Uint8Array): Promise<ScriptDocument> {
  const file = name.split(/[\\/]/).pop() ?? name
  const ext = (file.match(/\.([^.]+)$/)?.[1] ?? '').toLowerCase()
  const doc = await read(ext, bytes)
  if (doc.native) return doc.doc
  const out = keepNumbers(doc.doc)
  const { characterCounts: _counts, ...smart } = collectSmart(out)
  const stem = file.replace(/\.[^.]+$/, '').replace(/[_\s]+/g, ' ').trim()
  const named = out.titlePage.title.trim() || (out.title && out.title !== 'Untitled Screenplay')
  return { ...out, id: uid('d'), title: named ? out.title : stem || out.title, smart }
}

/**
 * Scene numbers that came with a script are what its paperwork refers to. When counting from the first
 * one would not give the same numbers, or a scene was already omitted, they are locked, so nothing renumbers them.
 */
function keepNumbers(doc: ScriptDocument): ScriptDocument {
  const numbers = (list: ScriptDocument['elements']) => list.filter(e => e.type === 'scene').map(e => e.scene?.number ?? '')
  const had = numbers(doc.elements), first = had.find(Boolean)
  if (doc.numbering.locked || !first) return doc
  const start = /^[1-9]\d{0,4}$/.test(first) ? Number(first) : 1
  const counted = { ...doc, numbering: { ...doc.numbering, start } }
  const omitted = doc.elements.some(e => e.type === 'scene' && e.scene?.number && (e.scene.omitted || /^OMIT(?:TED)?$/i.test(liveTextOf(e).trim())))
  if (!omitted && numbers(renumberScenes(counted)).every((n, i) => n === had[i])) return counted
  return { ...doc, numbering: { ...doc.numbering, locked: true } }
}

async function read(ext: string, bytes: Uint8Array): Promise<{ doc: ScriptDocument; native?: boolean }> {
  if (!bytes.length) throw new Error('This file is empty.')
  const sig = String.fromCharCode(...bytes.subarray(0, 1024))
  if (ext === 'fdr' || isFdr(bytes)) return { doc: parseFdr(bytes) }
  if (sig.includes('%PDF-')) return { doc: await importPdf(bytes) }
  if (ext === 'pdf') throw new Error('This PDF is damaged and could not be opened.')
  if (sig.startsWith('PK\u0003\u0004') || sig.startsWith('PK\u0005\u0006')) {
    if (ext === 'docx' || ext === 'docm' || ext === 'dotx' || hasEntry(bytes, 'word/document.xml')) return { doc: parseDocx(bytes) }
    throw new Error(`This kind of file cannot be opened. ${OPENABLE}`)
  }
  if (sig.startsWith('\u00d0\u00cf\u0011\u00e0')) {
    if (hasEntry(bytes, 'E\u0000n\u0000c\u0000r\u0000y\u0000p\u0000t\u0000e\u0000d')) throw new Error('This document is password protected. Remove the password and try again.')
    throw new Error('This is an older Word document or a protected one. Save it as .docx without a password, then open it here.')
  }
  if (ext === 'docx') throw new Error('This Word document is damaged and could not be opened.')
  if (sig.startsWith('{\\rtf')) throw new Error('Rich text files cannot be opened directly. Save the file as .docx or plain text, then open it here.')

  const text = decodeText(bytes)
  const body = text.trimStart()
  if (!body) throw new Error('This file is empty.')
  if (/^<\?xml|^<FinalDraft[\s>]/.test(body) && /<FinalDraft[\s>]/.test(body)) return { doc: parseFdx(text) }
  if (ext === 'fdx' || ext === 'fdxt') return { doc: parseFdx(text) }
  if (/<script\b[^>]*id="corkboard-project"/.test(body)) return { doc: parseCorkBoard(text) }
  if (body.startsWith('{') && (ext === 'json' || ext === 'goldenrod' || /^\{\s*"/.test(body))) {
    let json: any
    try { json = JSON.parse(body) } catch { throw new Error('This file is damaged and could not be opened.') }
    if (isCorkBoard(json)) return { doc: parseCorkBoard(body) }
    return { doc: normalizeDocument(json), native: true }
  }
  if (ext === 'json' || ext === 'goldenrod') throw new Error('This file is damaged and could not be opened.')
  if (/^<(?:\?xml|!doctype|html)/i.test(body)) throw new Error(`Web pages and other XML files cannot be opened. ${OPENABLE}`)
  // Binary data that slipped through: too many control characters to be writing.
  const sample = text.slice(0, 4000)
  if ((sample.match(/[\u0000-\u0008\u000e-\u001f\ufffd]/g)?.length ?? 0) > sample.length * 0.05) throw new Error(`This kind of file cannot be opened. ${OPENABLE}`)
  if (ext === 'fountain' || ext === 'spmd' || ext === 'ftn') return { doc: parseFountain(text) }
  if (ext === 'md' || ext === 'markdown') return { doc: looksLikeFountain(text) ? parseFountain(text) : parseText(text) }
  return { doc: parseText(text) }
}

function hasEntry(bytes: Uint8Array, name: string): boolean {
  const want = [...name].map(c => c.charCodeAt(0))
  outer: for (let i = bytes.indexOf(want[0]); i >= 0; i = bytes.indexOf(want[0], i + 1)) {
    for (let k = 1; k < want.length; k++) if (bytes[i + k] !== want[k]) continue outer
    return true
  }
  return false
}
