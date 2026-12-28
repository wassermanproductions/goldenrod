/**
 * Goldenrod MCP server: read and edit .goldenrod scripts headlessly over stdio.
 * Bundled by `npm run build:mcp` into the single dependency-free file mcp/goldenrod-mcp.mjs.
 */
import { randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, isAbsolute, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { checkFormat } from '../src/core/check'
import { exportFile, importFile, type ExportFormat } from '../src/core/formats/index'
import { layoutScript } from '../src/core/layout'
import { ELEMENT_TYPES, type ElementType, type ScriptDocument, el, liveTextOf, newDocument, normalizeDocument, uid } from '../src/core/model'
import { moveScene, omitScene, renumberScenes, restoreScene, sceneList } from '../src/core/numbering'
import * as reports from '../src/core/reports'
import { TEMPLATES } from '../src/core/templates'

const VERSION = '1.0.0'
type Args = Record<string, any>
interface Tool { name: string; description: string; props: Record<string, object>; required?: string[]; run(a: Args): unknown }

const str = (description: string) => ({ type: 'string', description })
const num = (description: string) => ({ type: 'integer', description })
const SCRIPT = { script: str('Absolute path to a .goldenrod file. Defaults to GOLDENROD_SCRIPT.') }

function scriptPath(a: Args): string {
  const p = a.script ?? process.env.GOLDENROD_SCRIPT
  if (!p) throw new Error('Pass `script` (absolute path) or set GOLDENROD_SCRIPT.')
  if (!isAbsolute(p)) throw new Error('`script` must be an absolute path.')
  if (extname(p) !== '.goldenrod') throw new Error('`script` must be a .goldenrod file. Use import_script to convert other formats.')
  return p
}
const load = (a: Args) => normalizeDocument(JSON.parse(readFileSync(scriptPath(a), 'utf8')))
function writeAtomic(name: string, data: string | Uint8Array) {
  // Write through links, and keep the permissions of the file being replaced.
  const old = existsSync(name)
  const path = old ? realpathSync(name) : name
  const tmp = join(dirname(path), `.${randomBytes(6).toString('hex')}.tmp`)
  try {
    writeFileSync(tmp, data, old ? { mode: statSync(path).mode & 0o777 } : {})
    renameSync(tmp, path)
  } catch (e) { rmSync(tmp, { force: true }); throw e }
}
function save(a: Args, doc: ScriptDocument) {
  const p = scriptPath(a)
  if (existsSync(p)) copyFileSync(p, p + '.bak')
  writeAtomic(p, JSON.stringify({ ...doc, updatedAt: new Date().toISOString() }, null, 1))
}
/** Load, change, save. */
const edit = (a: Args, fn: (d: ScriptDocument) => { doc: ScriptDocument; result: unknown }) => {
  const { doc, result } = fn(load(a))
  save(a, doc)
  return result
}
const target = (p: string, ext?: string) => {
  if (!isAbsolute(p)) throw new Error('Output path must be absolute.')
  if (existsSync(p)) throw new Error(`${p} already exists. Choose a new name.`)
  if (ext && extname(p) !== ext) throw new Error(`Output path must end in ${ext}.`)
  return resolve(p)
}
const view = (doc: ScriptDocument, i: number) => {
  const e = doc.elements[i]
  return { id: e.id, type: e.type, ...(typeof e.outline === 'number' ? { level: e.outline } : {}), ...(e.custom ? { name: e.custom } : {}), text: liveTextOf(e), ...(e.scene?.number ? { number: e.scene.number } : {}), ...(e.dual ? { dual: e.dual } : {}) }
}
const at = (doc: ScriptDocument, id: string) => {
  const i = doc.elements.findIndex(e => e.id === id)
  if (i < 0) throw new Error(`No element with id ${id}.`)
  return i
}
const scenes = (doc: ScriptDocument) => sceneList(doc, layoutScript(doc))
const sceneOf = (doc: ScriptDocument, id: string) => {
  const s = scenes(doc).find(x => x.id === id || (x.number && x.number === id))
  if (!s) throw new Error(`No scene with id or number ${id}.`)
  return s
}
const CAPS = new Set<ElementType>(['scene', 'character', 'transition', 'shot', 'act'])
const make = (x: { type: ElementType; text: string; level?: number }) => {
  if (!ELEMENT_TYPES.includes(x?.type) || typeof x.text !== 'string') throw new Error(`Each element needs a type (${ELEMENT_TYPES.join(', ')}) and text.`)
  const level = x.type === 'outline' && [1, 2, 3].includes(x.level!) ? { outline: x.level as 1 | 2 | 3 } : {}
  return el(x.type, CAPS.has(x.type) ? x.text.toUpperCase() : x.text, x.type === 'scene' ? { scene: {} } : level)
}
const LEVEL = { type: 'integer', minimum: 1, maximum: 3, description: 'Heading level, for outline elements only. Outline text is written among the lines of the script and never prints.' }
const ELEMENTS = { type: 'array', description: 'Elements in reading order.', items: { type: 'object', required: ['type', 'text'],
  properties: { type: { type: 'string', enum: ELEMENT_TYPES }, text: { type: 'string' }, level: LEVEL } } }
const REPORTS: Record<string, (d: ScriptDocument, l: ReturnType<typeof layoutScript>) => unknown> = {
  scene: reports.sceneReport, location: reports.locationReport, character: reports.characterReport, cast: reports.castReport,
  notes: reports.notesReport, tags: reports.tagsReport, script: reports.scriptReport, statistics: reports.statistics,
}

export const TOOLS: Tool[] = [
  { name: 'list_templates', description: 'List script and story-structure templates.', props: {},
    run: () => TEMPLATES.map(({ id, name, group, blurb }) => ({ id, name, group, blurb })) },
  { name: 'create_script', description: 'Create a new .goldenrod script, optionally from a template.', props: { ...SCRIPT, title: str('Title'), template: str('Template id') },
    run: a => {
      const p = target(scriptPath(a), '.goldenrod')
      const t = a.template ? TEMPLATES.find(x => x.id === a.template) : null
      if (a.template && !t) throw new Error(`No template ${a.template}.`)
      const doc = t ? t.create() : newDocument()
      if (a.title) { doc.title = a.title; doc.titlePage = { ...doc.titlePage, title: a.title } }
      writeAtomic(p, JSON.stringify(doc, null, 1))
      return { created: p, title: doc.title }
    } },
  { name: 'import_script', description: 'Convert an .fdx, .fdr, .fountain, .pdf, .docx, .txt or Cork Board .json file into a new .goldenrod script.', props: { ...SCRIPT, source: str('Absolute path of the file to import') }, required: ['source'],
    run: async a => {
      const p = target(scriptPath(a), '.goldenrod')
      const doc = await importFile(a.source, new Uint8Array(readFileSync(a.source)))
      writeAtomic(p, JSON.stringify(doc, null, 1))
      return { created: p, title: doc.title, elements: doc.elements.length }
    } },
  { name: 'export_script', description: 'Export to fdx, fountain, txt, docx, rtf, html or corkboard.', props: { ...SCRIPT, format: str('fdx | fountain | txt | docx | rtf | html | corkboard'), output: str('Absolute path of the new file') }, required: ['format', 'output'],
    run: a => { const p = target(a.output); writeAtomic(p, exportFile(load(a), a.format as ExportFormat)); return { exported: p } } },
  { name: 'get_overview', description: 'Title, page count, scenes, characters and statistics.', props: SCRIPT,
    run: a => { const d = load(a); const l = layoutScript(d); return { title: d.title, pages: l.pages.length, elements: d.elements.length, scenes: sceneList(d, l).length, statistics: reports.statistics(d, l).summary } } },
  { name: 'list_scenes', description: 'Every scene with id, number, heading, page, length, characters and summary.', props: SCRIPT,
    run: a => scenes(load(a)).map(({ firstElementIndex, lastElementIndex, ...s }) => s) },
  { name: 'read_scene', description: 'The elements of one scene.', props: { ...SCRIPT, scene: str('Scene id or number') }, required: ['scene'],
    run: a => { const d = load(a); const s = sceneOf(d, a.scene); const out = []; for (let i = s.firstElementIndex; i <= s.lastElementIndex; i++) out.push(view(d, i)); return out } },
  { name: 'read_script', description: 'A slice of the script as elements.', props: { ...SCRIPT, from: num('First element index (default 0)'), count: num('How many (default 200, max 1000)') },
    run: a => { const d = load(a); const from = Math.max(0, a.from ?? 0); const end = Math.min(d.elements.length, from + Math.min(1000, a.count ?? 200)); const out = []; for (let i = from; i < end; i++) out.push(view(d, i)); return { total: d.elements.length, from, elements: out } } },
  { name: 'search', description: 'Find text in the script.', props: { ...SCRIPT, query: str('Text to find, case-insensitive') }, required: ['query'],
    run: a => { const d = load(a); const q = String(a.query).toLowerCase(); return d.elements.map((_, i) => view(d, i)).filter(e => e.text.toLowerCase().includes(q)).slice(0, 200) } },
  { name: 'insert_elements', description: 'Insert elements after a given element, or at the end.', props: { ...SCRIPT, after: str('Element id; omit to append'), elements: ELEMENTS }, required: ['elements'],
    run: a => edit(a, d => { const fresh = (a.elements as any[]).map(make); const i = a.after ? at(d, a.after) + 1 : d.elements.length; return { doc: { ...d, elements: [...d.elements.slice(0, i), ...fresh, ...d.elements.slice(i)] }, result: { ids: fresh.map(e => e.id) } } }) },
  { name: 'update_element', description: 'Replace the text and/or type of one element. Inline formatting on it is reset when the text changes.', props: { ...SCRIPT, id: str('Element id'), text: str('New text'), type: { type: 'string', enum: ELEMENT_TYPES }, level: LEVEL }, required: ['id'],
    run: a => edit(a, d => { const i = at(d, a.id); const old = d.elements[i]; const m = make({ type: a.type ?? old.type, text: a.text ?? liveTextOf(old), level: a.level ?? (a.type && a.type !== old.type ? undefined : old.outline as number) }); const e = { ...old, type: m.type, outline: m.outline ?? (m.type === old.type && a.level === undefined ? old.outline : undefined), custom: m.type === old.type ? old.custom : undefined, runs: a.text === undefined ? old.runs : m.runs, ...(a.text !== undefined && old.alts ? { alts: old.alts.map((x, j) => (j === (old.altIndex ?? 0) ? m.runs : x)) } : {}), ...(m.type === 'scene' ? { scene: old.scene ?? {} } : {}) }; return { doc: { ...d, elements: d.elements.map((x, j) => (j === i ? e : x)) }, result: { id: e.id } } }) },
  { name: 'delete_elements', description: 'Delete elements by id.', props: { ...SCRIPT, ids: { type: 'array', items: { type: 'string' } } }, required: ['ids'],
    run: a => edit(a, d => { const ids = new Set<string>(a.ids); for (const id of ids) at(d, id); const elements = d.elements.filter(e => !ids.has(e.id)); return { doc: { ...d, elements: elements.length ? elements : [el('scene', '', { scene: {} })] }, result: { deleted: ids.size } } }) },
  { name: 'set_scene_card', description: "Set a scene's title, summary or color.", props: { ...SCRIPT, scene: str('Scene id or number'), title: str('Card title'), summary: str('Summary'), color: str('CSS hex color') }, required: ['scene'],
    run: a => edit(a, d => { const s = sceneOf(d, a.scene); const patch = Object.fromEntries(['title', 'summary', 'color'].filter(k => a[k] !== undefined).map(k => [k, a[k]])); return { doc: { ...d, elements: d.elements.map(e => (e.id === s.id ? { ...e, scene: { ...e.scene, ...patch } } : e)) }, result: { id: s.id } } }) },
  { name: 'move_scene', description: 'Move a scene before another scene, or to the end.', props: { ...SCRIPT, scene: str('Scene id or number'), before: str('Scene id or number; omit for the end') }, required: ['scene'],
    run: a => edit(a, d => ({ doc: { ...d, elements: moveScene(d.elements, sceneOf(d, a.scene).id, a.before ? sceneOf(d, a.before).id : null) }, result: { moved: a.scene } })) },
  { name: 'omit_scene', description: 'Omit a scene (its number is kept) or restore it.', props: { ...SCRIPT, scene: str('Scene id or number'), restore: { type: 'boolean' } }, required: ['scene'],
    run: a => edit(a, d => { const s = sceneOf(d, a.scene); return { doc: { ...d, elements: a.restore ? restoreScene(d.elements, s.id) : omitScene(d.elements, s.id) }, result: { id: s.id } } }) },
  { name: 'number_scenes', description: 'Number scenes. Locked scripts give new scenes A/B numbers.', props: SCRIPT,
    run: a => edit(a, d => { const n = { ...d, numbering: { ...d.numbering, enabled: true } }; const doc = { ...n, elements: renumberScenes(n) }; return { doc, result: scenes(doc).map(s => ({ number: s.number, heading: s.heading })) } }) },
  { name: 'add_beat', description: 'Add a card to the beat board.', props: { ...SCRIPT, title: str('Title'), text: str('Body'), color: str('CSS hex color'), page: num('Target page') }, required: ['title'],
    run: a => edit(a, d => { const n = d.beats.length; const beat = { id: uid('b'), title: a.title, text: a.text ?? '', color: a.color ?? '#e0a526', x: 60 + (n % 5) * 248, y: 60 + Math.floor(n / 5) * 178, w: 220, h: 150, ...(a.page ? { page: a.page } : {}) }; return { doc: { ...d, beats: [...d.beats, beat] }, result: { id: beat.id } } }) },
  { name: 'list_beats', description: 'Every beat board card.', props: SCRIPT, run: a => load(a).beats.map(({ image, ...b }) => ({ ...b, hasImage: !!image })) },
  { name: 'add_note', description: 'Add a general ScriptNote.', props: { ...SCRIPT, title: str('Title'), text: str('Note'), category: str('Category') }, required: ['text'],
    run: a => edit(a, d => { const now = new Date().toISOString(); const note = { id: uid('n'), title: a.title ?? '', text: a.text, category: a.category ?? 'General', color: '#e0a526', author: d.author, createdAt: now, updatedAt: now, resolved: false, general: true }; return { doc: { ...d, notes: [...d.notes, note] }, result: { id: note.id } } }) },
  { name: 'list_notes', description: 'Every ScriptNote.', props: SCRIPT, run: a => load(a).notes },
  { name: 'get_report', description: 'Production report as rows.', props: { ...SCRIPT, report: { type: 'string', enum: Object.keys(REPORTS) } }, required: ['report'],
    run: a => { const r = Object.hasOwn(REPORTS, a.report) ? REPORTS[a.report] : null; if (!r) throw new Error(`No report ${a.report}.`); const d = load(a); return r(d, layoutScript(d)) } },
  { name: 'check_format', description: 'Formatting problems in the script.', props: SCRIPT, run: a => checkFormat(load(a)).map(({ fix, ...i }) => i) },
]

/** Say plainly what is wrong with an argument, before it reaches the script. */
function checked(name: string, v: any, s: any): void {
  const fail = (what: string) => { throw new Error(`\`${name}\` must be ${what}.`) }
  if (s.enum && !s.enum.includes(v)) fail(`one of ${s.enum.join(', ')}`)
  if (s.type === 'string' && typeof v !== 'string') fail('text')
  if (s.type === 'boolean' && typeof v !== 'boolean') fail('true or false')
  if (s.type === 'integer' && (!Number.isInteger(v) || v < (s.minimum ?? 0) || v > (s.maximum ?? Infinity))) fail(s.maximum ? `a whole number from ${s.minimum} to ${s.maximum}` : 'a whole number')
  if (s.type === 'array') { if (!Array.isArray(v)) fail('a list'); v.forEach((x: unknown, i: number) => checked(`${name}[${i}]`, x, s.items)) }
  if (s.type === 'object') {
    if (!v || typeof v !== 'object' || Array.isArray(v)) fail('an object')
    for (const k of s.required ?? []) if (v[k] === undefined) fail(`an object with ${s.required.join(' and ')}`)
    for (const [k, x] of Object.entries(s.properties ?? {})) if (v[k] !== undefined) checked(`${name}.${k}`, v[k], x)
  }
}

type Msg = { id?: unknown; method?: string; params?: any }
export async function handle(m: Msg): Promise<object | null> {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } }
  const ok = (result: unknown) => ({ jsonrpc: '2.0', id: m.id, result })
  if (m.id === undefined) return null
  switch (m.method) {
    case 'initialize': return ok({ protocolVersion: m.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'goldenrod', version: VERSION } })
    case 'ping': return ok({})
    case 'tools/list': return ok({ tools: TOOLS.map(t => ({ name: t.name, description: t.description, inputSchema: { type: 'object', properties: t.props, required: t.required ?? [] } })) })
    case 'tools/call': {
      const tool = TOOLS.find(t => t.name === m.params?.name)
      if (!tool) return { jsonrpc: '2.0', id: m.id, error: { code: -32602, message: `Unknown tool ${m.params?.name}` } }
      try {
        const given = m.params.arguments ?? {}
        if (typeof given !== 'object' || Array.isArray(given)) throw new Error('Arguments must be an object.')
        // A null means the same as leaving it out.
        const a: Args = Object.fromEntries(Object.entries(given).filter(([, v]) => v !== null))
        for (const k of tool.required ?? []) if (a[k] === undefined) throw new Error(`Missing argument: ${k}`)
        for (const [k, s] of Object.entries(tool.props)) if (a[k] !== undefined) checked(k, a[k], s)
        return ok({ content: [{ type: 'text', text: JSON.stringify(await tool.run(a), null, 1) }] })
      } catch (e) { return ok({ isError: true, content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }] }) }
    }
    default: return { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } }
  }
}

if (!process.env.VITEST) {
  // One at a time, so two edits to the same file never overlap.
  let queue: Promise<void> = Promise.resolve()
  createInterface({ input: process.stdin }).on('line', line => {
    if (!line.trim()) return
    queue = queue.then(async () => {
      let msg: Msg
      try { msg = JSON.parse(line) } catch { process.stdout.write('{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}\n'); return }
      const reply = await handle(msg)
      if (reply) process.stdout.write(JSON.stringify(reply) + '\n')
    })
  })
}
