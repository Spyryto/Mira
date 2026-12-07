# Registro relazionale — esempio Mira checked + SQLite

Secondo consumer di Services / Database. Non usa snapshot JSON: students e lessons hanno chiavi proprie e una relazione uno-a-molti, con foreign_keys=ON, vincoli e indice. Le operazioni applicative, inclusa la composizione di due Result nella registrazione iniziale, sono in App.mira. L'host PHP mantiene catalogo SQL, schema e transazioni; riusa database-host.php. I parametri sono ancora Text e le colonne numeriche sono proiettate esplicitamente con CAST AS TEXT. Le quantità nel DB sono interi, non stringhe. Nessun nuovo tipo SQL o API di libreria.

## Esecuzione da root del repository

Requisiti: Haxe 4.3.7, Node >=22, PHP 8.3 con PDO SQLite (SQLite >=3.37 per STRICT). Usare una directory privata e un database di prova, non dati personali reali. Il programma e il percorso DB sono scelti dall'operatore locale fidato.

```sh
npm run build:studio
node scripts/build-rpc-project.mjs examples/relational-lessons/Project.mira dist/relational-lessons
php dist/relational-lessons/private/run.php dist/relational-lessons/private/demo.sqlite enroll ada Ada l1 60
php dist/relational-lessons/private/run.php dist/relational-lessons/private/demo.sqlite lesson l2 ada 45
php dist/relational-lessons/private/run.php dist/relational-lessons/private/demo.sqlite pay l1
php dist/relational-lessons/private/run.php dist/relational-lessons/private/demo.sqlite totals
```

Atteso: {"tag":"Ok","value":[["ada","Ada","2","105","45"]]} (codice, nome, numero lezioni, minuti totali, minuti non saldati).

Comandi: student CODE NAME; lesson CODE STUDENT MINUTES; enroll STUDENT NAME LESSON MINUTES; pay LESSON; remove-lesson LESSON; remove-student STUDENT; students; lessons; totals. Query rows: righe ordinate come dichiarate nel catalogo; mutazioni: conteggio righe, anche zero per ID assente. Esito JSON Ok (exit 0), Err con codice stabile (exit 1), errore di uso/setup (exit 2). Ripetere enroll con lo stesso identificativo fallisce: non è un upsert. Vincoli SQL impediscono lezioni orfane, durata fuori intervallo e cancellazione di un allievo con lezioni. Una registrazione enroll fallita alla seconda INSERT provoca rollback della prima: l'host decide COMMIT solo per Ok.

Il test full-stack assembla questo progetto con lo stesso buildProject del bundle RPC e avvia processi PHP separati sullo stesso file SQLite temporaneo. Verifica JOIN, LEFT JOIN, aggregazioni, CRUD, vincoli, rollback su Err e testo Unicode. Il percorso CLI non sostituisce il registro full-stack esistente. Nessuna migrazione di dati, autenticazione, accesso concorrente multiutente o backup. Il percorso remoting candidato è descritto qui sotto.

## Remoting HTTP locale (candidata)

Dal root, compilare Studio per ottenere il compilatore e poi assemblare un nuovo bundle:

```sh
npm run build:studio
node scripts/build-rpc-project.mjs examples/relational-lessons/Project.mira dist/relational-rpc
php -S 127.0.0.1:8080 -t dist/relational-rpc/public
```

La directory di output non deve esistere. Il descriptor fidato Project.mira seleziona il progetto checked PHP, la dichiarazione services.mira, l'endpoint e tre file privati. Il generatore riusa buildProject e generateRpcContract; copia il runtime RPC esistente e produce public/rpc-bindings.js. Il database viene creato in private al primo comando valido. Per ricompilare, usare una nuova directory e gestire esplicitamente il DB: non cancellare un archivio esistente.

Richiesta POST JSON a /rpc.php con Content-Type application/json:

```json
{"method":"lessons.command","params":{"action":"enroll","arguments":["ada","Ada","l1","60"]}}
```

Risposta {"ok":true,"value":{"tag":"Ok","value":1}}. Per leggere usare action totals, arguments []. Il risultato DB Err è un normale esito applicativo: HTTP 200 con value {"tag":"Err","code":"database_failure"}, dopo rollback. Forma richiesta, comando, arità o tipo errati danno HTTP 400; metodo RPC sconosciuto 404. I guasti inattesi restano HTTP 500. Il registro RPC è generato da services.mira con kind host: il controllo degli argomenti è esplicito in PHP, non ancora un contratto wire inferito. Il programma applicativo Mira è compilato checked. CLI e RPC condividono application.php; nessuna duplicazione del catalogo SQL o delle transazioni. Il client può riusare MiraEffects.rpcServices con MiraRpcBindings e MiraRpcTypes. Il test esegue il client JS reale con fetch Node e PHP su loopback, e la nuova candidata aggiunge la GUI. Non esporre il server a Internet; niente autenticazione, autorizzazioni multiutente o TLS. La GUI checked usa lo stesso servizio.

