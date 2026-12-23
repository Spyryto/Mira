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
