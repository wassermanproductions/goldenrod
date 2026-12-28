# Goldenrod MCP server

Read, edit, number, report on, and export [Goldenrod](https://github.com/wassermanproductions/goldenrod) scripts from any MCP client, without opening the app. It works directly on `.goldenrod` files. One file, no dependencies, Node 18 or later.

## Connect

**Claude Code**

```bash
claude mcp add goldenrod --env GOLDENROD_SCRIPT=/absolute/path/to/script.goldenrod -- node /absolute/path/to/goldenrod/mcp/goldenrod-mcp.mjs
```

**Codex** (`~/.codex/config.toml`)

```toml
[mcp_servers.goldenrod]
command = "node"
args = ["/absolute/path/to/goldenrod/mcp/goldenrod-mcp.mjs"]
env = { GOLDENROD_SCRIPT = "/absolute/path/to/script.goldenrod" }
```

**Hermes** (`~/.hermes/config.yaml`)

```yaml
mcp_servers:
  goldenrod:
    command: "node"
    args: ["/absolute/path/to/goldenrod/mcp/goldenrod-mcp.mjs"]
    env:
      GOLDENROD_SCRIPT: "/absolute/path/to/script.goldenrod"
```

Any other client: run `node goldenrod-mcp.mjs` over stdio. Set `GOLDENROD_SCRIPT`, or pass `script` on each call.

## Safety

- Close the script in the app before editing it here, then reopen it, so the two never overwrite each other.
- Every edit keeps the previous version beside the script as `.bak`.
- Creating, importing, and exporting never overwrite an existing file.

## Tools

| Tool | What it does |
|---|---|
| `list_templates` | List script and story-structure templates. |
| `create_script` | Create a new .goldenrod script, optionally from a template. |
| `import_script` | Convert an .fdx, .fdr, .fountain, .pdf, .docx, .txt or Cork Board .json file into a new .goldenrod script. |
| `export_script` | Export to fdx, fountain, txt, docx, rtf, html or corkboard. |
| `get_overview` | Title, page count, scenes, characters and statistics. |
| `list_scenes` | Every scene with id, number, heading, page, length, characters and summary. |
| `read_scene` | The elements of one scene. |
| `read_script` | A slice of the script as elements. |
| `search` | Find text in the script. |
| `insert_elements` | Insert elements after a given element, or at the end. |
| `update_element` | Replace the text and/or type of one element. Inline formatting on it is reset when the text changes. |
| `delete_elements` | Delete elements by id. |
| `set_scene_card` | Set a scene's title, summary or color. |
| `move_scene` | Move a scene before another scene, or to the end. |
| `omit_scene` | Omit a scene (its number is kept) or restore it. |
| `number_scenes` | Number scenes. Locked scripts give new scenes A/B numbers. |
| `add_beat` | Add a card to the beat board. |
| `list_beats` | Every beat board card. |
| `add_note` | Add a general ScriptNote. |
| `list_notes` | Every ScriptNote. |
| `get_report` | Production report as rows. |
| `check_format` | Formatting problems in the script. |

PDF export needs the desktop app.

## Build

`npm run build:mcp` bundles `server.ts` into `goldenrod-mcp.mjs`.
