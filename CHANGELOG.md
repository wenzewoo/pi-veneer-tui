# Changelog

## [0.2.2]

- Startup resource sections are hidden on Pi 1.9.x as well, and the banner starts at the input box edge
- The idle editor keeps its cursor block as a focus hint, one column away from the placeholder;
  the body and autocomplete menu start one column after the status bar
- The footer context meter fills its empty cells with dots instead of shaded blocks, so a low
  reading no longer turns into a grey band
- The footer status indicator is a hollow/filled circle

## [0.2.1]

- Turn statistics now match pi-acp's definition: one line per user turn (all model requests until
  `agent_settled`) instead of one line per reply. `⇡` is the prompt of the turn's last request —
  the context the turn ended on — with its cached tokens; `⇣` is all output generated in the turn.
  Billed totals, cache, cost and context-window occupancy stay in the persisted entry, and the
  expanded line shows `ctx`
- Speed is output tokens over assistant message streaming time only (`message_start` →
  `message_end`), so tool execution no longer dilutes tok/s, and a zero-output turn hides the field
- Token and duration formatting carries at unit boundaries: `119.5s` prints `2m`, not `1m60s`,
  and `999,950` tokens print `1M`, not `1000k`

## [0.2.0]

- Dialog panels now apply on Pi 1.9.x as well; the banner resource table remains 1.8.x-only
- Dialog list styling is unified with the slash-command menu: a two-column gutter, an accent bar for the current row, a check mark for checked rows, one left edge for titles/descriptions/hints/list labels, consecutive blank rows collapsed, and one row of panel padding above and below
- List rows detect `→`, `›`, `❯`, `▸` and `✓` markers at their real indent, so session, tree, user-message and scoped-model lists lose the stock cursor and indentation
- Selectors that Pi does not export from its package root (`ScopedModelsSelectorComponent`, `ConfigSelectorComponent`, `TrustSelectorComponent`) are styled through their shared `Container.render`
- Thinking-level colours are mixed toward `text` on light themes, keeping the footer bars and editor status bar visible
- `/reload` updates the panel renderer without re-wrapping already patched components

## [0.1.0]

First public release.

- Startup banner: Pi logo, version, workspace path and branch; the loaded-resource list is rendered as an aligned table instead of the stock text block
- Footer: two-column layout with a status dot, model, thinking-level bars, workspace diff (`+added -deleted ?untracked`), session cost and context meter; degrades by dropping fields as width shrinks
- Input box: filled panel with a status bar that follows the thinking level and pulses while the agent works; autocomplete menu folded into the same panel
- Dialogs: filled panel in place of thin rules, selection and checked rows shown by background color
- Turn statistics: one persisted line per reply with time, tok/s, input, cached and output tokens
- Working-state border pulse driven by a shared animation phase

Requires Pi 1.8.x for the banner table and dialog panels; other versions get the header, footer, editor and turn statistics only.
