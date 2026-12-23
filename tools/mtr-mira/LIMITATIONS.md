# Mira 0.110 boundary and minimal reproducers

The protocol/state policy is implemented in checked Mira in `TaskRunner.mira`. The issue also requires GitHub HTTPS, durable atomic files, argv, a child process with streaming stdout/stderr, and incremental UTF-8/CRLF JSONL decoding.

Released 0.110 has no typed process/stream capability or structural JSON value for arbitrary event variants. An extern body cannot solve this without putting lifecycle, parsing, or policy in target code: it is opaque trusted code and only sees declared parameters. That violates L0/L1/L2.

Minimal reproducer: a checked Mira function can declare `read: (Text) -> Text = extern { ... }`, but there is no checked process handle whose stdout chunks and exit event are separately observable. Fixed-schema JSON decoding cannot preserve the required open event set and raw JSONL. The previous `tools/mtr/mtr.mjs` remains a temporary reference only. Completing the remaining surface needs a separate typed process-stream and bounded JSONL capability increment.

`extern-probes.mira` is an executable checked probe. It demonstrates that 0.110 accepts narrow trusted target expressions for JSON round-trip and identity-shaped process/chunk boundaries. The latter two are deliberately not used by the application: their `Text -> Text` signatures cannot represent argv arrays, process lifecycle, stderr, exit status, chunk boundaries, UTF-8 decoder state, or terminal-event validation. A passing checker result therefore does not establish a process or stream contract. This is the observed L3 boundary, not an implementation shortcut.

`ProcessProbe.mira` is the next, callback-based contract. Mira owns the `Process Event` record and the application callback; the Node body only adapts `child_process.spawn`, two `readline.createInterface` instances, and `error`/`close` callbacks. `process-probe.test.mjs` runs the compiled Mira program against a real fake Node child and asserts incremental stdout lines, stderr lines, and exit status. The remaining limitation is lifecycle ownership: 0.110 has no standard cancellation/await effect, so this MVP exposes start plus callback events and leaves cancellation out of scope.
