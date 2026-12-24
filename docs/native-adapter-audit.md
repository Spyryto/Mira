# Audit degli adapter nativi — Mira 0.110

Fotografia del 23 dicembre 2026, PR #409, sorgente [5a2a34a](https://github.com/Spyryto/Mira/commit/5a2a34a57da1edaa61c97750ab8f7f67e56a4551), base main dd3deb5. Questo è un audit storico e una proposta di migrazione secondo il [principio 14](design-notes.md#14-interoperabilità-nativa-necessità-verificabile-degli-adapter), non un nuovo requisito di sintassi né l'attestazione che tutti i residui nativi siano giustificati. Nessun adapter è stato modificato.

## Evidenza CI e metodo

I quattro workflow del commit analizzato hanno esito success: [compilatore](https://github.com/Spyryto/Mira/actions/runs/51428777673), [SDK](https://github.com/Spyryto/Mira/actions/runs/51428777632), [Studio](https://github.com/Spyryto/Mira/actions/runs/51428777658), [full-stack](https://github.com/Spyryto/Mira/actions/runs/51428777583). Verificati anche i job e gli step: build del compilatore, test di correttezza, emissione JS/PHP, SDK Linux/Windows e test browser, Studio IDE/CodeMirror/workspace, docs/offline, Windows portabile e integrazione reale Chromium/PHP/SQLite. Deploy Pages e release SDK risultano saltati per questo evento PR; non viene dichiarata una pubblicazione. Le misurazioni facoltative non equivalgono a benchmark di questa revisione.

Albero Git completo (663 blob, non troncato), 305 file recuperati al commit fissato e verificati rispetto agli SHA dei blob nell'albero (più tre file di verifica del notebook consultati per la pubblicazione di questo audit). Copertura: 68/68 sorgenti .mira/.js/.php in lib, 5/5 runtime, 11/11 SDK, 70/70 Studio, 36/36 examples; 53/84 sorgenti scripts (esclusi principalmente benchmark, profiling, test driver, CI; generatore provenance letto e verificato localmente). Consultati manifesti, implementazioni, contratti, documentazione, test e componenti del checker pertinenti. I riferimenti ai file e alle funzioni si intendono relativi a questa fotografia, non a main futura. Non audit completo del compilatore Haxe, di ogni singola funzione JS di Studio, delle dipendenze esterne o dei rami di self-hosting aperti. Il presente ambiente non dispone di Haxe/PHP; l'evidenza eseguibile viene dalla CI della revisione, non da una nuova migrazione compilata in locale.

### Come leggere il censimento

- **L0**: logica Mira ordinaria, comprese le primitive native già emesse dal compilatore; non creare un adapter se una primitiva esistente basta.
- **L1**: binding diretto tramite extern tipizzati, con il minimo adattamento ABI/semantica nativa. Il corpo raw resta sorgente nativo scritto a mano, anche se inline.
- **L2**: adapter Mira o derivato/generato da un contratto Mira. I template testuali raw del generatore rimangono da contabilizzare separatamente, non diventano logica Mira per il fatto di essere scritti in una stringa.
- **L3**: file/residuo nativo scritto a mano. Nel censimento **L3?** significa che il codice esiste ma la necessità dell'intero residuo non è provata. **L3 confine** indica una responsabilità nativa reale evidenziata dal codice; non certifica che tutte le istruzioni attuali siano il minimo indispensabile. Un host call dinamico legacy con manifest non è automaticamente L1, anche se ha una firma tipizzata. I livelli si applicano alle responsabilità, non ai file interi.

Stato delle opportunità: **V** alternativa già verificata nei test della revisione; **C** candidato concreto dedotto dai sorgenti con una capacità disponibile, da compilare e confrontare; **B** confine/blocco specifico che richiede prova e riduzione incrementale. Non usare il conteggio di righe per autorizzare L3.

## Capacità effettive degli extern e limiti

[docs/externs.md](externs.md), [test/extern.test.mjs](../test/extern.test.mjs) (in particolare test generico dalla riga 177), [src/mira/HostEnvironment.hx](../src/mira/HostEnvironment.hx), [src/mira/types/HostTypeCodec.hx](../src/mira/types/HostTypeCodec.hx). Extern expression/body, firme completamente tipizzate, parametri generici, contratto/provider statico; emissione JS/PHP anche con tree shaking, senza tabella __miraHost per gli extern. Il test esegue identity, concat, flatten su numeri, testo, record e liste annidate, preserva ordine e duplicati, verifica firme incompatibili, target mancante e permessi. Non occorre reimplementare map/fold/concat nativi. Per map/select/fold/length verificare prima le primitive Mira già esistenti, anche quando il vecchio esempio le sovrascrive con host call.

La compilazione degli extern richiede checked e allowExterns: true. Il corpo è opaco e può eseguire qualunque cosa il target consenta. Il permesso è dell'intera compilazione: gli scope di HostEnvironment restringono le capability registrate, non convertono allowExterns in una sandbox per-modulo. Non attivarlo per codice utente/REPL/anteprima non fidata; mantenere capability autorizzate o precompilare providers fidati separatamente. Le firme di HostTypeCodec espongono primitive, liste, record, funzioni e variabili quantificate, non descrivono automaticamente Promise, DOM, PDO, handle di file o valori JSON arbitrari. Non è dimostrato che tali risorse possano attraversare l'ABI come valori Mira sound. I corpi raw possono contenerle internamente: spostare un intero script dentro extern non è una migrazione della logica.

## Libreria e servizi riutilizzabili

### Text — V: L1 + L2 già disponibili

I nove selettori nativi di lib/text/text-host.js (33 righe) e .php (35) sono invocati dal provider Text Native tramite host.json e bindings.json. Providers / Text Extern.mira implementa lo stesso contratto con dieci extern: raw points, contains, starts, ends, characters, bytes, join, ascii span e controlli di scalari. Le primitive native (Math/API stringa, PCRE, TextEncoder, Array.from) non vanno riscritte; la composizione fits utf8 e le chiamate dopo checked scalar sono L0/L2. I corpi checked scalar, join text (validazione di lista/elementi) e ascii span (limite alfabeto e scansione) hanno logica raw da rivedere, non eliminare le guardie per il solo fatto che il tipo è Text.

Prova: [test/soil-text-extern.test.mjs](../test/soil-text-extern.test.mjs) verifica output senza __miraHost su entrambi i target e rifiuto senza permesso; [test/soil-storage.test.mjs](../test/soil-storage.test.mjs), riga 144, compone Storage + Text Extern con Unicode, limiti, precedenza degli errori, lettura/scrittura e cancellazione JS/PHP. examples/soil-text-extern e i generatori data-schema / json-validator sono già consumer fidati. build-studio, host-module-worker, lesson-import e storage-module-lab usano ancora la variante host: non eliminarla globalmente senza preservare l'uso non fidato. Obiettivo P0: migrare prima i consumer fidati e misurare il numero di manifesti/capability rimasti; successivamente generare o mantenere il minimo bridge per i consumer non fidati.

Evidenza prestazionale storica, non misura nuova: docs/externs.md riporta run #302, 47546943633, JS 1305 ns host / 1559 extern / 1296 nativo; PHP 17008 / 11068 / 10936. I byte totali erano JS 4348 / 5968 / 1111 e PHP 4929 / 6257 / 1492. Il guadagno PHP non dimostra un guadagno JS né di dimensione. Non usare la sola velocità come giustificazione senza misura del carico corrente.

### Number, Collections e grafi — V/L0-L1

lib/number/Providers/Number Extern.mira ha sei extern: finite number, safe integer, invalid number, raw absolute/floor/ceiling. La verifica della compatibilità numerica PHP (finitezza, intervallo sicuro, distinzione int/float) e il throw sono veri dettagli del target; clamp, min/max e composizioni stanno in Mira. test/soil-number.test.mjs esercita i limiti e la parità. Nessun ulteriore host adapter necessario; consolidare soltanto se testato.

lib/collections/Data/Lists.mira, Dictionary.mira e Text Set.mira sono L0: i primi compongono length/select/fold, Dictionary usa index e nasconde l'accesso; nessun handle host. lib/graph/graph.mira è logica Mira, non un adapter. I typed extern generici di test/extern.test.mjs dimostrano anche concat e flatten. Non duplicare Soil o le primitive incorporate con wrapper JS/PHP.

### Date — C: L3? verso L1/L2

lib/date/date-host.js (36) e .php (42). parse/checked, native weekday, add days, days between, attempt/DateFault; calendario gregoriano e UTC riusano Date e DateTimeImmutable. Il tipo Date del provider Date Native è {iso: Text}, quindi non serve esporre un oggetto data host. Candidato: piccoli extern su Text/Number e risultato strutturato, pura policy in Providers / Soil Date Safe (già verifica safe integer e limite 3652058); consolidare date error/outcome oggi duplicati nei due provider Safe. I controlli delle date e l'ordine InvalidDate/InvalidDayCount/DateOutOfRange non possono essere rimossi. L'eventuale try/catch o errore non rappresentabile rimane L3 confine, da isolare; non reimplementare il calendario.

Prova di partenza: test/soil-date.test.mjs (Date Safe, parità JS/PHP ai limiti del calendario), provider Date Safe Native, test fullstack/date host; compilare il nuovo provider trusted, confrontare Date Native e Soil Date Safe su date inesistenti, leap year, anno 0001/9999, overflow, Unicode e conteggi frazionari. Conservare il provider host nei lab non fidati. P1.

### Storage — V per policy L2; C per riduzione L3

lib/storage/storage-host.js (56) e soil-storage-host.js (21), storage-host.php (91). Sei provider: Storage Browser/Files, Storage Safe Browser/Files, Soil Storage Browser/Files. Data / Soil Storage Policy.mira è già L2 con chiavi, Unicode, limite 65536 byte, precedenza degli errori; Storage Outcome e Storage Optional normalizzano Result/Option. Le primitive raw sono tre per browser e tre per filesystem (read/save/remove), scoperte con manifest soil-host.json e scope provider. storage-host.js conserva i percorsi legacy + commandServices. I due browser host duplicano namespace e invocazione storage; candidato a una sola implementazione raw, composizione in Mira o provider precompilato. Evitare di duplicare prefissi in app.

Confine L3: storage e namespace sono forniti dall'host; localStorage può fallire; PHP root privato, realpath, impossibilità di usare chiavi come path, file non regolari/link, differenza assente/inaccessibile, lettura limitata e sostituzione atomica temp/rename/finally. Non aprire capability filesystem arbitrarie e non dichiarare protezione da race locale ostile (commento nel file). Si può riusare API native con extern in una build fidata, ma restano necessari gli effetti/cleanup e la validazione all'ingresso del confine. Perimetro P1: prima browser, poi valutare Files con la stessa semantica. test/soil-storage.test.mjs e fullstack: esiti, nessuna scrittura/lettura su input invalido, valore UTF-8, bound, errori I/O, legacy/Soil. I risultati Storage + Text Extern sono V, la fusione dei due host è C.

### JSON/typed wire — V per generazione L2; C/B per residuo

lib/json/json-host.js (29) e .php (35) creano un registro da binding/schema e verificano l'identità della specializzazione; le capability chiamano runtime/js/typed-data.js (56) e runtime/php/TypedData.php (87). Providers / Json Native e Lesson Codec Native sono L2, così come Data / Decoder Outcome. Il runtime ha un interprete schema privato, parse/encode nativi, limite 16384 byte, Unicode, numeri portabili, profondità e regole record/lista (PHP array vs oggetto). Le forme JSON arbitrarie e il confine non fidato non sono dimostrati dal tipo Mira. Evitare extern "decode (T)" che dichiari T senza convalida effettiva.

L2 già attivo: scripts/json-validator-emitter.mira genera validatori specializzati da grafo checked e scripts/json-validator.mjs prepara il grafo/schema. test/soil-json-validator.test.mjs verifica equivalenza con interprete e byte-identità del generatore Mira su JS/PHP, test/soil-json.test.mjs esercita codec. Il generatore ha due extern diretti (String/dedup) e template testuali JS/PHP: separare il loro conteggio dalla logica Mira; non eliminare l'interprete genericamente finché serve un contratto dinamico/compatibile. Candidato P2: spostare preparazione/grafo e wiring derivabile in Mira, ridurre i registri ripetuti e condividere i guard di typed-data/RPC. Residuo L3 confine: parse/serialize nativi, rappresentazioni raw e conversioni/validazioni non esprimibili con valori checked. Dimostrare parità di errori, shape, limiti, chiavi numeriche/prototipi e record vuoti prima di unificare.

### HTTP — B: L2 policy, L3 trasporto asincrono/stream

lib/http/http-host.js (63), .php (72) textService e textOutcomeService. Oggi la URL è scelta dall'host, GET payload true, timeout/limite esplicito, niente redirect, body limitato, decoder UTF-8, chiusura/cancellazione. JS AbortController/reader/Promise/cleanup; PHP stream, headers/status/length, finally; timeout PHP di inattività non equivalente a un deadline wall-clock. Services / Http, Http Outcome e Http Command e Data / Effects esprimono descrizione comandata, controllo status e mappatura nominale già in Mira.

Un extern raw con fetch non elimina asincronia, cancellazione e ownership; non sostituire con una funzione -> Text fingendo una Promise come Text. Non abilitare arbitrariamente URL/credenziali. P2: semplificare la normalizzazione errori/Result e configurazione derivabile; conservare protocollo/limiti/cleanup nativi finché una prova di un altro binding non li riproduce. test/soil-http.test.mjs righe 10/42/119/148, test/ui-host.test.mjs riga 1034 e sentinella network fullstack per status, risposte stale, stop e assenza di mutazioni dopo stop. Obiettivo applicativo: una richiesta Mira chiara, non l'abolizione del trasporto condiviso.

### Database — B: L2 policy + L3 PDO/statement/transaction

lib/database/database-host.php (64) e Providers / SQLite.mira, Data / Database Outcome.mira. statements verifica catalogo fidato, driver/modo, arità, parametri Text, prepara/bindValue/execute, limiti righe/colonne/byte e closeCursor in finally, traduce PDOException. Il provider Mira converte già l'envelope in Result. Non sono presenti un provider MySQL o un'API DB generica di handle in tale revisione; PDO SQLite non prova MySQL. Un extern tipizzato semplice può invocare API native interne ma non dimostra automaticamente ownership, valori PDO, errori e transaction scope; non spostare l'intera funzione in un body raw.

P2/P3: catalogo e vincoli derivabili dal Protocol/Statements, politiche di conteggio/errori in Mira dove rappresentabili; preservare query parametrica, registry esplicito, cursor cleanup, limiti e transazioni. runtime/php/SQLiteTable.php coordina configurazione privata, connessione/PRAGMA, query_only, BEGIN/COMMIT/ROLLBACK e ripristino di __miraHost in finally. test/fullstack.test.mjs righe 548, 567, 612, 669, 708 e 725 copre DB registrato reale, relazioni, atomicità, profili e progetto RPC. MySQL richiederebbe un use case e test separati, non una traduzione automatica del driver.

## Runtime full-stack, SDK e hosting

runtime/php/Rpc.php (83) è L3 confine HTTP entry point, metodo, Content-Type, limite input, wire conversion, whitelist di metodi, status/errori/output. runtime/php/RpcTable.php (57) contiene regole tabellari in parte L2 candidate: arità, schema, errore, width, chiave unica e conteggio; runtime/php/SQLiteTable.php (50) contiene il confine transazionale sopra. runtime/php/TypedData.php e JS typed-data sono contati nella riga JSON. Derivare gli handler, validatori e projection metadata dai contratti; preservare i controlli al wire, anche quando il chiamante Mira è checked.

sdk/rpc-table-bootstrap.js (49), sdk/sqlite-table-rpc.php e -cli.php (17+17), sdk/gui-entry.js (4) sono template host condivisi, non file da scrivere a ogni app. Il client normalizza argomenti, righe e Result e contiene testo applicativo sul successo; sono candidati L2. Lasciare attach renderer, event listener pagehide, lifecycle e entry PHP/CLI come confine condiviso/generato. scripts/build-rpc-project.mjs combina Project.mira/Protocol.mira/Statements.mira, separazione public/private, registri e comandi derivati; scripts/command-adapters.mjs seleziona a build time capability da catalogo autorizzato; scripts/rpc-contract.mjs, rpc-client-modules.mjs, command-modules.mjs, rpc-table-profile.mjs e sqlite-table-profile.mjs contengono interpretazione e generazione candidate L0/L2, non nuovi adapter runtime. Derivazione non significa inventare esposizione, database path, permessi, credenziali o SQL dal nome di una funzione.

Il percorso storico examples/fullstack/ledger.php (62) contiene policy applicativa (revision_conflict, maximum_lessons/hours, unknown_lesson) oltre alla transazione; ledger-client.js (16) contiene bootstrap. examples/php/greeting.php (30) è entry point dimostrativo. Candidato P1/P2: riusare il più recente profilo RPC e spostare policy nella parte server Mira, mantenendo comportamento ed errori del ledger; se il profilo non copre snapshot/atomicità, documentare questo limite invece di cambiare l'esempio. Non declassificare la sentinella reale. Gli esempi inventory e relational-lessons mostrano già il percorso Project/Protocol/Statements in Mira; separare configurazione esplicita da manifest duplicati. I test fullstack coprono entrambi e il ledger storico (Chromium, riga 836).

sdk/mira.js e mira.php sono bootstrap autonomi, non un adapter di ogni app: installazione/IO/checksum/child process/serve prima che esista il compilatore, pin 0.109 nel checkout. Non pretendere una dipendenza bootstrap circolare. Dopo bootstrap, i duplicati di validazione nome/path/bundle, scelta target ed emissione assets sono logica di progetto candidata L0/L2; conservare le difese checksum, entry path, no overwrite, isolamento e loopback. Non rimuovere finché il percorso SDK nudo Linux/Windows passa scripts/test-sdk.mjs e test-sdk-browser.mjs. P3.

## Studio, IDE e renderer

### Collection Host, Atlas, Inspector — C molto alta

studio/collection-host.js (46) registra get, filter/select, map/collect, fold e limite 10000; studio/worker.js duplica le implementazioni con alias anche collect:if:. scripts/generate-atlas.mjs inserisce count e collectionHost nel wrapper generato per studio/atlas/atlas.mira non checked. In Mira 0.110 length of, select, collect e fold sono già primitive esistenti: convertire il programma Atlas a checked e utilizzarle in L0, nessun extern necessario. Stesso principio per alias dei consumer checked; non cancellare l'accesso dinamico get:from: o il limite interattivo per esempi legacy senza una prova di migrazione o una sostituzione. Per gli esempi non checked/untrusted mantenere un unico bridge con limiti, non duplicare nativamente il worker.

studio/inspector-host.js (136) ha childrenOf, visita AST, node:is:, executeInspector, astSnapshot. studio/dogfood/inspector.mira ha fold e accesso dinamico; studio/dogfood/ast-stats.mira è già L0 su AST Snapshot chiuso e typed. Obiettivo P0/P1: riusare AST Stats per i consumer fidati, mantenere il snapshot da AST compiler canonical e limite 10000 finché il tipo/Compiler API non offre una vista equivalente, preservare statistiche e significato hostCall/section. Evitare di introdurre un nuovo AST in parallelo. test di dogfood in verify-static e Studio IDE. AST traversal/normalizzazione sono possibili L0/L2 su record chiusi; caricamento/worker/esecuzione codice e oggetti non strutturati restano L3 confine. Non confondere worker con sandbox.

### IDE — C immediata: due binding, poi Sorgente Mira

scripts/build-ide.mjs (righe 9–16) compila editor-services, snippets, workspace, ide-session, chrome e tree checked su JS/PHP, poi aggiunge una tabella con due selettori: starts with:in: -> b.startsWith(a), join text: -> parts.join(""). studio/ide/editor-host.json dichiara soltanto quelle due firme. Sono candidati diretti L1 oppure riuso di Soil Text nel build fidato (non stessi guard automaticamente: prefix e join raw possono avere differenze Unicode/malformed; concordare contratto e test). Nessuna nuova sintassi. Se confermati, eliminare questo manifest ridondante e le due entry del wrapper, mantenere la verifica PHP; non abilitare extern per il sorgente editato dall'utente. Il terzo binding, native slot:, è invece speciale GUI ABI (studio/ide/ide-layout-host.json, build-ide riga 24): non fabbricare un View opaco con extern; conservare la capability nativa o derivare un costruttore verificato dal runtime. Test Studio build, field completion, session, CodeMirror history, field scope, layout/native slot e workspace.

studio/ide/editor-host.js (863): CodeMirror, DOM, focus, IME, worker, selection/scroll, File System Access, UI lifecycle reali (L3 confine). Non riscrivere CodeMirror. Molta logica è già L0 in editor-services.mira (suggestions/signature/scope), ide-session.mira (revision/serial e comandi), ide-layout.mira, ide-chrome.mira, workspace.mira e lib/tree.mira. Candidati L0/L2 ulteriori: field-context.js fieldRows/formatSchema, diagnostic-location.js diagnosticPath, fileTreeNodes nel renderer tree, proiezioni di stato/diagnostica, policy di workspace/build (estrarre piccoli slice per tipo e test, non ricopiare 863 righe). Conservare mapping posizioni CodeMirror e convalida schema. P0 per i due binding; P1/P3 per queste estrazioni.

### Workspace e persistenza — C/B

studio/ide/workspace-host.js (103), project-storage.js (45), persistent-state.js (40), ide/desktop-host.js (9) e scripts/studio-desktop.mjs mediano localStorage, File System Access asincrono, server loopback e disco, lease ottimistico sul contenuto, conflitto e scrittura/abort. Il workspace Mira già gestisce find/save/dependencies. Candidato: policy nome/percorso/duplicati, formato snapshot, build options, recovery e versioni in L0/L2; riuso di Soil solo dove compatibile (workspace ammette nomi/path e limiti diversi dal KV). Il confronto al momento di scrivere non deve perdere atomicità; localStorage non è CAS, come documentato. Non eliminare le verifiche di percorso agli ingressi host né cambiare formato, scoping o permessi. Conservare API disk handle, cleanup, token sessione desktop, bounded I/O, queue, canonicalizzazione e controlli symlink. P1/P3, verificate regressioni con test-ide-workspace, desktop e Windows packaging.

### GUI, effects, tree, anteprima — L0/L2 composizione, L3 confine

lib/gui.mira, gui-components, gui-style-contract/typed-styles sono già costruttori e contratti Mira, non renderer. studio/ui-host.js (680): prepare/commit, reconcile, DOM, identity, retained state, validation precommit, IME, native slots, callbacks, unmount. studio/gui-specialize.js (532): separare analisi AST, expansion, scoperte regioni, slot plan (L0/L2 candidati) da mount, scheduling microtask/rAF e aggiornamento DOM (L3 confine). studio/tree-host.js (75): fileTreeNodes proiezione e validazione grafo sono C, reconcile/DOM/native disclosure/aria stanno al confine. I test ui-host.test.mjs verificano parità descriptor JS/PHP, rendering reale, atomic rollback, keyed identity, IME, style checks, native slots, mount e unmount. Non esporre DOM handle a programmi non fidati; non spostare l'intero renderer in extern body. Priorità P3, migliorie guidate da sentinella/benchmark del renderer con stesso workload.

studio/effects.js (215): scheduler (pending AbortController, snapshot, atomic commit prima di launch, validate, stop e reply) gestisce ciclo di vita reale; Data / Effects.mira e demo MIRA sono L0/L2 per comandi, transizioni e policy. Separare snapshot/contratto wire e classificazioni trasferibili, ma non perdere errori/reentrancy/cancellation/ordine; conservare scheduling nativo. studio/ui-preview.js, worker.js, inspector-worker.js, ide-analysis-worker.js e host-module-worker.js sono entry/bridge browser: mantenere separazione iframe opaque origin, worker message/structured clone, input bounded e diagnostica. I worker non sono sandbox. Test GUI e network sentinel. P3/P4; misurare prima di riscrivere runtime.

studio/ui-compare/adapters.js (45) è un confronto sperimentale di materiali (DOM class/attr/wrapper per Pico/Beer/Bulma/Cozy). Non promuoverlo a libreria GUI, generare mapping dichiarativo se riusato davvero, lasciare DOM mutation al renderer. cozy-palette, ide-theme, theme-lab, ide-theme-lab sono confini tema/DOM e policy separabile, non nuovi runtime di produzione. Non cambiare Atelier o inventare astrazioni estetiche.

### Mira Doc e altri consumer

scripts/doc-static-host.mjs ha un manifesto esplicito e primitive di testo/escaping/URL e encoder derivati dalle firme checked; componentSchema valida View opaco, configurazione e stato; lib/doc-static.mira contiene la logica di composizione documento. Candidato P1/P2: Text Extern e binding stretti a build fidata, dedurre ciò che è già noto dai tipi; preservare l'escaping HTML/URL (non sostituire con raw output), checked schema/registrazione isole, decoding e persistenza, validazione esterna. Il report non confonde generatore di codice con codice nativo scritto a mano nel template. Test docs static/offline e lazy islands nella CI.

Copertura degli altri consumer Studio: app.js, reference-ui, atlas-ui, ast-inspector, module-explorer, type-lab, projection-core/projection-lab, lesson-import, persistent-ledger, effetti/HTTP/storage/text/grammar lab, highlight, guide/examples e interface-impact sono prevalentemente orchestrazione/presentazione applicativa, **non** adapter indivisibili. Classificare la policy interna L0/L2 candidata e le chiamate DOM/compiler/worker/storage I/O L3 confine; priorità solo dove si tocca il confine o una sentinella. I modelli/proiezioni Mira già esistenti (projection-model, inspector, HTTP lab, persistent-ledger) sono L0. I benchmark (gui-benchmark, benchmark-ui/cases/worker, module-benchmark) sono strumenti di misura, non runtime da migrare per raggiungere percentuali. studio/sw.js è entry browser offline/cache/versioning e fetch; policy cache e manifest derivabili sono L2, lifecycle/fetch/cache API L3 confine. atelier-feedback.js è app locale, non un adapter unico: DOM/shadow/event targeting, clipboard/download e persistenza veri confini; UI e policy sono candidati Mira solo in uno slice dedicato, preservando export/archivio e assenza di invio automatico. Gli script di build/documentazione e desktop launcher sono tooling in parte L0/L2 (dati/trasformazioni) e L3 confine (FS, process, package manager, HTTP). Non migrare per cosmetica o nello stesso incremento dei servizi.

## Contabilità iniziale ripetibile

Perimetro quantitativo fisso: dodici file lib JS/PHP (tutti), cinque runtime (tutti), quattro template SDK, dodici file Studio scelti perché contengono i confini centrali sopra (non tutto il frontend), tre entry legacy examples. Le righe fisiche (anche commenti/vuote) si contano senza riga virtuale dopo LF finale; i byte sono Git blob size UTF-8. Non contare gli output generati o le librerie esterne. I 36 file non sono 36 adapter: ciascuno può contenere più livelli e codice applicativo. Non attribuire tutte le righe a L3 necessario.

| Ambito | File | Righe native scritte a mano | Byte sorgente |
|---|---:|---:|---:|
| lib | 12 | 577 | 29174 |
| runtime | 5 | 333 | 16498 |
| template SDK | 4 | 87 | 4746 |
| Studio: confini selezionati | 12 | 2789 | 147773 |
| entry examples | 3 | 108 | 5495 |
| Totale perimetro | 36 | 3894 | 203686 |

Separatamente, per interi sottoalberi: lib contiene 56 .mira, 1836 righe fisiche, 80942 byte; Studio 15 .mira, 536 righe, 30778 byte; SDK 5 .mira, 89 righe, 3411 byte; examples 33 .mira, 786 righe, 35151 byte; scripts 2 .mira, 133 righe, 7258 byte. Questi sono lordi (non stesso sottoinsieme dei 36 file): non calcolare una percentuale Mira/native confrontando perimetri diversi.

Nei provider Text e Number e nei due emitter Mira sono presenti rispettivamente 10, 6, 1, 2 dichiarazioni extern (19, 38 frammenti target). Contando soltanto le righe non vuote dei corpi raw, 37 + 12 + 2 + 4 = 55 righe native inline; non includono i template testuali di generazione validator JS/PHP (distinti), né gli esempi SDK/Docs. Le righe fisiche dei file .mira includono anche queste dichiarazioni; non presentare 55 come puro codice Mira. I frammenti diretti L1 riusano primitive; i body nativi più ampi vanno riesaminati per necessità di L3. Le sette occorrenze dimostrative della forma extern in docs/mira-doc/externs.mira e le tre in sdk/quickstart sono esempi, non dipendenze del runtime condiviso.

30 manifesti sorgente dai percorsi lib/sdk/studio/examples con basename *host*.json, bindings*.json, *project.json: 1237 righe, 21622 byte; include descrittori di permesso, registrazione, provider e build, non sono tutti ridondanti. Non include schema decoder, manifest webapp, cataloghi generati e dati dell'esempio. Per ogni migrazione contare separatamente: capability dichiarate/effettivamente necessarie (tree shaking), host metadata manuale evitata, logica replicata JS/PHP, raw extern, byte emessi/requisiti runtime e performance/memoria su stesso programma. L'obiettivo è meno lavoro accidentale, non la percentuale.

### Elenco del perimetro quantitativo (sorgente, non output)

| Percorso | Righe | Byte |
|---|---:|---:|
| `examples/fullstack/ledger-client.js` | 16 | 833 |
| `examples/fullstack/ledger.php` | 62 | 3517 |
| `examples/php/greeting.php` | 30 | 1145 |
| `lib/database/database-host.php` | 64 | 3420 |
| `lib/date/date-host.js` | 36 | 1567 |
| `lib/date/date-host.php` | 42 | 2190 |
| `lib/http/http-host.js` | 63 | 3113 |
| `lib/http/http-host.php` | 72 | 4243 |
| `lib/json/json-host.js` | 29 | 1563 |
| `lib/json/json-host.php` | 35 | 1775 |
| `lib/storage/soil-storage-host.js` | 21 | 1051 |
| `lib/storage/storage-host.js` | 56 | 2476 |
| `lib/storage/storage-host.php` | 91 | 4450 |
| `lib/text/text-host.js` | 33 | 1470 |
| `lib/text/text-host.php` | 35 | 1856 |
| `runtime/js/typed-data.js` | 56 | 2666 |
| `runtime/php/Rpc.php` | 83 | 3981 |
| `runtime/php/RpcTable.php` | 57 | 3071 |
| `runtime/php/SQLiteTable.php` | 50 | 2350 |
| `runtime/php/TypedData.php` | 87 | 4430 |
| `sdk/gui-entry.js` | 4 | 294 |
| `sdk/rpc-table-bootstrap.js` | 49 | 2723 |
| `sdk/sqlite-table-cli.php` | 17 | 843 |
| `sdk/sqlite-table-rpc.php` | 17 | 886 |
| `studio/collection-host.js` | 46 | 1620 |
| `studio/effects.js` | 215 | 10472 |
| `studio/gui-specialize.js` | 532 | 28336 |
| `studio/ide/desktop-host.js` | 9 | 712 |
| `studio/ide/editor-host.js` | 863 | 52873 |
| `studio/ide/workspace-host.js` | 103 | 6355 |
| `studio/inspector-host.js` | 136 | 5727 |
| `studio/persistent-state.js` | 40 | 1814 |
| `studio/project-storage.js` | 45 | 2745 |
| `studio/tree-host.js` | 75 | 3629 |
| `studio/ui-compare/adapters.js` | 45 | 2291 |
| `studio/ui-host.js` | 680 | 31199 |

## Priorità proposte verso Mira 1 (sintassi 0.110 ferma)

Non introdurre sintassi o un nuovo FFI generale per questi passi. Proporre la feature minima solo dopo riproduzione di un limite reale. Ordine per facilità, evidenza, beneficio per app e rischio, non in base alla dimensione del file.

P0 — **Consolidare operazioni già disponibili.** (1) Provider Text Extern nei consumer trusted, iniziando dagli usi già verificati (Storage), mantenere il bridge di fiducia del lab; (2) IDE starts-with/join tramite Soil o due binding tipizzati, togliere il manifest se diventa ridondante; (3) Atlas checked su length/select/collect, rimuovere le tre dipendenze host del suo percorso; riesaminare collectionHost/worker legacy e AST inspector. Exit: nessuna nuova sintassi; uguali risultati e JS/PHP per la logica checked, diagnosi/tastiera/IME, offline/Atlas, confine allowExterns non ampliato; per ogni consumer contare esattamente capability e manual config prima/dopo.

P1 — **Policy e servizi quotidiani.** Browser storage: unificare raw bridge preservando namespace/limiti, test source/target; provider Date fidato con poche primitive calendario e comune Result; estrarre policy workspace/tree e ledger applicativa ove possibile. Exit: stessi esiti success/error, byte e I/O invariati salvo modifica motivata, salvataggi non persi, date e Unicode/chiavi/limiti verificati, sentinella GUI con storage e full-stack. Se i guard raw risultano indispensabili, documentare i controesempi invece di eliminarli.

P2 — **Una app non deve scrivere adapter custom.** Riusare il profilo RPC/SQLite e i generatori Project/Protocol/Statements, derivare registrazioni/validazioni dai contratti, consolidare JSON/RPC/HTTP policy. Priorità a una app completa JS/PHP su hosting reale, non a universalità. Lasciare un manifest/hosting solo per informazioni esplicite veramente non deducibili. Exit: da sorgenti Mira creare app con GUI/DB/RPC, errori, query parametrizzate e rete/cancellazione; contratto condiviso, nessuna regressione su ledger/inventory/relational-lessons/CLI, sicurezza e deploy documentati. MySQL è una distinta integrazione PDO da validare quando serve realmente.

P3 — **Studio/tooling/renderer.** Policy, projection e analisi fuori da host/editor/GUI; implementazioni Mira o generate sulle API native attuali. Dopo ciascuno slice usare i test dei widget, accessibilità, focus/IME, identity/rollback, persistence e Win/Linux; mantenere CodeMirror e APIs di OS/browser; no rewrite per purezza. Misurare codice emesso e latenza/allocazioni sulla stessa interazione. Conservare il bootstrap minimo necessario, semplificare solo dopo SDK verificato.

P4 — **Residuo nativo documentato.** Solo se P0–P3 svelano una mancanza: rappresentazione di risorsa/Promise/errore, gestione lifecycle, raw ABI o autorizzazione di provider precompilato. Per ogni L3 residuo produrre test/reproducer del requisito irrisolto, alternative L1/L2 escluse, scala minima, condizione di rimozione o giustificazione permanente. Non pianificare una riscrittura totale o aprire una sintassi incompatibile senza approvazione.

## Gate per i singoli incrementi

Applicare la regola di revisione del principio 14. Una mappa del censimento non prova che una migrazione compili. Prima di dichiarare eliminato un adapter verificarne tutti i consumer (incluse pipeline di build, offline, manifest e test legacy), contratto positivo/negativo ed equivalenza richiesta; se la capability restava indispensabile a un programma non fidato, riusare/generare o conservare il bridge autorizzato. Misurare sullo stesso carico e perimetro senza contare output generato come sorgente nativo. CI verde e review prima del merge. Gli adapter esistenti non vanno riscritti tutti: eseguire P0 come slice minimo, verificare e poi riesaminare P1.
