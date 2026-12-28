# Goldenrod usage guide

## Start a script

The Home screen offers a blank script, 27 templates, your recent files, and a sample script that uses most of the features. Open the sample first if you want to look around.

Open or drop in a `.fdx`, `.fdr`, Fountain, PDF, Word, plain text, or Cork Board file and Goldenrod makes an editable copy. Your original is left alone until you choose where to save.

**Each script has its own window.** The Window menu lists every open script, and opening a file that is already open brings its window forward. To open a recent script in a new window, right-click it on the Home screen, or hold ⌘ (Ctrl on Windows and Linux) and click. You can copy or drag between scripts and the elements keep their types.

**Make your own template** with **File → Save as Template**. It keeps your styles, page layout, headers, numbering, word lists, macros, tag categories, and title page, and the text too if you like. Notes, snapshots, revision marks, and locked pages are never included. Find it under My templates.

## Write

**Return** moves to the element that usually comes next. **Tab** changes the element you are on. Between them you rarely need the mouse:

| You are in | Return gives | Tab gives |
|---|---|---|
| Scene heading | Action | Character |
| Action | Action | Character |
| Character | Dialogue | Parenthetical |
| Dialogue | Action | Parenthetical |
| Parenthetical | Dialogue | Dialogue |
| Transition | Scene heading | Action |

- Type `int` or `ext` at the start of a line, with or without the period, and it becomes a scene heading.
- **Return** on an empty scene heading opens the element picker.
- **Shift+Return** adds a line break inside an element.
- `(` on an empty dialogue line starts a parenthetical.
- In a note or any other side field, **Escape** keeps what you typed and goes back to the script.
- **F6** and **Shift+F6** move the keyboard between the script and the panels around it.

### Suggestions

Goldenrod learns the names, places, and times in your script and offers them as you type. If the script has an Adam, typing `A` on a character line offers him.

- On a scene heading you get INT./EXT., then locations, then times of day. On a character line you get names, then extensions such as (V.O.). Transitions have their own list.
- A new character line starts with the person most likely to speak next.
- **Return** accepts the highlighted suggestion and moves on. After INT./EXT. or a location it stays on the line, ready for what comes next. **Tab** accepts it and stays. The arrow keys choose another.
- **Escape** hides the list for that line and leaves the other kinds alone.
- Turn any kind off in **Settings → Writing**. Edit the lists, or stop a word from being suggested, in **Tools → Autocomplete Lists**.

### Words

- **Check Spelling** (F7) goes through a selection, a scene, or the whole script. Names and scene headings are left alone. Ignore All lasts for this script; Add to Dictionary lasts for every script.
- Right-click a misspelled word to fix it.
- **Settings → Spelling** picks the languages on Windows and Linux. Each dictionary is downloaded once. On a Mac, Goldenrod uses the languages in System Settings.
- **Thesaurus** (Shift+F7, or right-click → Synonyms) works offline and covers English. The word you pick keeps its ending: *walked* becomes *marched*.
- **Find a Name** in the Tools menu suggests character names by origin and first letter, and avoids initials you have already used.

### More on the page

**Outline text** lets you plan inside the script: choose Outline 1, 2, 3, or Outline Text from **Format → Element**. It shows on the page but never prints and never changes the page count. **View → Show Outline Text** hides it.

**Insert Script** in the File menu adds another script after the current scene or at the end. Characters, tags, notes, beats, and word lists join yours, and one undo takes it all back.

**Zoom** with the slider at the bottom right. The page shrinks by itself when a panel needs the room. **View → Fit Page Width** keeps the whole page across the window, whatever its size.

**Find & Replace** can also look for formatting: bold, italic, underlined, highlighted, revised, or noted text, with or without words.

**Dual dialogue** pairs the speech you are in with the one beside it. **Alternate Line** keeps several versions of a line and lets you switch between them. **Shortcuts & Autocorrect** expands your own abbreviations.

## Shape the story

