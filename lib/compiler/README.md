# Mira Compiler API — fino a C2.3c.1 verificato, C2.3c.2 candidato

Contratti sorgente Mira, provider sostituibile, un consumer reale in `examples/compiler-api/App.mira`. Si riusa il lexer Haxe effettivo, non una seconda implementazione. Nessuna nuova sintassi.

- `Compiler / Lexical Data`: alias strutturali Compiler Token e Lexer Diagnostic. Token Word, Number, Text, Symbol, End (kind Text per ora); valore decodificato come nel lexer; coordinate 1-based, intervallo semiaperto nelle unità UTF-16 del bridge JS. Non promette coordinate in grafemi/byte, token dei commenti o recupero multiplo. Il token End è incluso. Gli errori lessicali prevedibili diventano un Result nominale condiviso; gli errori interni inattesi propagano.
- `Compiler / Lexer`: tokenize: (Text) -> Result ([Compiler Token], Lexer Diagnostic).
- `Providers / Haxe Lexer`: extern tipizzato di una sola chiamata diretta a globalThis.MiraStudioCompiler.lexRecords; conversione dell'envelope in Result e tutte le elaborazioni del consumer sono Mira. Il bridge Haxe fa solo proiezione degli enum/token/diagnostica e gestione MiraError; non serializza JSON e non cambia la vecchia API tokens. Il codice Haxe aggiunto è debito ABI temporaneo, da rimuovere quando il lexer sarà implementato in Mira (C6), o prima se una generazione di binding lo rende superfluo. Il runner JS è debito di integrazione del test, con fixture indipendenti in Mira; conservarlo solo come riferimento/strumento di confronto.
- Perimetro iniziale JS/Node o browser fidato con il bridge Haxe caricato. PHP non è supportato da questo provider: compilazione rifiutata, non fallback RPC. Non abilitare extern per programmi non fidati. Nessun sistema di pass, AST mutabile o macro già disponibile.

## Verifica riproducibile

```sh
npm run build
npm run build:studio
node --test test/dogfood.test.mjs
npm run build:project -- examples/compiler-api/mira.project.json dist/compiler-api
```

Il consumer espone scan (Result) e kinds (proiezione Mira). Il test confronta il lexer reale precedente (proiezione JSON) con quello a record, verifica fixture Mira indipendenti, input vuoto, commenti, stringhe Unicode/raw, operatori, diagnostica, tipi errati, autorizzazione extern e rifiuto PHP. Include una misura esplorativa end-to-end (100 righe, 100 invocazioni dopo warm-up) e byte generati; non misura il costo isolato del confine o memoria e non pone soglie temporali. CI 5/5 verde sulla revisione 074a534 (run Studio 48167137360). Campione esplorativo: legacy JSON 0,16464011 ms, provider Mira a record 0,06810299 ms per chiamata, 2704 byte JS emessi; circa 2,42x nel singolo campione, non overhead isolato o garanzia generale. C1 non è conclusa: integrazione AST e provider per altri ambienti restano passi successivi.

## C2.1 — algebra costruttiva e attraversamento (verificato)

`Compiler / Expression` è il primo sottoinsieme tipizzato dell'algebra Expr Haxe: 12 alternative, Name, Numeric (lessico Text non normalizzato), Text, Boolean, FieldGet, Conditional, Sequence, Block, Binary, Call, Apply con argomento e Apply nullario. Le ultime due rappresentano le due forme del campo nullable Haxe. Non è un'altra IR per la pipeline. I costruttori sono Mira, non invocano il parser. Le altre alternative, posizioni, identità di simboli/tipi e validazione delle invarianti sintattiche/semantiche non sono ancora modellate. Non trattare le espressioni costruite come programmi già checked o corretti rispetto alla semantica del linguaggio.

