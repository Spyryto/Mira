# Mira Compiler API — fino a C3.2 verificato, C4/C6.1 candidato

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

## C2.3c.2 — primo collegamento Expr/Type reale (verificato)

C2.3c.1 verificato 5/5 su d7811bc (Studio 48280011353), inclusa fixture con ID negativo ottenuto con aritmetica Integer (0 - 1). Nessuna nuova sintassi.

AstValidate contiene input, required (Compiler Type), success e failure. Il Toolkit visita le tre espressioni in ordine strutturale e preserva required durante map/rewrite. Il provider invoca il parser reale come prima, senza eseguire il programma o verificarne i tipi. TypeProjection.hx è conversione ABI temporanea (C6 o generazione precedente): copre le 16 alternative non-somma e non-grammaticali di Type.hx, preservando nomi canonici, ID, argomenti, campi ordinati per chiave, limiti e chiusure, scelte testuali; i record aperti/chiusi sono distinti. Non normalizza o valida. La proiezione è raggiunta in questo incremento dai payload Validate, quindi non tutte le forme implementate nel converter hanno ancora un test di integrazione reale. Nessuna serializzazione JSON.

Il consumer Mira riscrive un letterale nella validazione conservando il tipo richiesto. Fixture Mira su JS/PHP e test del parser reale JS per Number, refinement numerico nominale, scelte testuali e cardinalità lista; rifiuto atomico delle forme non supportate. CI da verificare. 25 costruttori Mira per 24/27 alternative Expr Haxe; restano OptionalFieldGet, ValidateResult e Variant. TypeProjection rifiuta esplicitamente SumType/SumReference e GrammarRefinedType. I template ricorsivi Haxe conservano una mappa condivisa, mentre l'istanziazione può creare mappe nuove: occorre rappresentare separatamente identità nominale canonica e identità del template/istanza, non inventare chiavi dal nome. Prossimo incremento: registro contestuale delle somme, con test di istanze e ricorsione, quindi proiezione delle tre forme residue. Restano anche grammatica, origini per nodo e binding. Non ancora pass bidirezionali o checker Mira.

## C2.3c.3 — registro contestuale delle somme e copertura Expr (verificato)

C2.3c.2 verificato 5/5 su 0267203 (Studio 48281428944). Il nuovo risultato Parsed Projection contiene bodies e sumMaps; il nuovo contratto parse projection: e parse projection:with host: conserva il contesto. La vecchia API parse bodies: rifiuta in Mira proiezioni con sumMaps non vuoto, anziché restituire riferimenti privi del registro; per le forme precedenti il contratto resta invariato. Il consumer demo espone projection e rewriteProjection, preservando il registro e i metadati dei corpi. Nessun type check o esecuzione del sorgente analizzato.

Compiler Sum Map descrive chiave, nome nominale canonico e alternative. TypeProjection assegna una chiave per identità della mappa Haxe, locale alla chiamata, riservando l'entry prima di proiettarne i payload. CtSum e CtSumReference usano il campo declaration come chiave della mappa, non come identificatore persistente del tipo nominale: due istanze dello stesso nominale possono avere mappe diverse. Il nome canonico conserva l'identità nominale usata dal checker Haxe. CtSum mantiene anche payload/nullari inline per il fold esistente; CtSumReference non espande il template. Le mappe sono ordinate per tag, il registro per prima visita. Non confrontare chiavi tra analisi distinte. La conversione non implementa unificazione, espansione o validazione; il registro non è un catalogo di tutte le dichiarazioni, ma delle mappe raggiunte. Haxe temporaneo al confine ABI (C6 o generazione precedente), niente JSON.

AstOptionalFieldGet, AstValidateResult, AstVariant e AstVariantNullary completano la rappresentazione delle 27 forme Expr Haxe con 29 costruttori Mira (Apply e Variant divisi in due). I tipi sono metadati preservati durante la riscrittura delle espressioni; i figli dei nodi sono solo espressioni. Il converter Type supporta 18/19 alternative, GrammarRefinedType resta esplicitamente rifiutata. Fixture costruttive JS/PHP e test parser JS: ricorsione Tree, condivisione delle mappe, istanze Result distinte, Option, rifiuto della vista senza contesto e rewrite che conserva il registro. CI da verificare. Non è fedeltà completa: dichiarazioni native scalar, firme, annotazioni, origini per nodo, binding e grammar machines non sono ancora integralmente proiettati; nessun percorso inverso o pass di produzione.

## C2.3c.4 — GrammarMachine e copertura Type (verificato)

