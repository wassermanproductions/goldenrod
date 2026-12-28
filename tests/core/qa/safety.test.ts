/** What once lost or changed work without saying so. */
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { exportFile, importFile } from '@core/formats/index'
import { parseInline } from '@core/formats/fountain'
import { importPdf } from '@core/formats/pdf'
import { el, liveTextOf, newDocument, normalizeDocument, type ScriptDocument } from '@core/model'
import { renumberScenes } from '@core/numbering'
import { handle } from '../../../mcp/server'
import { DiskVersions, JsonFile, digest, isRecord } from '../../../src/main/storage'
import { makePdf } from '../formats/helpers'

const temp = () => fs.mkdtemp(join(tmpdir(), 'goldenrod-safety-'))
const bytes = (s: string | Uint8Array) => (typeof s === 'string' ? new TextEncoder().encode(s) : s)
const numbered = (...numbers: (string | undefined)[]) => newDocument({ title: 'Ledger', numbering: { enabled: true, left: true, right: true, locked: false, start: 1 },
  elements: numbers.flatMap((number, i) => [el('scene', `INT. ROOM ${i} - DAY`, { scene: number ? { number } : {} }), el('action', 'Rain.')]) })
/** The numbers after the editor has had its say. */
const kept = (d: ScriptDocument) => renumberScenes(d).filter(e => e.type === 'scene').map(e => e.scene?.number)

describe('scene numbers that came with a script', () => {
  for (const format of ['fdx', 'fountain', 'docx', 'txt'] as const)
    it(`stay as they are from .${format}`, async () => {
      const d = await importFile(`a.${format}`, bytes(exportFile(numbered('1', '2', '2A', '5'), format)))
      expect(kept(d)).toEqual(['1', '2', '2A', '5'])
      expect(d.numbering).toMatchObject({ enabled: true, locked: true })
    })
  it('are locked once a scene has been omitted', async () => {
    const d = numbered('1', '2', '3'); const at = d.elements.findIndex(e => e.scene?.number === '2')
    d.elements[at] = { ...d.elements[at], runs: [{ text: 'OMITTED' }] }
    expect((await importFile('a.fdx', bytes(exportFile(d, 'fdx')))).numbering.locked).toBe(true)
  })
  it('are only locked when counting would change them', async () => {
    const read = async (...n: (string | undefined)[]) => importFile('a.fdx', bytes(exportFile(numbered(...n), 'fdx')))
    expect((await read('1', '2', '3')).numbering.locked).toBe(false)
    const from = await read('7', '8', '9')
    expect(from.numbering).toMatchObject({ locked: false, start: 7 }); expect(kept(from)).toEqual(['7', '8', '9'])
    expect(kept(await read('1', undefined, '2'))).toEqual(['1', '1A', '2'])
  })
})

describe('damaged values', () => {
  it('do not stop a script from being exported', () => {
    const raw = { ...numbered('1'), beats: [{ id: 'b', title: 'Storm', text: '', color: 5, x: 0, y: 0, w: 1, h: 1, page: 'x', sceneId: 4 }, { id: 'c', title: 'Calm', page: 12 }], characters: [{ name: 'MARA', color: 7, highlight: 'yes' }] }
    const d = normalizeDocument(JSON.parse(JSON.stringify(raw)))
    expect(d.beats[0]).not.toHaveProperty('page'); expect(d.beats[1].page).toBe(12)
    expect(d.characters[0]).toEqual({ name: 'MARA' })
    expect(exportFile(d, 'fdx')).toContain('Storm')
  })
  it('do not freeze the app when they are endless markers', () => {
    const t = performance.now()
    expect(parseInline('*_'.repeat(200_000)).map(r => r.text).join('')).toHaveLength(400_000)
    expect(performance.now() - t).toBeLessThan(3000)
  })
})

