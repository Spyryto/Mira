# Guida a Mira 0.110.1

Generata automaticamente da catalog/manifest.json e dai programmi di catalog/examples/.
Le firme API sono estratte dal sorgente Haxe, non ricopiate manualmente.

Apri [Mira Studio](https://spyryto.github.io/Mira/#/guide) per consultare gli esempi e provarli.

<a id="feature-values"></a>
## Definizioni di valori

**Disponibile dalla versione 0.1**

Valori intermedi nominati, separati da `;`.

Il corpo della definizione viene valutato sul backend di destinazione.

API collegata: [`mira.syntax.DefinitionParser.parse`](api.md#api-mira-syntax-definitionparser-parse)

- [Fattura e trasferta](examples.md#example-invoice-total) — result = 98
- [Margine di un concerto](examples.md#example-concert-margin) — result = 396

<a id="feature-names"></a>
## Identificatori composti

**Disponibile dalla versione 0.1**

Nomi formati da più parole.

La risoluzione è basata sui nomi e sui confini sintattici, non sull'inferenza di tipo.

API collegata: [`mira.resolve.Symbols.resolveName`](api.md#api-mira-resolve-symbols-resolvename)

- [Voci di stipendio](examples.md#example-salary-adjustment) — result = 1950
- [Consumi di viaggio](examples.md#example-fuel-efficiency) — result = 15

<a id="feature-functions"></a>
## Funzioni con parametri

**Disponibile dalla versione 0.1**

Definizioni di funzioni con argomenti leggibili.

La sintassi `label: parametro` dichiara una funzione; i suoi parametri possono avere più parole. Le annotazioni esplicite dei tipi funzione usano (T1, T2, ...) -> R, anche per callback e risultati; il binding mantiene le parentesi esterne. L'inferenza rimane disponibile.

API collegata: [`mira.syntax.DefinitionParser.parse`](api.md#api-mira-syntax-definitionparser-parse)

- [Sconto su fattura](examples.md#example-cash-discount) — result = 165
- [Stima scalata](examples.md#example-scale-estimate) — result = 72
- [Callback con firma esplicita](examples.md#example-function-type-annotations) — result = 12
- [Alias trasparenti parametrici](examples.md#example-transparent-type-aliases) — result = [3,7]
- [Firma separata dal corpo](examples.md#example-separate-function-signatures) — result = 12

<a id="feature-selectors"></a>
## Selettori con più keyword

**Disponibile dalla versione 0.1**

Firme articolate con etichette significative.

Ogni keyword contribuisce all'identità del selettore, e può contenere più parole.

API collegata: [`mira.resolve.SelectorResolver.match`](api.md#api-mira-resolve-selectorresolver-match)

- [Punteggio in tre passaggi](examples.md#example-three-step-score) — result = 42
- [Imposte e sconto](examples.md#example-tax-and-discount) — result = 107

<a id="feature-shorthand"></a>
## Chiamate discorsive

**Disponibile dalla versione 0.1**

Abbreviazioni senza `:` quando non ambigue.

Letterali e parentesi rendono deterministici i confini degli argomenti.

API collegata: [`mira.resolve.SelectorResolver.match`](api.md#api-mira-resolve-selectorresolver-match)

- [Argomenti calcolati](examples.md#example-calculated-arguments) — result = 48
- [Etichetta discorsiva composta](examples.md#example-shipping-charge) — result = 55

<a id="feature-numbers"></a>
## Letterali numerici

**Disponibile dalla versione 0.1**

Interi e decimali.

Il lexer legge numeri positivi; `-` è un operatore binario in Mira 0.2.

API collegata: [`mira.lex.Lexer.tokenize`](api.md#api-mira-lex-lexer-tokenize)

- [Importi decimali](examples.md#example-fractional-invoice) — result = 52.75
- [Minuti e coefficiente](examples.md#example-minutes-rate) — result = 3.375

<a id="feature-strings"></a>
## Letterali testuali

**Disponibile dalla versione 0.1**

Testo delimitato da doppi apici.

Le stringhe sono dati utilizzabili nei selettori. Non esiste ancora una libreria di manipolazione del testo.

API collegata: [`mira.lex.Lexer.tokenize`](api.md#api-mira-lex-lexer-tokenize)

- [Titolo di una band](examples.md#example-band-title) — result = "I Liberamente"
- [Testo di benvenuto](examples.md#example-welcome-label) — result = "Benvenuto in Mira Studio"

<a id="feature-arithmetic"></a>
## Operatori aritmetici

**Disponibile dalla versione 0.1**

`+`, `-`, `*`, `/` e `%`.

Gli operatori aritmetici `+`, `-`, `*`, `/`, `%` mantengono la stessa precedenza tra loro e l'associatività a sinistra (come da 0.1). Dalla 0.10, `~` è più forte di tutti gli operatori aritmetici: `lesson ~ hours * lesson ~ rate` si legge `(lesson ~ hours) * (lesson ~ rate)`.

API collegata: [`mira.syntax.ExpressionParser.parse`](api.md#api-mira-syntax-expressionparser-parse)

- [Valutazione da sinistra](examples.md#example-left-to-right) — result = 20
- [Resto di una ripartizione](examples.md#example-modulo-remainder) — result = 2

<a id="feature-grouping"></a>
## Parentesi

**Disponibile dalla versione 0.1**

Esplicitare il raggruppamento.

Permettono anche di delimitare espressioni negli argomenti discorsivi.

API collegata: [`mira.syntax.ExpressionParser.parse`](api.md#api-mira-syntax-expressionparser-parse)

- [Costi per gruppo](examples.md#example-stage-production) — result = 24
- [Ripartizione e supplemento](examples.md#example-split-payment) — result = 28

<a id="feature-sections"></a>
## Sezioni unarie

**Disponibile dalla versione 0.2**

Un `_` in un selettore crea una funzione.

`_` deve essere un argomento intero della chiamata, non una sottoespressione generica.

API collegata: [`mira.syntax.Expr`](api.md#api-mira-syntax-expr)

- [Sconto riutilizzabile](examples.md#example-reduce-price) — result = 75
- [Moltiplicatore nominato](examples.md#example-triple-quantity) — result = 42

<a id="feature-multi-sections"></a>
## Sezioni con più `_`

**Disponibile dalla versione 0.2**

Più segnaposto producono più parametri.

Il compilatore emette funzioni di arità corrispondente. In Mira 0.2 le applicazioni binarie generiche non hanno ancora sintassi nel sorgente.

API collegata: [`mira.emit.SourceEmitter.expression`](api.md#api-mira-emit-sourceemitter-expression)

- [Funzione binaria](examples.md#example-mix-two-inputs) — mixer(7, 9) = 23
- [Due argomenti liberi](examples.md#example-fee-calculator) — adjustment(125, 20) = 31

<a id="feature-pipelines"></a>
## Pipeline `>>`

**Disponibile dalla versione 0.2**

Applicazione funzionale esplicita da sinistra a destra.

`x >> f` applica `f` a `x` e si associa a sinistra; `>>` sostituisce il precedente `~` (0.2–0.5). Le sezioni a due placeholder non sono applicabili direttamente. Dalla 0.14, `() >> f` applica f senza argomenti. Un campo contenente una funzione è applicabile senza wrapper: `reply >> (command ~ succeeded)`, `reply >> command ~ succeeded`, `(command ~ succeeded) reply` e, per una funzione nullaria, `() >> (command ~ done)`. Il type checker verifica arità e tipo degli argomenti; `~?` restituisce invece un Option, non una funzione.

API collegata: [`mira.syntax.Expr`](api.md#api-mira-syntax-expr)

- [Catena di livelli](examples.md#example-recording-level) — result = 22
- [Budget progressivo](examples.md#example-revised-budget) — result = 90

<a id="feature-captures"></a>
## Cattura lessicale

**Disponibile dalla versione 0.2**

Funzioni che restituiscono sezioni parametrizzate.

Le arrow function JS/PHP conservano i parametri della funzione esterna.

API collegata: [`mira.emit.SourceEmitter.expression`](api.md#api-mira-emit-sourceemitter-expression)

- [Sezione che cattura un parametro](examples.md#example-extra-budget) — result = 20
- [Fabbrica di moltiplicatori](examples.md#example-rate-factory) — result = 42

<a id="feature-forward"></a>
## Dichiarazioni successive

**Disponibile dalla versione 0.1**

I selettori possono essere dichiarati dopo l'uso.

Il compilatore raccoglie tutte le firme prima di analizzare i corpi.

API collegata: [`mira.Compiler.parse`](api.md#api-mira-compiler-parse)

- [Dichiarazione successiva](examples.md#example-declare-later) — result = 25
- [Commenti e firma futura](examples.md#example-commented-forward) — result = 38

<a id="feature-diagnostics"></a>
## Diagnostica e ambiguità

**Disponibile dalla versione 0.1**

Esempi di errori intenzionali.

Sono esercizi negativi: fallire con una diagnostica precisa è il comportamento corretto. Dalla 0.12.1 i valori locali usati prima della dichiarazione mostrano il nome e la posizione del riferimento; i parametri di blocchi annidati che colliderebbero dopo mangling con un nome esterno diverso vengono rifiutati. Lo shadowing con lo stesso identico nome resta consentito. Dalla 0.12.2 la verifica copre anche i parametri delle funzioni nominate, con posizione del parametro e controllo indipendente dall'ordine di dichiarazione dei globali. Dalla 0.13 il compilatore può restituire una mappa delle righe generate verso le definizioni Mira. Studio la usa per identificare la definizione coinvolta in un errore runtime JS quando lo stack del browser lo consente; il CLI espone la mappa opzionale anche per PHP.

API collegata: [`mira.MiraError`](api.md#api-mira-miraerror)

- [Argomenti senza confini](examples.md#example-ambiguous-words) — Errore atteso: Unknown identifier
- [Parametro ripetuto](examples.md#example-duplicate-parameter) — Errore atteso: Duplicate parameter
- [Locale usato prima della dichiarazione](examples.md#example-local-before-declaration) — Errore atteso: used before its declaration
- [Collisione del parametro dopo mangling](examples.md#example-block-parameter-mangle) — Errore atteso: Generated-name collision for block parameter
- [Shadowing lessicale con lo stesso nome](examples.md#example-legal-nested-shadow) — result = 10
- [Collisione tra parametri nominati](examples.md#example-function-parameter-mangle) — Errore atteso: Generated-name collision for function parameter
- [Shadowing valido in una funzione nominata](examples.md#example-function-parameter-shadow) — result = 6

<a id="feature-sequences"></a>
## Sequenze e trasformazioni

**Disponibile dalla versione 0.3**

Liste letterali e trasformazioni funzionali con un host minimo.

Le sequenze `[a, b]` sono valori di Mira. `map:with:` e `fold:with:from:` sono funzioni esplicite dell'host, non keyword del linguaggio; i reducer rimangono funzioni Mira. `collect:with:` è l'alias di `map:with:` in stile Smalltalk.

API collegata: [`mira.syntax.Expr.Sequence`](api.md#api-mira-syntax-expr-sequence)

- [Registro delle sessioni di studio](examples.md#example-practice-log) — result = {"minutes":70,"seconds":[900,1200,600,1500]}
- [Scaletta musicale e minutaggio](examples.md#example-setlist-plan) — result = {"minutes":13.5,"items":[{"title":"Opening","seconds":270},{"title":"Midnight","seconds":225},{"title":"Encore","seconds":315}]}
- [Collect with: trasformare valori](examples.md#example-collect-with-numbers) — result = [2,4,6]

<a id="feature-records"></a>
## Record e dati strutturati

**Disponibile dalla versione 0.3**

Costruzione di record anonimi portabili tra JavaScript e PHP.

I record `{campo: espressione}` diventano oggetti JavaScript e array associativi PHP. Le chiavi possono essere parole composte senza virgolette, come `{total hours: 3}`, o stringhe esplicite. Il selettore host `get:from:` legge una chiave; chiavi duplicate (anche fra forme con e senza virgolette) e delimitatori errati vengono rifiutati.

API collegata: [`mira.syntax.Expr.Record`](api.md#api-mira-syntax-expr-record)

- [Bilancio di tre concerti](examples.md#example-gig-ledger) — result = {"netTotal":679,"shows":[{"venue":"Padova","net":223},{"venue":"Treviso","net":282},{"venue":"Venezia","net":174}]}
- [Registro delle lezioni di chitarra](examples.md#example-teaching-ledger) — result = {"income":130,"invoices":[{"student":"Anna","amount":45},{"student":"Luca","amount":50},{"student":"Mia","amount":35}]}

<a id="feature-browser-ui"></a>
## UI web e interoperabilità

**Disponibile dalla versione 0.3**

Visualizzazione dichiarativa, alert e gestione degli eventi con funzioni Mira collegate a un host browser.

`alert` e `render` sono callable registrati nell'ambiente JS. `render` accetta record con tipi di view consentiti: title, text, column, button e state. Nel componente state il browser conserva il valore, mentre la funzione Mira `view` produce la UI e le funzioni Mira `update` calcolano lo stato successivo. L'anteprima è confinata in un iframe sandbox senza accesso all'origine dello Studio. Il PHP generato è compilabile, ma l'esecuzione di queste capability richiede un ambiente DOM e viene verificata soltanto nel browser.

API collegata: [`mira.HostEnvironment`](api.md#api-mira-hostenvironment)

- [Alert dall’host](examples.md#example-browser-alert) — Anteprima interattiva (browser JS; PHP compilato soltanto)
- [View e pulsante](examples.md#example-browser-view) — Anteprima interattiva (browser JS; PHP compilato soltanto)
- [Pulsante con contatore](examples.md#example-browser-counter) — Anteprima interattiva (browser JS; PHP compilato soltanto)

<a id="feature-accessors"></a>
## Accessor funzionali di record

**Disponibile dalla versione 0.4**

`field "name"` costruisce una funzione accessor, applicabile con `lesson >> hours`.

Resta un valore funzione di prima classe (0.4): un campo mancante produce un errore runtime. In Mira 0.6 gli accessi diretti senza dichiarazioni si scrivono `lesson ~ hours`.

API collegata: [`mira.syntax.Expr.FieldAccessor`](api.md#api-mira-syntax-expr-fieldaccessor)

- [Fattura di una lezione](examples.md#example-lesson-accessors) — result = 45
- [Record dello studente](examples.md#example-student-accessors) — result = {"student":"Ada","hours":1.5}

<a id="feature-comparisons"></a>
## Booleani e confronti

**Disponibile dalla versione 0.4**

`true`, `false`, `==`, `!=`, `<`, `>`, `<=` e `>=`.

Gli operatori sono espressioni native. L'uguaglianza usa operatori stretti JS/PHP, testati per scalari; per strutture e numeri con rappresentazioni diverse la semantica dei backend può divergere senza un sistema di tipi. Gli operatori condividono un livello di precedenza e si associano a sinistra.

API collegata: [`mira.syntax.Expr.BooleanLiteral`](api.md#api-mira-syntax-expr-booleanliteral)

- [Confronti e booleani](examples.md#example-threshold-comparisons) — result = true
- [Confronti su testo e numeri](examples.md#example-equality-comparisons) — result = true

<a id="feature-conditionals"></a>
## Espressioni condizionali

**Disponibile dalla versione 0.4**

`if: (cond), then: (a), else: (b)` e `if (cond) then a else b` valutano un solo ramo.

Tutte le forme di `if (condizione) then valore else valore` condividono lo stesso nodo `Conditional` e la valutazione lazy con `if: (condizione), then: (vero), else: (falso)`. Le virgole fra i tre segmenti e i due punti dopo `if`, `then`, `else` sono opzionali e indipendenti: `if (cond), then: (vero), else: (falso)` è valido. La condizione richiede parentesi; per annidare condizionali nel ramo then usare parentesi. Nessuna capacità host aggiuntiva.

API collegata: [`mira.syntax.Expr.Conditional`](api.md#api-mira-syntax-expr-conditional)

- [Scelta di un'etichetta](examples.md#example-conditional-label) — result = "valid"
- [Soglia per uno sconto](examples.md#example-conditional-fee) — result = {"bonus":0}
- [Selezione discorsiva senza due punti](examples.md#example-conditional-natural-label) — result = "valid"
- [Ramo non selezionato mai eseguito](examples.md#example-conditional-natural-lazy) — result = 42
- [Virgole e due punti opzionali](examples.md#example-conditional-optional-commas) — result = "valid"

<a id="feature-filtering"></a>
## Filtri con predicati Mira

**Disponibile dalla versione 0.4**

`filter: list, with: (predicate: _)` filtrando con funzioni Mira.

Il predicato Mira seleziona gli elementi. filter:with:, select:with: e select:if: filtrano; collect:with: trasforma, secondo la semantica Smalltalk. Ordine preservato e lista reindicizzata su JS/PHP.

API collegata: [`mira.HostEnvironment`](api.md#api-mira-hostenvironment)

- [Numeri sopra soglia](examples.md#example-filter-numbers) — result = [5,9]
- [Lezioni da fatturare](examples.md#example-filter-lessons) — result = ["Ada","Lia"]
- [Select if: selezionare lezioni](examples.md#example-collect-if-lessons) — result = [{"student":"Ada","hours":1.5},{"student":"Lia","hours":2}]

<a id="feature-operator-sections"></a>
## Sezioni di operatori

**Disponibile dalla versione 0.5**

`(_ > 5)` e `(10 - _)` sono funzioni, senza nuova sintassi lambda.

Un operatore aritmetico o di confronto con uno o due placeholder diretti, delimitato da parentesi, produce una funzione di prima classe. La pipeline `>>` accetta solo sezioni unarie. Gli emettitori JS/PHP generano closure native senza inferenza dei tipi.

API collegata: [`mira.syntax.ExpressionParser.parse`](api.md#api-mira-syntax-expressionparser-parse)

- [Soglia come funzione](examples.md#example-operator-threshold) — result = true
- [Predicato passato a un selettore](examples.md#example-operator-as-argument) — result = true

<a id="feature-field-get"></a>
## Accesso diretto ai campi `~`

**Disponibile dalla versione 0.6**

`record ~ field` legge un campo senza dichiarare accessor.

Il nome dopo `~` è un campo letterale: una o più parole consecutive, oppure una stringa tra virgolette. Un operatore o delimitatore termina il nome, che non viene cercato tra le variabili. Gli accessi si concatenano e i campi mancanti producono lo stesso errore su JS/PHP. `(_ ~ total hours)` è una sezione unaria; le espressioni complesse possono ora usare `{ _ | (_ ~ hours) >= 1 }` (0.8); le sezioni implicite più complesse non sono ancora implementate. Dalla 0.10 l'accesso `~` è associativo a sinistra e ha precedenza sulle operazioni aritmetiche, così `lesson ~ hours * lesson ~ rate` non richiede parentesi. Un campo contenente una funzione è applicabile senza wrapper: `reply >> (command ~ succeeded)`, `reply >> command ~ succeeded`, `(command ~ succeeded) reply` e, per una funzione nullaria, `() >> (command ~ done)`. Il type checker verifica arità e tipo degli argomenti; `~?` restituisce invece un Option, non una funzione.

API collegata: [`mira.syntax.Expr.FieldGet`](api.md#api-mira-syntax-expr-fieldget)

- [Navigazione di record annidati](examples.md#example-record-field-path) — result = "Padova"
- [Campo con spazi](examples.md#example-record-field-quoted) — result = 3
- [Campo con nome composto, senza virgolette](examples.md#example-record-field-words) — result = 3
- [Funzioni come campi di record](examples.md#example-record-function-application) — result = 42

<a id="feature-blocks"></a>
## Blocchi funzione con parametro

**Disponibile dalla versione 0.8**

`{ value | expression }` crea una funzione lessicale applicabile con `>>`.

Un blocco è `{parametro | espressione}` con cattura lessicale, distinto dal record `{campo: valore}`. Il parametro può essere un nome composto o `_`; tutte le occorrenze di `_` nel blocco si riferiscono allo stesso argomento. Dalla 0.9 la stessa grammatica ammette anche più parametri separati da virgole (`{total, item | total + item}`), utili come callback di `fold:with:from:`. I blocchi sono closure native JS/PHP. Dalla 0.11 il corpo ammette più espressioni separate da `;`, con il valore dell'ultima come risultato.

API collegata: [`mira.syntax.Expr.Block`](api.md#api-mira-syntax-expr-block)

- [Calcolo della tariffa con un blocco](examples.md#example-block-fee) — result = 60
- [Filtrare lezioni con un blocco](examples.md#example-block-filter) — result = [{"student":"Ada","hours":1.5},{"student":"Lia","hours":2}]

<a id="feature-block-parameters"></a>
## Blocchi con più parametri

**Disponibile dalla versione 0.9**

`{total, item | total + item}` è una callback binaria per `fold:with:from:`.

Una lista di parametri espliciti separati da virgole precede `|`. I nomi possono avere più parole e catturano lessicalmente lo scope esterno. Il parser vieta duplicati, collisioni dopo il mangling e parametri riservati. Il nodo AST Block contiene un array di parametri. Non si introduce currying: `>>` resta applicazione unaria e rifiuta un blocco multi-parametro; i selettori host possono invocarlo con l'arità appropriata. Dalla 0.10 i blocchi si possono passare direttamente ai selettori, come `fold: items, with: {total, item | total + item}, from: 0`, senza parentesi aggiuntive.

API collegata: [`mira.syntax.Expr.Block`](api.md#api-mira-syntax-expr-block)

- [Somma di numeri con un blocco binario](examples.md#example-block-fold-numbers) — result = 10
- [Ridurre il compenso di più lezioni](examples.md#example-block-fold-fees) — result = 120

<a id="feature-field-precedence"></a>
## Accesso `~` prima dell'aritmetica

**Disponibile dalla versione 0.10**

`lesson ~ hours * lesson ~ rate` equivale a `(lesson ~ hours) * (lesson ~ rate)`.

L'accesso ai campi `~` forma una catena associativa a sinistra (`x ~ a ~ b` significa `(x ~ a) ~ b`) e precede tutti gli operatori aritmetici. Gli altri operatori mantengono la precedenza comune e il raggruppamento sinistra-destra già definiti in Mira. Non cambia il controllo dei campi o l'emissione JS/PHP.

API collegata: [`mira.syntax.ExpressionParser.parse`](api.md#api-mira-syntax-expressionparser-parse)

- [Tariffa senza parentesi sui campi](examples.md#example-precedence-fee) — result = 60
- [Accessi concatenati e addizione](examples.md#example-precedence-nested-field) — result = 7

<a id="feature-bare-block-arguments"></a>
## Blocchi diretti negli argomenti dei selettori

**Disponibile dalla versione 0.10**

`fold: xs, with: {sum, x | sum + x}, from: 0` senza parentesi tonde.

Le parentesi graffe delimitano già una singola espressione. Il riconoscitore dei selettori conserva le parentesi graffe e il loro contenuto, anche quando contengono record, chiamate o operatori. Le parentesi tonde restano accettate per compatibilità. Le parentesi quadrate di una lista possono analogamente delimitare un argomento.

API collegata: [`mira.resolve.SelectorResolver.match`](api.md#api-mira-resolve-selectorresolver-match)

- [Fold compensi con blocco diretto](examples.md#example-bare-fold-fees) — result = 120
- [Trasformare una lista con un blocco diretto](examples.md#example-bare-collect-map) — result = [2,4,6]

<a id="feature-block-steps"></a>
## Blocchi con espressioni in sequenza

**Disponibile dalla versione 0.11**

`{item | step1; step2}` esegue in ordine e restituisce il valore finale.

In Mira 0.11 un blocco può contenere più espressioni separate da punto e virgola. Il risultato è il valore dell'ultima; un `;` finale è facoltativo. Per un solo corpo l'AST resta `Block(parameters, body)` con il nodo originale; per più corpi un nuovo nodo `Steps` mantiene l'ordine. Il compilatore genera closure JS/PHP native e conserva scoping e cattura. Non sono ancora implementate dichiarazioni locali, assegnazioni o return espliciti nei blocchi.

API collegata: [`mira.syntax.Expr.Steps`](api.md#api-mira-syntax-expr-steps)

- [Il blocco restituisce l'ultima espressione](examples.md#example-block-steps-last) — result = 12
- [Più espressioni nel riduttore](examples.md#example-block-steps-fold) — result = 12

<a id="feature-local-values"></a>
## Valori locali immutabili nei blocchi

**Disponibile dalla versione 0.12**

`{value | doubled = value * 2; doubled + value}` definisce un valore locale nel blocco.

Da Mira 0.12 i blocchi ammettono definizioni locali `nome = espressione;` prima dell'espressione finale. Il nome, anche composto, è visibile solo alle espressioni successive e ai blocchi annidati. Non può essere riassegnato né ripetuto o collidere dopo mangling; per ora non può ombreggiare parametri e valori già visibili. L'ultima espressione è il risultato. Il nodo AST `Local(name, value)` vive in `Steps`. JavaScript usa const; PHP assegna una variabile ma Mira ne impedisce ogni ridefinizione. Le closure PHP catturano per valore i soli nomi esterni effettivamente usati.

API collegata: [`mira.syntax.Expr.Local`](api.md#api-mira-syntax-expr-local)

- [Compenso con subtotale locale](examples.md#example-local-values-fee) — result = 65
- [Closure annidata con valore locale](examples.md#example-local-values-closure) — result = 16
- [Riduzione con valore locale](examples.md#example-local-values-fold) — result = 12

<a id="feature-nullary-blocks"></a>
## Blocchi senza parametri

**Disponibile dalla versione 0.14**

`{| ...}` crea una computazione differita e `() >> action` la esegue.

Il corpo non viene valutato alla creazione della closure. Cattura lessicale, passi e valori locali funzionano come nei blocchi unari. `()` non rappresenta un valore; è sintassi dell'applicazione nullaria. L'AST riusa Block con parametri vuoti e Apply con argument null. I backend emettono chiamate native; l'arità dei blocchi espliciti è controllata, ma non viene inferita per valori nominati.

API collegata: [`mira.syntax.Expr.Block`](api.md#api-mira-syntax-expr-block)

- [Computazione differita](examples.md#example-nullary-value) — result = 42
- [Cattura lessicale senza argomenti](examples.md#example-nullary-closure) — result = 42

<a id="feature-gui-library"></a>
## Libreria GUI Mira e binding

**Disponibile dalla versione 0.15**

Costruttori GUI componibili scritti in Mira, input controllati e stato immutabile.

lib/gui.mira contiene normali selettori che costruiscono record. Row, input testuale, checkbox e select sono interpretati dall'host DOM. Per i campi controllati update riceve lo stato precedente e il nuovo valore; una funzione Mira restituisce lo stato successivo. I cataloghi concatenano esplicitamente la libreria con l'esempio durante la build, senza introdurre import o sintassi nuova. Dalla 0.16 il renderer conserva i nodi DOM compatibili per posizione e tipo. PHP compila le view ma non esegue il DOM.

API collegata: [`mira.HostEnvironment`](api.md#api-mira-hostenvironment)

- [Salutami · input reattivo](examples.md#example-gui-greeting) — Anteprima interattiva (browser JS; PHP compilato soltanto)
- [Scheda lezione · form reattivo](examples.md#example-gui-lesson) — Anteprima interattiva (browser JS; PHP compilato soltanto)

<a id="feature-incremental-gui"></a>
## DOM incrementale e stato indipendente

**Disponibile dalla versione 0.16**

I nodi compatibili restano montati; gli state annidati conservano il loro valore.

Il renderer valida la nuova view prima di applicarla e confronta i nodi per posizione e tipo. Aggiorna testo, callback e proprietà mutate senza sostituire input compatibili. Uno state annidato conserva il valore mentre cambia la view del genitore. Un key esplicito diverso nella stessa posizione resetta lo state. Non è un algoritmo di riordino per liste con chiavi; non cambia l'AST. I test usano un DOM simulato, non un browser mobile reale.

API collegata: [`mira.HostEnvironment`](api.md#api-mira-hostenvironment)

- [Due contatori indipendenti](examples.md#example-gui-independent) — Anteprima interattiva (browser JS; PHP compilato soltanto)
- [Nuova sessione · reset esplicito](examples.md#example-gui-reset) — Anteprima interattiva (browser JS; PHP compilato soltanto)

<a id="feature-styled-gui"></a>
## Stili GUI componibili e griglia

**Disponibile dalla versione 0.17**

Record di stile riutilizzabili, applicabili a qualunque view, e layout a griglia.

styled:with: costruisce un record decoratore senza creare nodi DOM. I record successivi prevalgono sui precedenti, gli stili esterni su quelli interni. Il renderer accetta un vocabolario di proprietà CSS validate e aggiorna soltanto proprietà cambiate, rimuovendo quelle assenti. grid:children: produce una griglia da 1 a 6 colonne. Nessuna nuova sintassi; PHP esegue i costruttori ma non il DOM. Il benchmark sintetico conta allocazioni di elementi e scritture stile su DOM simulato, non layout o paint del browser.

API collegata: [`mira.HostEnvironment`](api.md#api-mira-hostenvironment)

- [Dashboard musicale · stili componibili](examples.md#example-gui-dashboard) — Anteprima interattiva (browser JS; PHP compilato soltanto)
- [Tema dinamico](examples.md#example-gui-style-toggle) — Anteprima interattiva (browser JS; PHP compilato soltanto)

<a id="feature-record-update"></a>
## Aggiornamento immutabile dei record

**Disponibile dalla versione 0.31**

Sostituisce o aggiunge campi senza modificare il record originale.

update:with: è un selettore intrinseco, risolto dal normale resolver e compilato in una copia superficiale nativa JS/PHP. Supporta sezioni. I campi della patch prevalgono; nessuna fusione ricorsiva. Record con chiavi intere canoniche esclusi; [] vuoto accettato per compatibilità con PHP. Nessun host richiesto. Binding GUI utilizzabile anche nel renderer specializzato.

API collegata: [`mira.resolve.Symbols`](api.md#api-mira-resolve-symbols)

- [Aggiorna una lezione](examples.md#example-record-update-basic) — result = {"original":{"student":"Ada","hours":2,"paid":false},"changed":{"student":"Mira","hours":2,"paid":true}}
- [Aggiornamento riutilizzabile](examples.md#example-record-update-section) — result = {"student":"Ada","hours":3,"details":{"rate":30},"paid":true}
- [Registro lezioni · modifica immutabile](examples.md#example-record-update-form) — Anteprima interattiva (browser JS; PHP compilato soltanto)

<a id="feature-native-sequences"></a>
## Operazioni native sulle sequenze

**Disponibile dalla versione 0.32**

Append, rimozione, trasformazione, filtro e riduzione immutabili senza host.

append:to: aggiunge un elemento; remove:if: elimina tutti quelli per cui il predicato è true. collect:with:/map:with:, filter:with:/select:if:/select:with: e fold:with:from: sono native per default. Le vecchie capability possono essere ancora dichiarate esplicitamente per compatibilità (es. fold dell'AST). Ordine stabile, liste dense, predicato Boolean, nessuna mutazione degli operandi; PHP usa array_is_list. L'esempio 0.32 usa identità posizionale; dalla 0.33 le liste possono dichiarare chiavi stabili. Core Lists (incremento successivo alla 0.108): length of: restituisce Integer, opera su liste senza host e condivide i fatti di cardinalità con il checker. L'operazione non conta i punti di codice del testo. any:satisfies: e all:satisfy: restituiscono Boolean, visitano in ordine e interrompono il predicato al primo esito decisivo; any sulla lista vuota è false, all è true. index:by: costruisce una funzione di ricerca per chiavi Text, con bucket stabili e lista vuota per chiave assente; preserva il tipo nominale della chiave proiettata.

API collegata: [`mira.resolve.Symbols`](api.md#api-mira-resolve-symbols)

- [Aggiungere e rimuovere lezioni](examples.md#example-sequence-edit) — result = {"original":[{"id":1,"hours":2},{"id":2,"hours":1}],"remaining":[{"id":1,"hours":2},{"id":3,"hours":4}]}
- [Registro lezioni · trasformazione e totale](examples.md#example-sequence-native-fold) — result = {"lessons":[{"hours":2,"paid":true},{"hours":3,"paid":true}],"total":150}
- [Registro lezioni · lista dinamica](examples.md#example-sequence-gui-list) — Anteprima interattiva (browser JS; PHP compilato soltanto)
- [Core Lists · cardinalità](examples.md#example-sequence-native-length) — result = {"original":3,"expanded":4,"empty":0}
- [Core Lists · esistenza e universalità](examples.md#example-sequence-native-quantifiers) — result = {"hasLarge":true,"allPositive":true,"anyEmpty":false,"allEmpty":true}
- [Core Index · raggruppare e ritrovare](examples.md#example-sequence-native-index) — result = {"paid":[{"status":"paid","hours":2},{"status":"paid","hours":3}],"unpaid":[{"status":"unpaid","hours":1}],"unknown":[]}

<a id="feature-gui-keyed"></a>
## Identità stabile delle liste GUI

**Disponibile dalla versione 0.33**

Riconciliazione per chiave dei widget dinamici, senza wrapper DOM.

each:identified by:view: è una normale funzione di lib/gui.mira che costruisce descrittori keyed:key/view. Il renderer generico mantiene le istanze per chiave fra fratelli, rimuove quelle non presenti e sposta i nodi esistenti. Stringhe non vuote e interi sicuri; duplicati e chiavi invalide sono errori prima del commit. Stato locale preservato per chiave e tipo, reinizializzato dopo rimozione e reinserimento. I widget senza chiave rimangono posizionali. Nessuna nuova sintassi; PHP costruisce i record ma non il DOM.

API collegata: [`mira.HostEnvironment`](api.md#api-mira-hostenvironment)

- [Identità delle righe · record GUI](examples.md#example-gui-keyed-descriptors) — result = [{"type":"keyed","key":7,"view":{"type":"text","text":"Ada"}},{"type":"keyed","key":9,"view":{"type":"text","text":"Lia"}}]
- [Registro allievi · identità stabile](examples.md#example-gui-keyed-students) — Anteprima interattiva (browser JS; PHP compilato soltanto)

<a id="feature-gui-checked"></a>
## GUI checked

**Disponibile dalla versione 0.92**

View, componenti e binding verificati staticamente.

Il type checker assegna View (State) ai costruttori della libreria GUI verificata. Layout e componenti condividono il tipo di stato; state isola uno stato figlio. Input e select ricevono Text, checkbox Boolean; gli updater restituiscono lo stesso tipo di stato. GUI checked è opt-in in Studio e usa il checker Haxe. Nessun wrapper a runtime. Dalla 0.93, le liste letterali di stili nel costruttore verificato possono contenere record di forme diverse. Dalla 0.94 il checker verifica anche le proprietà di stile note, i tipi dei campi e i valori letterali o numerici puntuali conosciuti. I valori dinamici non dimostrati restano verificati dall'host. Dalla 0.95, le chiamate dirette verificano inoltre conteggi noti delle colonne, chiavi di identità note e opzioni letterali dei select. La chiave di reset dello stato è Text. Dalla 0.96 il vocabolario di stili proviene da lib/gui-style-contract.mira, valutato a compile time con l'AST e il checker reali. Il laboratorio tipi permette di ispezionare la struttura risultante. I callback riusabili possono essere annotati con Transition (S) e Binding (S, V), alias trasparenti dichiarati nella libreria GUI. Le annotazioni View (S) e View (No State) nominano le identità opache del checker, senza esporre la rappresentazione dei descrittori.

API collegata: [`mira.HostEnvironment`](api.md#api-mira-hostenvironment)

- [Contatore verificato](examples.md#example-gui-checked-counter) — Anteprima interattiva (browser JS; PHP compilato soltanto)
- [Form verificato](examples.md#example-gui-checked-form) — Anteprima interattiva (browser JS; PHP compilato soltanto)
- [Stili verificati](examples.md#example-gui-checked-styles) — Anteprima interattiva (browser JS; PHP compilato soltanto)
- [Widget verificati](examples.md#example-gui-checked-widgets) — Anteprima interattiva (browser JS; PHP compilato soltanto)
- [Transizioni e binding tipizzati](examples.md#example-gui-checked-callbacks) — Anteprima interattiva (browser JS; PHP compilato soltanto)

## Altre funzionalità documentate

Le capacità seguenti sono documentate nelle guide tematiche; non tutte hanno esempi interattivi nel catalogo.

| Funzionalità | Dalla versione | Guida |
| --- | --- | --- |
| Applicazione funzionale per giustapposizione (`log "ciao"`) | 0.3 | [Dettagli](../dogfooding.md#nuove-regole-sintattiche-sperimentali) |
| Istruzioni-espressione terminate da `;` | 0.3 | [Dettagli](../dogfooding.md#nuove-regole-sintattiche-sperimentali) |
| Interop: riferimenti a funzioni/valori dell'host | 0.3 | [Dettagli](../dogfooding.md#che-cosa-contiene-il-manifest) |
| Benchmark GUI sul DOM reale | 0.18 | [Dettagli](../browser-interop.md#mira-018-misure-sul-dom-reale) |
| Specializzazione sperimentale GUI su AST | 0.19 | [Dettagli](../browser-interop.md#mira-019-specializzazione-sperimentale-di-view-fisse) |
| Specializzazione GUI con record e stili dinamici | 0.20 | [Dettagli](../browser-interop.md#mira-020-record-e-stili-dinamici) |
| Binding dei controlli GUI specializzati | 0.21 | [Dettagli](../browser-interop.md#mira-021-binding-specializzato) |
| Specializzazione di componenti GUI componibili | 0.22 | [Dettagli](../browser-interop.md#mira-022-componenti-componibili) |
| Rendering ibrido a regioni con stato condiviso | 0.23 | [Dettagli](../browser-interop.md#mira-023-rendering-ibrido) |
| Riconoscimento automatico delle regioni GUI | 0.24 | [Dettagli](../browser-interop.md#mira-024-selezione-automatica-del-renderer) |
| Anteprima GUI automatica e ispettore di specializzazione | 0.25 | [Dettagli](../browser-interop.md#mira-025-anteprima-e-ispettore) |
| Benchmark dei nodi testuali persistenti | 0.26 | [Dettagli](../browser-interop.md#mira-026-text-node-persistenti) |
| Benchmark del raggruppamento dei commit DOM | 0.27 | [Dettagli](../browser-interop.md#mira-027-raggruppamento-dei-commit) |
| Benchmark CSS containment e content-visibility | 0.28 | [Dettagli](../browser-interop.md#mira-028-css-containment) |
| Layout differito delle schede Laboratory | 0.29 | [Dettagli](../studio.md#laboratory-layout-differito-029) |
| Import statici di file Mira | 0.30 | [Dettagli](../grammar.md#mira-030-import-statici) |
| Registro lezioni con persistenza locale | 0.34 | [Dettagli](../studio.md#registro-lezioni-persistente-034) |
| Effetti asincroni e servizio HTTP JSON | 0.35 | [Dettagli](../browser-interop.md#mira-035-effetti-asincroni-pilota) |
| Registro full-stack Mira JS/PHP con SQLite | 0.36 | [Dettagli](../studio.md#registro-full-stack-036) |
| Servizi RPC JSON riutilizzabili tra JS e PHP | 0.37 | [Dettagli](../browser-interop.md#mira-037-rpc-json) |
| Contratti RPC dichiarativi Mira e registrazioni generate | 0.38 | [Dettagli](../browser-interop.md#mira-038-contratti-di-servizio) |
| Inferenza strutturale sperimentale, opt-in | 0.39 | [Dettagli](../type-checker.md) |
| Inferenza ricorsiva per componenti e vincoli sulle righe | 0.40 | [Dettagli](../type-checker.md#040-gruppi-ricorsivi-e-vincoli-sulle-righe) |
| Polimorfismo locale e aggiornamento strutturale dei record | 0.41 | [Dettagli](../type-checker.md#041-polimorfismo-locale-e-aggiornamenti) |
| Inferenza vincolata ScalarEq per uguaglianza generica | 0.42 | [Dettagli](../type-checker.md#042-vincoli-di-tipo) |
| Diagnostica dei tipi con ancore sorgente e JSON | 0.43 | [Dettagli](../type-checker.md#043-diagnostica-delle-espressioni) |
| Firme host strutturali e verifica delle chiamate | 0.44 | [Dettagli](../type-checker.md#044-firme-host) |
| Schemi strutturati dei tipi e specializzazione | 0.45 | [Dettagli](../type-checker.md#045-esportazione-dei-tipi) |
| Validazione runtime dei contratti inferiti JS/PHP | 0.46 | [Dettagli](../type-checker.md#046-validazione-runtime-rpc) |
| Annotazioni esplicite per parametri, valori e risultati | 0.47 | [Dettagli](../type-checker.md#047-annotazioni-esplicite) |
| Annotazioni uniformi nei blocchi e valori locali | 0.48 | [Dettagli](../type-checker.md#048-annotazioni-locali) |
| Dichiarazioni nominali :: e compatibilità direzionale | 0.49 | [Dettagli](../type-checker.md#049-tipi-nominali) |
| Proiezione strutturale aperta ~ Tipo | 0.50 | [Dettagli](../type-checker.md#050-proiezione-strutturale) |
| Refinement numerici where | 0.51 | [Dettagli](../type-checker.md#051-refinement-numerici) |
| AND, OR, NOT e operatori come funzioni | 0.51 | [Dettagli](../type-checker.md#051-refinement-numerici) |
| Dimostrazione statica di intervalli aritmetici | 0.52 | [Dettagli](../type-checker.md#052-prove-aritmetiche) |
| Integer portabile e prove di integrità | 0.53 | [Dettagli](../type-checker.md#053-integer-portabile) |
| Narrowing numerico lessicale nei condizionali | 0.54 | [Dettagli](../type-checker.md#054-narrowing-numerico) |
| Diagnostica di prove numeriche e overflow certo | 0.55 | [Dettagli](../type-checker.md#055-esiti-delle-prove-numeriche) |
| Compilazione checked con guardie numeriche selettive | 0.56 | [Dettagli](../type-checker.md#056-guardie-numeriche) |
| Validazione numerica fallibile con handler tipizzati | 0.57 | [Dettagli](../type-checker.md#057-validazione-fallibile) |
| Tipi somma nominali chiusi e costruttori | 0.58 | [Dettagli](../type-checker.md#058-tipi-somma-nominali) |
| Match contestuale esaustivo e payload tipizzati | 0.59 | [Dettagli](../type-checker.md#059-match-esaustivo) |
| Tipi somma parametrici e costruttori polimorfici | 0.60 | [Dettagli](../type-checker.md#060-tipi-somma-parametrici) |
| Parametri di tipo con nomi discorsivi | 0.60.1 | [Dettagli](../type-checker.md#0601-parametri-di-tipo-discorsivi) |
| Protezione statica dei nomi nativi dei target | 0.60.2 | [Dettagli](../type-checker.md#0602-protezione-dei-nomi-host) |
| Funzioni parametriche esplicite con nomi discorsivi | 0.61 | [Dettagli](../type-checker.md#061-funzioni-parametriche-esplicite) |
| Validazione numerica fallibile con Result | 0.62 | [Dettagli](../type-checker.md#062-validazione-con-result) |
| Record e liste nominali parametrici | 0.63 | [Dettagli](../type-checker.md#063-record-e-liste-nominali-parametrici) |
| Tipi somma ricorsivi regolari | 0.64 | [Dettagli](../type-checker.md#064-tipi-somma-ricorsivi) |
| Percorsi logici discorsivi e scope isolati | 0.65 | [Dettagli](../grammar.md#mira-065-percorsi-logici-e-scope-isolati) |
| Sezioni piatte interface e implementation | 0.66 | [Dettagli](../grammar.md#mira-066-interfaccia-e-implementazione-piatte) |
| Import logici selettivi, completi e alias statici | 0.67 | [Dettagli](../grammar.md#mira-067-import-selettivi-e-alias) |
| Firme pubbliche esplicite e inferite dei moduli | 0.68 | [Dettagli](../grammar.md#mira-068-firme-pubbliche-esplicite-e-inferite) |
| Tipi opachi monomorfi e controllo delle firme pubbliche | 0.69 | [Dettagli](../grammar.md#mira-069-tipi-opachi-monomorfi-e-controllo-delle-firme-pubbliche) |
| Tipi opachi parametrici e riferimenti pubblici annidati | 0.69.1 | [Dettagli](../grammar.md#mira-0691-tipi-opachi-parametrici) |
| Riesportazione statica con alias e identità originale | 0.70 | [Dettagli](../grammar.md#mira-070-riesportazione-statica) |
| Tree shaking conservativo checked e misure in Studio | 0.70.1 | [Dettagli](../grammar.md#mira-0701-tree-shaking-conservativo) |
| Module Explorer: dipendenze, contratti e identità | 0.71 | [Dettagli](../grammar.md#mira-071-module-explorer) |
| Verifica sperimentale di contratti indipendenti | 0.72 | [Dettagli](../grammar.md#mira-072-verifica-sperimentale-dei-contratti-indipendenti) |
| Selezione statica di provider tramite contratto | 0.73 | [Dettagli](../grammar.md#mira-073-selezione-statica-del-provider) |
| Contratti come moduli e implementazione ereditata | 0.74 | [Dettagli](../grammar.md#mira-074-contratti-come-moduli-senza-implementazione) |
| Verifica statica dei contratti senza provider | 0.75 | [Dettagli](../grammar.md#mira-075-verifica-di-contratti-senza-provider) |
| Identità nominali persistenti dei contratti | 0.76 | [Dettagli](../grammar.md#mira-076-identita-nominali-persistenti-dei-contratti) |
| Interfacce elaborate e impronte semantiche | 0.77 | [Dettagli](../grammar.md#mira-077-impronte-semantiche-delle-interfacce) |
| Confronto delle interfacce e impatto sulle dipendenze | 0.78 | [Dettagli](../grammar.md#mira-078-confronto-delle-interfacce-e-impatto-potenziale) |
| Impronte dei sorgenti letti e confronto del collegamento | 0.79 | [Dettagli](../grammar.md#mira-079-impronte-dei-sorgenti-e-collegamenti) |
| Profilazione delle fasi di compilazione checked | 0.80 | [Dettagli](../performance.md#mira-080-profilazione-della-pipeline-checked) |
| Capability host tipizzate con scope di modulo | 0.81 | [Dettagli](../grammar.md#mira-081-capability-host-con-scope-di-modulo) |
| Host Module Lab: contratti e provider nativi | 0.82 | [Dettagli](../studio.md#mira-082-host-module-lab) |
| Servizio Text portabile con adapter nativi | 0.83 | [Dettagli](../studio.md#mira-083-servizio-text) |
| Decoder JSON da contratti Mira tipizzati | 0.84 | [Dettagli](../studio.md#mira-084-json-tipizzato) |
| Decoder JSON fallibile con Result e pattern matching | 0.85 | [Dettagli](../studio.md#mira-085-json-fallibile) |
| Date civili opache con provider nativi | 0.86 | [Dettagli](../studio.md#mira-086-date-civili) |
| Persistenza testuale con provider Browser e Files | 0.87 | [Dettagli](../studio.md#mira-087-persistenza-chiave-valore) |
| Effetti HTTP GET testuali con adapter nativi | 0.88 | [Dettagli](../studio.md#mira-088-http-testuale) |
| App checked di importazione e persistenza di una lezione | 0.89 | [Dettagli](../studio.md#mira-089-importa-una-lezione) |
| Consolidamento HTTP e importazione lezione con verifica browser | 0.89.1 | [Dettagli](../studio.md#mira-0891-consolidamento-dei-servizi) |
| Uguaglianza scalare portabile con specializzazione checked | 0.89.2 | [Dettagli](../type-checker.md#mira-0892-uguaglianza-scalare-portabile) |
| Resto frazionario portabile e matrice aritmetica differenziale | 0.89.3 | [Dettagli](../type-checker.md#mira-0893-resto-numerico-e-matrice-differenziale) |
| Option e Result nominali condivisi e import di tipi nei contratti | 0.89.4 | [Dettagli](../grammar.md#mira-0894-import-selettivi-di-tipi-nei-contratti-indipendenti) |
| Storage fallibile con Option, Result ed errori nominali | 0.89.5 | [Dettagli](../studio.md#mira-0895-persistenza-fallibile) |
| Date fallibili con identità opaca ed errori nominali | 0.89.6 | [Dettagli](../studio.md#mira-0896-costruzione-e-aritmetica-date-fallibili) |
| Decoder JSON condivisi e radici logiche CLI esplicite | 0.89.7 | [Dettagli](../studio.md#mira-0897-decoder-json-consolidati) |
| Configurazione multifile e build di progetto condivisa | 0.90 | [Dettagli](../studio.md#mira-090-progetto-multifile-dichiarativo) |
| Nucleo indipendente di validazione e codec JSON tipizzati | 0.91 | [Dettagli](../studio.md#mira-091-nucleo-dati-tipizzati-indipendente) |
| Dati dichiarativi a compile time | 0.96 | [Dettagli](../declarative-contracts.md) |
| Varianti scalari nominali | 0.97 | [Dettagli](../type-representation.md#scalar-variants-097) |
| Varianti scalari nei contratti modulari | 0.97.1 | [Dettagli](../type-representation.md#modular-scalar-variants-0971) |
| Varianti con payload nativi disgiunti | 0.98 | [Dettagli](../type-representation.md#native-variants-098) |
| Record chiusi con campi opzionali | 0.99 | [Dettagli](../type-representation.md#optional-record-fields-099) |
| Accesso sicuro ai campi opzionali con Option | 0.100 | [Dettagli](../type-representation.md#safe-optional-access-0100) |
| Inferenza statica della presenza dei campi | 0.101 | [Dettagli](../type-representation.md#static-presence-inference-0101) |
| Refinement testuali a insieme finito | 0.102 | [Dettagli](../type-representation.md#text-refinements-0102) |
| Stili GUI dichiarati mediante tipi Mira | 0.103 | [Dettagli](../type-representation.md#typed-gui-styles-0103) |
| Grammatiche componibili e automi deterministici | 0.104 | [Dettagli](../type-representation.md#composable-grammars-0104) |
| Refinement testuali mediante grammatiche Mira | 0.105 | [Dettagli](../type-representation.md#grammar-refinements-0105) |
| Tutti gli stili GUI dichiarati in Mira, colori grammaticali | 0.106 | [Dettagli](../type-representation.md#grammar-powered-gui-colors-0106) |
| Refinement della cardinalità delle liste | 0.107 | [Dettagli](../type-representation.md#list-cardinality-0107) |
| Unificazione dei domini degli stili GUI | 0.108 | [Dettagli](../type-representation.md#unified-style-domains-0108) |
| Extern nativi generici e tipizzati | 0.109 | [Dettagli](../externs.md#mira-0109-extern-generici) |
| Manuali SDK offline e quickstart checked | 0.109.1 | [Dettagli](../reference/README.md#manuali-offline-nellsdk) |
| Inferenza Integer e tipi comuni numerici e strutturali | 0.110 | [Dettagli](../type-checker.md#mira-0110-numeric-migration) |