C2.3c.3 verificato 5/5 su 1c81ca5 (Studio 48283492950). CtGrammarRefined conserva nome della grammatica e Compiler Grammar Machine: rows ([[Integer]]), accepting ([Boolean]), nfaStates (Integer). Sono i tre campi effettivi di GrammarMachine.hx. Stati e colonne zero-based, 128 colonne ASCII, -1 sentinella di rifiuto. La conversione ABI copia le righe e il vettore di accettazione: non serializza, non ricompila la grammatica e non espone oggetti Haxe mutabili. type children tratta il refinement grammaticale come foglia, perché non contiene altri Type. Il modello non valida ancora macchine costruite manualmente; non sostituisce GrammarCompiler, il riconoscitore o il checker.

20 costruttori Mira per 19 forme Type Haxe, oltre ai 29 per 27 forme Expr già verificate. Fixture Mira su JS/PHP per la rappresentazione costruttiva; test del parser reale JS con la libreria grammar.mira incorporata come sorgente flat nel test (nessun nuovo resolver), confronto di tutte le transizioni e stati accettanti con l'AST legacy, numero di stati NFA e tracce con Grammar Lab. Verifica che il rewrite Mira conservi il refinement. Il piccolo ciclo JS nel runner è un oracolo di test temporaneo, non un'implementazione distribuita. CI da verificare. Durante il parsing di refinement grammaticali il compilatore esistente può valutare costanti di grammatica con il proprio valutatore limitato; la proiezione non esegue il programma risultante. Non si preserva ancora l'identità di condivisione delle macchine DFA, né tutte le annotazioni, origini o dichiarazioni. Nessun percorso inverso. Prossimo incremento: origini per occorrenza e identità dei binding, quindi confine bidirezionale.

## C2.4a — origini per occorrenza (verificato)

C2.3c.4 verificato 5/5 su a7a54cb (Studio 48287808159). Parsed Projection aggiunge origins: [Expression Origin]. Ogni occorrenza ha bodyIndex e path (indici zero-based dei figli strutturali del Toolkit, radice []), anchor (token diagnostico, zero o uno), extent (range composito esplicitamente registrato, zero o uno) e selectorLabels (token delle label, inclusa punteggiatura). Coordinate 1-based UTF-16, estremi semiaperti, nel sorgente flat della chiamata. La lista è preorder per corpo; ordine strutturale, non necessariamente ordine testuale (Apply ha callee prima dell'argomento). I placeholder singleton e i nodi sintetici privi di anchor conservano un'occorrenza senza coordinate inventate. Extent assente non prova che il nodo sia privo di origine: consultare anchor. Il fallback per errori non diventa un'origine.

Il bridge riusa ExpressionOrigins e raccoglie i dati durante la conversione ABI già esistente, senza secondo attraversamento Haxe, JSON o modifiche al parser. I path sono indirizzi di occorrenze nel risultato corrente, non ID persistenti; copia dei prefissi con costo proporzionale alla profondità. La vista legacy parse bodies: perde intenzionalmente la tabella delle origini, come già perdeva questi metadati prima; non perde il registro delle somme, che resta rifiutato. Parsed Projection ha un campo aggiuntivo: i consumer che costruiscono record devono fornirlo. Il demo rewriteProjection conserva le origini solo perché il suo rewrite specifico sostituisce lessici numerici senza cambiare la topologia; sono provenienza nel sorgente originale, non posizioni del codice emesso. Una riscrittura generica che cambia forma deve aggiornare o scartare gli indirizzi; nessuna propagazione automatica delle origini è ancora garantita.

Fixture Mira verifica accesso alle origini; harness controlla anchor vs extent, percorsi preorder, letterali uguali in posizioni diverse, più corpi, placeholder senza anchor, label e rewrite a forma invariata. CI da verificare. Restano binding lessicali, riferimenti globali, annotazioni delle dichiarazioni e dei blocchi, file/import e conversione inversa. Nessun pass di produzione.

## C2.4b — identità lessicali e riferimenti globali (verificato)

C2.4a verificato 5/5 su c8c83ee (Studio 48291455914). Parsed Projection aggiunge bindings, bindingOccurrences e globalReferences. Il parser usa ExpressionOrigins(true), capacità già presente nel frontend: nessuna nuova risoluzione di scope. L'adattatore Haxe assegna ID interi zero-based locali alla proiezione, per identità dell'oggetto LexicalBinding del resolver; ogni ID conserva name, kind (parameter/local) e anchor. Le occorrenze conservano bindingId, flag declaration e lista dei token esatti del nome, inclusi nomi composti. Ordine di registrazione del resolver, non ordine necessariamente coincidente col preorder AST. Due parametri omonimi in scope distinti hanno ID diversi, una cattura conserva l'ID del binding esterno. Non si inventano binding per costruttori sintetici, placeholder o riferimenti non registrati. I riferimenti globali a valori registrati dal parser conservano nome canonico e token; non è un indice esaustivo di simboli (selettori e riferimenti host rimangono rappresentati nell'AST). Nessuna associazione automatica per path AST in questo incremento: il collegamento è tramite le coordinate del sorgente e gli eventi reali.

