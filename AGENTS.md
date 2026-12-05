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

## Mira Doc: lightweight interactive examples and preview

- Do not use CodeMirror in Mira Doc examples. A native lightweight textarea is the chosen editor; progressively reuse compiler diagnostics, semantic highlighting and existing native adapters. This does not change the separate Studio IDE's existing CodeMirror integration.
- GUI execution opens a full-viewport dialog with Close, preserving edited source on return.
- Publish the tested PR build using the existing Studio preview workflow. Provide the direct preview URL and distinguish expected from verified deployment. Keep main unchanged until green CI and user review of the preview; do not merge merely to obtain a deploy.

- Show the lightweight native editor immediately when JS is available; no intermediate Modifica or Chiudi editor action. Keep static source as the no-script fallback. GUI dialog chrome is only title and Close, without renderer inspector.

- Mira Doc examples use actual Mira GUI `tabs:` and `gui toolbar:` (Mira, JavaScript, PHP, Output; persistent Esegui/Ripristina); use the legacy lightweight highlighter with native textarea. Esegui routes by declared GUI capability and preserves GUI log/error output; never focus the textarea on reset.

- Keep all four Mira Doc example panes at identical bounded height with internal scrolling; support expand/restore in a full-viewport native dialog without recreating the editor. Show one compile-status line (green success/red failure), with the diagnostic below on error; never duplicate compiler errors inside generated code or runtime Output.

## Learning documentation priority

- Prioritize guides, tutorials, practical examples and task-oriented reference in Mira Doc over history and compiler internals. Use checked Mira source for lesson content; compile every embedded example for JS/PHP, validate exact rendered source and expected console result during the build. Keep the existing technical documents available as secondary material. No untested language features in beginner lessons.

- Cookbook recipes are independent, problem-oriented Mira Doc pages: problem, building blocks (language constructs, core functions and recurring patterns explained with checked standalone editable examples), strategy, complete editable solution, explanation, concrete experiment and limits. Use the same checked build and browser/offline tests as the course; do not introduce a parallel rendering pipeline. Keep course and Cookbook navigation prominent.

## Mira Feedback

- Reuse the standalone Atelier Feedback adapter for Mira Doc; keep legacy labs compatible. Documentation annotations are local-only and keyed by logical document, not revision URL. Export original build/preview revision, section and example context, target geometry, category and user comment. Capture quoted text only by explicit selection of published content; never collect editor drafts or form values. Archive is shared among documents in the same deployment storage namespace, including different revisions of one PR. No automatic transmission. Test offline and across pages.
