/** Starting points: formats with their own element styles, and story structures laid out on the board and outline. */
import { el, mergeRuns, newDocument, normalizeDocument, screenplayStyles, uid, type Beat, type ElementStyle, type ElementType, type OutlineItem, type ScriptDocument, type ScriptElement } from './model'

export type TemplateGroup = 'Film' | 'Television' | 'Stage & Audio' | 'Short form' | 'Story structures' | 'Prose'
export interface Template {
  id: string
  name: string
  group: TemplateGroup
  blurb: string
  /** Icon name for the picker. */
  icon: string
  create(): ScriptDocument
}
export const TEMPLATE_GROUPS: TemplateGroup[] = ['Film', 'Television', 'Short form', 'Stage & Audio', 'Prose', 'Story structures']

type StylePatch = Partial<Record<ElementType, Partial<ElementStyle>>>
const styles = (patch: StylePatch): Record<ElementType, ElementStyle> => {
  const s = screenplayStyles()
  for (const [k, v] of Object.entries(patch)) Object.assign(s[k as ElementType], v)
  return s
}
const goals = (targetPages: number, dailyPages = 3): ScriptDocument['goals'] => ({ dailyPages, dailyWords: 0, dailyMinutes: 0, targetPages })
const scene = (text = '', number = ''): ScriptElement => el('scene', text, { scene: number ? { number } : {} })
const HEADING = 'INT. LOCATION - DAY'
const fadeIn = () => el('action', 'FADE IN:')

/** Act label, one scene and a prompt per act, then the act's closing line. */
function acts(list: [label: string, prompt: string, end?: string][]): ScriptElement[] {
  return list.flatMap(([label, prompt, end], i) => [
    el('act', label, i ? { pageBreak: true } : {}), scene(HEADING), el('action', prompt), ...(end ? [el('act', end)] : []),
  ])
}

const WIDE: Partial<ElementStyle> = { left: 1.5, right: 7.5 }
const PROSE: Partial<ElementStyle> = { left: 1, right: 7.5, spaceBefore: 0, caps: false }

// ------------------------------------------------------------ structures

interface StructureBeat { title: string; text: string; /** Position in the story, 0 to 1. */ at: number }
interface Movement { name: string; from: number; to: number; text: string; beats: StructureBeat[] }
const PALETTE = ['#5b8def', '#e0a526', '#58b58a', '#d25a3c', '#a855f7', '#14b8a6', '#ec4899', '#64748b']

export const BEAT_GRID = { w: 220, h: 150, gap: 28, x: 60, y: 60 }

/** Each movement gets its own row or rows on the board, a block in the Acts lane, and its beats on the ruler. */
function structure(id: string, pages: number, perRow: number, movements: Movement[]): ScriptDocument {
  const beats: Beat[] = []
  const outline: OutlineItem[] = []
  const all = movements.flatMap(m => m.beats)
  const round = (n: number) => Math.round(n * 2) / 2
  let row = 0
  movements.forEach((m, k) => {
    const color = PALETTE[k % PALETTE.length]
    outline.push({ id: uid('o'), laneId: 'acts', title: m.name, text: m.text, color, start: round(m.from * pages), end: round(m.to * pages) })
    m.beats.forEach((b, i) => {
      const beat: Beat = { id: uid('b'), title: b.title, text: b.text, color, page: Math.max(1, Math.min(pages, Math.round(b.at * pages) || 1)), w: BEAT_GRID.w, h: BEAT_GRID.h,
        x: BEAT_GRID.x + (i % perRow) * (BEAT_GRID.w + BEAT_GRID.gap), y: BEAT_GRID.y + (row + Math.floor(i / perRow)) * (BEAT_GRID.h + BEAT_GRID.gap) }
      beats.push(beat)
      const n = all.indexOf(b)
      const start = round(b.at * pages)
      const end = Math.max(start + 1, round(Math.min(all[n + 1]?.at ?? 1, b.at + 0.12) * pages))
      outline.push({ id: uid('o'), laneId: 'beats', title: b.title, text: b.text, color, start: Math.min(start, pages - 1), end: Math.min(end, pages), beatId: beat.id })
    })
    row += Math.ceil(m.beats.length / perRow)
  })
  return newDocument({
    template: id, goals: goals(pages), elements: [scene()], beats, outline,
    flowLines: beats.slice(1).map((b, i) => ({ id: uid('f'), from: beats[i].id, to: b.id })),
  })
}
const b = (at: number, title: string, text: string): StructureBeat => ({ at, title, text })
const move = (name: string, from: number, to: number, text: string, ...beats: StructureBeat[]): Movement => ({ name, from, to, text, beats })