references to binding:in: è una query Mira che seleziona le occorrenze non dichiarative per ID; il demo produce bindingSummaries con conteggio, inclusi binding inutilizzati. ID non persistenti tra parse, nessuna inferenza di tipo o ricostruzione di scope. Il rewrite dimostrativo preserva questi metadati solo perché cambia letterali senza cambiare binding o topologia; una riscrittura di scope deve aggiornare o invalidare il contesto. La vista legacy parse bodies resta intenzionalmente priva dei nuovi metadati.

Fixture Mira e golden parser JS per parametri, locali, shadowing, cattura, nomi composti, riferimenti globali, binding inutilizzati, ripetibilità e assenza di risultati parziali in caso di errore. CI da verificare. Confine Haxe limitato alla proiezione di identità e token, query/consumer Mira. Restano annotazioni delle dichiarazioni e dei blocchi, collegamento diretto binding/occurrence path, simboli globali completi e multifile, propagazione della provenienza e conversione inversa. Nessun pass di produzione.

## C2.4c — annotazioni risolte e firme (verificato)

C2.4b verificato 5/5 su 6d23442 (Studio 48292469854). Parsed Projection aggiunge declarationAnnotations (una voce per corpo, anche senza annotazioni) ed expressionAnnotations (solo nodi per cui ExpressionOrigins registra tipi). Le prime conservano bodyIndex, typeParameters, parameterTypes, resultType, resultAnchor, parameterAnchors e publicSignature. Le seconde bodyIndex, path e types. Ogni slot è una lista di zero o un Compiler Type, mantenendo ordine e assenza; non è il tipo inferito dal checker. Per un blocco, gli slot corrispondono ai parametri; per Local, all'annotazione del binding. I dati riflettono Definition e ExpressionOrigins, incluse firme separate applicate e annotazioni sintetiche dei costruttori somma; non sono una trascrizione letterale della sintassi. Gli alias trasparenti sono già risolti dal frontend. resultAnchor è l'ancora registrata (anche della firma separata), parameterAnchors sono ancore dei nomi dei parametri, non range dei tipi. Gli ID negativi dei parametri generici sono relativi alla dichiarazione, non identità globali.

La conversione ABI riusa TypeProjection e il medesimo registro delle somme, anche per tipi presenti soltanto nelle annotazioni. L'ordine di visita ora include anche annotazioni: le chiavi restano locali e non devono essere confrontate tra revisioni. La vista legacy parse bodies: rifiuta ancora qualsiasi registro delle somme non vuoto, anche se necessario soltanto alle annotazioni; non espone le nuove tabelle. Il demo rewriteProjection conserva i metadati per il suo rewrite specifico a forma e binding invariati; non certifica che il nuovo corpo soddisfi le annotazioni. Nessun nuovo algoritmo Haxe, checker o parsing; solo copia ABI di dati già disponibili. Fixture Mira e golden JS su annotazioni parziali, generici, firma separata, blocchi/locali, registri somma e rewrite. CI da verificare. Restano identificazione diretta binding/path, metadati completi di moduli e dichiarazioni, annotazioni con provenienza sintattica completa, ricostruzione e controllo inverso. Nessun pass di produzione.

## C2.4d — riferimenti lessicali indirizzabili nell'AST (verificato)

C2.4c verificato 5/5 su 1a0acee (Studio 48299747855); il fix ha rinominato una variabile omonima nel runner JS, non modificato il compilatore. Expression Origin aggiunge bindingId: [Integer] (zero o un ID del registro Lexical Binding). Il frontend associa direttamente la reference Expr.Name al LexicalBinding già risolto, anche per il parametro esplicito underscore; ExpressionOrigins registra questa relazione solo con trackBindings. Il bridge assegna gli stessi ID del registro prima di proiettare i corpi, e trasferisce il collegamento per identità oggetto. Nessuna ricerca per coordinate, confronto di nomi o nuova risoluzione di scope. L'assenza del collegamento non equivale a un simbolo globale: include nodi non-reference, placeholder e riferimenti sintetici non registrati (es. payload dei costruttori somma). Le dichiarazioni dei binding restano nella tabella delle occorrenze sorgente; l'associazione dei loro siti strutturali non è ancora implementata.

