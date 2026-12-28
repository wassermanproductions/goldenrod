import { describe, expect, it } from 'vitest'
import { undo } from 'prosemirror-history'
import { TextSelection } from 'prosemirror-state'
import { screenplayStyles } from '@core/model'
import { Bench, type Spec } from './helpers'
import * as E from '../../../src/renderer/src/editor/edit'
import { expandMacro } from '../../../src/renderer/src/editor/input'
import { cleanMarks, classify, freshIds, pasteSlice, plainText, textToElements, pasteElements } from '../../../src/renderer/src/editor/clipboard'
import { indexDoc } from '../../../src/renderer/src/editor/convert'
import { here } from '../../../src/renderer/src/editor/lines'

type Row = [string, Spec[], string[]]
const table = (rows: Row[], act: (b: Bench) => void) => it.each(rows)('%s', (_n, specs, want) => {
  const b = new Bench(specs); act(b); b.state.doc.check(); expect(b.view).toEqual(want)
  expect(new Set(b.elements.map(e => e.id)).size).toBe(b.elements.length)
})

describe('Return', () => table([
  ['after a heading', [['scene', 'INT. BARN|']], ['scene:INT. BARN', 'action:|']],
  ['after action', [['action', 'Rain.|']], ['action:Rain.', 'action:|']],
  ['after a cue', [['character', 'IDA|']], ['character:IDA', 'dialogue:|']],
  ['after dialogue', [['dialogue', 'Hello.|']], ['dialogue:Hello.', 'action:|']],
  ['after a parenthetical, inside its paren', [['parenthetical', '(low|)']], ['parenthetical:(low)', 'dialogue:|']],
  ['after a transition', [['transition', 'CUT TO:|']], ['transition:CUT TO:', 'scene:|']],
  ['on empty dialogue', [['character', 'IDA'], ['dialogue', '|']], ['character:IDA', 'action:|']],
  ['on an empty cue', [['character', '|']], ['action:|']],
  ['on empty action', [['action', '|']], ['scene:|']],
  ['on an empty parenthetical', [['parenthetical', '(|)']], ['action:|']],
  ['in the middle of action', [['action', 'One two| three']], ['action:One two', 'action:|three']],
  ['in the middle of dialogue', [['dialogue', 'One.| Two.']], ['dialogue:One.', 'dialogue:|Two.']],
  ['in the middle of a heading', [['scene', 'INT. BARN| He runs.']], ['scene:INT. BARN', 'action:|He runs.']],
  ['in the middle of a cue', [['character', 'IDA| Hello']], ['character:IDA', 'dialogue:|Hello']],
  ['in the middle of a parenthetical', [['parenthetical', '(low| Hello)']], ['parenthetical:(low)', 'dialogue:|Hello']],
  ['at the start pushes the line down', [['dialogue', '|Hello']], ['dialogue:', 'dialogue:|Hello']],
  ['replaces a selection', [['action', 'One |two| three']], ['action:One ', 'action:|three']],
  ['turns a typed act title into an act', [['action', 'ACT TWO|']], ['act:ACT TWO', 'scene:|']],
], b => { b.run(E.enter(b.env)) }))

it('Return on an empty heading asks for a type', () => {
  const b = new Bench([['scene', '|']]); let asked = 0
  expect(b.run(E.enter(b.env, () => asked++))).toBe(true)
  expect(asked).toBe(1)
})
it('Shift+Return is a soft break', () => { const b = new Bench([['dialogue', 'a|b']]); b.run(E.softBreak); expect(b.view).toEqual(['dialogue:a\n|b']) })
it('Return follows customised styles', () => {
  const styles = screenplayStyles(); styles.dialogue = { ...styles.dialogue, next: 'character' }
  const b = new Bench([['dialogue', 'Hi|']], { styles }); b.run(E.enter(b.env)); expect(b.view[1]).toBe('character:|')
})