## GUI checked (candidata)

Lo stesso comando di build RPC ora assembla anche Client.mira attraverso Project.mira; aprire http://127.0.0.1:8080/. Entrambi i programmi sono checked. Il client dichiara Model, Message, Effect e Change e usa View (Model) dal contratto GUI esistente. Il manifest condiviso sdk/rpc-table-host.json specifica la forma strutturale di start/send, con view polimorfica; il sorgente annota esplicitamente la view. Il bridge JS normalizza il risultato RPC eterogeneo in un messaggio chiuso, controlla il numero di colonne, chiavi uniche e conteggi; non inferisce lo schema del wire. Il form permette tutte le operazioni CLI. Dopo una mutazione riuscita ricarica la vista attiva; dopo errore applicativo mostra il codice; dopo errore di trasporto blocca mutazioni fino a una lettura riuscita, senza retry automatico. Le liste sono limitate a 100 righe visualizzabili (errore esplicito, non paginazione); gli input restano modificabili in attesa, ma i comandi sono disabilitati. Minuti e codici restano Text al confine. Nessuna garanzia multiutente, autenticazione, backup o deploy pubblico. La CI candidata riusa Chromium, PHP e SQLite per form, persistenza, rollback e recupero dopo errore di rete; report relational-ledger.png.

Il campo opzionale client del descriptor RPC accetta project (solo JS) e files per integrazioni custom, oppure project, profile: rpc-table e protocol per il bootstrap condiviso. Senza client rimane possibile creare un bundle solo RPC. Il descriptor è configurazione fidata; Il profilo genera automaticamente HTML e asset di avvio, ma non il layout applicativo. Usare un output nuovo e mantenere il database privato separato durante aggiornamenti.

## Profilo RPC table (candidata)

La #345 ha cinque workflow verdi. Il registro usa ora il profilo condiviso rpc-table: rimossi client.js (44 righe), index.html e client-host.json specifici. Protocol.mira dichiara titolo, capability registrata, lettura iniziale, azioni di lettura con numero di colonne, scritture, codici di errore e limite righe. È una dichiarazione letterale letta dall'AST, non codice valutato durante la build. Il profilo genera index.html, rpc-table-config.js e copia bootstrap/renderer/stylesheet condivisi; il manifest checked viene riusato dal SDK. Client.mira e App.mira non cambiano. Il profilo gestisce il protocollo action/arguments e Result testuale/contatore, non qualsiasi RPC: 1–6 colonne Text, chiave unica prima colonna, massimo 100 righe; conserva validazione e lifecycle. Non sostituisce la validazione server. Rimangono i tre descriptor JSON, il catalogo SQL e l'endpoint PHP. La prossima semplificazione dovrà derivare i contratti comuni e unificare la configurazione senza perdere i percorsi custom. Test candidato con protocollo inventario indipendente (doppio host), metadati invalidi e sentinella Chromium reale.

## Contratto condiviso RPC table (candidata)

La #346 ha cinque workflow verdi. Protocol.mira sostituisce Client Protocol.mira e la mappa lessonCommands() in PHP. Ogni comando dichiara action, handler (campo del result esportato), arity e columns: 0 per mutazione che restituisce Number, 1–6 per query che restituisce [[Text]]. Sono modalità dichiarate, non inferenza degli effetti. Il compilatore controlla il result esportato App / result, i parametri Text, l'arità, il Result nominale di Data / Outcome e il tipo di errorCode. Il conteggio esatto delle colonne, l'unicità della prima colonna, i codici di errore e il conteggio intero non negativo si verificano anche a runtime. Il client riceve solo arità, azioni, forma delle righe, titolo e limite UI; gli handler restano nella proiezione privata rpc-table-contract.json, generata. Il runtime RpcTable.php riusa la stessa allowlist in CLI e HTTP, valida il risultato prima del commit e mantiene il rollback su Err. SQL, schema e delimitazione della transazione restano specifici dell'applicazione. Nessun nuovo protocollo wire o type system. Per i client legacy il profilo precedente resta disponibile.

