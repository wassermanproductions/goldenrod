import { useApp, type NavTab } from '../state/store'
import { Resizer, Tabs } from './common'
import { ScenesTab } from './nav/Scenes'
import { CharactersTab } from './nav/Characters'
import { NotesTab } from './nav/Notes'
import { TagsTab } from './nav/Tags'
import { MarksTab } from './nav/Marks'
import { ErrorBoundary } from './ErrorBoundary'

const TABS: readonly (readonly [NavTab, string])[] = [['scenes', 'Scenes'], ['characters', 'People'], ['notes', 'Notes'], ['tags', 'Tags'], ['marks', 'Marks']]
const VIEWS = { scenes: ScenesTab, characters: CharactersTab, notes: NotesTab, tags: TagsTab, marks: MarksTab }

export function Navigator() {
  const tab = useApp(s => s.prefs.navTab)
  const width = useApp(s => s.prefs.navWidth)
  const setPrefs = useApp(s => s.setPrefs)
  const View = VIEWS[tab] ?? ScenesTab
  return <aside className="g-panel" data-side="left" style={{ width: `min(${width}px, max(218px, 23vw))` }} aria-label="Navigator">
    <Tabs label="Navigator" value={tab} options={TABS} onChange={navTab => setPrefs({ navTab })} />
    <ErrorBoundary name="navigator" resetKey={tab}><View /></ErrorBoundary>
    <Resizer label="Navigator width" value={Math.min(width, Math.max(218, Math.round(innerWidth * 0.23)))} min={224} max={460} side={1} reset={280} style={{ right: -5 }}
      onChange={(navWidth, done) => done ? setPrefs({ navWidth }) : useApp.setState(s => ({ prefs: { ...s.prefs, navWidth } }))} />
  </aside>
}