describe('Tab', () => table([
  ['empty action', [['action', '|']], ['character:|']],
  ['empty cue', [['character', '|']], ['parenthetical:(|)']],
  ['empty parenthetical', [['parenthetical', '(|)']], ['dialogue:|']],
  ['empty dialogue', [['dialogue', '|']], ['parenthetical:(|)']],
  ['end of a cue', [['character', 'IDA|'], ['dialogue', 'Hi']], ['character:IDA', 'parenthetical:(|)', 'dialogue:Hi']],
  ['start of dialogue', [['dialogue', '|Hi']], ['parenthetical:(|)', 'dialogue:Hi']],
  ['inside dialogue', [['dialogue', 'One. |Two.']], ['dialogue:One. ', 'parenthetical:(|)', 'dialogue:Two.']],
  ['end of dialogue', [['dialogue', 'One.|']], ['dialogue:One.', 'parenthetical:(|)']],
  ['end of action', [['action', 'Rain.|']], ['action:Rain.', 'character:|']],
  ['end of a parenthetical before dialogue', [['parenthetical', '(low|)'], ['dialogue', 'Hi']], ['parenthetical:(low)', 'dialogue:|Hi']],
  ['end of a heading without a time', [['scene', 'INT. BARN|']], ['scene:INT. BARN - |']],
  ['end of a finished heading', [['scene', 'INT. BARN - DAY|']], ['scene:INT. BARN - DAY', 'action:|']],
], b => { b.run(E.tab(b.env, 1)) }))
describe('Shift+Tab', () => table([
  ['empty character', [['character', '|']], ['action:|']], ['empty action', [['action', '|']], ['scene:|']],
  ['empty dialogue', [['dialogue', '|']], ['parenthetical:(|)']], ['filled lines stay put', [['action', 'x|']], ['action:x|']],
], b => { b.run(E.tab(b.env, -1)) }))

describe('Backspace', () => table([
  ['empty line', [['action', 'Rain.'], ['character', '|']], ['action:Rain.|']],
  ['after an empty line', [['action', ''], ['character', '|IDA']], ['character:|IDA']],
  ['joins like types', [['action', 'One'], ['action', '|two']], ['action:One|two']],
  ['undoes a split heading', [['scene', 'INT. BARN'], ['action', '|DAY']], ['scene:INT. BARN|DAY']],
  ['empty parenthetical', [['character', 'IDA'], ['parenthetical', '(|)'], ['dialogue', 'Hi']], ['character:IDA|', 'dialogue:Hi']],
  ['at the paren unwraps it', [['character', 'IDA'], ['parenthetical', '(|low)']], ['character:IDA', 'dialogue:|low']],
  ['into a parenthetical stays inside', [['parenthetical', '(low)'], ['dialogue', '|Hi']], ['parenthetical:(low|Hi)']],
  ['very first empty line', [['action', '|'], ['action', 'x']], ['action:|x']],
  ['whole first line selected', [['scene', '|INT. A'], ['action', 'b|c']], ['action:|c']],
  ['selection across lines', [['action', 'One |two'], ['dialogue', 'three| four']], ['action:One | four']],
], b => { b.run(E.backspace) }))
it('Backspace mid-text is left to the browser', () => { const b = new Bench([['action', 'ab|']]); expect(b.run(E.backspace)).toBe(false) })
describe('Delete', () => table([
  ['joins the next line', [['action', 'One|'], ['action', 'two']], ['action:One|two']],
  ['drops an empty next line', [['action', 'One|'], ['action', '']], ['action:One|']],
  ['on an empty line', [['action', '|'], ['scene', 'INT. A']], ['scene:|INT. A']],
  ['a parenthetical loses its parens', [['dialogue', 'One|'], ['parenthetical', '(low)']], ['dialogue:One|low']],
], b => { b.run(E.deleteForward) }))

describe('typing', () => {
  const typed = (specs: Spec[], text: string, set: (b: Bench) => void = () => {}) => { const b = new Bench(specs); set(b); b.type(text); return b }
  it.each([['int.', 'scene:INT.|'], ['ext. yard', 'scene:EXT. YARD|'], ['Interior light', 'action:Interior light|'], ['cut to:', 'transition:CUT TO:|'], ['he cut to: x', 'action:He cut to: x|']])('%s', (text, want) => expect(typed([['action', '|']], text).view[0]).toBe(want))
  it('one undo restores exactly what was typed', () => { const b = typed([['action', '|']], 'int.'); b.run(undo); expect(b.view).toEqual(['action:Int.|']) })
  it('capitalises sentences and the lone i', () => {
    expect(typed([['dialogue', '|']], "well... i think i'm late. really? yes").view[0]).toBe("dialogue:Well... I think I'm late. Really? Yes|")
    expect(typed([['action', '|']], 'low', b => { b.prefs.autoCapitalize = false }).view[0]).toBe('action:low|')
  })
  it('stores capitals for headings, cues and transitions', () => expect(typed([['character', '|']], 'ida (v.o.)').view[0]).toBe('character:IDA (V.O.)|'))
  it('steps over the closing paren', () => expect(typed([['parenthetical', '(|)']], 'low)').view[0]).toBe('parenthetical:(low)|'))
  it('smart quotes', () => expect(typed([['action', '|']], `"it's" -- 'a'`, b => { b.prefs.smartQuotes = true }).view[0]).toBe('action:\u201cIt\u2019s\u201d -- \u2018a\u2019|'))
  it('expands shortcuts with one undo', () => {
    const b = typed([['action', 'The |']], 'lh ', b => { b.doc = { ...b.doc, macros: [{ id: 'm', trigger: 'lh', text: 'lighthouse' }] } })
    expect(b.view[0]).toBe('action:The lighthouse |'); b.run(undo); expect(b.view[0]).toBe('action:The lh |')
  })
  it('expands on Return and can set the element', () => {
    const b = new Bench([['action', 'xd|']], { macros: [{ id: 'm', trigger: 'xd', text: 'DISSOLVE TO:', element: 'transition' }] })
    b.dispatch(expandMacro(b.env, b.state, 'xd', b.state.selection.from)!); expect(b.view).toEqual(['transition:DISSOLVE TO:|'])
  })
  it('removes an empty parenthetical when the caret leaves', () => {
    const b = new Bench([['character', 'IDA'], ['parenthetical', '(|)'], ['dialogue', 'Hi']])
    b.dispatch(b.state.tr.setSelection(TextSelection.atEnd(b.state.doc))); expect(b.view).toEqual(['character:IDA', 'dialogue:Hi|'])
  })
})

