# Registro relazionale — esempio Mira checked + SQLite

Secondo consumer di Services / Database. Non usa snapshot JSON: students e lessons hanno chiavi proprie e una relazione uno-a-molti, con foreign_keys=ON, vincoli e indice. Le operazioni applicative, inclusa la composizione di due Result nella registrazione iniziale, sono in App.mira. L'host PHP mantiene catalogo SQL, schema e transazioni; riusa database-host.php. I parametri sono ancora Text e le colonne numeriche sono proiettate esplicitamente con CAST AS TEXT. Le quantità nel DB sono interi, non stringhe. Nessun nuovo tipo SQL o API di libreria.

## Esecuzione da root del repository

Requisiti: Haxe 4.3.7, Node >=22, PHP 8.3 con PDO SQLite (SQLite >=3.37 per STRICT). Usare una directory privata e un database di prova, non dati personali reali. Il programma e il percorso DB sono scelti dall'operatore locale fidato.

```sh
npm run build:project -- examples/relational-lessons/mira.project.json dist/relational-lessons
php examples/relational-lessons/run.php dist/relational-lessons/program.php dist/relational-lessons/demo.sqlite enroll ada Ada l1 60
php examples/relational-lessons/run.php dist/relational-lessons/program.php dist/relational-lessons/demo.sqlite lesson l2 ada 45
php examples/relational-lessons/run.php dist/relational-lessons/program.php dist/relational-lessons/demo.sqlite pay l1
php examples/relational-lessons/run.php dist/relational-lessons/program.php dist/relational-lessons/demo.sqlite totals
```

Atteso: {"tag":"Ok","value":[["ada","Ada","2","105","45"]]} (codice, nome, numero lezioni, minuti totali, minuti non saldati).

Comandi: student CODE NAME; lesson CODE STUDENT MINUTES; enroll STUDENT NAME LESSON MINUTES; pay LESSON; remove-lesson LESSON; remove-student STUDENT; students; lessons; totals. Query rows: righe ordinate come dichiarate nel catalogo; mutazioni: conteggio righe, anche zero per ID assente. Esito JSON Ok (exit 0), Err con codice stabile (exit 1), errore di uso/setup (exit 2). Ripetere enroll con lo stesso identificativo fallisce: non è un upsert. Vincoli SQL impediscono lezioni orfane, durata fuori intervallo e cancellazione di un allievo con lezioni. Una registrazione enroll fallita alla seconda INSERT provoca rollback della prima: l'host decide COMMIT solo per Ok.

Il test full-stack compila questo progetto con lo stesso buildProject del CLI e avvia processi PHP separati sullo stesso file SQLite temporaneo. Verifica JOIN, LEFT JOIN, aggregazioni, CRUD, vincoli, rollback su Err e testo Unicode. Il percorso CLI non sostituisce il registro full-stack esistente. Nessuna migrazione di dati, autenticazione, accesso concorrente multiutente o backup. Il percorso remoting candidato è descritto qui sotto.

## Remoting HTTP locale (candidata)

Dal root, compilare Studio per ottenere il compilatore e poi assemblare un nuovo bundle:

```sh
npm run build:studio
node scripts/build-rpc-project.mjs examples/relational-lessons/rpc.project.json dist/relational-rpc
php -S 127.0.0.1:8080 -t dist/relational-rpc/public
```

La directory di output non deve esistere. Il descriptor fidato rpc.project.json seleziona il progetto checked PHP, la dichiarazione services.mira, l'endpoint e tre file privati. Il generatore riusa buildProject e generateRpcContract; copia il runtime RPC esistente e produce public/rpc-bindings.js. Il database viene creato in private al primo comando valido. Per ricompilare, usare una nuova directory e gestire esplicitamente il DB: non cancellare un archivio esistente.

Richiesta POST JSON a /rpc.php con Content-Type application/json:

```json
{"method":"lessons.command","params":{"action":"enroll","arguments":["ada","Ada","l1","60"]}}
```

Risposta {"ok":true,"value":{"tag":"Ok","value":1}}. Per leggere usare action totals, arguments []. Il risultato DB Err è un normale esito applicativo: HTTP 200 con value {"tag":"Err","code":"database_failure"}, dopo rollback. Forma richiesta, comando, arità o tipo errati danno HTTP 400; metodo RPC sconosciuto 404. I guasti inattesi restano HTTP 500. Il registro RPC è generato da services.mira con kind host: il controllo degli argomenti è esplicito in PHP, non ancora un contratto wire inferito. Il programma applicativo Mira è compilato checked. CLI e RPC condividono application.php; nessuna duplicazione del catalogo SQL o delle transazioni. Il client può riusare MiraEffects.rpcServices con MiraRpcBindings e MiraRpcTypes. Il test esegue il client JS reale con fetch Node e PHP su loopback, e la nuova candidata aggiunge la GUI. Non esporre il server a Internet; niente autenticazione, autorizzazioni multiutente o TLS. La GUI checked usa lo stesso servizio.

## GUI checked (candidata)

Lo stesso comando di build RPC ora assembla anche Client.mira attraverso client.project.json; aprire http://127.0.0.1:8080/. Entrambi i programmi sono checked. Il client dichiara Model, Message, Effect e Change e usa View (Model) dal contratto GUI esistente. client-host.json specifica la forma strutturale di start/send, con view polimorfica; il sorgente annota esplicitamente la view. Il bridge JS normalizza il risultato RPC eterogeneo in un messaggio chiuso, controlla il numero di colonne, chiavi uniche e conteggi; non inferisce lo schema del wire. Il form permette tutte le operazioni CLI. Dopo una mutazione riuscita ricarica la vista attiva; dopo errore applicativo mostra il codice; dopo errore di trasporto blocca mutazioni fino a una lettura riuscita, senza retry automatico. Le liste sono limitate a 100 righe visualizzabili (errore esplicito, non paginazione); gli input restano modificabili in attesa, ma i comandi sono disabilitati. Minuti e codici restano Text al confine. Nessuna garanzia multiutente, autenticazione, backup o deploy pubblico. La CI candidata riusa Chromium, PHP e SQLite per form, persistenza, rollback e recupero dopo errore di rete; report relational-ledger.png.

Il campo opzionale client del descriptor RPC contiene project (solo target JS) e files (nomi pubblici espliciti html/js/css, senza collisioni con file generati). Senza client rimane possibile creare un bundle solo RPC. Il descriptor è configurazione fidata; il compilatore non genera automaticamente host o layout. Usare un output nuovo e mantenere il database privato separato durante aggiornamenti.