- `expression children:` restituisce i figli immediati nell'ordine strutturale.
- `map expression children:with:` ricostruisce un livello, conserva i metadati non ricorsivi e non visita ricorsivamente i nodi restituiti.
- `fold expression:with:from:` visita in preorder e accumula un valore generico con callback unario a record state/node (>> è unario).
- `rewrite expression:with:` ricostruisce dal basso verso l'alto, una visita per occorrenza originale; non riscrive nuovamente i risultati del callback.

Fixture `test/fixtures/compiler-ast.mira` costruisce tutte le alternative, controlla conteggi e riscritture; harness esistente confronta JS/PHP e aspettative indipendenti, rifiuto di payload/callback errati e match non esaustivo. Nessun nuovo Haxe, extern o runtime. Ricorsione e ricostruzione possono allocare e consumare stack; non promettere ottimizzazione, fusione o supporto a profondità arbitraria. CI 5/5 verde su 3e08c33 (Studio 48177707023), anche per la ricorsione generica diretta monomorfa. La proiezione del parser reale è il candidato C2.2 sotto.

### Limite emerso dal fold e correzione candidata

Il fold generico ricorsivo ha evidenziato TYPE-09: T non visibile nelle annotazioni del blocco annidato (usiamo inferenza contestuale), poi rifiuto esplicito della ricorsione generica. Il candidato estende solo la ricorsione diretta a istanza invariata, riusando la firma rigida attiva del checker Haxe. Nessun workaround con liste intermedie o perdita di genericità. Il gate del bootstrap è debito fino alla migrazione del checker C6. Test positivi e negativi in `test/types.test.mjs`, fixture Mira `test/fixtures/generic-recursion.mira`, CI da verificare.

## C2.2 — corpi risolti del parser reale (verificato)

`Compiler / Parser` espone `parse bodies: (Text) -> Result ([Parsed Body], Parser Diagnostic)`. `Compiler / Parsed Bodies` dichiara record strutturali Mira: nome risolto, kind, labels, parameters, origin (ancora dichiarazione 1-based UTF-16, semiaperta), body tipizzato con Compiler Expression. Parser Diagnostic conserva code/message e zero o una posizione di ancoraggio. Non è una rappresentazione completa del programma: il provider accetta sorgente senza import/host forniti, proietta soltanto i corpi risolti, non conserva firme, dichiarazioni di tipi, metadati di modulo, origini per ogni nodo o identità dei binding. Non esegue il type checker. Nessuna riscrittura può essere reinserita nella pipeline in questa tappa.

Il provider `Providers / Haxe Parser` usa un singolo extern JS. `Bridge.parseBodies` invoca Compiler.parse una volta con ExpressionOrigins; `projectExpression` converte direttamente le alternative Expr già supportate in record tag/value del tipo somma Mira. Non usa JSON, non esegue il programma, non introduce un parser o una IR paralleli. Un nodo non rappresentabile restituisce Err con codice unsupported_ast, senza risultato parziale; errore sorgente MiraError conserva il suo codice e l'ancora se presente. Eccezioni inattese propagano. Conversione ABI Haxe temporanea da generare da Mira oppure rimuovere con il parser Mira (C6). Nessuna nuova API per input non fidato o PHP.

`examples/compiler-ast-api/App.mira` è il consumer checked: conteggio e riscrittura postorder del lessico 2.50 in 2.75 interamente in Mira. Le espressioni riscritte non sono dichiarate checked, non contengono origini fuorvianti e non modificano il parser. Test in dogfood.test.mjs con fixture Mira indipendente, albero atteso, precisione dei letterali, tutte le 12 forme, origini di dichiarazione, rifiuto annidato, errori, permesso extern e target mancante. Misura esplorativa end-to-end con output non identici (legacy JSON / typed / rewrite), non prova di costo isolato. CI e misure da verificare.

Prossimo passo: ampliare le alternative e conservare origini per nodo, identità di binding e tipi prima di progettare l'inverso verificato. Il caso delle annotazioni di parametri generici nei blocchi annidati rimane aperto.

## C2.3a — estensione della proiezione sintattica (verificato)

