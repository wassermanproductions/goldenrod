/** Cork Board projects: index-card walls to scripts, and scripts back to cards. */
import { liveTextOf, mergeRuns, newDocument, uid, type Beat, type CharacterProfile, type OutlineItem, type ScriptDocument, type ScriptElement } from '../model'
import { layoutScript, sceneLengths } from '../layout'
import { characterName, parseHeading } from '../smart'
import { elRuns, importedDocument } from './shared'

const PAPER: Record<string, string> = { white: '#fffef7', cream: '#fbf3dc', yellow: '#fdf0b6', pink: '#fbe0e2', blue: '#ddebf7', green: '#ddefdc', lavender: '#e8e2f5' }
const COLORS = ['#287d8e', '#d89124', '#6d8f73', '#b95a4c', '#6d5a86', '#4a6fa5', '#a3593b', '#3f3f3f']
const TIMES = ['DAY', 'NIGHT', 'DAWN', 'DUSK', 'MAGIC HOUR', 'LATER', 'CONTINUOUS']
const BAD = 'This file is not a Cork Board project.'

const str = (v: unknown): string => typeof v === 'string' ? v : typeof v === 'number' ? String(v) : ''
const arr = (v: unknown): any[] => Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : []
const hex = (v: unknown, d: string) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : d

export const isCorkBoard = (o: any): boolean => !!o && typeof o === 'object' && Array.isArray(o.boards) && !!o.cards && typeof o.cards === 'object'

