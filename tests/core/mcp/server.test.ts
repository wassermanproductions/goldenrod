import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { handle, TOOLS } from '../../../mcp/server'

let dir: string, script: string
const raw = async (name: string, args: object = {}) => (await handle({ id: 1, method: 'tools/call', params: { name, arguments: { script, ...args } } }) as any).result
const call = async (name: string, args: object = {}) => {
  const r = await raw(name, args)
  if (r.isError) throw new Error(r.content[0].text)
  return JSON.parse(r.content[0].text)
}
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'goldenrod-mcp-'))
  script = join(dir, 'test.goldenrod')
  await call('create_script', { title: 'Harbour Lights' })
  await call('insert_elements', { elements: [
    { type: 'scene', text: 'int. pier office - night' }, { type: 'action', text: 'Rain on tin.' },
    { type: 'character', text: 'mara' }, { type: 'dialogue', text: 'He was here.' },
    { type: 'scene', text: 'EXT. PIER - DAWN' }, { type: 'action', text: 'Nobody.' }] })
})
describe('mcp server', () => {
  it('speaks the protocol', async () => {
    expect((await handle({ id: 1, method: 'initialize', params: {} }) as any).result.serverInfo.name).toBe('goldenrod')
    expect((await handle({ id: 2, method: 'tools/list' }) as any).result.tools).toHaveLength(TOOLS.length)
    expect(await handle({ method: 'notifications/initialized' })).toBeNull()
    expect((await handle({ id: 3, method: 'nope' }) as any).error.code).toBe(-32601)
  })
  it('reads, edits, numbers, moves and omits scenes', async () => {
    let list = (await call('list_scenes')).filter((s: any) => s.heading)
    expect(list.map((s: any) => s.heading)).toEqual(['INT. PIER OFFICE - NIGHT', 'EXT. PIER - DAWN'])
    await call('set_scene_card', { scene: list[0].id, summary: 'Mara finds the ledger.' })
    await call('move_scene', { scene: list[1].id, before: list[0].id })
    list = (await call('list_scenes')).filter((s: any) => s.heading)
    expect(list[1].summary).toBe('Mara finds the ledger.')
    await call('number_scenes')
    await call('omit_scene', { scene: list[1].id })
    expect(await call('search', { query: 'He was here' })).toHaveLength(0)
    await call('omit_scene', { scene: list[1].id, restore: true })
    const [hit] = await call('search', { query: 'he was here' })
    await call('update_element', { id: hit.id, text: 'He was never here.' })
    expect((await call('search', { query: 'never' }))[0].type).toBe('dialogue')
    await call('delete_elements', { ids: [hit.id] })
    expect(await call('search', { query: 'never' })).toHaveLength(0)
    expect(existsSync(script + '.bak')).toBe(true)
  })
  it('runs every read-only tool and every report', async () => {
    for (const t of ['get_overview', 'read_script', 'list_beats', 'list_notes', 'check_format', 'list_templates']) await call(t)
    for (const report of (TOOLS.find(t => t.name === 'get_report')!.props.report as any).enum) expect((await call('get_report', { report })).columns).toBeTruthy()
    await call('add_beat', { title: 'Midpoint', page: 55 }); await call('add_note', { text: 'Check tide tables' })
    expect((await call('list_beats'))[0].title).toBe('Midpoint')
  })
  it('exports and re-imports without overwriting anything', async () => {
    for (const format of ['fdx', 'fountain', 'docx', 'txt']) {
      const output = join(dir, 'out.' + format)
      await call('export_script', { format, output })
      expect((await raw('export_script', { format, output })).isError).toBe(true)
      const again = join(dir, format + '.goldenrod')
      await call('import_script', { source: output, script: again })
      expect(readFileSync(again, 'utf8')).toContain('He was here.')
    }
  })
  it('refuses bad paths and leaves a corrupt file alone', async () => {
    expect((await raw('list_scenes', { script: 'relative.goldenrod' })).isError).toBe(true)
    expect((await raw('list_scenes', { script: join(dir, 'x.txt') })).isError).toBe(true)
    writeFileSync(script, '{oops')
    expect((await raw('number_scenes')).isError).toBe(true)
    expect(readFileSync(script, 'utf8')).toBe('{oops')
  })
})
