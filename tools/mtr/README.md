# Mira Task Runner (experimental MVP)

Local CLI for issue #410. It performs one explicitly approved Codex Cloud dispatch and records locally observed events; it is not a daemon, queue, poller, PR bot, merge tool, or release tool.

This JavaScript runner is temporary reference code. The checked Mira reducer and capability probes are in `tools/mtr-mira`.

Requires Node 22+, a logged-in Codex CLI supporting `exec --cloud --json` and `exec resume --cloud --json`, and public GitHub API access. Default repository: `Spyryto/Mira`; override with `MTR_REPOSITORY`. Use `MTR_STATE_DIR` for writable state and `CODEX_BIN` for the executable.

```sh
node tools/mtr/mtr.mjs start 410
node tools/mtr/mtr.mjs status 410
node tools/mtr/mtr.mjs result 410
node tools/mtr/mtr.mjs resume 410 "Please address the review feedback"
```

`--yes` is explicit non-interactive approval. A missing terminal event is `unknown`; exit 0 alone is never success. Existing records block duplicate starts. Resume requires a persisted thread and idle confirmation. Inspect uncertain work with `codex resume --cloud THREAD_ID`. No live run is part of CI.

The only handwritten target boundary is Node `spawn()` with an argument array and `shell:false`, because released Mira 0.110 has no checked process/stream primitive. This MVP is experimental, not a supported API.

## Checked Mira verification

After installing the published SDK, run:

```sh
node tools/mtr-mira/check.mjs
```

The test invokes `compiler/mira.cjs` from SDK 0.110 with `--check-json --host` and module roots; it never invokes Haxe. `MIRA_SDK` overrides the installed SDK path. The extern probes intentionally demonstrate that `Text -> Text` declarations type-check, but do not constitute typed process lifecycle or streaming JSONL support.
