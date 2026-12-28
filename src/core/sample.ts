/** "Tare Weight", the original short that ships as the sample script. */
import { dayKey, daysBefore } from './insights'
import { el, newDocument, uid, type Beat, type ElementType, type Run, type ScriptDocument, type ScriptElement, type SceneProps, type ScriptNote, type Tag } from './model'

const TAGS: Tag[] = ([
  ['ledger', 'props', 'Weighbridge ledger', 'Hero prop. Green cloth cover, nineteen years of pencil. Two copies: this year, last year.'],
  ['pencil', 'props', 'Carpenter\u2019s pencil', 'Tied to the ledger with fishing line.'],
  ['flask', 'props', 'Steel flask', ''],
  ['torch', 'props', 'Rubber torch', 'Practical. Must hold up as a key light in Shed Nine.'],
  ['shovel', 'props', 'Salt shovel', 'Rubber blade for the Shed Nine blocking.'],
  ['mitten', 'wardrobe', 'Red mitten', 'One only. The other is seen in the last shot.'],
  ['coat', 'wardrobe', 'Emil\u2019s canvas coat', 'Two sizes too big for Dorit.'],
  ['shoes', 'wardrobe', 'Trevane\u2019s town shoes', 'Leather soles, no grip.'],
  ['truck14', 'vehicles', 'Truck 14', 'Tipper with a grit spreader. Clean cab roof in every shot.'],
  ['patrol', 'vehicles', 'Patrol car', ''],
  ['pickup', 'vehicles', 'Trevane\u2019s pickup', ''],
  ['display', 'setdressing', 'Weighbridge display', 'Red numerals, readable from the yard. Operated live, off camera.'],
  ['heater', 'setdressing', 'Paraffin heater', ''],
  ['snow', 'sfx', 'Falling snow', 'Fine and dry. Stops before dawn.'],
  ['slip', 'stunts', 'Trevane slips on the plate', 'Pads under the coat, matted plate.'],
  ['relay', 'sound', 'Relay clack', 'The bridge settling on a number. Recurs six times.'],
  ['saltburn', 'makeup', 'Salt-cracked hands', 'Mina, both hands.'],
  ['overhead', 'camera', 'Overhead of the plate', 'Same frame at the start and the end.'],
  ['cab', 'equipment', 'Low loader for cab interiors', ''],
] as const).map(([id, categoryId, label, notes]) => ({ id, categoryId, label, ...(notes ? { notes } : {}) }))

/** `[[id|text]]` anchors a tag or, when the id starts with "n:", a ScriptNote. `*text*` is italic, `_text_` underlined. */
function rich(source: string): Run[] {
  const out: Run[] = []
  for (const part of source.split(/(\[\[[^\]]+\]\]|\*[^*]+\*|_[^_]+_)/)) {
    if (!part) continue
    if (part.startsWith('[[')) {
      const [id, text] = part.slice(2, -2).split('|')
      out.push(id.startsWith('n:') ? { text, note: id.slice(2) } : { text, tags: [id] })
    } else if (part.startsWith('*')) out.push({ text: part.slice(1, -1), i: true })
    else if (part.startsWith('_')) out.push({ text: part.slice(1, -1), u: true })
    else out.push({ text: part })
  }
  return out
}

