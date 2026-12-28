# MTR contracts and limitations

## One invocation per turn

The pending phase is submitted. Each invocation, including resume, must
observe thread.started with a valid matching ID, then turn.started, then
an item.completed agent_message with phase final_answer and nonblank text,
then turn.completed. Only this sequence publishes an answer. The ID is
checkpointed before handling another line. A new process starts with no
candidate, even if a previous turn used the same item ID.

Repeated matching thread/start events and identical answers are idempotent.
A different thread or conflicting final answer requires reconciliation.
Commentary and unknown tags never supply an answer. Invalid consumed fields,
out-of-order completion and missing terminals yield unknown. Terminal states
absorb close and replay. A stderr disconnect is diagnostic because the two
pipes can arrive in either order. Raw usage stays in events.jsonl. Missing
usage is unavailable and zero counts do not imply free execution.
The successful four shapes follow owner observations. Failure, cancellation,
approval and input tags in tests are synthetic defensive cases. No guarantee
is made that a specific CLI emits those tags.

The lock protects one issue under one state root. No distributed exclusion,
automatic stale lock removal, power-loss guarantee, remote cancellation,
polling or passive JSONL recovery is provided. If a crash occurs between
logging and checkpointing, inspect the raw streams manually. The application
will not promote an orphan result or infer remote success. Logs and results
are sensitive untrusted text. State files assume a trusted local user.

## Why native code remains

* L0 in Cli and TaskRunner covers argument and issue validation, prompt,
  approval, transition policy, ordering of checkpoints and command results.
* L1 externs expose argv, environment, paths, clock, JSON fields, regex,
  terminal output, Git origin and filesystem calls. A typed declaration
  cannot establish the validity of external fields. Mira validates the
  fields it consumes. The JS-only target rejects PHP execution.
* L2 in Mira composes lock acquisition, request and approval continuations,
  launch, callback reduction, snapshot persistence and publication.
* L3 in Transport adapts Node subscriptions. The identity externs in
  extern-probes.mira cannot retain decoder state or deliver multiple events
  from two streams after spawn returns. ProcessProbe uses the same adapter
  to reproduce delayed CRLF, split UTF-8, stderr, spawn error, timeout and
  final close. Only the probe uses a deadline. The adapter retains the
  callback result and tees original bytes before readline strips separators.
* The request and ask externs bridge Promise and readline callbacks. A
  synchronous Text return cannot wait for either operation. The lock
  primitive uses the process exit hook for normal cleanup. Atomic writes
  combine exclusive temporary creation, flush and rename. The compiled
  acceptance test exercises decline, failed fetch, concurrent use, crash
  and restart. Replace these adapters when checked host primitives support
  equivalent subscriptions, scoped cleanup and durable file replacement.
  No compiler changes or parallel JS task runner are required.

See [build and reconciliation](../mtr/README.md). Offline tests cannot
validate CLI login, actual Cloud selection, billing or remote idleness.

## Candidate 0.1 boundaries

The SDK 0.110.1 compiler checks the application, including doctor. The
private JSON file needs no setup command or mutable configuration service.
Mira owns key and path validation, precedence, default-root conflict checks,
the fixed probes, flag checks, diagnostics and the pre-checkpoint limit.
The existing allowlist is shared with the probes. Raw origin URLs and child
help text are never echoed. No explicit Cloud selector has been verified.
Doctor trusts a user-verified Codex program to implement local help.
It does not test authentication or call GitHub. Verify selection manually
before each approval. No real Cloud turn has been tested by these fixtures.

L1 exposes Node home, version, path resolution and UTF-16 length. L3 wraps
filesystem errors and JSON parsing because a missing file, failed read or
malformed JSON can throw before a typed extern returns. Ownership, file type
and mode are checked at the native read boundary. Windows ACLs are the
operator's responsibility. The directory check uses access on the closest
existing parent without creating a test file. It cannot guarantee a later
write. No unrelated previous directory can be inferred from a changed file.

The synchronous capture adapter needs child_process.spawnSync to enforce
shell-free argv, filtered environment, bounded wait and ignored stdin. The
existing asynchronous event bridge records raw streams and cannot provide
a read-only synchronous probe. A nonzero exit, timeout or missing binary
gives no usable output. Replace these wrappers when checked bindings can
express the same exception handling and child lifecycle. Only version and
help are probed, after approval for submissions and before the checkpoint.
The portable conservative ceiling is 16,000 UTF-16 units for prompt, Node
path and Codex path combined. Even doubling every unit for Windows quoting
leaves room below 32,767 for switches, separators and the bounded thread ID.
Other OS limits can still fail after checkpoint. Never retry automatically.

The native developer scripts run before a generated MTR exists. They verify
ZIP bytes, invoke the pinned compiler and copy/hash the checked output. The
two launchers only pass argv to Node. CI exercises paths with spaces, Unicode
and quoted ampersands, missing flags, invalid config, restart and oversized
prompts. No launcher receives the fetched issue as a shell argument.

## Offline setup

Mira validates the manifest entries, decides which paths to propose and
coordinates confirmation, probes and exclusive creation. The file is the
existing private settings file. A configured Codex entry takes precedence
over discovery. The operator must trust the proposed target before probing.
Only a literal absolute JS path is read from a Windows batch alias. No batch
wrapper is invoked. Discovery examines at most 128 PATH entries per filename.

L1 exposes digest and path operations. L3 catches filesystem exceptions,
checks file types, follows native path rules and creates files exclusively.
A path conflict stops installation. A partial filesystem failure may leave
identical files for a later setup. No automatic uninstall or migration.
Windows inherits the private profile ACL. The native registry operation uses
the system PowerShell with a fixed script, no profile, raw unexpanded HKCU
Path and its original registry kind. The path travels as environment data.
Node has no built-in registry API. Replace this boundary when a checked
binding preserves raw registry values and exclusive file modes. No machine
PATH, shell startup files, credentials or login settings are modified.
The portable manifest proves consistency only. Compare against the trusted
Actions digest before execution. Setup is run from the extracted package.