const THREE_ACT = () => structure('three-act', 110, 5, [
  move('Act One', 0, 0.25, 'A life with something missing, and the event that makes it impossible to ignore.',
    b(0, 'First picture', 'One image that holds the whole problem. What would we understand with the sound off?'),
    b(0.04, 'How they get by', 'Show the lead being good at the wrong life. What does the coping cost them?'),
    b(0.11, 'The interruption', 'Something arrives that cannot be put back. It should happen to them, not near them.'),
    b(0.17, 'Reasons not to', 'They try the smaller answer first. Let it nearly work.'),
    b(0.24, 'No way back', 'A choice, made by them, that closes the door on the first act.')),
  move('Act Two', 0.25, 0.75, 'The plan meets the world. Every gain raises the price.',
    b(0.3, 'New rules', 'The lead learns how this place works, usually by getting it wrong.'),
    b(0.38, 'An ally with a cost', 'Someone who helps and wants something. What are they not saying?'),
    b(0.5, 'The middle turns', 'A win that is really a loss, or the reverse. The question of the story changes here.'),
    b(0.62, 'It closes in', 'The opposition stops reacting and starts planning. Take away the easy exits.'),
    b(0.74, 'The bottom', 'The old way of coping fails completely, in public if possible.')),
  move('Act Three', 0.75, 1, 'They act on what they now know, and we find out if it is enough.',
    b(0.79, 'What they see now', 'A quiet scene. The thing they had wrong about themselves becomes plain.'),
    b(0.86, 'One last try', 'A plan only the changed person could make. Use something planted in the first ten pages.'),
    b(0.93, 'The decision', 'Force a choice between what they wanted and what they need. No third option.'),
    b(0.99, 'Last picture', 'Return to the first image. What is different in the frame?')),
])

const FOUR_ACT = () => structure('four-act', 110, 4, [
  move('Act One: Pulled in', 0, 0.25, 'The lead is drawn out of an ordinary problem into a larger one.',
    b(0, 'Someone wants something', 'Open on a small want in action. We meet people fastest through what they are trying to get.'),
    b(0.1, 'The larger problem', 'The small want bumps into something much bigger than itself.'),
    b(0.18, 'A bad bargain', 'They agree to something without hearing all of it.'),
    b(0.25, 'Committed', 'The terms become clear, too late to refuse them.')),
  move('Act Two: Reacting', 0.25, 0.5, 'They are always one step behind, and learning.',
    b(0.3, 'First attempt', 'They use the tools they already have. Show exactly why those are not enough.'),
    b(0.37, 'The other side', 'Give the opposition a scene of its own, with a reason we can respect.'),
    b(0.44, 'A trust is formed', 'Two people share something they would rather not have.'),
    b(0.5, 'The truth at the center', 'New information makes everything before it mean something else.')),
  move('Act Three: Attacking', 0.5, 0.75, 'They stop defending and go forward, with mistakes of their own.',
    b(0.55, 'Taking the lead', 'The first plan that is truly theirs. Let us enjoy it.'),
    b(0.62, 'It works, mostly', 'Success with a crack in it. Only one person notices.'),
    b(0.69, 'The trust breaks', 'The crack runs straight through the relationship they need most.'),
    b(0.75, 'Everything taken', 'The plan fails because of who they are, not because of bad luck.')),
  move('Act Four: Settling it', 0.75, 1, 'What remains is a choice about who to be.',
    b(0.8, 'Among the pieces', 'Stay here longer than feels comfortable. What do they still have?'),
    b(0.87, 'Repair', 'An apology made by doing something, not by saying it.'),
    b(0.94, 'Face to face', 'Lead and opposition want the same thing and only one can have it.'),
    b(0.99, 'The new ordinary', 'A small want in action again. Is it the same want?')),
])

const FIVE_ACT = () => structure('five-act', 120, 4, [
  move('Act One: Order', 0, 0.18, 'A world in balance, and the fault line underneath it.',
    b(0, 'The balance', 'Who holds power here, and what does everyone pretend not to know?'),
    b(0.08, 'The fault line', 'A private grievance is shown to us and hidden from the others.'),
    b(0.16, 'First crack', 'Someone acts on the grievance. It looks minor.')),
  move('Act Two: Rising', 0.18, 0.4, 'Pressure builds and sides are chosen.',
    b(0.22, 'Sides', 'People who were neutral are made to choose.'),
    b(0.3, 'A dangerous success', 'The lead gets what they asked for and begins to like it.'),
    b(0.38, 'The warning', 'A person with nothing to gain tells the truth and is not believed.')),
  move('Act Three: The height', 0.4, 0.6, 'The point of greatest power, and the act that spoils it.',
    b(0.44, 'At the top', 'Everything is briefly possible. Shoot it like a celebration.'),
    b(0.5, 'The act', 'The one deed that cannot be undone. The rest of the story is its consequence.'),
    b(0.57, 'Who saw', 'Somebody knows. Do we learn it before the lead does?')),
  move('Act Four: Falling', 0.6, 0.82, 'Consequences arrive in the order they were earned.',
    b(0.64, 'The first debt', 'An ally leaves, and explains why in one line.'),
    b(0.72, 'False rescue', 'A chance to stop. They could take it. Make us want them to.'),
    b(0.8, 'Alone', 'Power without anybody to use it on.')),
  move('Act Five: The reckoning', 0.82, 1, 'The account is settled and somebody has to live in what is left.',
    b(0.86, 'They return', 'Everyone who was wronged is in the same place at the same time.'),
    b(0.93, 'The reckoning', 'The lead understands completely, one moment after it would have helped.'),
    b(0.99, 'Who remains', 'End on the person who inherits the world. What will they pretend not to know?')),
])

