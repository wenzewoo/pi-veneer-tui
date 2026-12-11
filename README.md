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
| Startup banner | Logo + text list of loaded resources | Logo + workspace path and branch, aligned with the input box edge; loaded-resource information is hidden |
| Footer | One line of key facts | Two-column layout: status dot, model, thinking level, workspace diff, cost, context meter; the workspace path degrades to its tail on narrow terminals |
| Input box | Plain text between thin rules | Filled panel with a status bar on the left that follows the thinking level and pulses while the agent works; the idle placeholder keeps the cursor block as a focus hint, one column away from the hint text |
| Autocomplete menu | Thin-ruled list | Same panel, selection and checked rows shown by background color instead of `→` / `✓` |
| Dialogs | Thin-ruled boxes | Same filled panel; the two-column gutter matches the slash-command menu (accent bar for the current row, check mark for checked rows); titles, descriptions, hints and list labels share one left edge, consecutive blank rows collapse to one, and one row of padding sits above and below |
| Turn statistics | Nothing | One persisted line per turn: time, tok/s, the turn's ending context (cached) and all output it generated |

Everything degrades to stock Pi output rather than failing: if a structure this skin relies on is missing, that part is skipped and the rest still applies.

Inside dialog panels, every non-tree line is pulled to the same left edge, two columns in like the slash-command menu. The gutter carries the selection bar and check mark, so titles, descriptions, hints and list labels all start at the same column. Leading and trailing blank rows are trimmed, consecutive blank rows collapse to one, and one row of panel padding is added above and below so the content does not touch the panel edges. Session and tree selectors keep their structural tree indentation after the gutter.

Selectors that Pi does not export from its package root, such as `ScopedModelsSelectorComponent`, `ConfigSelectorComponent` and `TrustSelectorComponent`, are matched through their shared `Container.render` and get the same treatment.

## Compatibility

| Pi version | Hide startup resources | Dialog panels | Header / footer / editor |
| --- | --- | --- | --- |
| 1.8.x | yes | yes | yes |
| 1.9.x | yes | yes | yes |
| other | no | classes present | yes |

Hiding startup resources relies on the resource container following the header container in Pi's component tree. This layout is checked on 1.8.x and 1.9.x; other versions keep the built-in resource display. The original container is restored when the extension unloads. The dialog panels patch the built-in dialog classes by name: each class is checked at runtime and silently skipped when it is missing. The header, footer, editor and turn statistics use the public extension API.

## Colours

The skin has no palette of its own. It reads the active theme (`ctx.ui.theme`), so it follows `/theme` including custom themes:

- Panel background → `toolPendingBg`
- Accent, thinking levels, diff colours, meter tones, list markers → the theme's existing tokens (`accent` for the current-row bar, `success` for check marks)
- Thinking-level colours are mixed toward `text` on light themes, so the footer bars and the editor status bar keep their contrast on a light background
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
