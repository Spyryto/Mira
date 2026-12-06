# JSON tipizzato (0.84)

Dal root: npm run build:json genera dist/json-service/{decoder,host,bindings}.json
a partire dal contratto Mira non collegato e dalla mappa decoder.json.
Quest'ultima contiene soltanto nomi di modulo, selector, provider e capability,
non il tipo del risultato. La build Studio usa lo stesso generatore.

```sh
node dist/mira.cjs lib/json/App.mira js --module-root lib/common --checked --tree-shake --host dist/json-service/host.json --bindings dist/json-service/bindings.json
node dist/mira.cjs lib/json/App.mira php --module-root lib/common --checked --tree-shake --host dist/json-service/host.json --bindings dist/json-service/bindings.json
```

JS: caricare runtime/js/typed-data.js e json-host.js; passare
MiraJsonDecoder.host(binding) come __miraHost, dove binding è il contenuto
JSON di decoder.json generato in dist/json-service. PHP: require json-host.php
e assegnare a $GLOBALS["__miraHost"] il risultato di Mira\Json\host(binding)
con lo stesso file decodificato in array associativo. L'adapter PHP riusa
runtime/php/TypedData.php, mantenere il percorso relativo o adattare il require.

Schema chiuso, dati concreti, niente coercizione. 16 KiB, profondità schema
30, Unicode valido, numeri finiti e interi sicuri. Errori invalid_json_data.
Niente Result, null tipizzato, nominali o refinement in questa versione;
chiavi duplicate seguono la politica nativa last-key-wins. Il tipo è derivato
dal contratto, non dal JSON ricevuto. Il contratto può cambiare a build time;
non è possibile richiedere uno schema arbitrario a runtime.

## 0.85: variante fallibile

try decode lesson: restituisce Result (record della lezione, Text), definito nel contratto.
Il decoder diretto rimane disponibile. Dopo build:json si può compilare
lib/json/Fallible.mira con gli stessi manifest generati (sostituire il
percorso App.mira negli esempi). Il provider converte il risultato strutturale
privato del decoder in Ok/Err con fold; niente eccezioni per input non valido.
Gli errori inattesi dell'host restano eccezioni. Nessun nuovo costrutto.

## 0.89.7: Result condiviso

Il Result locale di Services / Json viene sostituito con Data / Outcome / Result: identità nominale diversa (migrazione pre-1.0), medesimo valore tag/value e payload Text. Importare i tipi/costruttori da Data / Outcome. Entrambi i provider JSON usano decoded result: di Data / Decoder Outcome, funzione parametrica che converte il privato envelope zero/uno in Result con fold. È una convenzione di adapter fidati, non un validatore generico per envelope arbitrari; più elementi darebbero l'ultimo. Il generatore controlla ancora identità e payload, usa per default Result comune, mantiene resultType esplicito per vecchi contratti. Il CLI usa --module-root lib/common, ripetibile, senza copiare sorgenti. Nessun cambio alla struttura JSON, alla validazione wire o agli adapter. Estrazione del validatore puro, encoder, errori JSON più granulari e codec nominali restano aperti.

## 0.91: codec host indipendenti

MiraTypedData.matchesType(value, schema), MiraTypedData.decodeJson(text, schema), MiraTypedData.encodeJson(value, schema) in JS; corrispondenti funzioni Mira\\TypedData in PHP. Usare lo schema del binding decoder generato, non un tipo ricavato dal dato ricevuto. Limite 16 KiB UTF-8 e profondità 30, errori invalid_json_data per dati invalidi, senza dipendenze da RPC/effects. Gli encoder producono JSON semanticamente equivalente, non necessariamente identico in byte tra i target. Il controllo size riguarda il testo effettivamente prodotto. Il decoder Mira originale conserva API e schema. L'encoder non è ancora esposto da un contratto Mira; nuovi codec nominali e refinement restano aperti. Il runtime RPC richiede lo stesso asset/modulo dati; nei bundle ufficiali è incluso automaticamente.


## Soil JSON — codec bidirezionale da un contratto