const EIGHT_SEQUENCES = () => structure('eight-sequences', 112, 3, [
  move('1. The hook', 0, 0.12, 'A question we want answered, and the person it will happen to.',
    b(0, 'Open on a question', 'Start with behaviour we cannot yet explain.'), b(0.05, 'Meet the lead', 'Catch them mid-task. Skill first, trouble second.'), b(0.1, 'The disturbance', 'The routine breaks. End the reel on it.')),
  move('2. The dilemma', 0.125, 0.25, 'Two bad options and a deadline.',
    b(0.14, 'Looking for a way round', 'They try to solve it without changing anything.'), b(0.19, 'The way round closes', 'The easy answer turns out to belong to someone else.'), b(0.24, 'They step in', 'The main dramatic question is now on the table.')),
  move('3. First obstacle', 0.25, 0.375, 'The new situation tests the plan.',
    b(0.27, 'The plan', 'State it simply, so we can feel it bend.'), b(0.31, 'Local difficulty', 'An obstacle that belongs only to this world.'), b(0.36, 'A cost', 'They get past it and leave something behind.')),
  move('4. The midpoint', 0.375, 0.5, 'A glimpse of how it could end.',
    b(0.39, 'Growing closer', 'Two people drop their guard during a task.'), b(0.44, 'High stakes', 'The biggest set piece so far, with a personal reason inside it.'), b(0.49, 'The glimpse', 'For one scene, success or disaster looks certain. Then it is not.')),
  move('5. Complications', 0.5, 0.625, 'The aftermath gives everyone new reasons.',
    b(0.52, 'After', 'Let people breathe, and disagree about what just happened.'), b(0.56, 'The second story', 'The relationship plot takes the wheel.'), b(0.61, 'Somebody lies', 'A kind lie, for a good reason. It will be found out.')),
  move('6. The main crisis', 0.625, 0.75, 'The original question gets its answer, and it hurts.',
    b(0.64, 'The lie comes out', 'At the worst possible time, from the wrong person.'), b(0.69, 'All in', 'They bet what they swore they would not.'), b(0.74, 'The answer', 'The question from sequence two is settled. A harder one replaces it.')),
  move('7. The new problem', 0.75, 0.875, 'Fast, simple, and heading one way.',
    b(0.77, 'A new aim', 'One clean sentence. The lead says it out loud.'), b(0.82, 'The race', 'Shorter scenes, fewer words, one location after another.'), b(0.86, 'The twist', 'A fact we had all along is seen from the other side.')),
  move('8. Resolution', 0.875, 1, 'The last confrontation and the first quiet.',
    b(0.9, 'The confrontation', 'Bring it down to two people and one object.'), b(0.95, 'What it cost', 'Count it honestly.'), b(0.99, 'The door closes', 'Leave one thing unsaid and let us hear it anyway.')),
])

const CIRCULAR = () => structure('circular-journey', 100, 4, [
  move('Leaving', 0, 0.5, 'Away from the familiar and down toward the thing they were looking for.',
    b(0, '1. At home', 'A person in the place they know best. Show what is comfortable and what is stale.'),
    b(0.1, '2. The itch', 'Something is missing. They may name it wrongly.'),
    b(0.22, '3. Across the line', 'They go somewhere the old rules do not hold. Make the crossing physical.'),
    b(0.35, '4. Finding their feet', 'They improvise, fail and adapt. The old habits fall off one by one.')),
  move('Returning', 0.5, 1, 'Back up toward home, carrying what it cost.',
    b(0.5, '5. The thing itself', 'They find what they came for. Is it what they thought it was?'),
    b(0.63, '6. The price', 'It has to be paid for with something they love.'),
    b(0.78, '7. The road home', 'The same line, crossed the other way. What tries to keep them?'),
    b(0.92, '8. Home, altered', 'The same room as the beginning. The room has not changed.')),
])

const MYSTERY = () => structure('mystery-ladder', 105, 4, [
  move('The question', 0, 0.25, 'Something is wrong, and one person cannot leave it alone.',
    b(0, 'The wrong detail', 'Before the crime is understood, show one thing that does not fit.'),
    b(0.08, 'Who is asking', 'Why this investigator? Give them a stake they would deny.'),
    b(0.15, 'The accepted version', 'A tidy explanation that everybody else would like to keep.'),
    b(0.24, 'First rung', 'A fact that breaks the tidy version. Now it is personal.')),
  move('The climb', 0.25, 0.55, 'Each answer is true, and each points to the wrong place.',
    b(0.3, 'The obvious suspect', 'Make a strong case. Let the investigator believe it.'),
    b(0.38, 'A witness who edits', 'They tell the truth and leave out one thing. Let the gap show.'),
    b(0.46, 'The second event', 'It happens while the obvious suspect could not have done it.'),
    b(0.54, 'Turn the board over', 'The question was wrong. It was never who; it was why then.')),
  move('The drop', 0.55, 0.8, 'The person asking becomes the person in danger.',
    b(0.6, 'Being watched', 'Somebody knows how far the investigator has got.'),
    b(0.67, 'Help withdrawn', 'Authority, friend or partner steps back. Give them a fair reason.'),
    b(0.73, 'The false solution', 'Everything fits. Let the audience relax for one scene.'),
    b(0.79, 'The wrong detail again', 'The first image comes back and will not fit the solution.')),
  move('The answer', 0.8, 1, 'The truth, said aloud in the room where it matters.',
    b(0.84, 'Setting the table', 'A trap made of something the culprit cares about.'),
    b(0.9, 'The telling', 'Keep the explanation short. The reaction is the scene.'),
    b(0.95, 'Last danger', 'Being right does not make them safe.'),
    b(0.99, 'What knowing costs', 'The case is closed. Who has to live next door to it?')),
])