function script(): { elements: ScriptElement[]; scenes: ScriptElement[] } {
  const elements: ScriptElement[] = []
  const scenes: ScriptElement[] = []
  const put = (type: ElementType, text: string, extra: Partial<ScriptElement> = {}) => { const e = el(type, '', { runs: rich(text), ...extra }); elements.push(e); return e }
  const scene = (heading: string, props: SceneProps) => scenes.push(put('scene', heading, { scene: { ...props, number: String(scenes.length + 1) } }))
  const a = (...lines: string[]) => lines.forEach(l => put('action', l))
  /** Speech; a line in brackets is a parenthetical. */
  const say = (cue: string, lines: string[], dual?: 'left' | 'right') => {
    put('character', cue, dual ? { dual } : {})
    for (const l of lines) put(l.startsWith('(') ? 'parenthetical' : 'dialogue', l, dual ? { dual } : {})
  }

  put('action', 'FADE IN:')
  scene('EXT. BRANNOCK SALT DEPOT - NIGHT', { color: '#5b8def', title: 'The plate', silent: [],
    summary: 'A salt depot at the foot of a closed pass. Everything that enters or leaves crosses one steel plate, and the plate gives it a number.' })
  a('[[overhead|From directly above]]: a steel plate, eighteen meters long, set flush in the ground. [[snow|Snow]] lands on it and does not melt.',
    'A [[patrol|patrol car]] rolls into frame and stops dead center.',
    'Beside the plate, a cabin on stilts. In its window, [[display|red numerals]] spin, hesitate, and settle with a [[relay|CLACK]].',
    '_1,610_.',
    'Beyond the light, salt. Hills of it under black tarpaulin, and nine tin sheds, and then the mountain.')

  scene('INT. WEIGHBRIDGE CABIN - CONTINUOUS', { color: '#e0a526', title: 'Sixteen-ten',
    summary: 'Dorit weighs everything, including the local sergeant. We learn she writes in pencil what the computer already knows.',
    arcBeats: { DORIT: 'Precise, funny, unbothered. Thinks counting is the same as paying attention.' } })
  a('A room the size of a wardrobe. DORIT HASKE (58), in a [[coat|canvas coat]] two sizes too big, reads the number, then writes it in a [[ledger|green ledger]] with a [[pencil|carpenter\u2019s pencil]] on a length of fishing line.',
    'The computer beside her has already logged it. She does not look at the computer.',
    'SERGEANT ANSA BIRKETT (40s) stamps snow off on the step and holds out an empty [[flask|flask]].')
  say('BIRKETT', ['How much am I?'])
  say('DORIT', ['You and the car, sixteen-ten. Last week you were sixteen-five.'])
  say('BIRKETT', ['It was my birthday.'])
  say('DORIT', ['(filling the flask)', 'It was a good one.'])
  a('Birkett laughs, looks up at the pass. A barrier light blinks up there, very small.')
  say('BIRKETT', ['Road\u2019s shut till Monday. You could go home.'])
  say('DORIT', ['Salt still goes out. Somebody has to say how much.'])
  say('BIRKETT', ['The machine says how much.'])
  say('DORIT', ['The machine says what it\u2019s [[n:theme|told]].'])

  scene('EXT. WEIGHBRIDGE - LATER', { color: '#e0a526', title: 'Snow on the roof',
    summary: 'Truck 14 arrives empty and sixty kilos too heavy. Lomax has an explanation. The roof of his cab disagrees.',
    arcBeats: { DORIT: 'Notices, and lets it pass.', LOMAX: 'Lies badly to someone he likes.' } })
  a('[[truck14|Truck 14]] eases onto the plate, bed empty, chains ticking. PIET LOMAX (46) cranks his window down. He has the face of a man who apologizes to furniture.',
    'The numerals spin. [[relay|CLACK]]. _11,420_.')
  say('DORIT', ['(from the hatch)', 'You\u2019re eleven-three-sixty, Piet.'])
  say('LOMAX', ['Am I?'])
  say('DORIT', ['Full tank, you in it, boots and all. Nineteen years you\u2019ve been eleven-three-sixty.'])
  say('LOMAX', ['Snow on the roof.'])
  a('Dorit leans out. The roof of the cab is bare, wet and black.',
    'Lomax looks at the steering wheel.')
  say('LOMAX', ['Brought you a bun. The seeded kind.'])
  a('He passes up a paper bag. It takes her a moment to reach for it.')
  put('character', 'DORIT')
  const line = put('dialogue', 'Must be heavy snow.')
  line.alts = [line.runs, [{ text: 'Then it\u2019ll be gone by the time you leave.' }], [{ text: 'Go on, then. Before it melts.' }]]
  line.altIndex = 0
  a('She presses a button. The barrier lifts. Truck 14 rolls away between the salt hills, and its brake lights flare, briefly, outside the last shed.')

  scene('INT. WEIGHBRIDGE CABIN - LATER', { color: '#d25a3c', title: 'Four Thursdays', silent: [],
    summary: 'Dorit goes back through the ledger and finds a pattern shaped like people. She rings the manager, who would like her to round.',
    arcBeats: { DORIT: 'Goes looking for an error and finds none.', TREVANE: 'Friendly, and faster than he should be.' } })
  a('The bun, untouched, on its bag.',
    'Dorit runs the pencil down a column. Stops. Turns back a week. Stops.')
  put('shot', 'INSERT - THE LEDGER')
  a('Pencil figures, small and square. Four Thursdays, four entries for Truck 14, each with a neat ring round what was left over:',
    '*55. 60. 70. 60.*')
  put('shot', 'BACK TO SCENE')
  a('She says them under her breath. They do not sound like snow.',
    'She clicks the computer awake and finds the same four Thursdays. Three of them read 11,360. Tonight\u2019s still reads 11,420.',
    'As she watches, the last three digits blink. Now it reads 11,360.',
    'She picks up the phone.')
  put('transition', 'INTERCUT WITH:')
  scene('INT. TREVANE\u2019S KITCHEN - NIGHT', { color: '#d25a3c', title: 'Round it',
    summary: 'Trevane, at home among good copper pans, tells Dorit that the law rounds to twenty and so should she.' })
  a('Copper pans. A child\u2019s drawing on the fridge. A laptop, just closing. COLM TREVANE (51), sleeves rolled, dries a wine glass with the phone against his shoulder.')
  say('TREVANE', ['Dorit. Is something on fire?'])
  say('DORIT (V.O.)', ['Someone\u2019s been in the figures. Fourteen comes in heavy, and then it didn\u2019t.'])
  say('TREVANE', ['How heavy?'])
  say('DORIT (V.O.)', ['Sixty kilos.'])
  a('He holds the glass to the light. Finds a mark. Keeps drying.')
  say('TREVANE', ['The law rounds to twenty. I round to a hundred. You\u2019d sleep better.'])
  say('DORIT (V.O.)', ['I work nights.'])
  say('TREVANE', ['(pleasantly)', 'Emil kept that book because he liked the pencil. Nobody\u2019s asked for it since. [[n:threat|Nobody\u2019s asked for you, either]], and I\u2019ve never once brought it up.'])
  a('Silence on the line. Then a click.',
    'Trevane sets the glass on the shelf, exactly level with the others, and reaches for his car keys.')

  scene('EXT. SALT YARD - NIGHT', { color: '#5b8def', title: 'Two sizes of boot',
    summary: 'Dorit follows tire marks to Shed Nine. Lomax\u2019s prints go in and come out. A smaller pair only goes in.' })
  a('Dorit walks between the tarpaulins, [[torch|torch]] low. The coat drags a line in the snow behind her.',
    'Tire marks. They stop at the last shed, where somebody has climbed down from the cab. Big boots, in and out.',
    'And beside them, from the passenger side, small ones. In.',
    'She sets her own foot next to the small print. It is smaller than hers.',
    'A line of orange light under the shed door goes out.')

  scene('INT. SHED NINE - CONTINUOUS', { color: '#58b58a', title: 'Fifty-five',
    summary: 'Behind the pallets, a girl with a shovel. Mina thinks Dorit is the one who counts them. She is, and that is what may save the brother.',
    arcBeats: { DORIT: 'Learns what the numbers were.', MINA: 'Decides to trust a stranger who can prove something.' } })
  a('Dark. Paraffin. The torch finds pallets of bagged salt, a [[heater|heater]] still ticking as it cools, and on top of it one [[mitten|red mitten]], steaming.',
    'The torch finds the edge of a [[shovel|shovel]], then the person holding it.',
    'MINA (19), in a man\u2019s fleece, [[saltburn|hands cracked white]]. She has the shovel by the wrong end and means it anyway.')
  say('MINA', ['He said nobody comes in here.'])
  say('DORIT', ['Nobody does.'])
  a('Neither moves. Dorit lowers the torch until it lights only the floor between them.')
  say('MINA', ['You\u2019re the window. The one who counts.'])
  say('DORIT', ['I weigh trucks.'])
  say('MINA', ['We lie on the floor of the cab. He tells us, don\u2019t breathe on the bridge. As if you could hear.'])
  a('Dorit looks at the mitten. It is a small mitten.')
  say('DORIT', ['Where do you go, after?'])
  say('MINA', ['The last place it was fish. Here it\u2019s salt. You bag until you\u2019ve paid for the road, then it\u2019s a different truck. They don\u2019t say where.', '(beat)', 'They took my brother on ahead. Three weeks. He was going to ring.'])
  a('She puts down the shovel. It costs her something.')
  say('MINA', ['He\u2019s fifteen. He\u2019s called Ilko. He looks like nothing, he looks like a coat on a hook.'])
  say('DORIT', ['Which night?'])
  say('MINA', ['How would I know which night?'])
  say('DORIT', ['(very gently)', 'Then tell me what he [[n:turn|weighs]].'])

  scene('INT. WEIGHBRIDGE CABIN - NIGHT', { color: '#58b58a', title: 'The other column',
    summary: 'Outgoing trucks, three weeks back. One of them left exactly one boy too heavy, and the ledger has its plate.',
    arcBeats: { DORIT: 'Stops recording and starts using the record.' } })
  a('The ledger, open under the lamp. Dorit\u2019s finger moves down the column nobody reads: _OUT_.',
    'Mina, on the floor below the window, knees to her chest, eats the seeded bun in four bites.')
  say('DORIT', ['Thursday the fifth, in. Fourteen, fifty-five over.'])
  say('MINA', ['Fifty-five.'])
  say('DORIT', ['And here. Saturday, before light. A hired van, empty on the docket.'])
  a('She turns the book round. A plate number. A weight. A pencil ring.')
  say('DORIT', ['It went out fifty-five heavy. Two hundred bags of salt come through here in a night, and not one of them weighs fifty-five.'])
  a('Mina puts her thumb on the ring and leaves it there.',
    'HEADLIGHTS cross the ceiling. A [[pickup|pickup]], coming fast, stopping short of the plate.')
  say('LOMAX (O.S.)', ['(low, at the steps)', 'Dorit. It\u2019s him. He\u2019s walking round so it won\u2019t show.'])
  a('She looks at the door. At the girl. At the shelf, where eighteen other green ledgers stand in a row.')

  scene('INT. WEIGHBRIDGE CABIN - MOMENTS LATER', { color: '#b81f3d', title: 'Last year\u2019s book',
    summary: 'Trevane comes for the ledger. Dorit gives him one.',
    arcBeats: { DORIT: 'Lies for the first time, with a true book.', TREVANE: 'Asks nicely, and lets her hear him stop.' } })
  a('Trevane fills the doorway in a good overcoat and [[shoes|town shoes]], snow already soaking the leather. Dorit is alone, pouring tea.')
  say('TREVANE', ['I was sharp with you. I drove down to say so.'])
  say('DORIT', ['Eleven miles.'])
  say('TREVANE', ['I felt badly.'])
  a('He sees the computer, leans past her, and holds down a key. A month of entries goes gray, then goes.')
  say('TREVANE', ['And I\u2019ll take the book. Auditors. They want paper now, can you believe it?'])
  say('DORIT', ['Emil\u2019s book.'], 'left')
  say('TREVANE', ['The company\u2019s book.'], 'right')
  say('DORIT', ['His hand is in it.'], 'left')
  say('TREVANE', ['Then you\u2019ll have had the best of it.'], 'right')
  a('Dorit wipes her fingers, one at a time. She takes a green ledger from the desk and holds it out with both hands.',
    'He does not open it. He tucks it under his arm the way you would carry a newspaper.')
  say('TREVANE', ['You were always good at the job.'])
  say('DORIT', ['There isn\u2019t much to it. You look, and you write down what\u2019s there.'])
  a('Outside, an engine turns over. Truck 14.',
    'Trevane\u2019s eyes go to the shelf. Eighteen green spines, every time he has ever stood here. He counts [[n:gap|seventeen]].')

  scene('EXT. WEIGHBRIDGE - CONTINUOUS', { color: '#b81f3d', title: 'Ninety-five', silent: ['LOMAX', 'MINA'],
    summary: 'Trevane puts himself in front of the truck. That means he is standing on the plate.',
    arcBeats: { DORIT: 'Uses the only authority she has.', LOMAX: 'Drives.' } })
  a('Truck 14 rolls onto the plate and has to stop: the barrier is down. Lomax grips the wheel. The passenger seat beside him is empty.',
    'The numerals spin. [[relay|CLACK]]. _11,420_.',
    'Trevane reads it from the steps. He is not a stupid man.')
  say('TREVANE', ['Piet. Turn it off and get down.'])
  a('Lomax does not turn it off.',
    'Trevane strides out onto the steel, and his [[slip|shoe goes from under him]]. He lands on one knee in the headlights, a hand flat on the plate.',
    'The numerals spin again. CLACK. _11,515_.')
  say('DORIT (O.S.)', ['Ninety-five.'])
  a('She stands at the hatch with the real ledger open on the sill and the pencil in her hand.')
  say('TREVANE', ['Dorit, lift nothing. Do you hear me?'])
  say('DORIT', ['You\u2019re on my bridge, Colm. If you\u2019re on it, I have to write you down.'])
  a('She writes. We can hear the pencil.')
  say('DORIT', ['Two-fourteen in the morning. One truck. One driver. One manager. And sixty kilos of somebody\u2019s sister.'])
  a('Trevane gets up slowly. He looks at the red number over his head, at the book, at the woman he has not looked at in nineteen years.',
    'He steps back off the plate, the way people do when they find they are being counted.',
    'CLACK. _11,420_.',
    'Dorit closes the ledger, reaches down through the hatch, and drops it into Lomax\u2019s open window.',
    'The numerals flicker, and settle one line higher. [[n:book|11,425]].',
    'The barrier lifts.')
  put('transition', 'CUT TO:')

  scene('INT. TRUCK 14 - DAWN', { color: '#5b8def', title: 'What will you say',
    summary: 'On the valley road, Mina sits up. Lomax asks what she will tell them, and whether he is in it.',
    arcBeats: { LOMAX: 'Drives toward the consequence.', MINA: 'Holds the proof.' } })
  a('[[cab|The valley road]], blue and empty. The snow has stopped. Mina climbs up off the floor into the passenger seat with the ledger against her chest.',
    'Lomax keeps both hands on the wheel. Ahead, a long way down, one lit window and a police lamp.')
  say('LOMAX', ['I told myself it was a lift. You give someone a lift.'])
  a('She says nothing. She has found the place in the book and is holding it with a finger.')
  say('LOMAX', ['Am I in there?'])
  say('MINA', ['(checking)', 'Every Thursday.'])
  a('He nods. He puts the indicator on, for nobody, and turns toward the lamp.')
  put('transition', 'DISSOLVE TO:')

  scene('INT. WEIGHBRIDGE CABIN - DAY', { color: '#e0a526', title: 'A clean page',
    summary: 'Six days on. A new ledger, an older one, and an entry in a dead man\u2019s handwriting.',
    arcBeats: { DORIT: 'Lets herself be counted.' } })
  a('Hard sun. Trevane\u2019s pickup is gone, and there is police tape on Shed Nine.',
    'On the desk, a new green ledger, spine uncracked. Beside it, the first of the old ones. Dorit opens that one to the inside cover, where the pencil is not hers:',
    '*D. on the plate, for a bet. 61 kg. Laughing.*')
  say('BIRKETT (V.O.)', ['(filtered, on the radio)', 'Dorit? Coming up to you. Put the kettle on.'])
  say('DORIT', ['(into the handset)', 'Did the van turn up?'])
  a('Only static, and tires on wet gravel.')

  scene('EXT. WEIGHBRIDGE - CONTINUOUS', { color: '#e0a526', title: 'Tare weight', silent: ['BIRKETT', 'ILKO', 'MINA'],
    summary: 'The patrol car stops on the plate. Dorit knows before the doors open.' })
  a('From directly above: the steel plate, dry now, and bright. The patrol car rolls into frame and stops dead center.',
    'Dorit, at the hatch, does the sum before the machine can. The car is fifteen-forty. Birkett is seventy.',
    'The numerals spin. They seem to take a long time.')
  say('DORIT', ['(barely a voice)', 'Sixteen-seventy, and you\u2019ve brought her back.'])
  a('CLACK.',
    '_1,725_.',
    'She holds on to the sill.',
    'The rear door opens. A boot comes down onto the steel, and then a boy like a coat on a hook, blinking, one hand still held by someone inside the car. On the other, a [[mitten|red mitten]].',
    'Dorit picks up the pencil. She looks at him for as long as she needs to. Then she writes down what is there.')
  put('transition', 'FADE OUT.')
  return { elements, scenes }
}

