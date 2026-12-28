import { describe, expect, it } from 'vitest'
import { resolve } from 'node:path'
import { addToHistory, backupDate, backupName, backupsToDrop, cascade, compareVersions, externalUrl, fileError, filesFromArgv, fitBounds, isBackupName, readRelease, resolveAsset, safeFileName, safeId, scriptId, shellTheme, spellLanguages, windowLabels, withExtension, type Rect } from '../../../src/main/util'

describe('safeId', () => {
  it('keeps clean ids', () => expect(safeId('a1B2-_z')).toBe('a1B2-_z'))
  it('never yields a path', () => {
    for (const bad of ['../../etc', '..', '.', '', 'a/b', 'a\\b', 'C:\\x', 'nul', 'CON', 'a\0b', 'x'.repeat(500)]) expect(safeId(bad)).toMatch(/^x[A-Za-z0-9_-]+$/)
  })
  it('keeps different ids apart', () => expect(safeId('a/b')).not.toBe(safeId('a_b')))
})

describe('file names', () => {
  it('cleans names', () => {
    expect(safeFileName('../a/b: "c"?.goldenrod')).toBe('a b c .goldenrod')
    expect(safeFileName('   ')).toBe('Untitled')
    expect(safeFileName('con.txt')).toBe('_con.txt')
    expect(safeFileName('x'.repeat(400) + '.pdf')).toMatch(/^x{176}\.pdf$/)
  })
  it('adds a missing extension only', () => {
    expect(withExtension('/a/b', 'pdf')).toBe('/a/b.pdf')
    expect(withExtension('/a/b.PDF', 'pdf')).toBe('/a/b.PDF')
    expect(withExtension('/a/b.v2', 'goldenrod')).toBe('/a/b.v2.goldenrod')
  })
  it('finds files on the command line', () => {
    expect(filesFromArgv(['app', '.', '--flag', '--x=a.fdx', 'b.fountain', 'https://x.y/a.fdx', '/z/c.GOLDENROD', 'run.exe'], '/w')).toEqual([resolve('/w', 'b.fountain'), '/z/c.GOLDENROD'])
  })
})

describe('backups', () => {
  const now = new Date('2026-12-27T12:00:00Z')
  it('round trips names', () => {
    const n = backupName(now, 'goldenrod')
    expect(isBackupName(n)).toBe(true)
    expect(backupDate(n)).toEqual(now)
    expect(isBackupName(backupName(now, 'goldenrod', 2))).toBe(true)
    for (const bad of ['../x', `../${n}`, 'x.goldenrod', `${n}/..`]) expect(isBackupName(bad)).toBe(false)
  })
  it('keeps the 30 newest and one per day for 30 days', () => {
    const recent = Array.from({ length: 50 }, (_, i) => backupName(new Date(now.getTime() - i * 60_000), 'goldenrod'))
    const daily = Array.from({ length: 60 }, (_, i) => [0, 1].map(h => backupName(new Date(now.getTime() - (i + 1) * 86_400_000 + h * 3_600_000), 'goldenrod'))).flat()
    const drop = new Set(backupsToDrop([...recent, ...daily, 'junk.txt'], now))
    expect(recent.filter(n => !drop.has(n))).toEqual(recent.slice(0, 30))
    const kept = daily.filter(n => !drop.has(n))
    expect(kept.length).toBe(30)
    expect(new Set(kept.map(n => backupDate(n)!.toDateString())).size).toBe(30)
    expect(drop.has('junk.txt')).toBe(false)
  })
})