const ROMANCE = () => structure('romance-arc', 100, 4, [
  move('Meeting', 0, 0.25, 'Two people who each have a good reason not to.',
    b(0, 'Alone, and fine', 'Each of them has built a life that has no space in it. Admire the workmanship.'),
    b(0.09, 'They meet', 'Put them at cross purposes over something small and specific.'),
    b(0.16, 'The reason not to', 'A real obstacle, not a misunderstanding. State it early.'),
    b(0.24, 'Thrown together', 'A job, a journey or a promise keeps them in the same room.')),
  move('Falling', 0.25, 0.55, 'Attention turns into knowledge.',
    b(0.3, 'Noticing', 'One sees something the other hides from everyone.'),
    b(0.38, 'The private language', 'A joke, a habit, a song on the radio that is now theirs.'),
    b(0.46, 'Nearly', 'The moment is there and one of them steps back. Which one, and why?'),
    b(0.54, 'Yes', 'They stop pretending. Let it be easy for a while.')),
  move('Parting', 0.55, 0.8, 'The reason not to has been waiting.',
    b(0.6, 'In daylight', 'Friends, family and work get a look at it.'),
    b(0.67, 'The old fear', 'One of them protects themselves in exactly the way that hurts the other.'),
    b(0.74, 'The break', 'Both are right. Neither says the thing that would fix it.'),
    b(0.79, 'Without', 'The well-built life from the first page. Now we notice the empty chair.')),
  move('Choosing', 0.8, 1, 'Love as a decision, made with full information.',
    b(0.84, 'Growing up a little', 'Each changes for their own sake, before there is any reward.'),
    b(0.91, 'The offer', 'Someone risks looking foolish. Make it specific to these two people.'),
    b(0.95, 'The answer', 'Give the other person a real choice and time to make it.'),
    b(0.99, 'Two people, one room', 'An ordinary day. What small thing has moved over to make space?')),
])

const HORROR = () => structure('horror-escalation', 95, 4, [
  move('Unease', 0, 0.25, 'Things are nearly normal.',
    b(0, 'The rule, broken once', 'Show what happens when someone gets it wrong. Do not explain it.'),
    b(0.07, 'People with a wound', 'What are they already afraid of, before any of this?'),
    b(0.14, 'The place', 'Walk us through it in daylight. We will need the map later.'),
    b(0.22, 'Something small', 'A sound, an object out of place. A sensible person explains it.')),
  move('Proof', 0.25, 0.5, 'Explanations run out.',
    b(0.29, 'The one who knows', 'Someone recognizes it and will not talk.'),
    b(0.36, 'Alone with it', 'The first real encounter. Show less than you want to.'),
    b(0.43, 'Not believed', 'The witness has a history that makes doubt reasonable.'),
    b(0.5, 'Everyone sees', 'Now there is no argument about whether. Only about what to do.')),
  move('Siege', 0.5, 0.78, 'The place shuts, and the group comes apart.',
    b(0.55, 'The way out closes', 'By weather, by distance, or by somebody\u2019s choice.'),
    b(0.62, 'What it wants', 'It has a logic. Learning the logic makes it worse.'),
    b(0.69, 'Turning on each other', 'The wound from the opening does the threat\u2019s work for it.'),
    b(0.77, 'The worst loss', 'The person we were sure of.')),
  move('Face it', 0.78, 1, 'The only way out goes through.',
    b(0.82, 'Stop running', 'The survivor uses the rule from the first scene.'),
    b(0.89, 'Into its place', 'Reverse the geography. Now they are the thing in the dark.'),
    b(0.94, 'The price of ending it', 'It can be stopped, at a cost that only they can pay.'),
    b(0.99, 'Quiet', 'Hold a normal room for slightly too long.')),
])

// ------------------------------------------------------------- the list

/** Video on the left half of the page, sound on the right. */
const AV: StylePatch = {
  scene: { left: 1, right: 7.5, bold: true, next: 'action' },
  action: { left: 1, right: 4, next: 'character', tab: 'character' }, shot: { left: 1, right: 4 },
  character: { left: 4.5, right: 7.5, spaceBefore: 1 }, parenthetical: { left: 4.5, right: 7.5 },
  dialogue: { left: 4.5, right: 7.5, next: 'action' }, lyrics: { left: 4.5, right: 7.5 },
}

