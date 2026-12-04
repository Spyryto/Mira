# Studio PR previews

The official Pages workflow continues to deploy only main. A separate trusted
workflow publishes the already-tested mira-studio-preview artifact from a
successful pull-request run to the dedicated public Spyryto/Mira-Preview
repository. Each PR has a stable directory pr-N, refreshed on new successful
runs and removed on close (merged or not). A comment on the PR links to it.
Only same-repository PRs are eligible; forks and stale commits are skipped.
The privileged workflow never runs code from the downloaded artifact.

## One-time setup (repository administrator)

1. Create a public repository Spyryto/Mira-Preview with an initialized main.
2. In that repository, Settings > Pages, select Deploy from a branch, main, / (root).
3. Create a fine-grained GitHub personal access token limited to Mira-Preview,
   with Contents read/write. Keep the token secret; never paste it into chat.
4. In Spyryto/Mira > Settings > Secrets and variables > Actions, add the
   repository secret MIRA_PREVIEW_TOKEN with that token.
5. After the preview workflow lands on main, use Actions > Publish Studio PR
   preview > Run workflow with the successful PWA run ID for an existing PR.
   Future successful PR runs trigger publication automatically.

For PR #233 the previously successful PWA run is 46617842086 (verify it still
matches the open PR head). Expected URL:
https://spyryto.github.io/Mira-Preview/pr-233/atelier-lab.html

Without the secret, the workflow reports that hosting is not configured and
does not deploy. The target Pages site must be enabled once by its administrator.

## Isolation and limitations

Preview cache names are prefixed by PR number, and the preview bootstrap
namespaces normal localStorage/sessionStorage API and property accesses.
A dismissible banner identifies the PR and commit. Historical HTML pages
receive the same preview context. The original build artifact is preserved.

Both github.io project sites share the same origin; the namespace is a
cooperative convenience, NOT a security boundary. Do not review untrusted
branches or enter sensitive data into previews. IndexedDB, arbitrary direct
browser APIs and deliberate bypasses are not isolated. A dedicated custom
hostname or a different hosting origin is required for hard isolation.
The preview site is public; do not publish secrets or private fixtures.
Pages deployments may take time after a successful push; the PR comment
reports the expected URL, not a verified live deployment.

## Revision-specific links and cache busting

The preview comment and index link to `revisions/pr-N/<head-sha>-<CI-run-id>/`. This path is outside the old `pr-N/` service-worker scope, even on a browser that has an older preview installed. The run ID separates builds of the same head against different base commits. The path is never overwritten. The full tested artifact (not just HTML) has its own scope and cache prefix, independent of the stable alias and official Studio; relative links and offline edition stamps stay intact. The stable alias remains available for compatibility but can show an installed earlier edition. A query string alone cannot bypass an already active cache-first worker.

Only the latest successfully published revision directory per open PR is hosted, plus the stable alias. Superseded URLs may return 404 online; an already installed offline copy may continue to show its own edition. Closing the PR removes both hosted copies. Old browser caches are not forcibly deleted across revision scopes. The local/session storage namespace remains shared within one PR; it is not a security boundary. Do not mix untrusted or private content into previews.

The trusted workflow on main must be integrated before these links can be generated. For an existing green PR, dispatch Publish Studio PR preview with its successful PWA run ID after integration; the normal stale-head check still applies. Never publish from unreviewed deployment code.

## Updating a cached preview document

A new successful Pages deployment does not force activation of an installed offline edition. Mira Doc offers an explicit Aggiorna documento action when a new worker is waiting or another client activated it. Confirming reload discards unsaved edits; cancelling keeps them. For older editions without that action, use a fresh private browser session or close all tabs belonging to that preview before reopening. The banner identifies the actual edition. No unconditional reload or cache deletion of unrelated sites.
