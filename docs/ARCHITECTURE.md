# Goldenrod architecture

- `src/core` — pure TypeScript, no DOM/Node/Electron. Model, formats, layout, reports. Unit-tested; reused by the MCP server.
- `src/main`, `src/preload` — Electron shell. All disk access. Exposes `window.goldenrod` (`src/core/bridge.ts`).
- `src/renderer` — React 19 UI + ProseMirror editor.

## Core module contracts

| File | Exports |
|---|---|
| `model.ts` | types, `newDocument`, `normalizeDocument`, `el`, `uid`, `textOf`, `liveTextOf`, `mergeRuns` |
| `layout.ts` | `layoutScript(doc, opts?): Layout`, `wrapRuns(runs, cols, caps?)`, `columnsFor(style)`, `lockPages(doc): LockedPage[]`, `pageLabelAt(layout, elementId)` |
| `numbering.ts` | `renumberScenes(doc): ScriptElement[]` (respects locked → 12A), `sceneList(doc, layout?): SceneInfo[]`, `omitScene`, `restoreScene` (elements in → elements out) |
| `print.ts` | `renderPrintHtml(doc, opts: PrintOptions): string` self-contained paged HTML; `renderTableHtml(title, subtitle, columns, rows, opts)` for reports, `renderCardsHtml(cards, perPage, opts)` |
| `formats/index.ts` | `importFile(name, bytes): Promise<ScriptDocument>`, `exportFile(doc, format): string \| Uint8Array` |
| `formats/fdx.ts`, `fountain.ts`, `text.ts`, `docx.ts`, `rtf.ts`, `html.ts`, `corkboard.ts`, `pdf.ts` | one parse and/or serialize pair each |
| `smart.ts` | `suggest(doc, elementId \| null, type, textBeforeCursor): Suggestion[]`, `collectSmart(doc)`, `parseHeading(text)`, `characterName(text)` (strips extensions) |
| `reports.ts` | `sceneReport, locationReport, characterReport, castReport, notesReport, tagsReport, scriptReport, statistics, dialogueReport` → `Report {title, columns, rows, summary}`; `reportToCsv` |
| `insights.ts` | `insights(doc, layout)` numbers for charts |
| `compare.ts` | `compareScripts(a, b): CompareResult` |
| `check.ts` | `checkFormat(doc): Issue[]` each with optional `fix(doc) → doc` |
| `templates.ts` | `TEMPLATES: Template[]` `{id, name, group, blurb, create(): ScriptDocument}` |
| `sample.ts` | `sampleScript(): ScriptDocument` |

Rules: core functions never mutate their inputs. Elements are a flat list; dual dialogue is expressed by
consecutive `dual:'left'` then `dual:'right'` elements.