Il generatore generateJsonDecoder accetta facoltativamente encoderSelector/encoderCapability e fallibleEncoderSelector/fallibleEncoderCapability. Il primo deve avere esattamente il tipo di risultato del decoder come parametro e Text come risultato; il secondo deve accettare lo stesso parametro e restituire il Result nominale condiviso (Text, Text). Niente schema duplicato, inferenza dal JSON ricevuto o nuova sintassi compiler. Il generatore riusa lo schema canonico e produce firme host e scope; collisioni e contratti discordanti sono rifiutati. I progetti solo decoder conservano gli stessi campi e le stesse capability. Gli adapter JSON riusano encodeJson/decodeJson esistenti in runtime TypedData; solo DataFault diventa envelope di errore, Mira usa decoded result: per costruire Ok/Err. Il contratto Services / Lesson Codec con alias Lesson Data e provider Native è un primo caso reale di roundtrip; examples/soil-json compila JS/PHP. Limiti wire invariati: 16 KiB, profondità schema 30, tipi chiusi concreti, niente coercizioni, Unicode scalare, interi sicuri, niente null/nominali/refinement/record opzionali. JSON equivalente semanticamente, non necessariamente identico in byte. Nessun cambio a Lesson Import, nessun codec generico scelto a runtime e nessuna nuova prestazione dichiarata. La validazione è ancora interpretata tramite schema nel runtime; la specializzazione statica resta un passo successivo. CI da verificare.


## Validazione statica — esperimento separato

La PR #311 (run 47578219717) è verde 5/5. Il passo successivo è un prototipo che usa lo schema canonico del codec per emettere un validatore JS (.mjs) e PHP (file che restituisce una closure). Non si modifica il runtime TypedData, il generatore dei manifest, il contratto o i consumer. Il generatore riusa requirePortable, con controllo addizionale dei nomi Unicode dei campi; deduplica sottoalberi di tipo identici, emette chiavi letterali sicure e mantiene i controlli dinamici necessari. Non esegue codice ricevuto via JSON, né usa eval a runtime. Il benchmark e i test caricano il codice appena generato in un ambiente fidato. JS e PHP conservano le differenze del confine preesistente (liste dense, record e rappresentazioni native); test differenziali con l'interprete, chiavi insolite, dati invalidi, profondità e schemi non portabili. Misure: solo matchesType su valori in memoria (lezione, errore di tipo, 256 tag); due warmup, sette campioni, ordine alternato, checksum, mediana, byte del validatore, niente gate temporali. Il report è in Mira Docs con sorgenti generati e campioni JSON. Non si presume alcun vantaggio sul codec completo. Il generatore è provvisoriamente JS nello strato build esistente: 56 righe manuali JS, 0 Mira, 0 Haxe o PHP di produzione aggiunti, rispetto a zero righe di generatore specializzato precedente; runner/test esclusi. La duplicazione delle condizioni native rispetto a TypedData è deliberata solo per il confronto e non andrà mantenuta come seconda policy senza giustificazione; se l'esperimento funziona, consolidare la fonte delle regole e valutare implementazione Mira. CI e risultati da verificare.


## Codec specializzato opt-in

Run 47579244412, CI 5/5 verde. Validazione isolata mediane ns interpretato/specializzato: JS 456/213, 130/50, 8991/6329; PHP 8126/3641, 2462/968, 183875/131894. Sorgenti 943/1048 byte. Il nuovo esperimento collega il validatore allo stesso codec attraverso un argomento nativo opzionale e fidato; host verifica l'identità strutturale dello schema del modulo prima di esporre capability. Non è un meccanismo per installare codice non fidato o una prova della correttezza del callback. Configurazione del progetto decoder.specializeValidation true (nel file codec.json dell'esempio) genera validator.mjs/PHP per i target richiesti; il setup applicativo deve importarli esplicitamente e passarli a MiraJsonDecoder.host(binding, specialization) o Mira\\Json\\host($binding, $specialization). Default invariato. Parsing, Unicode, budget 16 KiB, conversioni wire, copia dati e serializzazione preservati. La funzione generata verifica i dati, non elimina il confine di fiducia. Il benchmark separato misura le capability fallibili host (roundtrip piccolo/256 tag, encode/decode invalido), non il dispatch Mira; mediana di sette campioni dopo due warmup, stesso schema e runtime. Test di parità del programma Mira compilato e rifiuto schema errato. Nessuna migrazione di Lesson Import o RPC. Generatore ancora JS provvisorio con duplicazione delle condizioni native; da consolidare se il beneficio end-to-end lo giustifica. Nessuna misura nuova o CI verde dichiarata prima della verifica.


