# Inventario — seconda applicazione Mira-first

Sette file sorgente (sei Mira, uno SQL), nessun PHP, JavaScript, JSON o HTML applicativo. Usa il profilo sqlite-rpc-table. Il client importa sdk/rpc-table-transition.mira, fornito dall'assembler del profilo: transizione pura comune al registro, con servizio e predicato di lettura espliciti, ricavati dal modulo Mira generato sdk/rpc-table-protocol.mira insieme alla schermata iniziale. Protocol.mira è l'unica dichiarazione di questi metadati; la GUI usa i costruttori checked del modulo generato sdk/rpc-table-commands.mira. Esempio: send (rpc command register: code, with: name). Model e View restano specifici. Nessuna modifica a compilatore, ABI, wire o runtime.

## Avvio dal root del repository

Requisiti: Haxe 4.3.7, Node >=22, PHP 8.3 con PDO SQLite (SQLite >=3.37 per STRICT). Solo demo locale, usare dati di prova.

```sh
npm run build:studio
node scripts/build-rpc-project.mjs examples/inventory/Project.mira dist/inventory
php -S 127.0.0.1:8080 -t dist/inventory/public
```

Aprire http://127.0.0.1:8080/. L'output deve essere una directory nuova. Il database inventory.sqlite è privato; non cancellare l'archivio per aggiornare il programma. La CLI generata usa lo stesso codice e può operare sullo stesso file:

```sh
php dist/inventory/private/run.php dist/inventory/private/inventory.sqlite register guitar "Chitarra"
php dist/inventory/private/run.php dist/inventory/private/inventory.sqlite move m1 guitar 10
php dist/inventory/private/run.php dist/inventory/private/inventory.sqlite move m2 guitar -3
php dist/inventory/private/run.php dist/inventory/private/inventory.sqlite items
```

Atteso: {"tag":"Ok","value":[["guitar","Chitarra","7"]]}. La vista movimenti mostra codice, articolo, nome e delta. Il codice articolo del form è usato anche per il movimento. Identificativi unici; delta intero con segno e diverso da zero, giacenza 0–1000000. Il movimento viene inserito prima dell'aggiornamento della giacenza, dentro la stessa transazione SDK. Se lo scarico renderebbe negativa la giacenza, il CHECK fallisce e l'inserimento viene annullato; un tentativo fallito può riutilizzare il codice movimento. La tabella STRICT valida i numeri prima di sommarli; parametri testuali al confine, proiezioni numeriche esplicite a Text. Non è un sistema gestionale produttivo: nessuna autenticazione, rettifica/cancellazione dei movimenti, gestione prezzi, paginazione o migrazione automatica; limite UI 100 righe, errori generici database_failure. SQL e schema sono sorgenti fidate.

Verificato nella PR #350 (5/5 workflow verdi): stesso assembler per entrambe le applicazioni; confronto degli asset SDK riusati, Chromium reale, RPC, SQLite, CLI, carico/scarico, rollback per giacenza negativa, delta non intero, ID duplicato, articolo mancante e persistenza dopo reload. Screenshot inventory.png nel report full-stack. Nessuna nuova API di libreria. La PR #350 precede l'estrazione della transizione comune; le dichiarazioni di azione e i tipi testuali rimangono un'osservazione per il backlog.

La guida progressiva è in Mira Docs, sezione Applicazioni, generata da docs/mira-doc/application-guide.mira. La pagina pubblica i sette sorgenti esatti e si consulta offline; la prova full-stack assembla a partire da quella copia.

La transizione comune supporta esclusivamente letture senza argomenti: dopo una scrittura ricarica la vista con arguments: []. Con arità note, la build rifiuta il suo import se una lettura richiede parametri. Il profilo RPC-table e il modulo dei metadati generati rimangono utilizzabili da un client con transizione propria. Nel profilo legacy senza arità dichiarate il vincolo resta responsabilità del chiamante.
