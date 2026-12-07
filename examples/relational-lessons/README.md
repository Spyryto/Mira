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

Il test full-stack compila questo progetto con lo stesso buildProject del CLI e avvia processi PHP separati sullo stesso file SQLite temporaneo. Verifica JOIN, LEFT JOIN, aggregazioni, CRUD, vincoli, rollback su Err e testo Unicode. Non è ancora una GUI né un endpoint RPC; non sostituisce il registro full-stack esistente. Nessuna migrazione di dati, autenticazione, accesso concorrente multiutente o backup. Il prossimo passo è un percorso remoting e build riusabile per un'app checked, non un ORM.