function commercial(id: string, seconds: 30 | 60): ScriptDocument {
  const frames: [string, string, string][] = seconds === 30
    ? [['0:00 - 0:05', 'Open on a problem anyone would recognize.', 'One line. No product yet.'], ['0:05 - 0:20', 'The product in use. One idea, seen from up close.', 'What changes, said the way a friend would say it.'], ['0:20 - 0:30', 'The better version of the first shot. Then the logo.', 'The line you want repeated at dinner.']]
    : [['0:00 - 0:08', 'Open in the middle of something.', 'Let the picture work. Speak late.'], ['0:08 - 0:25', 'A person we like has a problem we understand.', 'Their voice, not the brand\u2019s.'], ['0:25 - 0:45', 'The turn. The product earns its place in the story.', 'One claim. Leave the others for the website.'], ['0:45 - 0:55', 'The pay-off to the opening shot.', 'A beat of silence, or a laugh.'], ['0:55 - 1:00', 'Logo and address.', 'The line.']]
  return newDocument({
    template: id, goals: goals(seconds / 30, 1), styles: styles(AV),
    header: { left: '{title}', center: '', right: `:${seconds} spot`, visible: true, onFirstPage: true },
    elements: [el('general', `CLIENT:\nPRODUCT:\nLENGTH: :${seconds}`), ...frames.flatMap(([time, video, audio]) => [scene(time), el('action', video), el('character', 'ANNOUNCER (V.O.)'), el('dialogue', audio)])],
  })
}

const prose = (id: string, partial: Partial<ScriptDocument>, patch: StylePatch): ScriptDocument =>
  newDocument({ template: id, numbering: { enabled: false, left: false, right: false, locked: false, start: 1 }, ...partial, styles: styles(patch) })