- **Beat Board**: double-click to add a beat. Drag from the edge of a card to connect it to another. Drop an image on a card. Send a beat to the script or the outline when it is ready.
- **Index Cards**: one card per scene. Drag to restructure; the script follows.
- **Outline Timeline**: lanes of acts, sequences, and beats on a page ruler, above the script as written. Ripple pushes later items along as you make room.
- **Insights**: scene lengths, dialogue balance, who appears where, and your writing history.
- **Character Arcs**: one character, scene by scene, with their lines and a note on what changes for them.
- **Split View** puts any two of these side by side.

The printer button on the Beat Board and the Outline Timeline prints them or saves a PDF, on one page or spread over several.

## Revise

1. Open **Production → Revisions** and start a set. Blue comes first.
2. Turn on **Revision Mode**. New and changed text takes the set's color, and an asterisk prints in the margin.
3. Export the full script, or only the revised pages, from **Export PDF**.

**Track Changes** is for working with a partner: every edit is kept until someone accepts or rejects it. **Review Changes** opens a bar above the script and steps through them while you keep writing. **Format Check** works the same way. **Compare Scripts** shows two drafts side by side, and can bring the differences in as a revision set.

## Prepare for production

- **Scene Numbers** adds numbers in either margin. Lock them and a new scene between 12 and 13 becomes 12A. A script that arrives with numbers such as 12A keeps them, already locked. Unlock them in the same place.
- **Lock Pages** freezes page numbers. Added material makes A pages; cuts leave a page short.
- **Omit Scene** prints OMITTED beside the number and keeps the scene so you can restore it.
- **Production Tags** mark props, wardrobe, vehicles, and more. Select the text, then tag it.
- **Reports** cover scenes, locations, characters, cast, notes, and tags. Export them as PDF or CSV.

## Your files

A `.goldenrod` file holds the script and everything around it: beats, outline, notes, tags, revisions, goals, and snapshots. Goldenrod saves an open file as you work, keeps dated backups, and offers to recover unsaved work after a crash. **Snapshots & Backups** in the File menu has both. To keep backups somewhere else, such as an external drive, choose a folder in **Settings → Files and you**.

If a sync service or another program changes a script you have open, Goldenrod does not save over it. Autosave stops, and Save asks whether to replace the other version, which is kept as a backup, or to save yours under a new name.

### Working with a partner in .fdx

Open their file, write, then choose **File → Export Back**, which shows the name of their file. Goldenrod asks the first time, warns you if the file has changed since, and keeps the version it replaces in Snapshots & Backups. An `.fdx` file has no room for snapshots, goals, character profiles, or Beat Board pictures, and tracked changes go in as if accepted, so save a Goldenrod script to keep everything.

| Going to | Use | Stays behind |
|---|---|---|
| Another screenwriting app | `.fdx` | Beat images and connecting lines, snapshots |
| Any text editor | Fountain | Colors, strikethrough, tags |
| Notes in a word processor | Word | Planning views |
| Readers and crew | PDF | |

Older `.fdr` scripts open with their elements, bold, italic, underline, and title page. Notes and revision marks in them are left behind. Special elements in an `.fdx` file, such as "Text Message", keep their name and look and go back out the same way. To send the script on, export it as `.fdx`.

PDFs open as editable scripts if they contain real text. Scans do not, because Goldenrod does not read text from images.

## Keyboard shortcuts