describe('files on disk', () => {
  it('only count as changed when what is in them changed', async () => {
    const dir = await temp(), f = join(dir, 'a.goldenrod'), v = new DiskVersions()
    await fs.writeFile(f, 'mine'); await v.note(f, digest('mine'))
    await fs.utimes(f, new Date(), new Date(Date.now() + 60_000))
    expect(await v.changed(f)).toBe(false)
    await fs.writeFile(f, 'their')
    expect(await v.changed(f)).toBe(true)
    await fs.rm(dir, { recursive: true })
  })
  it('that cannot be read for a moment are not taken for missing', async () => {
    const dir = await temp(), f = join(dir, 'prefs.json')
    // A folder in its place fails to read on every system.
    await fs.mkdir(f)
    const store = new JsonFile<Record<string, unknown>>(f, () => ({}), v => (isRecord(v) ? v : null))
    expect(await store.get()).toEqual({})
    await fs.rmdir(f); await fs.writeFile(f, '{"theme":"night"}')
    expect(await store.get()).toEqual({ theme: 'night' })
    const other = new JsonFile<Record<string, unknown>>(f, () => ({}), v => (isRecord(v) ? v : null))
    await fs.rename(f, `${f}.away`); await fs.mkdir(f)
    await other.get(); await other.set({ theme: 'daylight' })
    expect((await fs.readdir(dir)).sort()).toEqual(['prefs.json', 'prefs.json.away', 'prefs.json.unread'])
    await fs.rm(dir, { recursive: true })
  })
})

describe('pdf pages', () => {
  const line = (n: number, text: string) => ({ x: 1.5, y: 1 + n / 6, text })
  const full = 'The rain keeps on for the whole of the long night and nobody'
  it('join a paragraph that runs over the page, and keep two apart', async () => {
    const head = [line(0, 'INT. SHED - NIGHT'), line(2, full), line(3, full.replace('nobody', 'stops.'))]
    const one = await importPdf(makePdf([head, [line(0, 'Everybody waits for the harbor lights to come back on again.')]]))
    expect(one.elements.filter(e => e.type === 'action')).toHaveLength(1)
    const two = await importPdf(makePdf([[line(0, 'INT. SHED - NIGHT'), line(2, full), line(3, 'stops it.')], [line(0, 'Everybody waits.')]]))
    expect(two.elements.filter(e => e.type === 'action')).toHaveLength(2)
  })
  it('with a single word are read, and with none say so', async () => {
    expect((await importPdf(makePdf([[line(0, 'Hi')]]))).elements.map(liveTextOf)).toEqual(['Hi'])
    await expect(importPdf(makePdf([[]]))).rejects.toThrow('has no text')
  })
})

describe('the agent server', () => {
  const call = async (name: string, args: unknown) => ((await handle({ id: 1, method: 'tools/call', params: { name, arguments: args } }) as any).result)
  it('answers nonsense instead of stopping', async () => {
    for (const m of [null, 5, 'x', []]) expect((await handle(m as any) as any).error.code).toBe(-32600)
  })
  it('refuses wrong values before they reach a script', async () => {
    const dir = await temp(), script = join(dir, 'a.goldenrod')
    await call('create_script', { script, title: 'Ledger' })
    const before = await fs.readFile(script, 'utf8')
    for (const [name, args, why] of [
      ['add_beat', { title: 'Storm', page: 'x' }, 'page'], ['add_beat', { title: 5 }, 'title'], ['add_note', { text: ['a'] }, 'text'], ['get_report', { report: 'constructor' }, 'report'],
      ['insert_elements', { elements: 'x' }, 'elements'], ['insert_elements', { elements: [{ type: 'action' }] }, 'type and text'], ['delete_elements', { ids: [4] }, 'ids'], ['read_script', { from: 'x' }, 'from'],
    ] as const) {
      const r = await call(name, { script, ...args })
      expect(r.isError, name).toBe(true); expect(r.content[0].text).toContain(why)
    }
    expect((await call('create_script', { script: 5 })).content[0].text).toContain('`script` must be text')
    expect(await fs.readFile(script, 'utf8')).toBe(before)
    expect((await call('add_beat', { script, title: 'Storm', page: 12, color: null })).isError).toBeUndefined()
    await fs.rm(dir, { recursive: true })
  })
})