export const TEMPLATES: Template[] = [
  { id: 'screenplay', name: 'Screenplay', group: 'Film', icon: 'film', blurb: 'Industry-standard feature format on US Letter.', create: () => newDocument({ template: 'screenplay', elements: [fadeIn(), scene()] }) },
  { id: 'screenplay-a4', name: 'Screenplay (A4)', group: 'Film', icon: 'film', blurb: 'The same format on A4 paper, with matching margins.',
    create: () => newDocument({ template: 'screenplay-a4', elements: [fadeIn(), scene()], page: { ...newDocument().page, width: 8.27, height: 11.69 },
      styles: styles({ general: { right: 7.27 }, scene: { right: 7.27 }, action: { right: 7.27 }, shot: { right: 7.27 }, act: { right: 7.27 }, castlist: { right: 7.27 }, transition: { left: 5.27, right: 7.27 }, character: { right: 7.02 } }) }) },
  { id: 'short-film', name: 'Short film', group: 'Film', icon: 'clapper', blurb: 'A tight ten to fifteen pages, with goals set to match.', create: () => newDocument({ template: 'short-film', elements: [fadeIn(), scene()], goals: goals(12, 1) }) },
  { id: 'documentary', name: 'Documentary', group: 'Film', icon: 'camera', blurb: 'Pictures on the left, narration and interviews on the right.',
    create: () => newDocument({ template: 'documentary', styles: styles(AV), goals: goals(60, 2), elements: [
      scene('OPENING'), el('action', 'What we see. Archive, interview, or the place itself today.'), el('character', 'NARRATOR'), el('dialogue', 'What the picture cannot tell us by itself.'),
      scene('INTERVIEW'), el('action', 'Name and role on screen the first time they speak.'), el('character', 'INTERVIEWEE'), el('dialogue', 'The answer, trimmed to its best sentence.')] }) },

  { id: 'drama-pilot', name: 'One-hour drama pilot', group: 'Television', icon: 'tv', blurb: 'Teaser and five acts, each on a new page.',
    create: () => newDocument({ template: 'drama-pilot', goals: goals(58), styles: styles({ act: { startsPage: true } }), elements: acts([
      ['TEASER', 'The world, the tone and one question, in three pages.', 'END OF TEASER'], ['ACT ONE', 'Meet the people. Give the week\u2019s problem and the season\u2019s problem the same cause.', 'END OF ACT ONE'],
      ['ACT TWO', 'The first plan. Somebody disagrees with it.', 'END OF ACT TWO'], ['ACT THREE', 'The middle of the hour. Change what we think the problem is.', 'END OF ACT THREE'],
      ['ACT FOUR', 'The worst version of events, caused by the lead.', 'END OF ACT FOUR'], ['ACT FIVE', 'Settle the week. Open the season.', 'END OF EPISODE']]) }) },
  { id: 'half-hour-single', name: 'Half-hour, single camera', group: 'Television', icon: 'tv', blurb: 'Cold open and three acts in film-style format.',
    create: () => newDocument({ template: 'half-hour-single', goals: goals(32, 2), elements: acts([
      ['COLD OPEN', 'A complete small joke about who these people are.', 'END OF COLD OPEN'], ['ACT ONE', 'Someone wants something reasonable for an unreasonable reason.', 'END OF ACT ONE'],
      ['ACT TWO', 'The cover-up grows its own cover-up.', 'END OF ACT TWO'], ['ACT THREE', 'All the stories meet in one room.', 'END OF EPISODE']]) }) },
  { id: 'multi-camera', name: 'Multi-camera sitcom', group: 'Television', icon: 'cameras', blurb: 'Double-spaced dialogue, action in capitals, lettered scenes.',
    create: () => newDocument({ template: 'multi-camera', goals: goals(46, 4), numbering: { enabled: true, left: true, right: true, locked: false, start: 1 },
      styles: styles({ scene: { underline: true }, action: { caps: true }, dialogue: { lineSpacing: 2, spaceBefore: 1, right: 6.25 }, parenthetical: { spaceBefore: 1 }, castlist: { caps: false }, act: { startsPage: true } }),
      elements: [
        el('act', 'COLD OPEN'), scene('INT. MAIN SET - DAY', 'A'), el('castlist', '(Everyone in the scene, in brackets)'), el('action', 'Where everyone is when the lights come up.'), el('character', 'FIRST CHARACTER'), el('dialogue', 'The first line gets the first laugh.'),
        el('act', 'ACT ONE', { pageBreak: true }), scene('INT. MAIN SET - LATER', 'B'), el('castlist', '(Cast)'), el('action', 'Somebody enters with news.'),
        scene('INT. SECOND SET - DAY', 'C'), el('castlist', '(Cast)'), el('action', 'The second story starts.'),
        el('act', 'ACT TWO', { pageBreak: true }), scene('INT. MAIN SET - NIGHT', 'D'), el('castlist', '(Cast)'), el('action', 'Both stories need the same sofa.'),
        el('act', 'TAG', { pageBreak: true }), scene('INT. MAIN SET - LATER', 'E'), el('castlist', '(Cast)'), el('action', 'One more joke, after it is all settled.')] }) },
  { id: 'limited-series', name: 'Limited series episode', group: 'Television', icon: 'layers', blurb: 'A long episode without act breaks, titled as a chapter.',
    create: () => newDocument({ template: 'limited-series', goals: goals(56), header: { left: '{title}', center: '', right: '{page}.', visible: true, onFirstPage: false },
      elements: [el('act', 'EPISODE ONE'), el('general', 'Episode title', { align: 'center' }), fadeIn(), scene()] }) },

  { id: 'stage-play', name: 'Stage play', group: 'Stage & Audio', icon: 'theatre', blurb: 'Centered names, full-width dialogue, indented stage directions.',
    create: () => newDocument({ template: 'stage-play', goals: goals(90), styles: styles({
      scene: { align: 'center', next: 'action' }, action: { left: 3.5, right: 7.5 }, character: { left: 1.5, right: 7.5, align: 'center' }, dialogue: { ...WIDE, next: 'character' }, parenthetical: { left: 3.5, right: 7 }, act: { startsPage: true }, castlist: { caps: false } }),
      elements: [el('act', 'ACT ONE'), scene('SCENE 1'), el('action', 'The setting: only what the actors use and the audience must know. Lights up.'), el('character', 'FIRST CHARACTER'), el('dialogue', 'A first line that could only be said in this room.')] }) },
  { id: 'musical', name: 'Musical', group: 'Stage & Audio', icon: 'music', blurb: 'Stage format with indented lyrics in capitals and numbered songs.',
    create: () => newDocument({ template: 'musical', goals: goals(95), styles: styles({
      scene: { align: 'center' }, action: { left: 3.5, right: 7.5 }, character: { left: 1.5, right: 7.5, align: 'center' }, dialogue: { ...WIDE, next: 'character' }, parenthetical: { left: 3.5, right: 7 },
      lyrics: { left: 2.5, right: 7.5, caps: true, italic: false }, shot: { align: 'center', underline: true, next: 'character' }, act: { startsPage: true } }),
      elements: [el('act', 'ACT ONE'), scene('SCENE 1'), el('action', 'Lights up. Someone is about to want something too much to say it.'), el('shot', 'SONG 1: "TITLE"'), el('character', 'FIRST CHARACTER'), el('lyrics', 'The want, in the plainest words'), el('lyrics', 'The reason they cannot have it')] }) },
  { id: 'audio-drama', name: 'Radio / podcast drama', group: 'Stage & Audio', icon: 'mic', blurb: 'Names at the margin, numbered scenes and underlined sound cues.',
    create: () => newDocument({ template: 'audio-drama', goals: goals(30, 2), numbering: { enabled: true, left: true, right: false, locked: false, start: 1 }, styles: styles({
      scene: { bold: true }, shot: { left: 3, right: 7.5, underline: true, next: 'character' }, character: { left: 1.5, right: 7.5 }, dialogue: { left: 3, right: 7.5, next: 'character' }, parenthetical: { left: 3, right: 7 }, action: { left: 3, right: 7.5 } }),
      elements: [scene('INT. KITCHEN - NIGHT'), el('shot', 'SOUND: A TAP DRIPPING INTO A FULL SINK'), el('character', 'FIRST VOICE'), el('dialogue', 'Let them hear the room before anyone describes it.'), el('shot', 'SOUND: THE DRIPPING STOPS')] }) },

  { id: 'commercial-30', name: 'Commercial, 30 seconds', group: 'Short form', icon: 'timer', blurb: 'Picture and sound columns with three timed sections.', create: () => commercial('commercial', 30) },
  { id: 'commercial-60', name: 'Commercial, 60 seconds', group: 'Short form', icon: 'timer', blurb: 'Picture and sound columns with five timed sections.', create: () => commercial('commercial', 60) },
  { id: 'music-video', name: 'Music video', group: 'Short form', icon: 'music', blurb: 'Song sections with performance and story for each.',
    create: () => newDocument({ template: 'music-video', goals: goals(4, 1), styles: styles({ scene: { bold: true, spaceBefore: 1 } }), elements: [
      el('general', 'ARTIST:\nTRACK:\nLENGTH:\nTHE IDEA IN ONE SENTENCE:'),
      ...([['INTRO', 'One image that sets the rules of the world.'], ['VERSE ONE', 'Performance: where and how. Story: who we follow.'], ['CHORUS', 'The biggest move. We should want to see it again.'], ['VERSE TWO', 'Same world, one thing changed.'], ['CHORUS', 'The big move again, bigger or broken.'], ['BRIDGE', 'Somewhere we have not been.'], ['FINAL CHORUS', 'Performance and story meet.'], ['OUTRO', 'The first image, after everything.']] as const).flatMap(([h, t]) => [scene(h), el('action', t)])] }) },
  { id: 'vertical-drama', name: 'Vertical micro-drama episode', group: 'Short form', icon: 'phone', blurb: 'Ninety seconds for a phone screen, ending on a hook.',
    create: () => newDocument({ template: 'vertical-drama', goals: goals(2, 2), header: { left: '{title}', center: '', right: '{page}.', visible: true, onFirstPage: true }, elements: [
      el('act', 'EPISODE 1'), scene('INT. LOCATION - DAY'), el('shot', 'CLOSE ON A FACE'), el('action', 'Three seconds. A reaction to something we have not seen.'), el('action', 'One location, two people, one secret. Frame for faces, not rooms.'), el('shot', 'HOOK'), el('action', 'Cut just before the answer.')] }) },
  { id: 'comic', name: 'Comic / graphic script', group: 'Short form', icon: 'panels', blurb: 'Pages and panels, with captions and balloons under each.',
    create: () => newDocument({ template: 'comic', goals: goals(28, 2), styles: styles({
      act: { align: 'left', bold: true, startsPage: true }, scene: { bold: true, spaceBefore: 1 }, character: { left: 2.5, right: 7.5, next: 'dialogue' }, dialogue: { left: 3, right: 7, next: 'character' }, parenthetical: { left: 3, right: 6.5 } }),
      elements: [el('act', 'PAGE ONE (4 PANELS)'), ...[1, 2, 3, 4].flatMap(n => [scene(`PANEL ${n}`), el('action', ['Wide. Where are we, and what is odd about it?', 'One action, frozen at its clearest moment.', 'A face. What have they just understood?', 'The reason to turn the page.'][n - 1]), ...(n === 1 ? [el('character', 'CAPTION'), el('dialogue', 'Short enough to leave the art alone.')] : [])])] }) },

  { id: 'short-story', name: 'Short story manuscript', group: 'Prose', icon: 'book', blurb: 'Double-spaced manuscript pages with a running header.',
    create: () => prose('short-story', { title: 'Untitled Story', goals: { ...goals(20, 2), dailyWords: 500 }, header: { left: '', center: '', right: '{title} / {page}', visible: true, onFirstPage: false },
      elements: [el('general', 'Story Title', { align: 'center' }), el('general', 'by Your Name', { align: 'center' }), el('action', 'Begin as close to the end as you can.')] },
    { general: { ...PROSE, spaceBefore: 1, lineSpacing: 2, next: 'action' }, action: { ...PROSE, lineSpacing: 2 }, scene: { ...PROSE, align: 'center', spaceBefore: 2, lineSpacing: 2 }, dialogue: { ...PROSE, lineSpacing: 2, next: 'action' } }) },
  { id: 'treatment', name: 'Treatment', group: 'Prose', icon: 'doc', blurb: 'The whole story in present-tense prose, with section heads.',
    create: () => prose('treatment', { title: 'Untitled Treatment', goals: goals(12, 2), elements: [
      el('general', 'TITLE', { align: 'center' }), el('general', 'A treatment by Your Name', { align: 'center' }),
      ...([['LOGLINE', 'Who, what they want, what stands in the way, and why it is hard for this person in particular.'], ['THE WORLD', 'Where and when. What is normal here that would not be anywhere else?'], ['THE PEOPLE', 'A paragraph each. Behaviour before biography.'], ['THE STORY', 'Tell it in order, in the present tense, as you would to someone who has a train to catch.'], ['WHY NOW', 'What made you unable to leave this one alone.']] as const).flatMap(([h, t]) => [scene(h), el('action', t)])] },
    { general: { ...PROSE, spaceBefore: 1 }, scene: { ...PROSE, caps: true, bold: true, spaceBefore: 2 }, action: { ...PROSE, spaceBefore: 1 } }) },
  { id: 'query-letter', name: 'Query letter', group: 'Prose', icon: 'mail', blurb: 'One page to a producer or representative.',
    create: () => prose('query-letter', { title: 'Query Letter', goals: goals(1, 1), header: { left: '', center: '', right: '', visible: false, onFirstPage: false }, elements: [
      'Your Name\nEmail\nPhone', 'Date', 'Dear Name,', 'One sentence on why you are writing to this person and not to anyone else.', 'TITLE is a genre, length. Then the logline: the lead, the aim, the obstacle and the cost of failing.',
      'Two or three sentences of story. Stop at the point where they would want to turn the page.', 'One or two sentences about you, limited to what bears on this script.', 'The script is ready to read, and I would be glad to send it. Thank you for your time.', 'Sincerely,', 'Your Name'].map(t => el('general', t)) },
    { general: { ...PROSE, spaceBefore: 1 }, action: { ...PROSE, spaceBefore: 1 } }) },

  { id: 'three-act', name: 'Three acts', group: 'Story structures', icon: 'structure', blurb: 'Setup, confrontation and resolution in fourteen beats.', create: THREE_ACT },
  { id: 'four-act', name: 'Four acts', group: 'Story structures', icon: 'structure', blurb: 'The long middle split in two: reacting, then attacking.', create: FOUR_ACT },
  { id: 'five-act', name: 'Five acts', group: 'Story structures', icon: 'structure', blurb: 'A rise, a height and a fall. Good for tragedy and power.', create: FIVE_ACT },
  { id: 'eight-sequences', name: 'Eight sequences', group: 'Story structures', icon: 'structure', blurb: 'Eight short films of about fourteen pages each.', create: EIGHT_SEQUENCES },
  { id: 'circular-journey', name: 'Circular journey', group: 'Story structures', icon: 'loop', blurb: 'Eight steps out and back to a home that looks different.', create: CIRCULAR },
  { id: 'mystery-ladder', name: 'Mystery / thriller ladder', group: 'Story structures', icon: 'search', blurb: 'Clues, false answers and a question that turns over.', create: MYSTERY },
  { id: 'romance-arc', name: 'Romance arc', group: 'Story structures', icon: 'heart', blurb: 'Two people, one real obstacle and a choice.', create: ROMANCE },
  { id: 'horror-escalation', name: 'Horror escalation', group: 'Story structures', icon: 'moon', blurb: 'From unease to proof to siege, one closed door at a time.', create: HORROR },
]