describe('elements', () => {
  it('retypes a selection, adding and removing parens', () => {
    const b = new Bench([['action', '|one'], ['action', 'two|']]); b.run(E.setType('parenthetical')); expect(b.plain).toEqual(['parenthetical:(one)', 'parenthetical:(two)'])
    b.run(E.setType('character')); expect(b.plain).toEqual(['character:ONE', 'character:TWO'])
    b.run(undo); b.run(undo); expect(b.plain).toEqual(['action:one', 'action:two'])
  })
  it('selects the scene, inserts one, toggles bookmark and page break', () => {
    const b = new Bench([['scene', 'INT. A'], ['action', 'x|y'], ['scene', 'INT. B']])
    b.run(E.toggleBookmark('Here')); b.run(E.togglePageBreak); expect(b.elements[1]).toMatchObject({ bookmark: 'Here', pageBreak: true })
    b.run(E.toggleBookmark()); b.run(E.togglePageBreak); expect(b.elements[1].bookmark).toBeUndefined()
    b.run(E.newScene); expect(b.view[2]).toBe('scene:|'); expect(b.elements[2].scene).toEqual({})
    const c = new Bench([['scene', 'INT. A'], ['action', 'x|y'], ['scene', 'INT. B']]); c.run(E.selectScene)
    expect(c.state.doc.textBetween(c.state.selection.from, c.state.selection.to, '/')).toBe('INT. A/xy')
  })
  it('cycles case and keeps marks', () => {
    const b = new Bench([['action', '|', { runs: [{ text: 'one ' }, { text: 'two', b: true }] }]])
    const all = () => b.dispatch(b.state.tr.setSelection(TextSelection.create(b.state.doc, 1, 8)))
    const seen = []; for (let i = 0; i < 3; i++) { all(); b.run(E.toggleCase); seen.push(b.plain[0]) }
    expect(seen).toEqual(['action:One Two', 'action:ONE TWO', 'action:one two']); expect(b.elements[0].runs[1].b).toBe(true)
  })
})

describe('dual dialogue', () => {
  const talk: Spec[] = [['action', 'a'], ['character', 'IDA'], ['dialogue', 'One'], ['character', 'OTTO'], ['dialogue', 'T|wo'], ['action', 'b']]
  it('pairs with the previous speech and unpairs again', () => {
    const b = new Bench(talk), before = b.elements
    expect(b.run(E.toggleDual)).toBe(true)
    expect(b.elements.map(e => e.dual)).toEqual([undefined, 'left', 'left', 'right', 'right', undefined]); expect(here(b.state)!.offset).toBe(1)
    b.run(E.toggleDual); expect(b.elements).toEqual(before); expect(b.view[4]).toBe('dialogue:T|wo')
  })
  it('pairs the first speech with the next, or opens an empty partner', () => {
    const b = new Bench([['character', 'I|DA'], ['dialogue', 'One'], ['character', 'OTTO'], ['dialogue', 'Two']]); b.run(E.toggleDual); expect(b.elements.map(e => e.dual)).toEqual(['left', 'left', 'right', 'right'])
    const c = new Bench([['character', 'IDA'], ['dialogue', 'One|']]); c.run(E.toggleDual); expect(c.view).toEqual(['character:IDA', 'dialogue:One', 'character:|', 'dialogue:'])
    c.run(E.backspace); expect(c.view).toEqual(['character:IDA', 'dialogue:One|']); expect(c.state.doc.childCount).toBe(2)
  })
  it('does not apply outside speech', () => expect(new Bench([['action', 'x|']]).run(E.toggleDual)).toBe(false))
  it('Return walks left, right, out', () => {
    const b = new Bench([['character', 'A', { dual: 'left' }], ['dialogue', 'x|', { dual: 'left' }], ['character', 'B', { dual: 'right' }], ['dialogue', 'y', { dual: 'right' }]])
    b.run(E.enter(b.env)); expect(b.view[2]).toBe('character:|B')
    b.dispatch(b.state.tr.setSelection(TextSelection.atEnd(b.state.doc))); b.run(E.enter(b.env)); expect(b.view[4]).toBe('action:|'); expect(b.elements[4].dual).toBeUndefined()
  })
  it('deleting across the block leaves a valid script', () => {
    const b = new Bench([['action', 'a|b'], ['character', 'A', { dual: 'left' }], ['dialogue', 'x', { dual: 'left' }], ['character', 'B', { dual: 'right' }], ['dialogue', 'y', { dual: 'right' }], ['action', 'c|d']])
    b.run(E.backspace); b.state.doc.check(); expect(b.plain).toEqual(['action:ad'])
  })
})