describe('versions', () => {
  it('orders', () => {
    for (const [a, b] of [['1.0.0', '1.0.1'], ['1.9.0', '1.10.0'], ['1.0.0-beta.2', '1.0.0-beta.10'], ['1.0.0-rc.1', '1.0.0'], ['v1.2.3', '2.0.0']] as const) {
      expect(compareVersions(a, b)).toBeLessThan(0)
      expect(compareVersions(b, a)).toBeGreaterThan(0)
    }
    expect(compareVersions('1.0', 'v1.0.0+build')).toBe(0)
    expect(compareVersions('junk', '1.0.0')).toBe(0)
  })
  it('reads releases defensively', () => {
    expect(readRelease('1.0.0', { tag_name: 'v1.1.0', html_url: 'https://github.com/wassermanproductions/goldenrod/releases/tag/v1.1.0' })).toMatchObject({ latest: '1.1.0', available: true })
    expect(readRelease('1.0.0', { tag_name: 'v1.1.0', html_url: 'https://evil.example' }).url).toMatch(/^https:\/\/github\.com\//)
    expect(readRelease('1.0.0', null)).toMatchObject({ latest: null, available: false })
  })
})

describe('window placement', () => {
  const a = { x: 0, y: 25, width: 1440, height: 875 }, b = { x: 1440, y: 0, width: 1920, height: 1080 }
  it('centers by default', () => expect(fitBounds(null, [a])).toEqual({ x: 40, y: 25, width: 1360, height: 875 }))
  it('keeps a visible window', () => expect(fitBounds({ x: 1500, y: 40, width: 1000, height: 700 }, [a, b])).toEqual({ x: 1500, y: 40, width: 1000, height: 700 }))
  it('returns from a display that is gone', () => {
    const r = fitBounds({ x: 5000, y: 5000, width: 1000, height: 700 }, [a])
    expect(r.x).toBeGreaterThanOrEqual(0)
    expect(r.x + r.width).toBeLessThanOrEqual(1440)
  })
  it('ignores nonsense', () => expect(fitBounds({ x: NaN, y: 0, width: 1, height: 1 }, [a])).toMatchObject({ width: 980, height: 640 }))
})

it('allows only https and mailto links', () => {
  expect(externalUrl('https://example.com/a?b')).toBe('https://example.com/a?b')
  expect(externalUrl('mailto:a@example.com')).toBe('mailto:a@example.com')
  for (const u of ['http://x.y', 'file:///etc/passwd', 'javascript:1', 'smb://x', 'https://u:p@x.y', '', null, 3]) expect(externalUrl(u)).toBeNull()
})

it('serves only files inside the renderer folder', () => {
  expect(resolveAsset('/app/r', 'goldenrod://app/')).toBe(resolve('/app/r/index.html'))
  expect(resolveAsset('/app/r', 'goldenrod://app/assets/a%20b.js')).toBe(resolve('/app/r/assets/a b.js'))
  for (const u of ['goldenrod://app/..%2f..%2fetc/passwd', 'goldenrod://other/index.html', 'goldenrod://app/%00', 'goldenrod://app/%zz']) expect(resolveAsset('/app/r', u)).toBeNull()
})

it('picks spelling languages', () => {
  expect(spellLanguages(['en-GB', 'fr-FR'], ['en-US', 'en-GB', 'fr'])).toEqual(['en-GB', 'fr'])
  expect(spellLanguages(['xx'], ['en-US'])).toEqual(['en-US'])
})

it('falls back to the dark theme', () => {
  expect(shellTheme(undefined).background).toBe('#15130f')
  expect(shellTheme('constructor').background).toBe('#15130f')
  expect(shellTheme('system', false).source).toBe('light')
})

it('explains file errors', () => {
  const e = fileError(Object.assign(new Error('x'), { code: 'ENOSPC' }), 'save', '/a/My Script.goldenrod')
  expect(e.message).toBe('Could not save “My Script.goldenrod”. The disk is full. Free some space, or use Save As to choose another disk.')
})

describe('several windows', () => {
  const screen = { x: 0, y: 25, width: 1600, height: 1000 }, size = { width: 1200, height: 800 }
  it('steps each new window down and right, and starts over at the edge', () => {
    expect(cascade({ x: 100, y: 100, ...size }, screen)).toEqual({ x: 128, y: 128, ...size })
    const taken: Rect[] = [{ x: 100, y: 100, ...size }]
    for (let i = 0; i < 12; i++) {
      const next = cascade(taken.at(-1)!, screen, taken)
      expect(next.x >= 0 && next.y >= 25 && next.x + next.width <= 1600 && next.y + next.height <= 1025).toBe(true)
      expect(taken.some(t => t.x === next.x && t.y === next.y)).toBe(false)
      taken.push(next)
    }
    // On a second display to the left, and when the window fills the screen.
    expect(cascade({ x: -1500, y: 60, ...size }, { x: -1600, y: 0, width: 1600, height: 1000 })).toEqual({ x: -1472, y: 88, ...size })
    expect(cascade({ x: 0, y: 25, width: 1600, height: 1000 }, screen)).toEqual({ x: 0, y: 25, width: 1600, height: 1000 })
  })
  it('names windows so that no two read the same', () => {
    const w = (title: string, file: string | null = null) => ({ title, file })
    expect(windowLabels([w('Tide', 'Tide.goldenrod'), w('Lamp'), w('Tide', 'Tide 2.goldenrod'), w('Lamp'), w('Home Screen')]))
      .toEqual(['Tide (Tide.goldenrod)', 'Lamp', 'Tide (Tide 2.goldenrod)', 'Lamp (2)', 'Home Screen'])
  })
  it('adds up writing from every window', () => {
    const day = { date: '2026-01-02', words: 10, pages: 1, minutes: 5 }
    const once = addToHistory('damaged', day)
    expect(once).toEqual([day])
    expect(addToHistory([{ date: '2026-01-01', words: 1, pages: 0, minutes: 0 }, ...once], { ...day, words: -4 })).toEqual([{ date: '2026-01-01', words: 1, pages: 0, minutes: 0 }, { date: '2026-01-02', words: 6, pages: 2, minutes: 10 }])
  })
  it('reads the id of a saved script and nothing that only looks like one', () => {
    expect(scriptId('{\n  "schema": 1,\n  "id": "dabc",\n  "title": "x"')).toBe('dabc')
    expect(scriptId('\ufeff{"id":"d1"}')).toBe('d1')
    expect(scriptId('{"elements":[{"id":"e1"}]}')).toBe(null)
  })
})
