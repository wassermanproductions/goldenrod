import { describe, expect, it } from 'vitest'
import { exportFile, importFile } from '@core/formats'
import { liveTextOf } from '@core/model'
import { oldScript } from '../../fixtures/fdr'

const read = (d: Awaited<ReturnType<typeof importFile>>) => d.elements.map(e => [e.type, liveTextOf(e)])

describe('.fdr import', () => {
  it('reads elements, accents, formatting and the title page', async () => {
    const d = await importFile('Old Script.fdr', oldScript())
    expect(read(d)).toEqual([
      ['scene', 'Int. Lamp Room - Night'], ['action', 'Oren winds the clock. It isn’t his.'], ['character', 'OREN'], ['parenthetical', '(quietly)'],
      ['dialogue', 'Eleven minutes.'], ['transition', 'cut to:'], ['scene', 'EXT. GALLERY RAIL - DAWN'], ['action', 'Gulls.'],
    ])
    expect(d.elements[1].runs.filter(r => r.b).map(r => r.text)).toEqual(['Oren'])
    expect(d.elements[1].runs.filter(r => r.i && r.u).map(r => r.text)).toEqual(['the'])
    expect([d.titlePage.title, d.titlePage.author, d.title]).toEqual(['THE LONG WATCH', 'Ines Valdar', 'THE LONG WATCH'])
  })
  it('goes on to .fdx unchanged', async () => {
    const d = await importFile('a.fdr', oldScript())
    const back = await importFile('a.fdx', new TextEncoder().encode(exportFile(d, 'fdx') as string))
    expect(read(back)).toEqual(read(d))
  })
  it('is known by its contents, whatever it is called', async () => {
    expect((await importFile('renamed.txt', oldScript())).elements).toHaveLength(8)
  })
  it('explains itself when a file is damaged, and never hangs', async () => {
    const good = oldScript()
    await expect(importFile('a.fdr', new TextEncoder().encode('not a script at all'))).rejects.toThrow('.fdr file could not be read')
    await expect(importFile('a.fdr', good.slice(0, 60))).rejects.toThrow('.fdr')
    const t0 = performance.now()
    let seed = 7
    const rand = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    for (let i = 0; i < 400; i++) {
      const bad = good.slice(0, i % 3 ? good.length : 60 + rand(good.length - 60))
      for (let k = 0; k < 1 + i % 12; k++) bad[4 + rand(bad.length - 4)] = rand(256)
      await importFile('a.fdr', bad).then(d => expect(d.elements.length).toBeGreaterThan(0), e => expect(String(e.message)).toMatch(/\.fdr/))
    }
    expect(performance.now() - t0).toBeLessThan(5000)
  })
})