expression references to binding:in: è una query Mira sugli indirizzi bodyIndex/path delle reference, distinta da references to binding:in: che restituisce token sorgente. Fixture Mira e golden JS su shadowing, cattura, nomi composti, parametri espliciti underscore, più corpi, globali, costruttori sintetici e assenza di collegamento sui placeholder. Il rewrite dimostrativo conserva il campo solo a binding e topologia invariati. CI da verificare. Modifica Haxe circoscritta a registrazione del dato già disponibile durante risoluzione e proiezione ABI, da migrare in C6. Nessun nuovo algoritmo di risoluzione. Rimangono siti strutturali delle dichiarazioni, metadati moduli/definizioni, provenienza per rewrite strutturali, validazione e percorso inverso. Nessun pass di produzione.

## C2.4e — siti dichiarativi strutturali (verificato)

C2.4d verificato 5/5 su 8a9a609 (Studio 48312247522). Parsed Projection aggiunge bindingSites: [Binding Site], una voce per binding sorgente registrato. Ogni voce conserva bindingId, bodyIndex, path, kind e slot. FunctionParameter indica il parametro di una dichiarazione funzione (path [], slot zero-based); BlockParameter indica il parametro del nodo Block al path dato (slot zero-based); Local indica il nodo Local, slot 0. Un header di funzione e il suo blocco radice possono condividere path [] senza confondersi: kind distingue il sito. L'ordine della tabella segue l'header e il preorder strutturale, non necessariamente l'ordine degli ID.

La registrazione avviene nel frontend Haxe quando l'identità lessicale e il suo owner sono disponibili, soltanto con trackBindings attivo. Owner per le funzioni è il token origin della Definition (identità oggetto, preservata da canonical), per i blocchi e locali è l'oggetto Expr; nessun confronto di coordinate, nomi o nuova risoluzione. L'adattatore ABI proietta durante l'attraversamento esistente. declaration sites of binding:in: è la query Mira, restituisce una lista vuota per ID ignoti. Il rewrite dimostrativo conserva i siti perché non modifica topologia o binding. Non si aggiungono identità fittizie per parametri sintetici dei costruttori somma. Test per riferimenti e siti, shadowing, slot multipli, header e blocco radice coincidenti, locali annotati, più corpi, underscore esplicito, sintetici e assenza di binding; CI da verificare. Confine Haxe temporaneo. Prossimo incremento: metadati delle definizioni e limite esplicito del sottoinsieme per il percorso inverso; nessun pass di produzione ancora.

## C2.5a — primo round trip strutturale di espressioni chiuse (verificato)

C2.4e verificato 5/5 su 48b1220 (Studio 48313533176). Nuovo contratto Compiler / Round Trip, con round trip expression: :: (Compiler Expression) -> Result (Compiler Expression, Parser Diagnostic). Il sottoinsieme ammette ricorsivamente soltanto AstNumeric, AstText, AstBoolean, AstFieldGet, AstConditional, AstSequence, AstRecord e AstBinary. closed expression subset: e la policy di ammissione sono Mira, riusano fold expression; il provider Haxe Round Trip e il consumer sono Mira. Il provider statico JS chiama il confine ABI soltanto per forme ammesse; ExpressionImport.hx ricostruisce veri costruttori Expr Haxe (otto forme, fail closed per le altre), poi Bridge usa il proiettore esistente. Nessun sorgente in ingresso al round trip, JSON, nuovo parser, checker, emitter o esecuzione. Non si aggiunge un nuovo backend PHP; il predicato puro è verificabile su entrambi i target.

Il contratto è strutturale, per dati Mira tipizzati e fidati, non una validazione completa del contenuto di Text (lessici numerici, simboli operatori, chiavi), del tipo dell'espressione o di un programma sorgente. Non è un'API pubblica per JSON arbitrario. Non accetta dichiarazioni, annotazioni, host, binding, chiamate o blocchi. Le posizioni e gli altri metadati non fanno parte del valore Compiler Expression restituito; non vengono inventate origini. Non si ricostruisce una compilazione completa. L'adattatore inverso Haxe è temporaneo (generazione da Mira o C6), limitato a conversione ABI. Il demo roundTripRewrite riscrive un lessico in Mira, poi attraversa realmente il confine inverso e diretto. Test: predicato costruttivo JS/PHP, alberi costruiti e del parser reale JS, ordine, lessici, Unicode, rifiuto ricorsivo prima della chiamata ABI e guardia nativa, assenza di mutazioni. CI da verificare. Prossimo incremento: verifica semantica del sottoinsieme e emissione controllata su JS/PHP, poi ampliare a dichiarazioni e metadati. Nessun pass di produzione ancora.

