import type { ComponentType } from 'react'
import { useApp, type DialogId } from '../state/store'
import { ExportDialog, HistoryDialog } from './files'
import { SaveTemplateDialog, TemplatesDialog } from './templates'
import { InsertScriptDialog } from './insertScript'
import { GotoDialog, PaletteDialog } from './palette'
import { ElementsDialog, HeadersDialog, TitlePageDialog } from './page'
import { CheckDialog, SmartDialog, MacrosDialog, RenameCharacterDialog, TagDialog } from './tools'
import { ReportsDialog } from './reports'
import { CompareDialog } from './compare'
import { GoalsDialog } from './goals'
import { ReadAloudDialog } from './readAloud'
import { SceneNumbersDialog, RevisionsDialog, ReviewChangesDialog } from './production'
import { ShortcutsDialog, AboutDialog, SettingsDialog } from './app'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const DIALOGS: Record<DialogId, ComponentType<{ arg?: any }>> = {
  templates: TemplatesDialog, export: ExportDialog, history: HistoryDialog, goto: GotoDialog, palette: PaletteDialog, elements: ElementsDialog, headers: HeadersDialog,
  titlePage: TitlePageDialog, check: CheckDialog, smart: SmartDialog, macros: MacrosDialog, renameCharacter: RenameCharacterDialog, reports: ReportsDialog, compare: CompareDialog,
  goals: GoalsDialog, readAloud: ReadAloudDialog, sceneNumbers: SceneNumbersDialog, revisions: RevisionsDialog, reviewChanges: ReviewChangesDialog, shortcuts: ShortcutsDialog,
  about: AboutDialog, settings: SettingsDialog, tag: TagDialog, saveTemplate: SaveTemplateDialog, insertScript: InsertScriptDialog,
}
const NO_DOC = new Set<DialogId>(['templates', 'palette', 'shortcuts', 'about', 'settings'])

export default function Dialogs() {
  const dialog = useApp(s => s.dialog)
  const hasDoc = useApp(s => !!s.doc)
  if (!dialog || (!hasDoc && !NO_DOC.has(dialog.id))) return null
  const View = DIALOGS[dialog.id]
  return <View key={dialog.id} arg={dialog.arg} />
}