export const templateById = (id: string): Template | undefined => TEMPLATES.find(t => t.id === id)

// ---------------------------------------------------------------- the writer's own

/** What a saved template keeps. Everything else belongs to the one script it came from. */
const KEPT = ['template', 'titlePage', 'styles', 'customElements', 'page', 'header', 'footer', 'mores', 'numbering', 'smart', 'macros', 'tagCategories'] as const
/** Script text without anything that points at notes, tags, revisions or tracked changes. */
const cleanText = (list: ScriptElement[], numbers: boolean): ScriptElement[] => list.filter(e => !e.scene?.omitted).map(e => {
  const { alts: _a, altIndex: _i, revDeleted: _r, scene: s, ...rest } = e
  const { omitted: _o, number, ...card } = s ?? {}
  return { ...rest, id: uid('e'), runs: mergeRuns(e.runs.filter(r => r.change?.kind !== 'del').map(({ rev: _v, note: _n, tags: _t, change: _c, ...r }) => r)),
    ...(s ? { scene: { ...card, ...(numbers && number ? { number } : {}) } } : {}) }
})
export function templateFromDocument(doc: ScriptDocument, opts: { text: boolean }): ScriptDocument {
  const kept = Object.fromEntries(KEPT.map(k => [k, doc[k]])) as Partial<ScriptDocument>
  const text = opts.text ? cleanText(doc.elements, doc.numbering.enabled) : []
  return structuredClone(newDocument({ ...kept, numbering: { ...doc.numbering, locked: false }, ...(text.length ? { elements: text } : {}) }))
}
/** A new script from a saved template, with ids of its own. */
export function documentFromTemplate(json: string): ScriptDocument {
  const t = templateFromDocument(normalizeDocument(JSON.parse(json)), { text: true })
  return { ...t, id: uid('d') }
}
/** The file a template is shared as. */
export const templateFile = (name: string, json: string): string => JSON.stringify({ goldenrodTemplate: 1, name, document: JSON.parse(json) }, null, 2) + '\n'
export function readTemplateFile(text: string): { name: string; doc: ScriptDocument } {
  let raw: any
  try { raw = JSON.parse(text) } catch { /* reported below */ }
  if (!raw?.goldenrodTemplate || !raw.document) throw new Error('This file is not a Goldenrod template.')
  if (raw.goldenrodTemplate > 1) throw new Error('This template was saved by a newer version of Goldenrod. Please update the app to use it.')
  return { name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 120) : 'Template', doc: templateFromDocument(normalizeDocument(raw.document), { text: true }) }
}