C2.2 verificato 5/5 alla revisione ea56026 (Studio 48267399692). L'AST rispettava già l'associatività aritmetica da sinistra a destra; la correzione ha riguardato soltanto il golden test, ora distinto dal caso con parentesi.

Otto alternative aggiuntive, per un totale di 20 costruttori Mira (19 alternative Expr Haxe, Apply si divide in unaria e nullaria): AstRecord, AstSteps, AstLocal, AstFieldAccessor, AstFieldSection, AstOperatorSection, AstSection e AstPlaceholder. I campi di AstRecord sono una lista ordinata di coppie key/value, non un dizionario e non due liste di lunghezza potenzialmente diversa. Il placeholder ha tag senza payload. I nomi locali, chiavi, simboli e selettori sono conservati; non sono ancora identità semantiche. Il Toolkit mantiene ordine strutturale e riscrittura immutabile. Il consumer demo gestisce tutte le 20 alternative. Le 10 righe di proiezione aggiunte nel confine Haxe sono conversione ABI temporanea (C6 o generazione precedente), non un nuovo parser.

Fixture Mira estesa su JS/PHP: costruttori, identità, conteggio, ordine, rewrite; harness verifica corpi prodotti dal parser reale, record, binding, accessor, sezioni e placeholder, e mantiene il rifiuto atomico delle forme non supportate (Validate, incluse forme annidate). Nessuna nuova sintassi o cambiamento del type checker. CI da verificare. Restano 8 alternative Haxe non rappresentate: HostRef, HostCall, HostSection, OptionalFieldGet, Validate, ValidateResult, Variant e Match. Origini per nodo, binding e tipi sono ancora da aggiungere. Nessun write-back nella pipeline e nessuna garanzia che un AST costruito manualmente sia valido.

## C2.3b — match e riferimenti host (verificato)

C2.3a verificato 5/5 sulla revisione d0d65fe (Studio 48274242484). Il modello candidato aggiunge AstMatch, AstHostRef, AstHostCall e AstHostSection: 24 costruttori Mira per 23/27 alternative Expr Haxe. AstMatch conserva l'input e la lista ordinata delle coppie tag/handler, con tag canonici del parser (Some, None, ecc.). Fold visita input e handler nell'ordine strutturale; map e rewrite mantengono tag e selettori. Non è verifica di esaustività, valutazione dei rami o risoluzione di tipi somma.

Il contratto aggiunge `parse bodies:with host:`, con Parser Host Names (record values, callables, selectors, tutti [Text]). Il provider Mira delega al bridge esistente con i soli nomi dichiarati; `parse bodies:` rimane il caso con liste vuote. HostEnvironment valida i nomi; nessun callable runtime, manifest di tipi, resolver di import, permesso extern o esecuzione viene concesso. Si tratta di una descrizione per la risoluzione del sorgente analizzato, non di una capability di esecuzione. Il confine Haxe continua a essere conversione ABI e adattamento di HostEnvironment temporanei (C6 o generazione precedente), senza JSON. Il consumer e la logica di attraversamento/riscrittura sono Mira.

Fixture Mira per tutti i nuovi costruttori su JS/PHP, ordine, identità e conteggio; fixture parser e harness verificano match reale, riscrittura del ramo, HostRef e applicazione di callable, HostCall, HostSection, nomi assenti/invalidi, rifiuto di extern e forme non rappresentabili. Nuova CI da verificare. Restano OptionalFieldGet, Validate, ValidateResult e Variant, che contengono valori Type Haxe: non sostituirli con stringhe o descrizioni perdendo informazione. Prossimo incremento: modello tipizzato di Type, con riferimenti nominali finiti, poi completamento di Expr e origini. Non ancora pass bidirezionali o AST semanticamente completo.

## C2.3c.1 — Compiler Type, algebra costruttiva (verificato)

C2.3b verificato 5/5 su 8aa4577 (Studio 48275822495). Il nuovo modulo `Compiler / Type` è un modello costruttivo Mira, non ancora una proiezione dei valori Type reali. 19 costruttori rappresentano le 18 forme non grammaticali di Type.hx; RecordType distingue coda chiusa e aperta. GrammarRefinedType resta escluso: occorre rappresentare GrammarMachine senza perdita. Il modello non introduce un secondo checker.

