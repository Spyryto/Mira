# Checked Node experiment on SDK 0.110

The commands in [the README](../mtr/README.md) check the signatures and run
the compiled callback. Each probe assumes one already submitted turn.
Mira validates the consumed fields, binds the thread, stages final text and
publishes it only on completion. Terminal states absorb later events.
Unrecognized event tags are ignored. Invalid consumed fields and ambiguous
loss of transport require reconciliation. Usage and uninterpreted metadata
are outside this experiment. Cancellation and input tags are synthetic fixtures.

The identity functions in extern-probes.mira cannot deliver multiple asynchronous
events. The released host lacks child stream subscriptions. ProcessProbe uses
L3 for argv, spawn, UTF-8 line framing, timeout, error/close delivery and retaining
the callback result between events. JSON output traces are test instrumentation.
TaskRunner uses a trusted JSON field reader for open nested input, returning
empty text for missing, blank or non-string fields. The checker verifies the
callback and field signatures. Native behavior requires the real child tests.
Replace these boundaries when checked host subscriptions and open JSON field
access cover the same fixtures.

No durable logs, result commit, replay by item ID, locking, duplicate submission
guard, GitHub fetch, approval, CLI commands or operator cancellation yet.
Before dispatch, test recovery including uncertain submissions and resolve a
verified native executable or Node entrypoint on Windows. Never launch codex.cmd.
