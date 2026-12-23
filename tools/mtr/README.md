# Mira Task Runner research (#410)

No supported launch path exists yet. The JavaScript reference in commit
e954be5 implemented application policy and unsafe persistence. It was never
a deliverable and has been removed. Do not use it to dispatch work.

## Offline fixtures after SDK installation

From the repository root on Windows or Linux with Node 22.13+ and GitHub CLI,
install the published release once in a trusted workspace.

```sh
gh release download sdk-v0.110 -R Spyryto/Mira -p mira.js -p mira-sdk.json -p mira-sdk.json.sha256 -D mtr-sdk
node mtr-sdk/mira.js install mtr-sdk/mira-sdk.json
node tools/mtr-mira/check.mjs
node tools/mtr-mira/process-probe.test.mjs
```

The scripts use MIRA_SDK as the directory containing compiler/mira.cjs.
Otherwise they use versions/0.110 under MIRA_HOME (default ~/.mira).
The installer verifies the bundle checksum. Only download requires network.
The checks need neither Haxe nor Codex. The child is Node with a temporary
script. No npm shim or Cloud account is involved.

See [probe limitations](../mtr-mira/LIMITATIONS.md) before extending this work.
