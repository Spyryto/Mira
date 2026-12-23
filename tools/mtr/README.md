# Mira Task Runner (experimental)

MTR runs locally in a trusted Spyryto/Mira checkout on Windows or Linux.
It submits one approved issue to Codex Cloud and records what the CLI reports.
The four commands are implemented in [checked Mira](../mtr-mira/Cli.mira).
The Cloud service can continue working after the local process exits.

## Build and verify offline

Use Node 22.13+ and Git. From the repository root, install the trusted release
once with GitHub CLI (or download the same three files from
[sdk-v0.110](https://github.com/Spyryto/Mira/releases/tag/sdk-v0.110)).
Only the download needs network access.

```sh
gh release download sdk-v0.110 -R Spyryto/Mira -p mira.js -p mira-sdk.json -p mira-sdk.json.sha256 -D mtr-sdk
node mtr-sdk/mira.js install mtr-sdk/mira-sdk.json
node tools/mtr-mira/check.mjs
node tools/mtr-mira/build.mjs
node tools/mtr-mira/cli.test.mjs
node tools/mtr-mira/process-probe.test.mjs
```

The installer verifies the bundle checksum. The build invokes the release
compiler directly with `Cli.mira js mtr.mjs --checked --host extern-host.json --module-root .`
in tools/mtr-mira, resolving paths absolutely. Set MIRA_SDK to the installed
0.110 directory containing compiler/mira.cjs to override the default
MIRA_HOME/versions/0.110 (MIRA_HOME defaults to ~/.mira). Trust the compiler,
sources and manifest together. Extern bodies have native privileges.
No Haxe, npm packages, Codex account or API calls are needed for these tests.

## Windows AME setup and read-only smoke check

Use an existing ChatGPT CLI login and a published Codex Cloud environment
associated with Spyryto/Mira. Run in the checkout with a canonical GitHub
HTTPS or SSH origin. MTR verifies origin locally. Codex infers the environment
from it. Check the association manually before approving. MTR cannot verify
the remote association or account offline.

For an npm installation, inspect the installed package and use its actual
Node entrypoint. Adapt the path to your installation. Never point at a
.cmd or .ps1 shim. Only use files from a trusted Codex installation.

```powershell
$env:MTR_STATE_DIR = Join-Path $HOME ".mtr-mira"
$env:MTR_CODEX = (Resolve-Path "$env:APPDATA\npm\node_modules\@openai\codex\bin\codex.js").Path
git remote get-url origin
node "$env:MTR_CODEX" --version
node "$env:MTR_CODEX" exec --help
node "$env:MTR_CODEX" exec resume --help
node tools/mtr-mira/mtr.mjs status 410
```

Alternatively use the absolute path of a verified native codex.exe and
invoke it with PowerShell's call operator for the same version and help
checks. On Linux use an absolute native codex path or the Node entrypoint.

```sh
export MTR_STATE_DIR="$HOME/.mtr-mira"
export MTR_CODEX="/absolute/path/to/codex"
"$MTR_CODEX" exec --help
"$MTR_CODEX" exec resume --help
```

Confirm support for --cloud and --json on both commands before dispatch.
The syntax follows owner observations with CLI 0.180.0. No automatic login,
Store, desktop app or browser automation is involved. MTR checks file access
and the program name. The operator verifies provenance. The child receives
an allowlist of OS paths, locale and CODEX_HOME, without API keys or GitHub
tokens. Normal CLI account files must be available. Custom proxy settings
are not forwarded.

## Commands

Use the following only for an issue you intend to authorize. Substitute
the issue number. The first and last commands can incur charges.

```sh
node tools/mtr-mira/mtr.mjs start 410
node tools/mtr-mira/mtr.mjs status 410
node tools/mtr-mira/mtr.mjs result 410
node tools/mtr-mira/mtr.mjs resume 410 "Review the failing fixture and stop for review"
```

* Start reads the public GitHub API without a token. Only an open issue with
  a nonblank title and body is eligible. Review the exact JSON snapshot and
  prompt. Type **SEND** to authorize one submission. EOF or any other reply
  declines. The prompt passes as a single argument without a shell. Review
  gates in the prompt cannot enforce remote permissions. Avoid secrets in
  prompts, local logs and process listings. OS argument limits apply.
* Status shows the local run, phase, observation time, error and thread when
  known. It does no polling. No local record returns a nonzero exit.
* Result prints the run and its verified answer. A newer incomplete turn
  returns nonzero and keeps earlier results in their own directories.
* Resume submits a **new turn** with the saved thread ID. First inspect
  `codex resume --cloud THREAD_ID` in the CLI without sending anything.
  Only after verifying idleness and reviewing the follow-up type
  **IDLE AND SEND**. Never use a prompt as a reconnect operation.

## Recovery

Always use the same private absolute MTR_STATE_DIR on a local disk, outside
the checkout or under the ignored tools/mtr-mira/state directory. Protect it
with user-only permissions. Do not share it between hosts. For each issue
the directory contains an exclusive lock directory and a current file naming
the latest UUID. Each UUID directory contains these files.

| File | Meaning |
| --- | --- |
| snapshot.json, prompt.txt | Approved issue revision and exact per-turn prompt |
| state.json | Last observed phase, thread, time, error and process metadata |
| events.jsonl, stderr.log | Separate raw streams, including usage when reported |
| result.txt | Final answer written before publishing completed |

MTR flushes temporary files and atomically renames them. It publishes
current before spawning. A crash can leave an orphan directory or a stale
lock. A submitted, bound or running checkpoint after interruption means
**remote outcome unknown**. Even exit zero cannot prove completion. Do not
retry start, change state roots or delete current. Check the thread in Cloud.
Without a thread ID, reconcile manually through your account history.
There is no automatic resubmission or reconstruction of missing IDs. Only
after confirming the local process and its child are gone and the remote
turn is idle may you remove the empty lock directory left by a crash.
Never edit checkpoints to manufacture success. See
[limitations and native boundaries](../mtr-mira/LIMITATIONS.md).