## C2.5b — emissione controllata di espressioni chiuse (verificato)

C2.5a verificato 5/5 su 365ffbc (Studio 48319516661). Il contratto Compiler / Round Trip aggiunge compile closed expression:for: (Compiler Expression, Text) -> Result (Text, Parser Diagnostic). Il provider Mira applica closed expression subset e delega all'ABI JS, con target js/php. Il demo compileRewrite trasforma in Mira, poi invoca il compilatore. L'ABI ricostruisce Expr e una sola Definition sintetica result, senza host, annotazioni o moduli. Compiler.transpileCheckedDefinitions estrae la pipeline già esistente di checker, prove di emissione ed emitter dal percorso sorgente; entrambi i percorsi la riusano, nessun checker/emitter duplicato. Nessuna rigenerazione o parsing del sorgente, nessuna esecuzione nel provider. Le diagnostiche non espongono coordinate sintetiche. Non è un ingresso arbitrario alla pipeline: l'helper Haxe interno richiede gli invarianti del frontend, il bridge è limitato agli otto costruttori chiusi.

Per l'emissione (non per il round trip strutturale) l'ABI restringe i lessici numerici alla forma decimale portabile senza zeri iniziali, finita, e rifiuta chiavi record duplicate. Guardie temporanee perché Numeric viene emesso verbatim; il checker e l'emitter esistenti verificano operatori e tipi. Si tratta di dati Mira tipizzati e fidati, non di validazione generica di input ostile. La scelta è conservativa: alcuni lessici ammessi dal parser ordinario possono essere esclusi. Nessun programma completo, binding, origini o pass di produzione ancora.

Test indipendenti confrontano l'output esatto con la compilazione sorgente di riferimento su entrambi i target, eseguono il codice nei runner JS/PHP, verificano il cambio 22 -> 23 dopo il rewrite Mira, e controllano rifiuti di tipi, operatori, campi, lessici, duplicati e target ignoti. CI da verificare. Confine Haxe temporaneo e test runner JS da migrare; riuso del compilatore ordinario, policy e trasformazione Mira.

Compatibilità dei benchmark storici: storage-compiler-baselines usa il define Haxe mira_historical_baseline soltanto per ricostruire le revisioni fissate. Il bridge omette compileClosedExpression in queste build, perché Compiler.hx storico non espone transpileCheckedDefinitions. Nessuna modifica ai file storici misurati; la build Studio ordinaria mantiene l'API. Il runner verifica esplicitamente le capacità del bridge storico. CI da verificare.

## C3.1 — primo pass Mira nella pipeline checked (verificato)

C2.5b verificato 5/5 su 6ec06ee (Studio 48332632724), inclusi benchmark storici e test JS/PHP. Nuovo contratto compile with pass:for:transform: (Text, Text, (Compiler Expression) -> Compiler Expression) -> Result (Text, Parser Diagnostic). Il callback è una funzione Mira tipizzata compilata in JS. Compiler.transpileChecked accetta un hook interno facoltativo beforeCheck, chiamato dopo parse/risoluzione e prima del checker; per la compilazione ordinaria è assente. Il bridge compileWithClosedPass usa questa pipeline, senza riparsare sorgente o creare una Definition sintetica. Accetta una sola dichiarazione ordinaria flat di valore con corpo chiuso (anche con annotazione di risultato), host vuoto, nessun resolver di moduli. Il tipo, nome e origine della dichiarazione originale rimangono invariati. Gli altri casi sono errori espliciti, non skip silenziosi. Alias risolti dal parser non implicano supporto di unità complete.

La policy Mira verifica sottoinsieme pre/post; l'ABI Haxe temporanea ricostruisce anche l'input per garantire il limite strutturale indipendentemente dal callback, quindi verifica la sostituzione con le guardie per emissione. Un callback identità per riferimento mantiene l'Expr originale e le sue origini; un albero sostituito non eredita coordinate dei vecchi nodi, la diagnostica può riferirsi alla dichiarazione o annotazione. Non è propagazione generale della provenienza. Il costo include proiezione, ricostruzione di guardia, fold di policy e conversione della sostituzione: nessuna promessa zero-copy. Nessun callback sorgente utente, macro pubblica, registrazione globale o esecuzione del codice emesso nel provider. Bridge moderno escluso dalle build storiche come C2.5b.

