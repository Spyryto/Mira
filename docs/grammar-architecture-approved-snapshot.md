# Mira Grammar — Specifica architetturale e piano N0.G

**Data:** 17 dicembre 2026  
**Stato:** consolidamento delle decisioni G01, G01.b, G02–G08 approvate in conversazione; dettagli implementativi e ordine dei sottoincrementi proposti per review.  
**Ambito:** libreria grammaticale, generazione del parser di Mira, introspezione, normalizzazione A→B e verifica incrementale.  
**Non è una dichiarazione di funzionalità già implementate.** Nessuna nuova sintassi è autorizzata da questo documento. Gli esempi Mira B sono fixture normative o illustrative, non risultati di esecuzione.

## G0 — Contratti, principi e fonti

I requisiti normativi sono le decisioni G approvate e le regole P/R della specifica di normalizzazione. I nomi delle API, degli schemi interni, dei moduli e dei sottoincrementi qui descritti sono tecnici e provvisori. Una scelta tecnica non può cambiare implicitamente la sintassi o la semantica approvata. Se ciò fosse necessario, presentare una proposta specifica prima di implementarla.

Fonti di riferimento:

- *Mira — Principi architetturali e linee guida di sviluppo*: compile-time first, runtime povero, semplicità, rappresentazioni canoniche, prove e misure, Studio come laboratorio effettivo.
- *Riutilizzo pragmatico e portabilità progressiva*: riusare implementazioni e capacità native; generalizzare quando motivato da casi reali.
- *Mira — Specifica normativa della normalizzazione grammaticale*, sezioni 0–20: P01–P15, R01–R06, R07.a–k. Nel documento integrato, queste sezioni precedono il presente allegato.
- Decisioni G01–G08 della conversazione di progetto.
- Repository `Spyryto/Mira`, baseline candidata storica `3158fbe1c8492ce7664534bf174e4f21cbe5717c` (PR #384). I riferimenti ai sorgenti seguenti si intendono a tale revisione, non al HEAD corrente.

**Separazione di responsabilità:** Mira Syntax stabilisce il linguaggio riconosciuto e la sua semantica; Mira Grammar costituisce l'infrastruttura per descriverlo e implementarlo. Il limite di un algoritmo non è una ragione sufficiente per cambiare il linguaggio.

Tutta la logica di progetto deve essere in Mira o generata da Mira: grammatica, analisi, rete, interprete, generatori, fixture, test, misure e componenti documentali. Riusare il bootstrap e i confini esistenti senza estendere codice host scritto a mano, salvo blocco concreto documentato, perimetro minimo, test e milestone di rimozione. API native e dipendenze indipendenti sono legittime. Preservare i percorsi applicativi e i gate di review del repository.

## G01 — Algebra grammaticale e contratti distinti

Una grammatica è un valore immutabile e ispezionabile. La composizione avviene mediante costruttori dichiarativi; l'esecuzione di una closure opaca non è la rappresentazione primaria. Conservare il contratto della grammatica regolare utilizzato dai refinement testuali, senza renderlo implicitamente ricorsivo o indebolirne le garanzie.

L'algebra concettuale per grammatiche sintattiche comprende:

```text
Pattern(T,C) = Terminal(T)
             | Sequence([Pattern(T,C)])
             | Choice([Pattern(T,C)])
             | Repeat(pattern, lower, upper)
             | Reference(C)
```

`T` descrive un terminale; `C` è l'identità di un contesto. Limiti di ripetizione validati; illimitato distinto da un limite numerico. Facoltatività come caso di ripetizione nella grammatica, con proiezione `Option` quando richiesto dai risultati. La sequenza vuota rappresenta epsilon; un'alternativa senza percorsi non riconosce nulla. Verificare che queste convenzioni siano compatibili con le operazioni esistenti prima di esporle nelle API. Non imporre una rappresentazione unica generica alla libreria regolare se non porta riuso misurabile.

I contratti devono distinguere almeno `Regular Grammar` (compilabile in macchina finita nel dominio supportato) e `Syntax Grammar` (insieme di produzioni con riferimenti). Nomi illustrativi. La futura estrazione di un nucleo comune non è prerequisito per il primo caso reale. Nessuna riscrittura preventiva del percorso NFA/DFA.

## G01.b — Recursive Transition Network (RTN)

La rete è generata dalla grammatica e non scritta manualmente per ogni produzione. Una definizione di contesto è condivisa e immutabile; uno stato è una posizione nella rete; un frame rappresenta una specifica invocazione e la sua continuazione. La ricorsione fra contesti non richiede valori ciclici.

Schema logico, indipendente da nomi e layout concreti:

```text
Network = { entryContext, contexts, states, transitions, provenance }
Context = { identity, entryState, exitState(s), resultContract }
Transition = Consume(terminal, next)
           | Epsilon(next)
           | Call(context, continuation)
           | Return
Frame = { callerContext, continuation, captures, origin, ... }
Configuration = { context, state, cursor, stack, partialResults, ... }
```

`Consume` verifica un simbolo e avanza di una posizione; `Epsilon` non consuma; `Call` salva la continuazione e attiva il contesto chiamato; `Return` consegna il risultato al chiamante, oppure conclude il riconoscimento dalla radice. Il completamento di una produzione non equivale al riconoscimento dell'intero input: il chiamante decide se richiede EOF o restituisce un cursore parziale.

Costruzione composizionale: terminale → arco; sequenza → collegamento; scelta → diramazione; ripetizione → ciclo/uscita secondo i limiti; riferimento → chiamata con stato di ritorno. Conservare l'identità delle alternative, le acquisizioni e le origini anche quando si condividono prefissi. Non sostituire le chiamate con epsilon: uno stesso stato raggiunto con continuazioni diverse non è la stessa configurazione.

Interpretazione di riferimento mediante stack esplicito, con limiti di risorse e diagnostiche. Successiva generazione di un parser specializzato. La macchina iniziale esegue soltanto reti per cui la predizione è stata validata; non è un riconoscitore generalizzato di qualunque CFG. L'eventuale interprete di grammatiche arbitrarie è fuori ambito.

Lexer e parser rimangono separati: il primo può avere modalità lessicali come stringa e commento; il secondo opera su token. Possono condividere principi e strumenti di visualizzazione. Non introdurre automaticamente uno scannerless parser. Uno stack sintattico non sostituisce le regole degli escape lessicali.

## G02 — Alfabeto e terminali

L'algoritmo generale non deve dipendere dal significato applicativo dei simboli. Distinguere il simbolo d'ingresso, il descrittore del terminale, il valore acquisito e la provenienza. Inizialmente usare i token reali del compilatore; mantenere il dominio di caratteri supportato dal riconoscitore regolare. Eventi e altri domini sono possibilità, non deliverable iniziali.

Preferire terminali descritti come dati: categoria di token, simbolo esatto, parola esatta, insieme di caratteri nel dominio supportato. Non richiedere predicati arbitrari opachi. Per l'analisi dei conflitti prevedere appartenenza, intersezione, unione, differenza e test di vuotezza per il dominio effettivamente supportato. Le operazioni devono essere esatte nel dominio dichiarato; un'operazione non decidibile o non supportata restituisce un limite esplicito, non una falsa prova di disgiunzione.

Una partizione finita delle classi rilevanti consente di analizzare alfabeti con valori illimitati (numeri, parole, stringhe) senza enumerare i valori. Ad esempio `Word("match")` è compatibile con `Word` generico, se il lexer lo rappresenta così. La partizione non riserva automaticamente parole e non spezza gli identificatori. Il valore originale e le coordinate restano disponibili per AST e documentazione.

**R01 è invariato.** `current match result` è una sequenza multiword da trattare secondo la grammatica approvata; non si può usare l'esistenza di un selettore o un tipo per spezzarla. Le regole esatte delle keyword contestuali restano un punto di formalizzazione della grammatica B, non una scelta implicita dell'alfabeto.

## G03 — Produzioni, riferimenti e ricorsione

Identità tipizzate dei contesti, inizialmente un sum type per la grammatica concreta. Riferimenti simbolici, non nomi testuali fragili o valori ciclici. La validità del tipo di un riferimento non prova l'esistenza della relativa definizione nella grammatica assemblata: occorre validare la tabella delle produzioni, la radice e l'unicità delle definizioni.

Risoluzione e indicizzazione a build-time; identità dichiarative conservate nei metadati. Indici interni deterministici per lo stesso input; non promettere stabilità numerica fra versioni. Modularità mediante insiemi di produzioni composti e validati congiuntamente; estensioni aperte dei sum type e conflitti fra plugin sono fuori ambito iniziale.

Verificare riferimenti mancanti, duplicati, raggiungibilità, produttività, nullable, avanzamento e ricorsione diretta/indiretta senza consumo. Le ricorsioni sinistre produttive sono distinguibili dai cicli improduttivi: la prima categoria può essere lecita in altri backend, ma non deve entrare nell'esecutore predittivo iniziale senza trasformazione verificata.

La rappresentazione parametrica ricorsiva va compilata e testata nel bootstrap A prima di adottarla. Se il checker non la supporta, isolare il blocker e proporre la minima soluzione coerente (eventualmente un tipo concreto tipizzato per il primo consumer); niente `Any`, coercizioni non verificate o duplicazione permanente.

## G04 — Risultati tipizzati, acquisizioni e azioni

Ogni contesto dichiara il tipo di risultato. Un terminale può conservare il valore originale; una sequenza compone prodotti, una scelta può proiettare un tipo comune o una somma, una ripetizione una lista, un facoltativo `Option`, un riferimento il tipo della produzione invocata. Le forme di prodotto e somma possono essere derivate o dichiarate esplicitamente; non si presume l'esistenza di tuple eterogenee o GADT nuove.

Capture nomina/conserva un valore, Discard lo esclude dalla proiezione semantica, non dalla provenienza o dal CST se richiesto. Aggregare acquisizioni in strutture tipizzate, rispettando ordine, arità, opzionalità e confini. Le azioni semantiche sono funzioni Mira, non stringhe JS/PHP. Verificare parametri e risultati mediante il type checker ordinario; nessun cast dinamico per nascondere una mancata compatibilità.

Due percorsi: l'interprete RTN di riferimento produce struttura sintattica ispezionabile (CST o proiezione equivalente, con origini), poi una trasformazione tipizzata; il parser specializzato può produrre direttamente il risultato richiesto. Condividere descrizioni delle acquisizioni e costruttori semantici per quanto possibile. Nessun CST obbligatorio per l'esecuzione specializzata.

Predizione separata dalle azioni: niente esecuzione durante lookahead, niente effetti speculativi, niente fallback ad altre alternative dopo un errore semantico. Azioni pure per il prototipo; il checker non garantisce ancora in generale tale purezza, quindi verificare i consumer fidati. Errori prevedibili mediante `Result`; le azioni fallibili producono una diagnostica della fase corretta. Non confondere errore grammaticale, di riconoscimento, di risoluzione e di tipo.

## G05 — Semantica delle scelte

`Choice` ha semantica non ordinata: invertire le alternative non cambia il linguaggio ammesso. Se più derivazioni comportano risultati diversi, il generatore non ne seleziona arbitrariamente una. Il conflitto di predizione non prova l'ambiguità della grammatica; l'assenza di conflitto per una strategia validata è una garanzia relativa alla classe supportata, non un algoritmo universale di decisione dell'ambiguità.

Progressione: predizione diretta; condivisione di prefissi; lookahead limitato; eventuale lookahead più esteso dopo evidenze concrete. Il primo esecutore può rifiutare i conflitti non gestiti, con produzione, alternative e prefisso discriminante o insieme in conflitto. Non introdurre backtracking generalizzato, priorità implicite, greedy implicito per risolvere conflitti o semantica PEG. Una eventuale scelta ordinata è un costruttore distinto da sottoporre a review quando emerga un caso d'uso.

Anche il proseguimento o l'uscita da una ripetizione è un punto decisionale. Un ciclo illimitato nullable deve essere rifiutato o trasformato con prova di equivalenza, non lasciato all'esecuzione. Nessuna trasformazione deve cancellare effetti semantici o molteplicità di acquisizione.

Applicazioni discorsive: riconoscere prima segmenti sintatticamente delimitati. Eventuali interpretazioni posizionali o mixfix sono risolte tramite identità dichiarate, mai attraverso l'inferenza dei tipi o il longest-match di parole. Se coesistono due identità compatibili, la diagnostica è esplicita. Per le forme non ancora normate (vedi normalizzazione §20), conservare l'incertezza e richiedere decisione, non inventare una regola di priorità.

## G06 — Analisi e specializzazione

Pipeline logica: validazione strutturale → analisi delle produzioni → costruzione RTN → specializzazione predittiva → esecuzione o generazione. Le rappresentazioni possono essere condivise; non imporre un nuovo tipo per ogni passaggio. Le analisi sono dati interrogabili da Docs, Studio e test, non informazioni ricostruite separatamente dai consumer.

Analisi iniziali:

| Proprietà | Strategia / invariante |
|---|---|
| Raggiungibilità | Traversata del grafo dei riferimenti a partire dalla radice |
| Produttività | Punto fisso: esistenza di una derivazione finita |
| Nullable | Punto fisso a partire da false; sequenze, scelte, riferimenti e minimi di ripetizione |
| FIRST | Propagazione di insiemi finiti di classi di simboli; attraversare prefissi nullable |
| FOLLOW | Propagare FIRST dei suffissi e FOLLOW dei chiamanti se il suffisso è nullable; EOF alla radice |
| Consumo minimo | Minimo delle alternative, somma delle sequenze, moltiplicazione per il limite inferiore; infinito per impossibilità, con aritmetica sicura |
| Ricorsione senza consumo | Grafo delle chiamate raggiungibili prima di consumare input, incluse produzioni nullable; analisi dei cicli |
| Decisione predittiva | Insiemi PREDICT con FIRST e continuazioni/FOLLOW per alternative nullable; verificare anche la scelta entra/esci dei cicli |

Le definizioni devono rispettare l'alfabeto concreto, distinguendo EOF da un token consumabile. Usare worklist o punto fisso semplice secondo le esigenze, con terminazione dimostrabile per il dominio finito; eventuale budget esaurito significa analisi incompleta, non grammatica valida. I simboli attesi in un dato frame possono essere più precisi del FOLLOW globale grazie alla continuazione concreta.

Fattorizzazione: condividere prefissi comuni senza cancellare identità di produzione, capture, ordine e azioni. Prima implementare casi strutturalmente equivalenti; non unificare due chiamate con contratti semantici differenti solo perché riconoscono lo stesso linguaggio. Emettere mappe di provenienza dalla rete specializzata alle produzioni originali.

Riutilizzare Thompson, chiusura epsilon, move e insiemi canonici nei sottoproblemi realmente regolari. Non applicare la determinizzazione NFA→DFA a una RTN intera ignorando lo stack, e non fondere percorsi con capture non equivalenti. Riutilizzare codice solo dopo verifica degli invarianti; i moduli esistenti sono specifici per ASCII e per DFA limitati. Un confronto di LOC o una somiglianza algoritmica non dimostra il riuso.

La prima strategia è LL(1), eventualmente dopo fattorizzazione. Lookahead limitato superiore a uno soltanto per un conflitto concreto; LR, GLR, PEG e predizione adattiva rimangono valutazioni future. Le catene di operatori potranno essere specializzate in cicli/fold o tramite primitive di precedenza esistenti: la tabella normativa B resta l'unica fonte della precedenza.

## G07 — Generazione strutturale del parser

La RTN validata può essere interpretata o trasformata in funzioni Mira specializzate. `Consume` diventa controllo e avanzamento; `Call` invocazione; `Return` restituzione; decisioni predittive diventano condizionali; ripetizioni diventano cicli o ricorsione verificata; capture diventano binding; azioni semantiche invocazioni tipizzate. Stack nativo o esplicito in base alle capacità e ai limiti del target, da misurare. Nessun requisito di dispatch dinamico o di conservare la grammatica nel parser Fast se non necessario.

Fonte della generazione: AST Mira strutturale, non concatenazione manuale di frammenti di codice. Nomi sintetici igienici, identità distinte dalle etichette di stampa. Il type checker deve controllare il programma generato; non saltare risoluzione o controlli. Riutilizzare `Result`, le primitive di composizione, il Compiler API e gli emitter canonici.

**Blocker noto alla baseline:** `Compiler / Expression` espone l'algebra strutturale di espressioni; il confine inverso e l'emissione C2.5a/b supportano soltanto il sottoinsieme chiuso ammesso, non interi programmi con dichiarazioni, binding e funzioni ricorsive. Verificare lo stato reale prima di generare. Estendere incrementalmente il confine nel percorso di self-hosting; se necessario, usare un printer strutturale Mira come adattatore temporaneo di build. Il printer emette la grammatica A quando il compilatore è ancora A; il sorgente generato è un artefatto, non una seconda implementazione manuale. Nessun round-trip testuale obbligatorio tra passaggi interni. Rimuovere l'adattatore quando il programma AST completo è accettato dalla pipeline. Non attendere Mira Meta completo per il primo esperimento.

I due backend devono preservare esito, cursore finale, struttura semantica, ordine delle acquisizioni, diagnostica e origini secondo contratti espliciti. La verifica differenziale non sostituisce fixture indipendenti: un errore comune di grammatica o rete può essere replicato da entrambi. Misurare separatamente generazione, compilazione ed esecuzione, non presumere speedup o zero cost.

## G08 — Diagnostica, provenienza e introspezione

Modalità concettuali Fast, Diagnostic, Interactive e Trace, ottenute dalla stessa infrastruttura. Prima definire un unico contratto rigoroso e un'esecuzione tracciabile; derivare le specializzazioni quando utili. Fast conserva la diagnostica essenziale; non eliminare le informazioni obbligatorie del compilatore. L'editor non introduce una seconda grammatica.

La diagnostica strutturata comprende fase, codice/motivo, simbolo effettivo o EOF, insieme dei terminali attesi, span, contesto e continuazione pertinente; quando noto, origine dell'apertura di un delimitatore e correzione candidata. Le correzioni sono suggerimenti, non interpretazioni normative. La CLI e Studio proiettano lo stesso contratto con presentazioni differenti.

Un snapshot informativo contiene posizione, contesti attivi, simboli attesi e delimitatori aperti. Uno stato riavviabile richiede anche cursor/source revision, continuazioni, acquisizioni parziali e invarianti di validità. Non promettere ripresa del parsing da snapshot incompleti. Traccia opzionale di Consume, Call, Return, Epsilon e decisioni; evitare di materializzarla nel parser ordinario se non richiesta.

Parsing incompleto: distinguere successo, errore e prefisso incompleto in modalità Interactive. Un EOF inatteso non equivale a successo; la compilazione rigorosa deve rifiutare strutture mancanti. Recupero futuro mediante inserimento, cancellazione, sostituzione e sincronizzazione, con budget, avanzamento, provenienza dei token sintetici e diagnostica persistente. Un risultato recuperato non è emettibile come programma valido. Se il recupero non è ancora implementato, dichiararlo; il primo slice richiede diagnostica del prefisso, non un IDE incrementale completo.

Provenienza lessicale (lexeme, span), sintattica (produzioni e token), semantica (nodi e binding), trasformazionale (origini di nodi generati/migrati). Riutilizzare `Source Anchor`, origini per occorrenza e identità del Compiler API; evitare una seconda convenzione di coordinate. Verificare equivalenza JS/PHP per newline, Unicode, EOF e intervalli vuoti, sulla base del contratto lexer reale. Nessuna perdita di commenti o parentesi disambiguanti nel migratore: conservare CST o metadati sufficienti.

L'autocompletamento sintattico deriva dai terminali ammissibili; quello semantico deriva dai nomi, scope, tipi e firme. Le informazioni semantiche migliorano i suggerimenti, non la segmentazione multiword. Parsing incrementale e editing strutturale sono evoluzioni successive: richiedono invalidazione, identità delle regioni e verifica di equivalenza con full parse. Nessuna garanzia dedotta dal solo stack dei contesti.

## Integrazione con la normalizzazione A→B

La specifica P/R resta normativa per il linguaggio. La nuova algebra grammaticale deve rappresentarne le strutture prima del lowering, senza modificare l'AST canonico più del necessario.

| Decisione syntax | Responsabilità della grammatica e del frontend |
|---|---|
| R01 | Riconoscere sequenze di parole intere e delimitatori; separare risoluzione |
| R02/P03–05 | Conservare parentesi, placeholder e confine dello scope; desugar dopo riconoscimento |
| R03/P06–07 | Distinguere firme, dichiarazioni, identità del selettore e parametri |
| R04/R06 | Riconoscere catene e preservare ordine; verificare monotonia e lowering lazy |
| R07.a/d | Distinguere nullary postfix, raggruppamento/sezione, gruppi vuoti/unitari/multipli |
| R07.b/c/e/h/i | Preservare segmenti e label; binding statico dei rest e tipi funzionali |
| R07.f/g/j | Spread e pipeline contestuali, gruppo vs valore, cardinalità dimostrata |
| R07.k | Preservare delimitatori disambiguanti, segnalare conflitti fra identità |
| P11–15 | Costruttori, match e if; laziness e tipizzazione in fasi proprie |
| R05 | AST(A)→AST(B)→printer(B), round-trip e convergenza del bootstrap |

La grammatica A è un riferimento congelato: conservare il compilatore/lexer/parser e gli artefatti necessari, senza mantenere due implementazioni in evoluzione. La nuova infrastruttura viene scritta inizialmente in Mira A. Il parser B può riconoscere sorgenti B prima che il compilatore sia in grado di compilare se stesso in B; non confondere queste milestone. Migrare solo dopo aver verificato una capacità sufficiente del printer, del checker e degli emitter. Confrontare semantica e trace di effetti su JS/PHP; non imporre uguaglianza degli AST fra forme deliberatamente cambiate. Verificare poi convergenza B→B secondo artefatti e invarianti deterministici espliciti.

La normalizzazione non autorizza modifiche arbitrarie a keyword contestuali, forme mixfix non coperte, frontiera fixed/rest con spread dinamico, pattern match o altre questioni aperte. Le API illustrative G non costituiscono nuove sintassi.

## N0.G — Esperimento verticale e piano incrementale proposto

### Gate N0: baseline e specifica

Prima di N0.G: verificare HEAD e stato delle PR, congelare un commit effettivamente verde, registrare i workflow e gli artefatti reali; predisporre branch dedicato con base dichiarata, fixture indipendenti, harness differenziale riusabile e documentazione. La candidata storica è `3158fbe` (PR #384, Mira 0.108). Nell'audit precedente risultavano cinque workflow riusciti, 326 test statici e 19 dogfood; preview pubblicata non verificata (deploy skipped). Queste sono evidenze storiche, non una verifica di questa redazione. Il branch Meta #386 era separato e presentava un errore successivo; non renderlo prerequisito né integrarlo silenziosamente.

### N0.G1 — Primo consumer e algebra

Formalizzare soltanto il sottoinsieme parentetico: riconoscere espressioni atomiche e annidate nel dominio dei token reali, separando la forma parentetica dal contesto applicativo. Definire riferimenti tipizzati e capture minime. Verificare bootstrap A, contratto regolare invariato, riferimenti mancanti/duplicati e dominio dei terminali. Documentare eventuali blocchi del type checker prima di ampliare il progetto. Mira Docs: vista reale della grammatica e delle identità delle produzioni.

### N0.G2 — Analisi, fattorizzazione e RTN

Implementare in Mira le analisi G06 strettamente necessarie, generazione RTN, invariante di stack e decisioni LL(1). Testare terminali sovrapposti, prefissi comuni, nullable, ripetizioni e cicli ricorsivi senza consumo. Verificare che le reti generate non confondano alternative semantiche. Costruire un interprete con budget e diagnosi; confrontarlo con fixture normative indipendenti. Mira Docs: rete originale/specializzata e risultati reali dell'analizzatore.

### N0.G3 — Forme parentetiche e risultati

Collegare la rete ai lettori di espressioni/token esistenti dove il contratto è compatibile, preservando il confine di versione. Il sottoinsieme deve distinguere parentesi di una sola espressione, gruppi espliciti vuoti/unitari/multipli, parentesi annidate e postfix nullario `()` nel contesto corretto. La virgola interna a lista/record/parentesi annidate non modifica la categoria esterna. Gestire la struttura dei placeholder in questo slice senza anticipare l'intero desugaring; il supporto completo alle sezioni e allo spread verrà nei rispettivi incrementi se non già disponibile. Nessun nuovo parser manuale delle forme scelte. Mira Docs: Context Stack / Result Inspector con dati reali.

### N0.G4 — Generazione tipizzata

Generare strutturalmente un parser equivalente, inizialmente per il sottoinsieme G3. Riutilizzare i costruttori AST e verificare la compilazione JS/PHP. Se l'API di programmi completi non è disponibile, esplicitare il blocker e dimostrare la più piccola generazione possibile; l'adattatore printer temporaneo è ammesso secondo G07. L'esperimento non si dichiara completato se manca il percorso specializzato: riportare successo parziale del riferimento e gate ancora aperto. Mira Docs: codice effettivamente generato e risultati verificati; nessun output simulato.

### N0.G5 — Diagnostica, prove e decisione go/no-go

Verificare errori e prefissi, equivalenza della rete e del parser generato, benchmark separati e sentinelle applicative. Documentare difetti e alternative. Esito: proseguire con il backend predittivo per N1–N9 se il costo/beneficio è adeguato; oppure circoscrivere il backend e proporre rimedi ai conflitti dimostrati. Non bloccare indefinitamente self-hosting o percorsi applicativi per inseguire la generalizzazione. Qualsiasi fallback manuale va dichiarato come limite temporaneo, non come successo del generatore.

### Matrice minima del prototipo

I frammenti sotto sono fixture per il riconoscimento nel contesto indicato, non necessariamente programmi completi ben tipizzati. Ogni test eseguibile costruito a partire da queste fixture includerà almeno un identificatore multiword. I test delle sole forme interne sono distinti dai test di binding e compilazione.

| ID | Input / scenario | Risultato atteso |
|---|---|---|
| G-P01 | `format name (current person);` | argomento singolo delimitato, non gruppo |
| G-P02 | `process values (,);` | gruppo vuoto, non nullary |
| G-P03 | `process values (total hours,);` | gruppo unitario |
| G-P04 | `process matrix (total hours, hourly rate);` | gruppo multiplo, non due argomenti fissi |
| G-P05 | `format name ((current person));` | annidamento, un argomento |
| G-P06 | `process values ([total hours, hourly rate]);` | virgola interna alla lista, non gruppo esterno |
| G-P07 | `format name ("hello, world");` | virgola interna al token Text, non gruppo |
| G-P08 | `get current handler () 10;` | invocazione nullaria postfissa seguita da argomento, non gruppo |
| G-P09 | `get current handler! 10;` | stessa struttura semantica di G-P08, origine distinta |
| G-P10 | `transform values (_ + hourly rate);` | confine del blocco implicito conservato; lowering completo in N3 se differito |
| G-P11 | `calculate fee (total hours,` | prefisso incompleto, continuazioni contestuali; rifiuto in modalità rigorosa |
| G-P12 | `calculate fee (total hours];` | chiusura incompatibile e span corretto |
| G-P13 | `calculate fee (total hours,, hourly rate);` | virgola inattesa |
| G-P14 | `calculate fee (total hours;` | chiusura mancante, nessun AST emettibile |
| G-P15 | `format name (current person) trailing words;` | conservare il confine della produzione e segmenti residui; nessuna decisione per tipi |
| G-A01 | produzione referenziata non definita | errore di validazione prima dell'esecuzione |
| G-A02 | due definizioni della stessa identità | errore esplicito |
| G-A03 | due terminali sovrapposti | conflitto o decisione validata da continuazione, mai priorità implicita |
| G-A04 | ricorsione senza consumo | diagnostica del ciclo, non hang |
| G-A05 | repeat illimitato nullable | diagnostica di avanzamento |
| G-A06 | permutazione Choice disgiunte | stesso esito e valore semantico, salvo metadati non semantici |
| G-A07 | prefissi comuni con capture distinte | preservazione dei risultati dopo fattorizzazione |
| G-A08 | terminale impossibile | transizione non percorribile / diagnostica secondo contratto |
| G-A09 | EOF residuo dopo successo locale | rifiuto se richiesta accettazione completa |
| G-A10 | budget insufficiente | risultato esplicito di limite, mai successo o ambiguità inventata |
| G-D01 | input con Unicode in stringa e CRLF | coordinate coerenti con il lexer su JS/PHP |
| G-D02 | nested contexts con delimitatori diversi | attese contestuali e ritorni corretti |
| G-D03 | diagnostica e trace attivate/disattivate | stessa accettazione e risultato, diagnostica essenziale invariata |

Estendere con proprietà su input generati con profondità e lunghezza limitate: accettazione, rifiuto, equivalenza dei cursori e delle proiezioni, conservazione delle origini, permutazione delle alternative quando disgiunte; generare anche input malformati. Non generare soltanto casi positivi dalla grammatica stessa. Test di caso particolare con commenti e placeholder/scoping nella fase corrispondente. Non attribuire al prototipo il supporto completo di tutte le fixture P/R.

### Integrazione N1–N9

| Incremento | Focus e isola dinamica Docs |
|---|---|
| N1 | R01, lexer e delimitatori — Name & Token Lab |
| N2 | Precedenza e nullary postfix — Precedence Lab |
| N3 | Blocchi, sezioni, applicazione n-aria — Section Lab |
| N4 | Gruppi e rest — Argument Binding Lab |
| N5 | Spread, pipeline, cardinalità — Spread Lab |
| N6 | Firme, tipi, mixfix — Type System Lab |
| N7 | Confronti concatenati e ordine — Evaluation Lab |
| N8 | Costruttori, match e forme lazy — Pattern Matching Lab |
| N9 | Printer B, migrazione di massa, self-hosting e convergenza — Migration Lab |

Questa sequenza è la roadmap concordata, con N0.G inserito dopo la baseline e prima dell'adozione progressiva. N0.G può anticipare una struttura necessaria al prototipo ma non certifica l'intera feature N2/N3/N4. Il printer si sviluppa incrementalmente, non solo in N9. Ogni incremento deve mantenere i sentinella applicativi e la possibilità di review.

## Riutilizzo concreto da verificare

| Modulo o risorsa alla baseline | Uso candidato e limite |
|---|---|
| `lib/grammar.mira` | API e algebra regolare esistente; preservare contratti |
| `Compiler / Grammar NFA` | Thompson; grafo tipizzato ASCII e limiti espliciti, non RTN completa |
| `Compiler / Grammar Closure` | chiusura e move, solo per sottoproblemi compatibili |
| `Compiler / Grammar Determinization` | subset construction; non generalizzare senza stack |
| `Compiler / Grammar Machine` | DFA, trace, accessi nativi tipizzati |
| `Compiler / Expression`, `Compiler / Type` | algebra AST e tipi, fold/rewrite |
| `Compiler / Primary Expression`, `Field Application`, `Expression Precedence`, `Expression Operators` | lettori correnti e policy da confrontare/riusare senza congelare errori A in B |
| `Compiler / Parsed Bodies`, `Name Resolution` | proiezioni, origine e identità; distinguere annotazioni da tipi inferiti |
| `Compiler / Numeric Interval` | prove di cardinalità per gli incrementi spread/rest |
| `Data / Outcome` | Result, Option e composizione; evitare propagazione duplicata |
| `Compiler / Round Trip` e bridge esistente | confine di espressioni chiuse, da estendere per programmi completi |
| `lib/doc-static.mira`, `lib/doc.mira`, `docs/mira-doc/` | componenti, documenti e isole effettive |
| `scripts/build-docs.mjs`, `scripts/doc-static-host.mjs`, `scripts/doc-measurements.mjs` | pipeline esistente e provenienza misure; logica host transitoria, non duplicare |
| `test/dogfood.test.mjs` e suite esistenti | trasporto e regressioni; nuove fixture e algoritmi di test in Mira |

Questi sono candidati di riuso, non un impegno a estrarre tutti i moduli né una misurazione di riuso già effettuata. Riferimento: `https://github.com/Spyryto/Mira/tree/3158fbe1c8492ce7664534bf174e4f21cbe5717c`.

## Mira Docs, Studio e criteri di verifica

Ogni incremento ha almeno una sezione/isola funzionante, compilata tramite la pipeline reale, con esempi modificabili ove appropriato. Le viste devono leggere Grammar Analysis, RTN, trace, diagnostica e codice dal compilatore effettivo; non ricreare una grammatica in JS per la UI. Distinguere profilo ufficiale A, profilo B sperimentale, fixture normativa e modalità recuperata. Riutilizzare GUI e Doc Component; rispettare le istruzioni UI del repository. Mostrare codice Mira e target JS/PHP, ma distinguere emissione PHP da esecuzione PHP reale. Non affermare che l'isola esegua PHP se il browser mostra solo il sorgente emesso.

Criteri misurabili per N0.G: revisioni, versione, target/runtime, input e quantità di token, modalità, warmup/campioni, ambiente e unità dichiarati. Tempo di analisi/generazione della grammatica, tempo di compilazione del parser, tempo di parsing escluso trasporto, throughput token/s, memoria/allocazioni dove misurabili, dimensione del codice e dei dati inclusi, LOC manuali vs generati per scope omogeneo. Misurare validi, non validi, annidati e prefissi comuni; riportare mediane e dispersione. Non inferire costo runtime PHP da tempi di trasporto o dal solo emitter JS. Nessun nuovo filone di profiling della frontiera Haxe/Mira se non blocca un passo. Definire regressioni significative rispetto ai dati osservati, non una soglia inventata prima delle misure.

Gate per ogni PR: test positivi/negativi indipendenti, equivalenza su JS/PHP dei comportamenti applicabili, origini e diagnostica, suite di regressione esistenti, self-hosting secondo stato reale, sentinella GUI con persistenza, full-stack DB/remoting, lifecycle/failure e Studio/Docs. CI applicabile completamente verde sulla revisione esatta, preview revision-specific verificata secondo workflow quando richiesta, review dell'utente prima del merge. Una CI verde non dimostra copertura di ciò che non viene eseguito. Registrare link ai run, artefatti e limiti. Nessun merge automatico.

## Decisioni aperte e criterio di arresto

Restano da verificare: supporto bootstrap ai sum parametrici ricorsivi; rappresentazione delle azioni eterogenee e generazione delle firme; riuso effettivo NFA/DFA senza perdita delle capture; sufficienza della predizione sulla grammatica B; supporto del Compiler API a programmi interi; coordinate cross-target; costi di stack, memoria e runtime. La prova della piena grammatica B, lexer generato completo, PEG/LR, recovery avanzato, parser incrementale e sistema Meta generalizzato non sono requisiti di N0.G1.

Se il prototipo mostra un limite: riportare fixture minima, classe del problema, componente responsabile, alternative coerenti e costo; non modificare P/R o allargare lo scope automaticamente. Se il costo del percorso generato è sproporzionato, mantenere il risultato di ricerca e chiedere una decisione sulla continuazione. Le specifiche non sono test passati.

**Stato della presente redazione:** nessuna modifica al repository, nessuna nuova CI, nessun nuovo benchmark, nessuna preview verificata. I dettagli dei sottoincrementi N0.G1–G5, dei nomi interni e della matrice supplementare sono proposte tecniche per attuare le decisioni approvate; non costituiscono nuove regole di sintassi. Il prossimo intervento è N0, con verifica della base e commit documentale su branch dedicato prima dell'esperimento.
