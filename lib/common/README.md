# Common outcomes — Mira 0.89.4

Data / Outcome declares ordinary nominal Option (T) and Result (T,E), with Some/None and Ok/Err. No implicit prelude or new runtime representation. Services / Date Safe and Services / Storage Optional reuse existing service contracts; the lesson-import application uses them with its normal host/provider manifests. Resolve logical sources from the composed Studio project. No duplicate adapter, no storage schema change.

try date from: returns Result (Date, Text) and uses valid date: before date from:. The existing Date host may parse twice. find text: returns Option (Text) by folding the existing zero/one list; Some("") differs from None. I/O exceptions propagate, not converted to absence. Save/remove and date arithmetic remain as before. The lesson decoder uses the same shared Result identity with its contract-generated structural host envelope. Older services are unchanged; general error migration and multifile CLI composition remain open.

## 0.89.6

Services / Date Safe is now an independent contract with a selected native provider and nominal Date Error. It replaces the earlier Text error signature (pre-1.0); callers must match Date Error or use date error code:. Both try date from: and try add days:to: preserve the existing opaque Services / Date / Date identity. The host returns only a private structural envelope. The safe provider reconstructs through date from:, so successful results are parsed again; avoiding that requires a better typed boundary or a change to the original Date contract. No new calendar implementation. The original Services / Date API remains unchanged.

## 0.89.7

Data / Decoder Outcome provides decoded result:, a generic converter from the trusted decoder envelope {values: [T], error: Text} to Result (T, Text). Both JSON providers reuse it. The zero/one list invariant belongs to the adapter; this helper is not a general wire validator. No new runtime primitive. CLI library consumers can use --module-root lib/common; additional logical roots must not contain competing modules of the same identity.

## Effects

Data / Effects exports transparent generic aliases Effect (Payload) and Change (Model, Command), extracted from the checked Soil HTTP Lab reducer. Numeric ids and text service/reply names follow the existing scheduler ABI. No host dependency or runtime implementation; payload shape and model/command shape are statically checked, not the service-to-reply association or JSON boundary. Tests compare emitted JS/PHP with equivalent unannotated code and reject mismatched payloads, models and commands. Existing native validation remains required. CI for 69b41fd verified identical emitted code on JS/PHP, reducer parity and static rejection; Studio's API index must also include compiler-reported transparent aliases as aliases rather than nominal types.

Reply Command (Payload, Reply, Message) pairs a serializable Effect with checked success and failure callbacks returning one Message type. Only effect crosses the scheduler boundary; the callbacks stay in application code. It is not a wire value, an effect inference system, or a proof that a native handler returns its declared type. The RPC generator emits service-specific constructors and the real quote client uses a nominal Quote Message.

map reply command:using: maps both completion callbacks to another message type while preserving the original descriptor and input types. The quote consumer projects its local nominal messages to the legacy GUI completion record through this function. A closed application-specific sum can collect commands with different payload and reply types into a list sharing one message type; see the RPC batch fixture. This is a pure composition test, not a heterogeneous scheduler batch or a generic pending-callback registry.