/** Plausible, repeatable month: weekday mornings, two rest days, longer Sundays. Ends today. */
function month(today: Date): ScriptDocument['sessions'] {
  const words = [310, 0, 420, 515, 380, 260, 610, 450, 0, 340, 505, 290, 470, 720, 395, 430, 515, 0, 360, 640, 810, 445, 390, 530, 275, 480, 560, 905, 420, 385]
  return words.flatMap((w, i) => w ? [{ date: dayKey(daysBefore(today, words.length - 1 - i)), words: w, pages: Math.round(w / 175 * 10) / 10, minutes: Math.round(w / 9.5) }] : [])
}

export function sampleScript(today = new Date()): ScriptDocument {
  const { elements, scenes } = script()
  const at = (daysAgo: number, hour: number) => { const d = daysBefore(today, daysAgo); d.setHours(hour, 12); return d.toISOString() }
  const note = (id: string, title: string, text: string, category: string, color: string, daysAgo: number, extra: Partial<ScriptNote> = {}): ScriptNote =>
    ({ id, title, text, category, color, author: 'Script Editor', createdAt: at(daysAgo, 9), updatedAt: at(Math.max(0, daysAgo - 1), 10), resolved: false, ...extra })

  const cards: [title: string, text: string, color: string, page: number, scene: number][] = [
    ['Everything gets a number', 'Nothing enters or leaves without crossing the plate. Show the rule before anyone breaks it.', '#5b8def', 1, 0],
    ['Dorit and the sergeant', 'The car plus Birkett is 1,610. Play it as a joke. It has to be remembered on the last page.', '#e0a526', 1, 1],
    ['Sixty over', 'Lomax blames snow. The roof is bare. They both let the lie stand because they are fond of each other.', '#e0a526', 2, 2],
    ['Four Thursdays', 'She looks for a mistake and finds a pattern. The computer has been corrected. The pencil has not.', '#d25a3c', 3, 3],
    ['"I round to a hundred"', 'Trevane never raises his voice. The threat is that he remembers she exists.', '#d25a3c', 3, 4],
    ['Small boots, one way', 'The yard tells her everything before the shed door opens.', '#5b8def', 4, 5],
    ['The girl in Shed Nine', 'Mina knows Dorit as "the window". Being seen counting is worse than being blind.', '#58b58a', 4, 6],
    ['Tell me what he weighs', 'Turning point. The habit everyone laughs at becomes the only trace of a missing boy.', '#58b58a', 5, 6],
    ['The OUT column', 'A hired van, fifty-five heavy. Plate number in pencil.', '#58b58a', 5, 7],
    ['The wrong book', 'She hands over last year. He is too sure of her to look inside.', '#b81f3d', 6, 8],
    ['You\u2019re on my bridge', 'He steps onto the plate to stop the truck, and so he is weighed.', '#b81f3d', 7, 9],
    ['Every Thursday', 'Lomax drives himself to the police. No speech. One question.', '#5b8def', 8, 10],
    ['Laughing', 'Emil\u2019s entry in the first ledger. The one time she stood on the plate herself.', '#e0a526', 9, 11],
    ['Fifty-five more', 'She does the sum before the doors open. So do we.', '#e0a526', 9, 12],
  ]
  const beats: Beat[] = cards.map(([title, text, color, page, scene], i) => ({ id: uid('b'), title, text, color, page, sceneId: scenes[scene].id,
    x: 60 + (i % 5) * 248, y: 60 + Math.floor(i / 5) * 178, w: 220, h: 150 }))
  const link = (from: number, to: number, label?: string, color?: string) => ({ id: uid('f'), from: beats[from].id, to: beats[to].id, ...(label ? { label } : {}), ...(color ? { color } : {}) })
  const span = (laneId: string, title: string, text: string, color: string, start: number, end: number, beat?: number) =>
    ({ id: uid('o'), laneId, title, text, color, start, end, ...(beat === undefined ? {} : { beatId: beats[beat].id }) })

  return newDocument({
    title: 'Tare Weight', template: 'short-film', elements, author: 'The Goldenrod Desk',
    titlePage: { title: 'TARE WEIGHT', episode: '', credit: 'Written by', author: 'The Goldenrod Desk', basedOn: '', draft: 'Second draft', date: today.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
      contact: 'github.com/\nwassermanproductions/\ngoldenrod', copyright: `\u00a9 ${today.getFullYear()} Goldenrod contributors`, notes: 'Sample script included with Goldenrod', extra: '', visible: true },
    numbering: { enabled: true, left: true, right: true, locked: false, start: 1 },
    notes: [
      note('theme', 'Plant', 'Keep this light. It is the whole film in six words, so nobody on screen should notice it.', 'Story', '#e0a526', 12),
      note('threat', 'Performance', 'He means it as a kindness. That is what makes it frightening.', 'Dialogue', '#d25a3c', 9),
      note('turn', 'Turning point', 'Hold on Mina here. She works out what the question means before we do.', 'Story', '#58b58a', 8),
      note('gap', 'Continuity', 'Check the shelf count against scene 8: eighteen old books, minus the one she gives away. The current book is under her coat.', 'Continuity', '#5b8def', 5),
      note('book', 'Check the maths', 'Ledger is just under five kilos with the cover. Props to confirm.', 'Research', '#a855f7', 4, { resolved: true, updatedAt: at(1, 16) }),
      note('sound', 'Sound idea', 'No score until the last CLACK. The bridge is the score.', 'Sound', '#06b6d4', 14, { general: true }),
    ],
    tags: TAGS,
    beats,
    flowLines: [...beats.slice(1).map((_, i) => link(i, i + 1)), link(1, 13, 'pays off', '#e0a526'), link(2, 10, 'the same sixty', '#b81f3d')],
    outline: [
      span('acts', 'The count', 'A careful woman notices sixty kilos she cannot explain.', '#e0a526', 0, 3.5),
      span('acts', 'The remainder', 'The remainder turns out to be people.', '#58b58a', 3.5, 5.5),
      span('acts', 'The balance', 'She makes the book matter.', '#b81f3d', 5.5, 9.5),
      span('sequences', 'Sixty over', 'Birkett, Lomax, the four Thursdays.', '#5b8def', 0, 2.5),
      span('sequences', 'Pressure', 'Trevane on the telephone.', '#d25a3c', 2.5, 3.5),
      span('sequences', 'Shed Nine', 'Boot prints, Mina, the OUT column.', '#58b58a', 3.5, 5.5),
      span('sequences', 'On the plate', 'The wrong book and the standoff.', '#b81f3d', 5.5, 8),
      span('sequences', 'Returns', 'The valley road and the last weighing.', '#e0a526', 8, 9.5),
      span('beats', 'Snow on the roof', '', '#e0a526', 1, 2, 2),
      span('beats', 'What he weighs', '', '#58b58a', 4, 5, 7),
      span('beats', 'Ninety-five', '', '#b81f3d', 7, 8, 10),
      span('beats', 'Fifty-five more', '', '#e0a526', 8.5, 9.5, 13),
    ],
    characters: [
      { name: 'DORIT', color: '#f6d77f', highlight: true, age: '58', gender: 'Female', role: 'Protagonist', want: 'To keep an honest book and be left alone with it.', need: 'To act on what she sees.', notes: 'Widow of Emil, who ran the bridge before her. Never raises her voice. Jokes in numbers.' },
      { name: 'MINA', color: '#cdeccf', highlight: true, age: '19', gender: 'Female', role: 'Supporting', want: 'To find her brother.', need: 'One person who can prove he existed.', notes: 'Blunt because she is translating as she goes.' },
      { name: 'TREVANE', color: '#fcc7b5', highlight: true, age: '51', gender: 'Male', role: 'Antagonist', want: 'The ledger, without a scene.', need: 'To be thought of as decent.', notes: 'Most dangerous when he is being considerate.' },
      { name: 'LOMAX', color: '#cfe3fb', highlight: true, age: '46', gender: 'Male', role: 'Supporting', want: 'To not know what he is carrying.', need: 'To be asked.', notes: 'Brings Dorit a bun every shift. It started as kindness and became an apology.' },
      { name: 'BIRKETT', color: '#dcc7a5', age: '40s', gender: 'Female', role: 'Supporting', notes: 'First name Ansa. Good at her job and slightly bored by it.' },
      { name: 'ILKO', age: '15', gender: 'Male', role: 'Featured', notes: 'Mina\u2019s brother. Fifty-five kilos. No lines.' },
    ],
    goals: { dailyPages: 2, dailyWords: 350, dailyMinutes: 0, targetPages: 10, deadline: dayKey(daysBefore(today, -21)) },
    sessions: month(today),
    createdAt: at(29, 8), updatedAt: at(0, 9),
  })
}