## Emitter JSON in Mira — migrazione incrementale

Run 47580604925: CI 5/5 verde, roundtrip host mediane ns interpretato/specializzato JS small 6827/5975, large 87892/79822, invalid decode 11006/10824, invalid encode 7303/7181; PHP 52413/38913, 1170759/1042232, 16471/14371, 6782/4728. Bundle 1205/2040 byte. Preview verificata: https://spyryto.github.io/Mira-Preview/revisions/pr-312/20b8930a1ee0c6d3375c429b2874245267530144-47580604925/docs/soil/#json-codec-specialized .

Il generatore di produzione ora separa un piano normalizzato JS (requirePortable, visita, deduplicazione, nomi, escaping, compilazione e cache) dall'emitter Mira tipizzato, che usa Soil Text per concatenare i frammenti. Il generatore precedente resta congelato in test/fixtures/json-validator-reference.mjs, non viene chiamato dalla build. Contratto del piano privato: nomi e letterali già escaped, tipi supportati e dipendenze in ordine topologico. Il piano non proviene dai dati JSON ricevuti. Il compilatore è passato esplicitamente al generatore; il programma emitter è compilato checked con extern abilitato soltanto per il provider Text fidato. Non è abilitato extern nel progetto consumer. La build lo esegue su JS; il test compila lo stesso emitter su PHP ed esige identità dei quattro sorgenti (validatori e bundle) rispetto al riferimento, su schema reale, tipi primitivi, nesting, deduplicazione e chiavi insolite. La policy di validazione resta espressa in frammenti target dentro le stringhe Mira; non è codice portabile e non è stata consolidata con TypedData. Nessun cambio a parser/compilatore, codec, adapter o semantica wire. Conteggio comparabile del generatore (esclusi test e codice generato): prima 62 righe JS, 0 Mira; dopo 53 righe JS e 57 righe di sorgente Mira che includono i template nativi. Non è una riduzione dimostrata della complessità totale né una nuova accelerazione: il requisito è identità byte per byte. CI da verificare.

Prima CI emitter (47582286251 / 47582286272): il campo nodes della sorgente generata era dichiarato Number, ma length of: restituisce Integer. Corretto il tipo del contatore senza cambiare il codice emesso o il checker. Nuova CI da verificare.


## Piano dei validatori: trasformazione del grafo in Mira

Run 47630762705: CI 5/5 verde, primo emitter Mira verificato byte per byte su JS/PHP rispetto al riferimento; validatori 943/1048 byte, bundle 1205/2040 byte. [Preview verificata](https://spyryto.github.io/Mira-Preview/revisions/pr-312/6e261fa174c18da5223bbbde42a089e7e7321d34-47630762705/docs/soil/#json-emitter).

Nuovo incremento: createJsonValidatorGraph produce un DAG internato con ordinali interi postorder, lista delle dipendenze (anche ripetute), campi con chiavi escaped, riferimento al figlio della lista e schema escaped. La trasformazione in Validator Plan (nomi vN, cardinalità dei campi, riferimenti, catture uniche nell'ordine della prima occorrenza) è ora Mira tipizzato. Due extern build-only riusano String/(string) e Set/array_unique, su ordinali fidati. Il Map JS che interna gli schemi resta al confine, insieme a requirePortable, visita e escaping, per non sostituirlo con una scansione o copia quadratica. Nessun nuovo servizio pubblico o builtin, nessuna modifica al runtime JSON. Deduplicazione del grafo distinta da deduplicazione delle catture: quest'ultima è nel generatore Mira con implementazioni native. Il test aggiunge grafo [0,1,0] e un record con 64 campi, verifica l'identità di validator e bundle da JS e PHP con il riferimento congelato. Righe del generatore (test e codice generato esclusi): prima 53 JS + 57 sorgente Mira, dopo 51 JS + 102 sorgente Mira (inclusi template target ed extern privati). Non è una riduzione dimostrata della complessità totale né una nuova accelerazione. CI nuova da verificare.
