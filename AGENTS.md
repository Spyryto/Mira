# Mira repository instructions

## Studio UI: component provenance

- Reuse the existing GUI constructors and composable Mira functions in `lib/gui.mira` and `lib/gui-components.mira` before introducing HTML/JS UI. Keep existing native integrations where they are justified (e.g. CodeMirror); do not rewrite them merely for purity.
- Atelier is the default material. Its canonical tokens are in `studio/atelier-tokens.css`; the renderer projection is `studio/mira-atelier.css`. Do not invent page-specific material or duplicate widget styling as an automatic shortcut.
- A new widget is not consolidated just because it looks finished. Require a documented semantic contract, real renderer support and positive/negative tests before treating it as a standard widget. Distinguish an existing descriptor from a proposed convenience constructor.
- Mark native adapters and provisional controls explicitly. Use neutral grey surfaces or borders from `studio/studio-ui-status.css` for unstandardized UI. Never assign `mira-ui-*` classes to hand-built controls merely to hide their provenance. Do not silently promote a prototype into the GUI contract.
- Document temporary shortcuts, scope, limitations and the path to consolidation in `docs/theme.md` and the relevant Studio documentation. Identify them in review summaries. Ask for approval before introducing a new independent component or aesthetic; prefer the neutral fallback in the meantime.
- Preserve user code, state, accessibility and native capabilities. Changes must be tested before integration; keep the distinction between implemented, experimental and planned features visible.

## Preview reporting

- Give direct PR, CI checks/run and preview links in development summaries. Prefer revision-specific preview URLs emitted by the trusted deployment workflow. Report whether CI and Pages publication are actually verified; do not rely on query strings to bypass installed offline service workers.