it('alternates: add, switch, delete', () => {
  const b = new Bench([['dialogue', 'First|']]); b.run(E.addAlt); expect(b.view).toEqual(['dialogue:|']); b.type('second')
  expect(b.elements[0]).toMatchObject({ altIndex: 1, alts: [[{ text: 'First' }], [{ text: 'Second' }]] })
  const id = b.elements[0].id
  b.run(E.stepAlt(id, 1)); expect(b.plain).toEqual(['dialogue:First']); b.run(E.stepAlt(id, -1)); expect(b.plain).toEqual(['dialogue:Second'])
  b.run(E.deleteAlt(id)); expect(b.elements[0]).toEqual({ id, type: 'dialogue', runs: [{ text: 'First' }] })
})

describe('clipboard', () => {
  const src: Spec[] = [['scene', '|INT. A', { scene: { number: '3', color: '#abcdef' } }], ['character', 'IDA'], ['dialogue', 'Hello|']]
  it('pastes losslessly with fresh ids, and keeps ids when moved', () => {
    const b = new Bench(src), slice = b.state.selection.content(), ids = b.elements.map(e => e.id)
    b.dispatch(b.state.tr.setSelection(TextSelection.atEnd(b.state.doc))); b.dispatch(pasteSlice(b.state, cleanMarks(slice)))
    expect(b.plain).toEqual(['scene:INT. A', 'character:IDA', 'dialogue:Hello', 'scene:INT. A', 'character:IDA', 'dialogue:Hello'])
    expect(b.elements[3].scene).toEqual({ number: '3', color: '#abcdef' }); expect(new Set(b.elements.map(e => e.id)).size).toBe(6)
    const c = new Bench([['action', '|']]); expect(freshIds(slice, c.state.doc).content.firstChild!.attrs.id).toBe(ids[0])
  })
  it('a word merges into the line it lands in', () => {
    const b = new Bench([['dialogue', 'a |big| cat']]), s = b.state.selection.content()
    b.dispatch(b.state.tr.setSelection(TextSelection.create(b.state.doc, 1))); b.dispatch(pasteSlice(b.state, s)); expect(b.plain).toEqual(['dialogue:biga big cat'])
  })
  it('copies text laid out like the page', () => {
    const b = new Bench(src); expect(plainText(b.doc, b.state.selection.content())).toBe('INT. A\n\n                    IDA\n          Hello')
  })
  it('reads screenplay text and prose', async () => {
    const e = await textToElements('INT. A - DAY\n\nRain falls.\n\nIDA\n(low)\nHello.\n\nCUT TO:', 'action')
    expect(e.map(x => x.type)).toEqual(['scene', 'action', 'character', 'parenthetical', 'dialogue', 'transition'])
    expect((await textToElements('One line.\n\nAnother line.', 'action')).map(x => x.type)).toEqual(['action', 'action'])
    const b = new Bench([['action', 'x|']]); b.dispatch(pasteElements(b.env, b.state, e)); b.state.doc.check(); expect(b.elements).toHaveLength(7)
    expect(classify([{ runs: [{ text: 'IDA' }], blankBefore: false }, { runs: [{ text: 'Hi' }], blankBefore: false }]).map(x => x.type)).toEqual(['character', 'dialogue'])
  })
  it('duplicated lines get their own ids', () => {
    const b = new Bench([['action', 'x|']]); b.dispatch(b.state.tr.insert(0, b.state.doc.firstChild!)); expect(new Set(indexDoc(b.state.doc).byId.keys()).size).toBe(2)
  })
})
