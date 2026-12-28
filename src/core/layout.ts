/** Pagination contract. The implementation replaces the stub below. */
import type { ScriptDocument, ScriptElement, ElementStyle, LockedPage, Run } from './model'

/** One printed line. `from`/`to` are character offsets into the element's live text. */
export interface LaidLine {
  kind: 'text' | 'blank' | 'more' | 'contd' | 'sceneBottom' | 'sceneTop'
  elementId: string | null
  type: ElementStyle | null
  elementType: ScriptElement['type'] | null
  runs: Run[]
  from: number
  to: number
  /** Column from the left edge of the paper, in characters (10 per inch). */
  col: number
  /** Line index from the top margin. */
  row: number
  dual?: 'left' | 'right'
  sceneNumber?: string
  /** Revision set to mark in the margin, 0 = none. */
  rev: number
}
export interface LaidPage {
  index: number
  /** Printed label: "12", "12A". */
  label: string
  lines: LaidLine[]
  /** Highest revision set on the page, 0 = unrevised. Picks the paper colour. */
  rev: number
  /** Lines left empty at the bottom. */
  spare: number
}
/** Where a page starts inside the document, for drawing breaks in the editor. */
export interface PageBreak {
  /** Label of the page that starts here. */
  label: string
  pageIndex: number
  elementId: string
  /** Character offset (live text) inside the element; 0 = before it. */
  offset: number
  /** Unused lines on the page that just ended, before its bottom margin. */
  spare: number
  /** Text printed around the break. */
  more?: string
  contd?: string
  sceneBottom?: string
  sceneTop?: string
}
export interface Layout {
  pages: LaidPage[]
  breaks: PageBreak[]
  /** Page label by element id (page the element starts on). */
  pageOf: Map<string, string>
  pageIndexOf: Map<string, number>
  linesPerPage: number
  /** Total length in eighths of a page. */
  eighths: number
  /** (CONT'D) shown automatically after these character cues. */
  autoContd: Set<string>
  lineCount: Map<string, number>
}
export function layoutScript(_doc: ScriptDocument): Layout { throw new Error('not implemented') }
export function lockPages(_doc: ScriptDocument): LockedPage[] { throw new Error('not implemented') }