| Command | macOS | Windows and Linux |
|---|---|---|
| New Script | ⌘ N | Ctrl+N |
| New from Template | ⌘ ⇧ N | Ctrl+Shift+N |
| New Window | ⌘ ⇧ O | Ctrl+Shift+O |
| Open | ⌘ O | Ctrl+O |
| Close Script | ⌘ W | Ctrl+W |
| Save | ⌘ S | Ctrl+S |
| Save As | ⌘ ⇧ S | Ctrl+Shift+S |
| Import (.fdx, .fdr, Fountain, PDF, Word, text) | ⌘ ⇧ I | Ctrl+Shift+I |
| Export | ⌘ E | Ctrl+E |
| Export PDF | ⌘ ⇧ E | Ctrl+Shift+E |
| Print | ⌘ P | Ctrl+P |
| Undo | ⌘ Z | Ctrl+Z |
| Redo | ⌘ ⇧ Z | Ctrl+Shift+Z |
| Select Scene | ⌘ ⇧ A | Ctrl+Shift+A |
| Find & Replace | ⌘ F | Ctrl+F |
| Find Next | ⌘ G | Ctrl+G |
| Find Previous | ⌘ ⇧ G | Ctrl+Shift+G |
| Go to Scene or Page | ⌘ J | Ctrl+J |
| Command Palette | ⌘ K | Ctrl+K |
| Script | ⌘ ⌥ 1 | Alt+Shift+1 |
| Index Cards | ⌘ ⌥ 2 | Alt+Shift+2 |
| Beat Board | ⌘ ⌥ 3 | Alt+Shift+3 |
| Outline Timeline | ⌘ ⌥ 4 | Alt+Shift+4 |
| Script Insights | ⌘ ⌥ 5 | Alt+Shift+5 |
| Split View | ⌘ ⌥ S | Alt+Shift+S |
| Navigator | ⌘ ⌥ N | Alt+Shift+N |
| Inspector | ⌘ ⌥ I | Alt+Shift+I |
| Focus Mode | ⌘ ⇧ F | Ctrl+Shift+F |
| Typewriter Scrolling | ⌘ ⌥ T | Alt+Shift+T |
| Zoom In | ⌘ = | Ctrl+= |
| Zoom Out | ⌘ - | Ctrl+- |
| Actual Size | ⌘ 0 | Ctrl+0 |
| Scene Heading | ⌘ 1 | Ctrl+1 |
| Action | ⌘ 2 | Ctrl+2 |
| Character | ⌘ 3 | Ctrl+3 |
| Parenthetical | ⌘ 4 | Ctrl+4 |
| Dialogue | ⌘ 5 | Ctrl+5 |
| Transition | ⌘ 6 | Ctrl+6 |
| Shot | ⌘ 7 | Ctrl+7 |
| Act / Section | ⌘ 8 | Ctrl+8 |
| Cast List | ⌘ 9 | Ctrl+9 |
| Bold | ⌘ B | Ctrl+B |
| Italic | ⌘ I | Ctrl+I |
| Underline | ⌘ U | Ctrl+U |
| Strikethrough | ⌘ ⇧ X | Ctrl+Shift+X |
| Highlight | ⌘ ⇧ H | Ctrl+Shift+H |
| Clear Formatting | ⌘ \ | Ctrl+\ |
| Dual Dialogue | ⌘ D | Ctrl+D |
| Page Break Before | ⌘ ↩ | Ctrl+Enter |
| New Scene | ⌘ ⇧ ↩ | Ctrl+Shift+Enter |
| Script Note | ⌘ ⇧ M | Ctrl+Shift+M |
| Bookmark | ⌘ ⇧ B | Ctrl+Shift+B |
| Alternate Line | ⌘ ⇧ L | Ctrl+Shift+L |
| Production Tag | ⌘ ⇧ T | Ctrl+Shift+T |
| Check Spelling | F7 | F7 |
| Thesaurus | ⇧ F7 | Shift+F7 |
| Format Check | ⌘ ⇧ K | Ctrl+Shift+K |
| Reports | ⌘ ⇧ R | Ctrl+Shift+R |
| Revision Mode | ⌘ ⌥ R | Alt+Shift+R |
| Track Changes | ⌘ ⌥ G | Alt+Shift+G |
| Next Window | ⌘ ` | Ctrl+F6 |
| Keyboard Shortcuts | ⌘ / | Ctrl+/ |
| Settings | ⌘ , | Ctrl+, |

The same list is in the app under **Help → Keyboard Shortcuts**.
