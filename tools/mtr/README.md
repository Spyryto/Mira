# Mira Task Runner 0.1 candidate

MTR runs locally on Windows and Linux. It can submit one approved public
Spyryto/Mira issue to Codex Cloud. A remote task can continue after a local
disconnect. This is a review candidate. **No live smoke is authorized yet.
Do not start #410 again.**

## Download and check

Use Node 22.13+ (tested target 22.22.0). Download **mtr-portable** from the
[PR's MTR workflow](https://github.com/Spyryto/Mira/actions/workflows/mtr.yml)
for the reviewed revision. Extract once to a private folder. Check the head
in build.json and compare SHA256SUMS with the trusted CI log. The package
contains the generated mtr.mjs, two launchers, instructions and metadata.
No Mira SDK, npm install, GitHub CLI, Haxe or build is needed for use.
Git and an authenticated Cloud-capable Codex CLI are needed for dispatch.

## Configure once

Create a private UTF-8 file without BOM at `%USERPROFILE%\.mtr-mira.json`
on Windows or `~/.mtr-mira.json` on Linux. Use a user-only Windows ACL or
`chmod 600 ~/.mtr-mira.json` on Linux. This file is optional for local status.
It contains paths only. No tokens, flags, credentials or environment IDs.

```json
{"codex":"C:/your/verified/path/codex.js"}
```

Replace the example with the verified absolute path of your Node entry point
(codex.js or codex.mjs), codex.exe on Windows or codex on Linux. Inspect your
existing codex.bat to locate its actual entry point, including an older Node
installation if applicable. MTR never searches PATH for Codex or invokes a
batch wrapper as its child. A path is an explicit trust decision. Inspect its
contents and permissions before running doctor.

State defaults to `~/.mtr-mira`. If you already have records, add
`"stateDir":"C:/your/existing/state"` to the same object before first use.
Use local absolute paths with a drive on Windows. The existing MTR_CODEX and
MTR_STATE_DIR environment variables override the corresponding settings,
then defaults apply. MTR displays the effective paths. It refuses to bypass
a nonempty default or configured directory. It cannot discover an unrelated
old override or a removed config. Never switch roots to retry an issue.
No automatic migration or reset occurs.

## Run locally

Replace the example paths. Use your trusted Spyryto/Mira checkout for doctor,
start and resume. Status and result work from any folder. An absent record
returns exit 1. In cmd.exe, for example:

```bat
cd /d C:\projects\Mira\Mira-MTR
certutil -hashfile "C:\Tools\MTR\mtr.mjs" SHA256
node "C:\Tools\MTR\mtr.mjs" doctor
node "C:\Tools\MTR\mtr.mjs" status 123
```

PowerShell:

```powershell
Set-Location C:\projects\Mira\Mira-MTR
Get-FileHash 'C:\Tools\MTR\mtr.mjs' -Algorithm SHA256
node 'C:\Tools\MTR\mtr.mjs' doctor
node 'C:\Tools\MTR\mtr.mjs' status 123
```

Linux:

```sh
(cd "$HOME/tools/MTR" && sha256sum -c SHA256SUMS)
cd "$HOME/projects/Mira"
node "$HOME/tools/MTR/mtr.mjs" doctor
node "$HOME/tools/MTR/mtr.mjs" status 123
```

For daily use put the extracted directory on your own PATH or keep the files
together in a private PATH subfolder such as C:\symlinks\MTR and add that
folder to the current session. In cmd use `set "PATH=C:\symlinks\MTR;%PATH%"`,
in PowerShell `$env:Path="C:\symlinks\MTR;"+$env:Path`. On Linux run
`chmod +x "$HOME/tools/MTR/mtr"` and `export PATH="$HOME/tools/MTR:$PATH"`.
Then use `mtr doctor`. The launchers just forward arguments. Use a direct Node
invocation for complex quoting. Windows cmd expands percent variables and
shell metacharacters, so quote a simple follow-up with double quotes and
never paste untrusted content into a shell.

Doctor reads local settings and state access, checks the exact origin,
and runs only Codex --version, exec --help and exec resume --help.
It reports support for --cloud and --json on both commands. Failure returns 1.
Inspect those help pages locally if a flag is missing. Success does not verify
login, remote availability, environment selection or idleness. Verify all of
these manually. MTR relies on the CLI's selection for this checkout, passes
no environment flag and keeps the original thread on resume. Stop if uncertain.

## Only after separate authorization

For a future dedicated read-only smoke issue, verify the published Cloud
environment and ask for inspection only, with no writes, merge or release.
Use `mtr start ISSUE` only for that separately approved issue, replacing ISSUE
with its number. Inspect `mtr status ISSUE` and `mtr result ISSUE`. Verify
the thread, saved result and absence of remote edits. Never retry a disconnect.
Use `mtr resume ISSUE "follow-up"` only with separate approval for a new turn.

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

Always use the same private absolute state directory on a local disk, outside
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

## Developer build and offline tests

Download the two official [SDK 0.110.1 assets](https://github.com/Spyryto/Mira/releases/tag/sdk-v0.110.1)
into an assets folder. Keep the .zip.sha256 adjacent. From the repository
root, start with a new extraction directory and a new package directory.
The commands below work in cmd, PowerShell and Linux.

```text
node tools/mtr-mira/extract.mjs assets/mira-sdk-0.110.1.zip mtr-sdk
node tools/mtr-mira/check.mjs
node tools/mtr-mira/process-probe.test.mjs
node tools/mtr-mira/package.mjs dist-mtr
node tools/mtr-mira/package.test.mjs dist-mtr
node tools/mtr-mira/cli.test.mjs dist-mtr
```

Extraction checks the pinned digest and supplied checksum before using unzip
(Linux) or 7z (Windows). Reuse the extracted folder for subsequent builds.
MIRA_SDK optionally selects a different verified extraction. Version, release
revision and doctor are checked before compilation. package.mjs runs build.mjs,
which invokes the equivalent of this command with absolute paths:

```text
node mtr-sdk/compiler/mira.cjs tools/mtr-mira/Cli.mira js tools/mtr-mira/mtr.mjs --checked --host tools/mtr-mira/extern-host.json --module-root tools/mtr-mira --module-root mtr-sdk/lib/common
```

Only authorize externs for trusted source. The offline fixtures use local Git,
mock GitHub responses and a fake Codex child. They do not prove a live Cloud run.
