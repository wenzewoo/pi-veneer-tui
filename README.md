# pi-veneer-tui

Veneer for the Pi TUI — a panel-based skin that rebuilds the header, footer, input box and dialogs of the [Pi coding agent](https://pi.dev) as one continuous surface.

> **Unofficial.** Not affiliated with, endorsed by, or sponsored by the Pi project. See [NOTICE](./NOTICE).

![pi-veneer-tui in a Pi session](./assets/screenshot.webp)

Header, input panel, per-turn statistics, footer meters and the workspace diff, all colored from the theme's own tokens.

## Install

```bash
pi install npm:@wenzewoo/pi-veneer-tui
```

Or from the repository, following `main`:

```bash
pi install git:github.com/wenzewoo/pi-veneer-tui
```

Changes to the TUI take effect on the next session, or immediately after `/reload`.

Uninstall:

```bash
pi remove npm:@wenzewoo/pi-veneer-tui
```

### Updates

```bash
pi update --extensions
```

A changelog is shown on the first launch after the `version` field in `package.json` increases, read from [CHANGELOG.md](./CHANGELOG.md).

## What it changes

| Area | Stock Pi | pi-veneer-tui |
| --- | --- | --- |
| Startup banner | Logo + text list of loaded resources | Logo + workspace path, branch, and the resource list rendered as an aligned table |
| Footer | One line of key facts | Two-column layout: status dot, model, thinking level, workspace diff, cost, context meter; the workspace path degrades to its tail on narrow terminals |
| Input box | Plain text between thin rules | Filled panel with a status bar on the left that follows the thinking level and pulses while the agent works |
| Autocomplete menu | Thin-ruled list | Same panel, selection and checked rows shown by background color instead of `→` / `✓` |
| Dialogs | Thin-ruled boxes | Same filled panel, selection by background color |
| Turn statistics | Nothing | One line after each reply: time, tok/s, input (cached), output; persisted with the session |

Everything degrades to stock Pi output rather than failing: if a structure this skin relies on is missing, that part is skipped and the rest still applies.

## Compatibility

| Pi version | Banner table | Dialog panels | Header / footer / editor |
| --- | --- | --- | --- |
| 1.8.x | yes | yes | yes |
| other | no | no | yes |

The banner table and the dialog panels reach into Pi internals: the resource container's position in the component tree, and the `render()` method of the built-in dialog classes. Both are gated behind an exact `1.8.x` version check (`index.ts`, `panels.ts`) and silently skip on any other version. The header, footer, editor and turn statistics only use the public extension API and work on any version that has `setHeader` / `setFooter` / `setEditorComponent`.

If you run a newer Pi and those two areas stopped applying, that is the version gate, not a bug in the rest of the skin.

## Colours

The skin has no palette of its own. It reads the active theme (`ctx.ui.theme`), so it follows `/theme` including custom themes:

- Panel background → `toolPendingBg`
- Accent, thinking levels, diff colours, meter tones → the theme's existing tokens
- The working pulse interpolates between the thinking color and the accent, toward black on light themes and white on dark ones

## Development

Requires Node >= 22.19.

```bash
npm install
npm run typecheck   # tsc --noEmit
npm run format      # biome format --write
npm test            # typecheck + format:check
```

The package ships TypeScript sources; Pi loads `index.ts` directly, so there is no build step. Pi installs from git with dev dependencies omitted, so none of the above is needed at runtime — the `@earendil-works/*` packages are resolved from Pi's own copies through its extension module mapping.

Layout:

```text
index.ts       extension entry: wiring, animation timer, version gate
runtime.ts     shared state: context, theme access, turn stats, workspace summary
ui.ts          pure layout helpers: spread, flow, tailPath, meter, color ramps
header.ts      startup banner
footer.ts      status line
editor.ts      input panel (extends CustomEditor)
turn.ts        per-turn statistics as a custom entry
workspace.ts   debounced `git diff --numstat` / `git status` summary
panels.ts      dialog panel restyling (patches Pi internals)
```

## License

Apache-2.0. See [LICENSE](./LICENSE) and [NOTICE](./NOTICE).