/** Accepts the project file, or a shared web page that carries one. */
export function parseCorkBoard(source: string): ScriptDocument {
  let text = source.replace(/^\uFEFF/, '').trim()
  if (!text.startsWith('{')) {
    const tag = text.match(/<script\b[^>]*\bid="corkboard-project"[^>]*>([\s\S]*?)<\/script>/i)
    if (!tag) throw new Error(BAD)
    text = tag[1]
  }
  let raw: any
  try { raw = JSON.parse(text) } catch { throw new Error('This Cork Board project is damaged and could not be opened.') }
  if (!isCorkBoard(raw)) throw new Error(BAD)

  const people = new Map<string, any>(arr(raw.characters).filter(c => c.id).map(c => [str(c.id), c]))
  const places = new Map<string, any>(arr(raw.locations).filter(c => c.id).map(c => [str(c.id), c]))
  const labels = new Map<string, any>(arr(raw.labels).filter(c => c.id).map(c => [str(c.id), c]))
  const boards = arr(raw.boards)
  const active = boards.find(b => b.id === raw.activeBoardId) ?? boards[0]
  const elements: ScriptElement[] = []
  const beats: Beat[] = []
  const outline: OutlineItem[] = []
  let page = 1
  let row = 0
  for (const board of [active, ...boards.filter(b => b !== active)]) {
    if (!board) continue
    const main = board === active
    const columns = arr(board.columns)
    let tallest = 0
    columns.forEach((column, ci) => {
      const cards = arr(column.cards).map(id => Object.prototype.hasOwnProperty.call(raw.cards, str(id)) ? raw.cards[str(id)] : null).filter(c => c && typeof c === 'object')
      const color = hex(column.accent, COLORS[ci % COLORS.length])
      const start = page
      const title = str(column.title).trim()
      if (main && title) elements.push(elRuns('act', [{ text: title }]))
      cards.forEach((card, i) => {
        const place = str(places.get(str(card.locationId))?.name).trim()
        const name = str(card.title).trim()
        const intro = ({ INT: 'INT.', EXT: 'EXT.', 'INT/EXT': 'INT./EXT.' } as Record<string, string>)[str(card.intExt)] ?? 'INT.'
        const cast = arr(card.characterIds).map(id => str(people.get(str(id))?.name).trim()).filter(Boolean)
        const paper = PAPER[str(card.paper)] ?? PAPER.white
        const synopsis = str(card.synopsis).trim()
        let sceneId: string | undefined
        const length = Math.max(0, Number(card.pages) || 0) || 1
        if (main) {
          const arc: Record<string, string> = {}
          for (const [id, note] of Object.entries(card.arcNotes && typeof card.arcNotes === 'object' ? card.arcNotes : {})) {
            const who = str(people.get(id)?.name).trim().toUpperCase()
            if (who && str(note).trim()) arc[who] = str(note).trim()
          }
          const heading = `${intro} ${(place || name || 'LOCATION').toUpperCase()}${str(card.timeOfDay) ? ' - ' + str(card.timeOfDay).toUpperCase() : ''}`
          const e = elRuns('scene', [{ text: heading }], { scene: {
            ...(name ? { title: name } : {}), ...(synopsis ? { summary: synopsis } : {}), ...(card.paper && card.paper !== 'white' ? { color: paper } : {}),
            ...(Object.keys(arc).length ? { arcBeats: arc } : {}), ...(cast.length ? { silent: cast.map(c => c.toUpperCase()) } : {}),
          } })
          elements.push(e)
          sceneId = e.id
        }
        const tags = arr(card.labelIds).map(id => str(labels.get(str(id))?.name)).filter(Boolean)
        const checklist = arr(card.checklist).filter(c => str(c.text)).map(c => `${c.done ? '\u2611' : '\u2610'} ${str(c.text)}`)
        const extra = [str(card.notes).trim(), cast.length && `Cast: ${cast.join(', ')}`, tags.length && `Labels: ${tags.join(', ')}`, card.due && `Due: ${str(card.due)}`, checklist.join('\n')].filter(Boolean).join('\n')
        beats.push({
          id: uid('b'), title: name, text: [synopsis, extra].filter(Boolean).join('\n\n'), color: paper, x: 40 + ci * 280, y: 40 + row + i * 200, w: 240, h: 180,
          ...(/^data:image\//.test(str(card.image)) ? { image: str(card.image) } : {}), ...(main ? { page: Math.max(1, Math.round(page)) } : {}), ...(sceneId ? { sceneId } : {}),
        })
        if (main) page += length
      })
      tallest = Math.max(tallest, cards.length)
      if (main && title) outline.push({ id: uid('o'), laneId: 'acts', title, text: '', color, start: Math.round(start * 8) / 8, end: Math.round(Math.max(page, start + 1) * 8) / 8 })
    })
    row += tallest * 200 + 100
  }
  const profile = (c: any): CharacterProfile => {
    const notes = [str(c.arc), str(c.notes)].map(s => s.trim()).filter(Boolean).join('\n')
    return {
      name: str(c.name).trim().toUpperCase(), ...(hex(c.color, '') ? { color: c.color } : {}),
      ...Object.fromEntries((['role', 'want', 'need'] as const).filter(k => str(c[k]).trim()).map(k => [k, str(c[k]).trim()])), ...(notes ? { notes } : {}),
    }
  }
  const characters = [...people.values()].filter(c => str(c.name).trim()).map(profile)
  const base = newDocument()
  const doc = importedDocument({
    elements, beats, outline, characters,
    smart: { ...base.smart, characters: characters.map(c => c.name), locations: [...new Set([...places.values()].map(p => str(p.name).trim().toUpperCase()).filter(Boolean))] },
  })
  doc.title = str(raw.title).trim() || doc.title
  if (page > 1) doc.goals = { ...doc.goals, targetPages: Math.max(1, Math.round(page - 1)) }
  return doc
}

/** A project file Cork Board imports directly. */
export function exportCorkBoard(doc: ScriptDocument): string {
  const now = new Date().toISOString()
  let n = 0
  const id = (p: string) => `${p}_${(++n).toString(36).padStart(4, '0')}${doc.id.slice(-6)}`
  const characters = new Map<string, any>(), locations = new Map<string, any>()
  const person = (raw: string): string => {
    const name = characterName(raw)
    if (!name) return ''
    if (!characters.has(name)) {
      const c = doc.characters.find(x => characterName(x.name) === name)
      characters.set(name, { id: id('ch'), name: name.toLowerCase().replace(/(^|[\s.'-])\p{L}/gu, m => m.toUpperCase()), color: c?.color ?? COLORS[characters.size % COLORS.length], role: c?.role ?? '', want: c?.want ?? '', need: c?.need ?? '', arc: '', notes: c?.notes ?? '' })
    }
    return characters.get(name).id
  }
  for (const c of doc.characters) person(c.name)
  const place = (name: string, intro: string): string => {
    if (!name) return ''
    if (!locations.has(name)) locations.set(name, { id: id('loc'), name: name.toLowerCase().replace(/(^|[\s.-])\p{L}/gu, m => m.toUpperCase()), kind: /EXT/.test(intro) ? (/INT/.test(intro) ? 'INT/EXT' : 'EXT') : 'INT', notes: '' })
    return locations.get(name).id
  }
  let pages = new Map<string, number>()
  try { pages = new Map([...sceneLengths(doc, layoutScript(doc))].map(([k, eighths]) => [k, eighths / 8])) } catch { /* lengths are optional on a card */ }

  const columns: any[] = []
  const cards: Record<string, any> = {}
  const column = (title: string) => { columns.push({ id: id('col'), title, accent: COLORS[columns.length % COLORS.length], collapsed: false, cards: [] }) }
  const paper = (c: string | undefined): string => {
    if (!c || !/^#[0-9a-f]{6}/i.test(c)) return 'white'
    const rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
    const v = rgb(c)
    // Compare hue rather than brightness so strong card colours find their pale counterpart.
    const tint = (x: number[]) => { const m = Math.max(...x), l = Math.min(...x); return m - l < 6 ? [0, 0, 0] : x.map(k => (k - l) / (m - l)) }
    const exact = Object.entries(PAPER).find(([, h]) => h === c.toLowerCase())
    if (exact) return exact[0]
    const t = tint(v)
    if (!t.some(Boolean)) return 'white'
    return Object.entries(PAPER).filter(([k]) => k !== 'white' && k !== 'cream').map(([k, h]) => ({ k, d: tint(rgb(h)).reduce((s, x, i) => s + (x - t[i]) ** 2, 0) })).sort((a, b) => a.d - b.d)[0].k
  }
  let card: any = null
  let cast = new Set<string>()
  const close = () => { if (card) card.characterIds = [...cast]; card = null; cast = new Set() }
  for (const e of doc.elements) {
    const text = liveTextOf({ runs: mergeRuns(e.runs) }).replace(/\s+/g, ' ').trim()
    if (e.type === 'act') {
      if (text && !/^end\b/i.test(text)) { close(); column(text) }
    } else if (e.type === 'scene') {
      close()
      if (!columns.length) column('Scenes')
      const h = parseHeading(text)
      const location = [h.location, h.sublocation].filter(Boolean).join(' - ')
      const intExt = /INT.*EXT|EXT.*INT|I\/E|E\/I/.test(h.intro) ? 'INT/EXT' : /EXT/.test(h.intro) ? 'EXT' : /INT/.test(h.intro) ? 'INT' : ''
      const beat = doc.beats.find(b => b.sceneId === e.id)
      const s = e.scene ?? {}
      card = {
        id: id('card'), title: s.title || beat?.title || location || text || 'Untitled scene', synopsis: s.summary ?? '', notes: '', paper: paper(s.color), labelIds: [], characterIds: [],
        locationId: place(location, h.intro), intExt, timeOfDay: TIMES.includes(h.time) ? h.time : TIMES.find(t => h.time.includes(t)) ?? '', status: 'drafted', pages: pages.get(e.id) ?? '', due: '', prompt: '',
        image: beat?.image ?? '', imageSize: 'm', checklist: [], arcNotes: Object.fromEntries(Object.entries(s.arcBeats ?? {}).map(([k, v]) => [person(k), v]).filter(([k]) => k)), createdAt: now, updatedAt: now,
      }
      for (const x of s.silent ?? []) { const p = person(x); if (p) cast.add(p) }
      for (const p of Object.keys(card.arcNotes)) cast.add(p)
      cards[card.id] = card
      columns[columns.length - 1].cards.push(card.id)
    } else if (e.type === 'character' && card) { const p = person(text); if (p) cast.add(p) }
  }
  close()
  if (!columns.length) column('Scenes')
  const board = { id: id('board'), title: 'Main Wall', columns }
  return JSON.stringify({
    schema: 1, id: id('proj'), title: doc.title, type: 'feature', createdAt: now, updatedAt: now, boards: [board], activeBoardId: board.id, cards,
    characters: [...characters.values()], locations: [...locations.values()], labels: [],
  }, null, 2)
}
