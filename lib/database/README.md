# Database — primo contratto Soil (candidata)

Services / Database espone query rows:with: e execute statement:with:. Entrambe ricevono Text (nome di uno statement registrato) e [Text] (parametri posizionali); restituiscono rispettivamente Result (Database Rows, Database Error) e Result (Number, Database Error). Database Rows := [[Text]]: colonne in ordine SQL; nessuna riga è un successo con lista vuota; execute restituisce il numero di righe interessate secondo PDO/SQLite. Errori: InvalidStatement, InvalidParameters, InvalidResult, DatabaseFailure (database error code: restituisce il codice stabile). Si riusa Data / Outcome. Nessuna coercizione, SQL arbitrario dal programma, ORM o backend JS fittizio.

Provider PHP: host fidato apre PDO SQLite con ERRMODE_EXCEPTION, configura schema e transazioni, registra una mappa nome → {sql, mode: "query" | "execute", arity: Number intero}. Usare placeholder posizionali ?; i parametri sono sempre bindValue con PDO::PARAM_STR. Nome e mode non conferiscono accesso a nuovi statement. Il catalogo è fidato: deve associare SQL corretto al mode e all'arità; non è un parser SQL né un sandbox. Il database deve stare in una directory privata. Il chiamante è responsabile di autorizzazione, schema, migrazioni, backup e atomicità di operazioni multiple.

    require 'lib/database/database-host.php';
    $db = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    $db->exec('CREATE TABLE notes (body TEXT NOT NULL)');
    $GLOBALS['__miraHost'] = Mira\Database\statements($db, [
        'add' => ['sql'=>'INSERT INTO notes VALUES (?)','mode'=>'execute','arity'=>1],
        'list' => ['sql'=>'SELECT body FROM notes','mode'=>'query','arity'=>0]
    ]);

Limiti v1: Text Unicode valido, massimo 262144 byte per parametro, 64 parametri/colonne, 1000 righe, 1 MiB di contenuto testuale totale. SQL NULL, interi, float e BLOB non sono convertiti automaticamente; un BLOB restituito da PDO come stringa UTF-8 è indistinguibile da Text e il catalogo deve garantire proiezioni testuali. Usare CAST(... AS TEXT) quando intenzionale. La dimensione delle righe è verificata dopo fetch, non è un limite alla memoria interna o al tempo di esecuzione SQLite. Il catalogo non va derivato da input utente. Errori PDO non vengono esposti all'app come SQL o messaggi diagnostici. L'host gestisce le transazioni; il registro conserva BEGIN IMMEDIATE e controllo revisioni nella stessa transazione.

Il primo consumer è examples/fullstack/Database.mira con database.project.json, compilato checked su PHP dalla build del registro. Il registro conserva lo schema snapshot e il reducer originale. Per compilare il solo modulo: npm run build:project -- examples/fullstack/database.project.json dist/database; per l'app completa: npm run build:fullstack, php -S 127.0.0.1:8080 -t dist/fullstack/public. Test: npm run test:fullstack (PDO SQLite e Chromium necessari). Non usare dati personali reali. Il percorso browser non invoca direttamente SQLite; passa dal remoting del server.

PR #342: tutti e cinque i workflow verdi. Il secondo consumer candidato è [Registro relazionale](../../examples/relational-lessons/README.md): due tabelle STRICT, foreign key, JOIN, aggregazioni e rollback su Result Err. Riusa la stessa API e la build di progetto. Tipi SQL più ricchi soltanto secondo necessità. Nessuna pretesa di portabilità universale o di deployment produttivo.