- Tipi scalari, variabili con ID intero, nominali con nome e base, parametrici, opachi, liste, funzioni, record chiusi/aperti/opzionali e requisiti strutturali.
- Somme con nome, chiave dichiarativa, argomenti, tag nullari e payload separati. Il riferimento nominale conserva nome, chiave e argomenti senza espandere il template. Le chiavi sono relative a un futuro contesto di dichiarazioni; nessun resolver di tali chiavi esiste ancora, e un valore costruito manualmente non prova identità o validità. La futura proiezione deve mantenere la condivisione delle mappe Haxe e un registro esplicito, non derivare l'identità dal solo nome.
- Refinement numerici e di cardinalità con estremi finiti o infiniti rappresentati da un tipo somma, apertura/chiusura esplicita; scelte testuali come lista. Non si validano ancora finitezza, normalizzazione, unicità dei campi/tag, compatibilità, range o vincoli.
- `type children:` espone figli strutturali in ordine definito: base prima degli argomenti, parametri prima del risultato, campi prima della coda, obbligatori prima degli opzionali. Per la somma argomenti prima dei payload; nessuna espansione implicita dei riferimenti. `fold type:with:from:` è un fold generico preorder in Mira. Non è un algoritmo di inferenza/unificazione.

Fixture `test/fixtures/compiler-type.mira` costruisce tutti i 19 costruttori e i tre estremi, verifica conteggi e attraversamento finito; runner confronta JS/PHP, struttura indipendente e rifiuto di payload errati/match incompleti. Nessun nuovo Haxe, extern o runtime. CI da verificare. Prossimo incremento: proiettare i Type reali con contesto/registro nominale, completare i quattro Expr rimasti per il sottoinsieme supportato, poi GrammarMachine, origini e identità. Nessun pass di produzione.

## C2.3c.2 — primo collegamento Expr/Type reale (candidato)

C2.3c.1 verificato 5/5 su d7811bc (Studio 48280011353), inclusa fixture con ID negativo ottenuto con aritmetica Integer (0 - 1). Nessuna nuova sintassi.

AstValidate contiene input, required (Compiler Type), success e failure. Il Toolkit visita le tre espressioni in ordine strutturale e preserva required durante map/rewrite. Il provider invoca il parser reale come prima, senza eseguire il programma o verificarne i tipi. TypeProjection.hx è conversione ABI temporanea (C6 o generazione precedente): copre le 16 alternative non-somma e non-grammaticali di Type.hx, preservando nomi canonici, ID, argomenti, campi ordinati per chiave, limiti e chiusure, scelte testuali; i record aperti/chiusi sono distinti. Non normalizza o valida. La proiezione è raggiunta in questo incremento dai payload Validate, quindi non tutte le forme implementate nel converter hanno ancora un test di integrazione reale. Nessuna serializzazione JSON.

Il consumer Mira riscrive un letterale nella validazione conservando il tipo richiesto. Fixture Mira su JS/PHP e test del parser reale JS per Number, refinement numerico nominale, scelte testuali e cardinalità lista; rifiuto atomico delle forme non supportate. CI da verificare. 25 costruttori Mira per 24/27 alternative Expr Haxe; restano OptionalFieldGet, ValidateResult e Variant. TypeProjection rifiuta esplicitamente SumType/SumReference e GrammarRefinedType. I template ricorsivi Haxe conservano una mappa condivisa, mentre l'istanziazione può creare mappe nuove: occorre rappresentare separatamente identità nominale canonica e identità del template/istanza, non inventare chiavi dal nome. Prossimo incremento: registro contestuale delle somme, con test di istanze e ricorsione, quindi proiezione delle tre forme residue. Restano anche grammatica, origini per nodo e binding. Non ancora pass bidirezionali o checker Mira.