Il demo compilePassRewrite esegue il rewrite Mira nella pipeline vera e produce 23 anziché 22. Test candidati: output identico al percorso ordinario per callback identità, parità esatta JS/PHP con sorgente riscritto, annotazione originale preservata, correzione di un tipo prima del checker, rifiuto di un nuovo corpo incompatibile, errori di parsing prima del callback, limiti strutturali, lessici non validi, target ignoti, nessun effetto sulla compilazione ordinaria. CI da verificare. Confine Haxe e runner JS restano debito temporaneo; nessuna trasformazione attiva di default, nessun pass di produzione migrato. Prossimi incrementi: metadati/provenienza espliciti per sostituzioni e primo pass semanticamente conservativo con misura di costo; ampliare il sottoinsieme solo con invarianti e test.

## C3.2 — Boolean Constant Folding in Mira (verificato)

C3.1 verificato 5/5 su de11bec (Studio 48336157324). Nuovo modulo puro Compiler / Boolean Folding: fold boolean constants: applica il rewrite postorder esistente. Solo AstBinary AND/OR con entrambi gli operandi AstBoolean diventano un AstBoolean; la regola si applica anche a risultati letterali prodotti dai figli. Tutte le altre forme e metadati vengono conservati strutturalmente dal toolkit. Non si valuta codice, non si applicano false AND x o true OR x a operandi non letterali, non si elimina un ramo condizionale non ancora verificato. Il pass pre-check conserva il valore e il tipo Boolean delle sole sottoespressioni ammesse, non pretende di preservare ogni diagnostica o la provenienza delle occorrenze. L'ABI C3.1 rimane limitata a una dichiarazione di valore con corpo chiuso. Non attivo di default.

Il demo compileBooleanPass usa il callback Mira reale; compileIdentityPass usa una funzione identità Mira. Nessuna modifica Haxe in questo incremento. Fixture costruttiva su JS/PHP: otto casi della tabella di verità, annidamento, idempotenza, operatori estranei e operandi non letterali; test di pipeline su entrambi i target con output identico al sorgente semplificato, esecuzione e rifiuto di errori di tipo che non devono essere nascosti.

Misure esplorative nei log dogfood: stesso compilatore JS bootstrap, due target e due dimensioni (16/128 espressioni booleane annidate in lista); 5 warmup per modalità, 5 campioni di 5 compilazioni con ordine ruotato. Mediana ms/chiamata e byte emessi per compilazione ordinaria, callback identità e folding. Riduzione nodi attesa 113 -> 17 e 897 -> 129; testano anche output esatto. Il tempo include invocazione e overhead delle asserzioni del runner, non runtime del codice emesso. La differenza identità/ordinario approssima il costo del percorso pass; il folding cambia anche il carico del checker/emitter, non isola il solo algoritmo. Nessuna soglia temporale in CI, nessuna affermazione di speedup prima delle misure. CI da verificare. Test runner JS temporaneo; nessuna migrazione di un pass preesistente.

### Prima misura C3.2 — 9 dicembre 2026

Run Studio 48341690682, commit a696178, job verify-static 148437595939: il test di integrazione C3.2 è passato e ha prodotto le misure sotto; la suite dogfood complessiva resta non verde (17/18) a causa del difetto di riconoscimento del nome composto `false node`. La fixture viene rinominata `off node` come workaround temporaneo, senza modificare algoritmo o aspettative dei test. La decisione del 9 dicembre è che un nome composto dichiarato non deve essere vietato soltanto perché contiene una parola riservata: difetto aperto SYN-10 in docs/open-questions.md.

| Target | Nodi prima/dopo | Ordinario ms | Identità ms | Folding ms | Byte ordinario | Byte folding |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| JS | 113 / 17 | 1.299 | 0.820 | 0.865 | 661 | 149 |
| JS | 897 / 129 | 2.091 | 2.690 | 2.791 | 4917 | 821 |
| PHP | 113 / 17 | 0.987 | 0.346 | 0.345 | 652 | 140 |
| PHP | 897 / 129 | 2.097 | 2.676 | 2.729 | 4908 | 812 |

