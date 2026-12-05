# Mira Feedback

Mira Feedback extends the existing Atelier Feedback adapter (`studio/atelier-feedback.js`) to all central documentation pages, including Impara and Cookbook. No second renderer, service or network endpoint.

- **Feedback:** click/tap an element to annotate it without triggering its normal action.
- **Testo:** select a passage of published prose using the browser's native selection, then click Testo. Selection is restricted to one content block; live editors, generated output and GUI islands are excluded. Explicit quotes are capped at 600 characters.
- **Archivio commenti:** all documentation notes in the current storage namespace; Commenta questa pagina adds a general note. Copy or download JSON and share it deliberately. Delete individual comments or clear the archive.

The `mira-feedback/1` export includes logical document ID, original URL, edition build ID, preview commit/PR/run when available, section anchor, example caption, category, target DOM/geometry and comment. A quote is included only for an explicitly selected text passage. The original annotation is not automatically relocated to a later revision. Form values, draft source and browser storage contents outside the archive are not exported. Element snapshots retain existing bounded labels and geometry.

The archive is localStorage-backed and stays available between documentation pages and revisions of the same PR. Preview namespace isolation is inherited from the trusted preview packager: different PRs and official Studio have separate archives. Export before a PR closes or when moving between devices/PRs; there is no import, account sync or backend yet. Concurrent edits in different tabs are best effort (refresh before writes), not transactional. Existing lab annotations retain their original per-page key and atelier-feedback/1 schema.

Mira Doc can annotate an example's visible outer controls, but the floating dock does not inspect the inside of a sandboxed GUI iframe or a top-layer full-screen dialog. The first increment keeps the tool focused on reviewing the document itself. Offline use shares the installed documentation edition; the asset is versioned like other shared doc assets.
