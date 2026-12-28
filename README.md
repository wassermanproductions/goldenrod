<p align="center"><img src="docs/images/logo.png" alt="Goldenrod: write, shape, revise, shoot. For filmmakers. Local-first." width="640"></p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache%202.0-blue.svg" alt="License: Apache 2.0"></a>
  <a href="../../releases/latest"><img src="https://img.shields.io/github/v/release/wassermanproductions/goldenrod?label=download" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/platforms-macOS%20·%20Windows%20·%20Linux-2f7bf6" alt="Platforms">
  <a href="https://ko-fi.com/samwasserman"><img src="https://img.shields.io/badge/Ko--fi-support%20Sam%20Wasserman-ff5e5b?logo=kofi&logoColor=white" alt="Support Sam Wasserman on Ko-fi"></a>
</p>

# Goldenrod

The screenwriting studio for filmmakers. Write in industry format, shape the story on a beat board, and carry the script through revisions, locked pages, and production reports, all in one free desktop app.

It is named after the goldenrod sheet, one of the colored pages a script picks up on its way to set. Your scripts are plain files on your own computer. No account, no subscription, no telemetry.

**Created by [Sam Wasserman](https://wassermanproductions.com)**, writer/director, [Wasserman Productions](https://wassermanproductions.com) · [wasserman.ai](https://wasserman.ai). Released under the Apache License 2.0.

> ☕ **A little support goes a long way!** Goldenrod is created and
> maintained by **Sam Wasserman**. If you'd like to help Sam keep creating
> tools for filmmakers, you can support him at
> **[ko-fi.com/samwasserman](https://ko-fi.com/samwasserman)**.
> Donations are optional, but extremely helpful and appreciated.

Part of the [**Wasserman Filmmaker Suite**](https://github.com/wassermanproductions/wassermans-filmmaker-suite), alongside [ScriptBreak](https://github.com/wassermanproductions/scriptbreak), [Cork Board](https://github.com/wassermanproductions/cork-board), [Slate](https://github.com/wassermanproductions/slate), [Blockout](https://github.com/wassermanproductions/blockout), and more.

![The script editor with the scene navigator open](docs/images/hero.png)

## ⬇ Download

**macOS: paste one line, done.** Open Terminal (⌘-Space, type "Terminal") and paste:

```bash
curl -fsSL https://raw.githubusercontent.com/wassermanproductions/goldenrod/main/install.sh | bash
```

It downloads the latest universal build (Apple Silicon and Intel), installs it to Applications, and opens it. ([The script](install.sh) is short; read it if you like.)

| Platform | Download | After downloading |
|---|---|---|
| macOS (Apple Silicon & Intel) | [`Goldenrod-macOS-universal.dmg`](../../releases/latest/download/Goldenrod-macOS-universal.dmg) | See the unsigned-app note below |
| Windows | [`Goldenrod-Setup.exe`](../../releases/latest/download/Goldenrod-Setup.exe) | If SmartScreen appears, click **More info → Run anyway**. |
| Linux | [`Goldenrod-Linux-x86_64.AppImage`](../../releases/latest/download/Goldenrod-Linux-x86_64.AppImage) | `chmod +x` it, then run it. |

Portable builds are on the [Releases page](../../releases/latest).

<details>
<summary><b>Installing the macOS DMG by hand?</b></summary>

Browser downloads of apps that are not notarized by Apple are quarantined, and macOS may claim the app is "damaged." It isn't. Open the DMG, drag **Goldenrod** into **Applications**, then paste this into Terminal once:

```bash
xattr -cr "/Applications/Goldenrod.app"
```

</details>

## Screenshot tour

|  |  |
|---|---|
| ![Character names offered from the first letter](docs/images/suggest.png) | ![The thesaurus beside the script](docs/images/thesaurus.png) |
| **Suggestions**: type a letter and Goldenrod offers the names, places, and times already in your script. | **Thesaurus**: English synonyms, offline, beside the page. |
| ![Beat board with linked beats](docs/images/board.png) | ![Scenes as index cards](docs/images/cards.png) |
| **Beat Board**: an endless canvas for beats, images, and the lines between them. Send any beat to the script. | **Index Cards**: every scene as a card with summary, cast, color, and length. Drag to restructure the script. |
| ![Outline timeline against the script](docs/images/outline.png) | ![Script insights charts](docs/images/insights.png) |
| **Outline Timeline**: acts, sequences, and beats on a page ruler, above the script as written. | **Insights**: scene rhythm, dialogue balance, who is on screen, and your writing history. |
| ![Revision colors and marks](docs/images/revisions.png) | ![Production reports](docs/images/reports.png) |
| **Revisions**: colored sets, margin marks, locked pages, and A/B scene numbers. | **Reports**: scenes, locations, cast, tags, and more, to PDF or CSV. |

![The Midnight theme in Focus Mode](docs/images/midnight.png)

## Features

### Write
- **Format as you type.** Return and Tab move between scene heading, action, character, parenthetical, dialogue, and transition. Real pages, real page breaks, automatic (MORE) and (CONT'D).
- **Suggestions from the first letter.** Type `A` and it offers Adam. Characters, locations, times of day, extensions, and transitions, all learned from your script, plus the person most likely to speak next.
- **Dual dialogue, alternate lines, title page, lyrics, act breaks**, and custom element styles.
- **Check Spelling, an offline thesaurus, and a name finder.** Pick a synonym and it keeps the ending of the word it replaces.
- **Text shortcuts and autocorrect**, and find and replace by element, formatting, or regular expression.
- **Outline text** on the page that never prints, and **Insert Script** to join drafts together.
- **One window per script**, Focus Mode, typewriter scrolling, split view, and Daylight, Night, and Midnight themes.
- **27 templates**: 19 formats for features, TV, stage, audio, comics, commercials, and short form, and eight story structures. Save your own setup as a template too.

### Shape
- **Beat Board, Index Cards, and Outline Timeline**, all tied to the same script. Print a board on one page or across a wall.
- **Character Arcs** follow one person scene by scene.
- **Navigator** for scenes, characters, notes, tags, and bookmarks. Drag scenes to reorder.
- **Script notes** with categories, and character profiles with highlight colors.

### Revise
- **Revision Mode** with twelve colored sets, margin marks, and colored pages in the PDF.
- **Track Changes** with accept and reject, and **Compare Scripts** side by side.
- **Export Back** writes your changes into a partner's `.fdx` file, checks that they have not changed it, and keeps the old version.
- **Snapshots**, automatic backups in a folder you choose, autosave, and crash recovery.

### Prep
- **Scene numbers, locked pages, A pages, A/B scenes**, and omitted scenes.
- **Production tags** across 18 categories, and reports for scenes, locations, characters, cast, notes, and tags.
- **Headers, footers, and watermarks.**

### Stay on it
- **Daily goals, deadlines, sprints, and streaks.**
- **Table Read** speaks the script aloud with a voice for each character.
- **Format Check** finds common mistakes and fixes most of them in one click.

## Files

| Format | Open | Export |
|---|:---:|:---:|
| Goldenrod (`.goldenrod`) | ✓ | ✓ |
| `.fdx` | ✓ | ✓ |
| `.fdr` (older files) | ✓ | Export as `.fdx` |
| Fountain | ✓ | ✓ |
| PDF | ✓ (text PDFs, not scans) | ✓ |
| Word (`.docx`) | ✓ | ✓ |
| Plain text | ✓ | ✓ |
| Cork Board project | ✓ | ✓ |
| RTF, web page, dialogue CSV |  | ✓ |

The `.goldenrod` format keeps everything. Other formats carry the script itself and as much of the rest as they can hold; for example, Fountain has no colors, and beat board images stay in the Goldenrod file.

**With the suite:** export to `.fdx` or Fountain for a full breakdown in ScriptBreak, or trade projects with Cork Board in both directions.

## Agent control (MCP)

Any MCP client can read, write, renumber, report on, and export `.goldenrod` scripts without opening the app. One file, no dependencies, Node 18 or later.

```bash
claude mcp add goldenrod -- node /absolute/path/to/goldenrod/mcp/goldenrod-mcp.mjs
```

See [`mcp/README.md`](mcp/README.md) for the tools and other clients.

## Privacy

Your scripts never leave your computer. Goldenrod goes online only to check for a new version (you can turn this off), to open links you click, and, on Windows and Linux, to fetch a spelling dictionary the first time one is needed.

## Build from source

```bash
npm install
npm run dev
```

`npm run check` runs every test. `npm run package:mac`, `package:win`, and `package:linux` write installers to `release/`. The [Usage Guide](docs/USAGE.md) covers the app in depth, and [ARCHITECTURE.md](docs/ARCHITECTURE.md) covers the code.

## Support

Using the app, sharing it, starring the repository, and contributing code all help. Thank you.

- [GitHub Sponsors](https://github.com/sponsors/wassermanproductions)
- [Ko-fi](https://ko-fi.com/samwasserman)