Migrazione CLI: il solo build:project continua a compilare App.mira, ma il runner richiede ora il contratto generato accanto a program.php. Usare il comando di assemblaggio documentato sopra (directory nuova), poi eseguire run.php con private/program.php e un DB privato. Non sovrascrivere il database precedente. Non serve scrivere JSON aggiuntivo; quello del contratto è un artefatto. Test candidato con firme errate, proiezioni separate, CLI, RPC e Chromium reale. Nessuna validazione di sicurezza produttiva.

## Project.mira — configurazione unica (candidata)

La configurazione del registro è ora [Project.mira](Project.mira): format 1, profile sqlite-rpc-table, sorgenti client/server, Protocol.mira, services.mira, schema, application.php ed endpoint. La build legge una sola dichiarazione letterale con l'AST Mira; non esegue il sorgente. Il profilo seleziona le librerie, manifest host e binding SQLite già esistenti, genera in memoria i due descriptor checked e li passa allo stesso loader/assembler. I tre JSON applicativi sono rimossi, senza modifiche a Client.mira o App.mira. I percorsi di sorgente sono relativi a Project.mira; le dipendenze SDK si risolvono dal repository. I JSON legacy e il client custom restano supportati: nessuna nuova sintassi o package manager. Test candidato confronta ogni file del bundle byte per byte con i precedenti tre descriptor JSON, oltre a rifiutare profili, campi, estensioni ed espressioni non supportati prima di scrivere output. L'applicazione richiede ancora schema SQL, catalogo/transazioni PHP, endpoint e CLI nativi: prossimo passo è il bootstrap server. Non è un sistema di configurazione universale e non è un deployment produttivo.

## Server generato (candidata)

Dopo #348 (5/5 workflow verdi), Project.mira usa statements: "Statements.mira" e database: "lessons.sqlite" al posto di application ed endpoint. Statements.mira contiene il catalogo SQL originale: nome, mode query/execute, arity e SQL testuale con placeholder ?. La build verifica i metadati letterali e genera sqlite-table.json privato; SQL non viene eseguito o analizzato durante la build. services.mira registra ora il callable condiviso miraTableRpc. Il bundle include SQLiteTable.php, l'endpoint pubblico rpc.php e il runner privato run.php dal SDK. Nessun PHP scritto a mano in questo esempio; App.mira, Client.mira, Protocol.mira, schema.sql e dati preesistenti invariati. Il nome del database è una basename .sqlite privata, non un parametro RPC. La CLI fidata può scegliere un percorso locale esplicito: php dist/relational-lessons/private/run.php dist/relational-lessons/private/demo.sqlite totals. I percorsi di build precedenti rimangono disponibili con application/endpoint espliciti o JSON legacy.

Il server conserva PDO, foreign_keys, busy_timeout, schema idempotente, BEGIN IMMEDIATE e rollback su Err/eccezioni; attiva query_only sulle letture dopo l'inizializzazione dello schema. Questo è un controllo SQLite, non una prova statica di purezza né un sandbox per SQL fidato. Gli statement sono verificati da PDO durante l'esecuzione, non dal type checker. Nessuna autenticazione, migrazione automatica di schema, backup o deploy produttivo. Test candidato confronta il precedente percorso native/JSON, i programmi compilati e gli asset invariati, rifiuta metadati invalidi e usa runner/endpoint generati per le sentinelle CLI/RPC/Chromium. Non cancellare database esistenti per ricompilare.

## Transizione RPC table condivisa

Client.mira importa esplicitamente sdk/rpc-table-transition.mira, fornito dal profilo durante la build. La funzione comune riceve il modello completo, il messaggio, il servizio e il predicato delle letture. I form e la view restano specifici. Il profilo genera sdk/rpc-table-protocol.mira dalla proiezione pubblica validata di Protocol.mira: capability, lettura iniziale e predicato di lettura, tramite confronti di stringhe ordinari, senza introspezione o nuovo host. Client.mira importa esplicitamente le definizioni; i pulsanti usano ora il modulo generato sdk/rpc-table-commands.mira, con nomi, arità e parametri Text verificati dal compilatore. L'invio strutturale esplicito resta possibile per i client custom. Nessuna modifica al protocollo, al database, allo scheduler o alla politica di recupero. Non è un framework MVU generale.

Il refresh dopo una scrittura usa arguments: []; il helper richiede tutte le letture senza parametri. Con il contratto condiviso il vincolo è controllato durante la build solo per chi importa la transizione comune. I client con transizione propria possono usare letture parametrizzate e il modulo dei metadati. Nei contratti legacy senza arità il controllo non è possibile: il vincolo resta responsabilità del chiamante.