Misure esplorative compile-only di un singolo run, inclusi overhead del runner e provider; il target PHP è emesso dal medesimo compilatore bootstrap JS, non un compilatore in esecuzione PHP. Per 897 nodi il percorso identità costa circa 28% in più dell'ordinario, mentre il folding circa 30–34% in più, con riduzione del codice emesso di circa 83%. Per 113 nodi il risultato temporale inverso segnala variabilità e non dimostra uno speedup generalizzabile. Il prossimo esperimento dovrebbe separare le fasi di proiezione, controllo di ammissibilità, rewrite e ricostruzione e ridurre le allocazioni temporanee; non introdurre un secondo algoritmo. Nuova CI da verificare.

## Decisione 9 dicembre 2026 — self-hosting prima del profiling

C3.2 verificato 5/5 su 8cba4d5 (Studio 48350041438). Il profiling C3.3 della PR #381 resta esperimento non integrato e non è antenato del nuovo lavoro. Le misure precedenti restano storiche. Non investire in ottimizzazioni della conversione transitoria salvo necessità concreta per la migrazione. Dopo bootstrap confrontare Haxe congelato e Mira self-hosted con funzionalità, target/runtime, input, opzioni e ambiente equivalenti: throughput, memoria, artefatti, sorgenti/complessità, qualità dell'emissione; prima parità semantica e convergenza. I test e gate esistenti restano obbligatori. C4 e C6 procedono secondo dipendenze reali, non sono una sequenza che blocca l'avvio del frontend Mira.

## C4/C6.1 — Module Path (candidato)

Primo port autonomo di una componente del frontend: `Compiler / Module Path` riproduce ModulePath.hx su token Compiler Token. Il contratto read module path:from: accetta token e indice Integer, restituisce Result (Module Path Read, Parser Diagnostic); path è il nome canonico, next l'indice zero-based dopo il punto e virgola. Stessa grammatica di module/implements, parole separate da spazio, segmenti da slash; underscore isolato non valido, End/terminatore e primo errore con coordinate reali. Input senza token sufficienti o indice fuori range ha diagnostica invalid_token_stream, nessuna posizione inventata. Il fold conserva stato immutabile e congela il risultato dopo errore/terminatore; attraversa comunque la coda della lista, non è un'ottimizzazione del parser. Riutilizza join text:with: di Services / Text e il provider Text Extern JS/PHP esistente: nessuna nuova implementazione Haxe, JS o PHP dell'algoritmo.

Il consumer examples/compiler-module-path è compilabile su JS e PHP; il runner differenziale usa token reali, nomi canonici verificati contro il risultato del compilatore ordinario e diagnostiche confrontate con il riferimento, più casi di start offset/stream incompleto. Il runner JS e il bridge lexer preesistente sono debito transitorio. Nessun nuovo bridge. Haxe ModulePath.hx (circa 25 righe) rimane autorevole nel compilatore bootstrap; il port Mira è candidato a componente del frontend autonomo, non una sostituzione di produzione già effettuata. CI da verificare. Non avviare un nuovo ciclo di profilazione. SYN-10 resta aperto.

## C4/C6.14a — richieste di dipendenza (candidato)

688ab3c CI 5/5 verde. Audit: Module Frontend legge un singolo modulo
con cataloghi pre-raccolti. Modules.collect Haxe mantiene ancora visita,
resolver, limiti, cache, selezione provider, import ereditati e diagnostiche
globali. Compiler / Module Dependencies proietta le richieste dirette
con target selezionato, service originale, fase, nomi e token origine,
riusando Module Syntax, Module Header, Data / Dictionary e Lists.
Input di selezione gia validato; non e ancora un loader. Fixture
differenziale JS/PHP contro Compiler.interfaces.dependencies, con
import/export, alias, wildcard, implements, legacy, vuoto ed errore
sintattico. La visita ricorsiva, validazione path, import ereditati e
precedenza globale delle diagnostiche restano da portare. Nessun Haxe,
extern o profiling nuovo. CI da verificare; nessun merge.

CI 3837b1b: catena aggiornata a #385; #380 5/5, #382 5/5, #383 3/3,
#384 3/4. Studio verify-static 151054300912: statici 326/326,
dogfood 18/19, coordinate Number invece di Integer nel record fallback
Module Dependencies:56:38. Fix in Mira: token esplicitamente tipizzato
con coordinate Integer, lookup invariato, nessuna origine sintetica
restituita. Test e bootstrap invariati. Module Graph sospeso fino a CI
applicabile verde. Nessun merge.

## C4/C6.14b — Module Graph (candidato)

