# Changelog

## [0.1.0]

First public release.

- Startup banner: Pi logo, version, workspace path and branch; the loaded-resource list is rendered as an aligned table instead of the stock text block
- Footer: two-column layout with a status dot, model, thinking-level bars, workspace diff (`+added -deleted ?untracked`), session cost and context meter; degrades by dropping fields as width shrinks
- Input box: filled panel with a status bar that follows the thinking level and pulses while the agent works; autocomplete menu folded into the same panel
- Dialogs: filled panel in place of thin rules, selection and checked rows shown by background color
- Turn statistics: one persisted line per reply with time, tok/s, input, cached and output tokens
- Working-state border pulse driven by a shared animation phase

Requires Pi 1.8.x for the banner table and dialog panels; other versions get the header, footer, editor and turn statistics only.