f725434: CI 5/5 verde, 326/326 statici e 19/19 dogfood; verifica
statica 183.1 s rispetto a 399.6 s. Riprendiamo il self-hosting.
Compiler / Module Graph visita il sottoinsieme logico nominato su
bundle di token: archi preordine, cache dei completamenti postordine,
stack attivo, limiti letture/profondita. Riusa Data / Dictionary,
Module Header, Module Dependencies, Services / Text e append Core.
Origini e file conservati. Test differenziali JS/PHP contro bootstrap
per archi, ciclo, mancanza, mismatch semplice e profondita; golden per
ordine, cache e forme escluse. Nessun nuovo Haxe o extern. Non e un
loader completo: resolver fisico e dimensione testo, file legacy,
contratti/provider, controlli semantici, precedenza completa errori
(anche mismatch anticipato) e integrazione restano aperti.
CI da verificare. Nessun merge.

## C4/C6.14c — Resolver tipizzato e budget sorgenti (candidato)

2264ac3: CI 5/5 verde, statici 326/326, dogfood 19/19 (84.8 s).
Il grafo logico ora usa Option (Graph Resolver), funzione da path a
Graph Resolution: assente, errore lettura, sorgente risolto. Graph Input
porta token e lunghezza originale in unita del bootstrap; limite
cumulativo 2000000 prima di validare la nuova sorgente, esclusi i cache
hit. Il root contribuisce al budget, ma il bootstrap verifica il limite
al caricamento delle dipendenze. L'adapter token-only precedente usa
size zero e conserva la API. Nessuna apertura file, rete o lexer nuovo:
questo contratto richiede un produttore fidato di token/lunghezze e
traduzione degli errori del resolver. Casi JS/PHP nel runner esistente,
anche soglia esatta, errore annidato, cache e confronto bootstrap con
sorgente oltre budget. Nessuna modifica Haxe/extern; fixture JS debito
transitorio fino al runner Mira. Legacy, contratti/provider e integrazione
semantica restano da migrare. CI da verificare; nessun merge.

## C4 — primo progetto nominato verificato (#396)

Da root, con Haxe, Node, PHP e dipendenze Studio già configurate:

```sh
npm run build && npm run docs && npm run build:studio
node --test --test-name-pattern='C4/C6.1' test/dogfood.test.mjs
```

Il caso Root → A usa il lexer fidato di compiler-api. Il consumer
compiler-module-path riceve token e lunghezze originali. `namedPair`
esegue Module Graph e Module Frontend su dipendenza e ingresso, passando
al secondo modulo gli export effettivi del primo. C4.3 mantiene due moduli
con interfaccia esplicita e senza annotazioni. In A un valore numerico
pubblico può leggere più volte altri valori pubblici già definiti, anche
in catena. Conta l’ordine delle dichiarazioni nell’implementazione.
Sono esclusi autoriferimenti e riferimenti in avanti. Root vede solo
i nomi importati e i suoi alias non cambiano la risoluzione in A.
Il test sopra verifica che entrambe le versioni di `total => amount`
e `total => price` restituiscano 34 in JS e PHP. Root calcola un solo
risultato con riferimenti importati, anche ripetuti o rinominati, parentesi
e operatori binari `+`, `-`, `*`, `/`. Con `value = 7`, Mira valuta
`value / 2 + value * 3` da sinistra a destra e produce 31.5. Scrivendo
`value / 2 + (value * 3)` si ottiene 24.5. Le origini degli operandi
e degli operatori seguono i percorsi nell'albero, anche quando due
riferimenti hanno lo stesso nome. Funzioni, confronti e annotazioni
restano fuori dal contratto. Nessun recupero tramite il parser Haxe.

Per questo percorso non servono Modules.collect, il parser Haxe delle
dichiarazioni o quello delle espressioni. Il bootstrap congelato per il
confronto è `3158fbe1c8492ce7664534bf174e4f21cbe5717c`. La CLI resta
invariata. Il test confronta risoluzione, diagnostiche e mappe sorgente
e verifica il codice emesso per JS e PHP eseguendolo su entrambi i target.

Il ponte temporaneo NamedPair.hx ricostruisce Definition, Expr.Name, Expr.Binary e
ExpressionOrigins, oggetti Haxe che la API delle espressioni chiuse non
può ricevere. Accetta solo dati fidati dal frontend Mira. Resta necessario
fino al passaggio diretto di definizioni Mira al checker. Si mantengono
lexer, checker ed emitter Haxe e il riferimento completo per gli altri
programmi. Il trasporto Node/PHP del test resta necessario fino al runner
differenziale Mira. Nessuna rimozione prima di integrazione, CI, verifica
delle applicazioni e review della preview.
