# Mira — Quaderno di progettazione

Questo quaderno raccoglie decisioni e proposte delle discussioni sul linguaggio. Non è una specifica eseguibile. Le indicazioni di stato distinguono ciò che è verificato dalla direzione concordata e dagli aspetti ancora aperti.

## Principi — direzione concordata

Un linguaggio ricco con un runtime povero. Spostare a compile time le decisioni che possono essere prese correttamente, senza aumentare inutilmente la complessità del compilatore. La ricchezza sintattica, la tipizzazione e l'analisi statica non devono obbligare a portare nel programma generato parser, tabelle grammaticali, wrapper nominali o dispatch dinamico evitabile.

Preferire primitive componibili, rappresentazioni canoniche, API piccole, disaccoppiamento e rappresentazioni native dei target JS/PHP. Eleganza non significa minimalismo assoluto: introdurre complessità quando utile e motivarla. Verificare correttezza e costo con CI e benchmark (compilazione, throughput, esecuzione, dimensioni del codice e del runtime, memoria e DOM). Non promettere costo zero senza misure. Prima della 1.0 documentare eventuali incompatibilità senza sacrificare buone scelte architetturali.

## Mira come unica fonte implementativa (8 dicembre 2026)

Decisione dell'autore: **scrivere tutto in Mira oppure generarlo da Mira**, a partire da Mira Compiler API. Non è più una preferenza Mira-first. Vale per compilatore, trasformazioni, libreria standard Core/Soil e binding, Studio, Mira Docs, GUI, SDK, CLI, build, generatori, adapter, test e benchmark. I sorgenti Mira sono autorevoli; gli artefatti JS/PHP/Haxe/HTML/CSS/JSON generati non sono implementazioni parallele da modificare manualmente. Le direttive editoriali e i formati esterni obbligatori restano documenti/configurazioni, non un'eccezione per nascondervi logica.

### Riutilizzo nativo e debito transitorio

Riutilizzare primitive e librerie del target non significa conservare codice applicativo scritto a mano nel target. JSON.parse/json_decode, SQLite/PDO, regex, DOM e librerie terze restano utilizzabili senza riscriverne gli internals. Portabilità progressiva: un modulo Mira può essere specifico del target. La libreria standard deve essere interamente Mira, compresi i binding. Extern tipizzati e provider statici sono strumenti di interoperabilità, non licenza di spostare algoritmi o policy in stringhe JS/PHP. Un generatore scritto in Mira può naturalmente emettere codice nativo; la logica di generazione e le regole devono essere Mira. Distinguere il codice generato da un semplice blocco di codice host scritto a mano dentro un file .mira.

Il codice Haxe/JS/PHP esistente costituisce un debito di migrazione per l'implementazione di progetto, non per le dipendenze native esterne. Mantenere bootstrap, confini ABI e trust boundary indispensabili finché serve, senza indebolire le verifiche di sicurezza. Ogni nuovo residuo richiede ostacolo concreto, perimetro minimo, motivazione, test e tappa di eliminazione; migliorare prima il linguaggio o l'interoperabilità quando ragionevole. Non introdurre una VM o una libreria portabile duplicata per principio. Nessuna riscrittura monolitica: main resta utilizzabile.

### Primo progetto: Mira Compiler API

Baseline ispezionata: Mira 0.108; il compilatore è scritto in Haxe (src/mira), non in JavaScript. Bridge.hx espone a Studio token, AST, check, compilazione, scope, specializzazione, interfacce, moduli, riferimenti, dati costanti e grammatiche. Sono API orientate all'host JS e in parte serializzate; non equivalgono a una API Mira bidirezionale, né a un sistema di plugin o macro già funzionante.

| Tappa | Deliverable | Accettazione |
|---|---|---|
| C1 — Compiler API | Contratti Mira checked e modello canonico minimo di token, posizioni, diagnostica e AST; provider bootstrap Haxe con binding dichiarati in Mira | Prima API di tokenizzazione invocata da un vero consumer Mira; parità con il lexer reale, errori e coordinate; nessun lexer parallelo. Esplicitare disponibilità per target e costo del confine |
| C2 — AST Toolkit | Tipi somma ricorsivi, costruttori, fold/map/visit e riscritture in Mira | Fedeltà dei nodi, identità e origini; fixture per tutti i nodi del perimetro; accesso e costruzione tipizzati |
| C3 — Compiler Passes | Confine bidirezionale per una fase esplicita della pipeline; validazione dell'AST/IR modificato e compilazione senza reparse del testo | Un pass Mira fidato eseguito dal compilatore Haxe, output verificato JS/PHP, diagnostica e invarianti conservate; misurare conversioni e tempi |
| C4 — Trasformazioni | Migrare un pass alla volta (alias, forwarders/tree shaking, specializzazione, generatori JSON/RPC/GUI secondo dipendenze) | Test semantici indipendenti e confronto con riferimento, prestazioni e memoria; un solo pass autorevole in produzione dopo migrazione |
| C5 — Metaprogrammazione | Generalizzare le API utili in macro/DSL/trasformatori Mira a compile time | Fasi, igiene, scope, tipi, diagnostica, determinismo, effetti e accesso alle risorse espliciti; separare pass interni fidati e macro utente |
| C6 — Self-hosting | Migrare lexer, parser, resolver, checker, emitter e toolchain rimanenti | Compilatore Mira compila se stesso; stage 0 Haxe, stage 1 Mira generato, stage 2 ricompilato; verifica convergenza di artefatti normalizzati se deterministici, equivalenza semantica e test JS/PHP |

Le tappe sono direzione e criteri proposti, non funzionalità implementate o scadenze. C1 parte dalla superficie minima realmente usata, senza inventare ABI universale. Definire in Mira i contratti e le rappresentazioni prima dei provider; verificare compatibilità di enum Haxe, tipi Mira, riferimenti, diagnostica e rappresentazioni native. Il bridge di lettura non basta: per le trasformazioni servono costruttori, accesso ai tipi/simboli, punti di inserimento, validazione e ingresso diretto AST/IR. Evitare serializzazione JSON per ogni pass se non necessaria. Non imporre una seconda IR soltanto per la migrazione. L'API pubblica può essere più stabile della rappresentazione interna.

### C1.1 — primo contratto lessicale candidato

[Compiler API](../lib/compiler/README.md): tipi strutturali Mira Compiler Token e Lexer Diagnostic, contratto tokenize: -> Result, provider Haxe Lexer con extern JS di una sola espressione. Il consumer examples/compiler-api/App.mira usa match e collect per ispezionare i token. Bridge.lexRecords proietta direttamente token e diagnostica del vero Lexer, senza JSON; il piccolo confine Haxe è temporaneo (rimozione C6 o generazione precedente). Perimetro JS fidato, PHP rifiutato; coordinate 1-based UTF-16, End incluso, primo errore. Test/dogfood confronta la proiezione storica e fixture indipendenti in Mira, con misura end-to-end esplorativa e byte emessi. Non è ancora AST Toolkit o self-hosting, CI e misure da verificare. Prossimo incremento dopo verifica: uso del contratto in un consumer reale di Studio o API AST, senza secondo lexer né serializzazione ad ogni pass.

### C2.1 — algebra costruttiva e AST Toolkit (verificato)

C1.1 verificato 5/5 alla revisione 074a534, run Studio 48167137360. La fixture usa predicati con tipo concreto e costanti Integer: l'inferenza originaria del predicato higher-order non bastava; registrare il caso per Mira Static senza indebolire le coordinate. Campione lessicale 0,16464011 ms legacy JSON vs 0,06810299 ms Mira record, 2704 byte JS; confronto end-to-end di un singolo run.

Il primo modello [Compiler / Expression](../lib/compiler/README.md) è una somma ricorsiva Mira con 12 alternative costruttive del sottoinsieme Expr Haxe, senza nuovo codice host. Figli immediati, map a un livello, fold generico preorder e rewrite postorder sono implementati in Mira. Le fixture Mira e il runner esistente verificano JS/PHP, struttura, ordine e tipi; CI da verificare. Il modello non è ancora l'AST del parser reale, non rappresenta tutte le alternative né origini o identità semantica: non può entrare nella pipeline. Il prossimo incremento proietta i nodi reali supportati, estende fedeltà e diagnostica; nessuna duplicazione del parser e nessuna nuova IR obbligatoria.

**Esigenza concreta Mira Static (TYPE-09):** i test C2.1 hanno prima esposto l'annotazione T nel blocco annidato, poi il rifiuto esplicito di funzioni generiche ricorsive. Il candidato abilita solo la ricorsione diretta monomorfa riusando la firma rigida attiva nel checker bootstrap; chiamate esterne indipendenti dopo generalizzazione. Nessun cambio di tipo nella ricorsione, nessuna mutua ricorsione generica, nessuna garanzia di terminazione. Test di linguaggio e consumer AST su JS/PHP, CI da verificare; il gate Haxe residuo segue la migrazione C6.

C2.1 e ricorsione generica diretta monomorfa verificati: revisione 3e08c33, CI 5/5, Studio 48177707023.

### C2.2 — proiezione dei corpi risolti (candidato)

Compiler / Parser e Compiler / Parsed Bodies dichiarano il contratto Mira; provider Haxe Parser con un extern JS diretto. Bridge.parseBodies richiama Compiler.parse una volta e converte le 12 forme supportate senza JSON, scartando l'intero risultato con diagnostica unsupported_ast se una forma non è rappresentabile. Consumer Mira effettua fold e rewrite di letterali su sorgente reale. Perimetro sorgente senza resolver/host forniti, nessun type check, solo corpi e ancore delle dichiarazioni; non ancora origini per nodo, tipi o identità di binding. Nessun pass di produzione e nessun percorso inverso. Il confine Haxe è conversione ABI temporanea (C6 o generazione precedente); tutte le trasformazioni del consumer sono Mira. Fixture Mira, test indipendenti e misure esplorative in dogfood; CI da verificare.

### C2.3a — forme sintattiche aggiuntive (verificato)

C2.2 verificato 5/5 su ea56026, Studio 48267399692. La proiezione conserva l'associatività da sinistra a destra; corretto il golden, non il parser. C2.3a amplia Compiler Expression da 12 a 20 alternative (19/27 forme Haxe, Apply divisa in due), con record ordinati key/value, Steps, Local, FieldAccessor, FieldSection, OperatorSection, Section e Placeholder. Traversal e rewrite e consumer in Mira; proiezione Haxe temporanea al solo confine ABI. Test costruttivi JS/PHP, struttura dei corpi reali e rifiuto atomico di Validate annidata; CI da verificare. Tipi semantici, host, Match, origini per nodo e identità restano fuori; non ancora un AST idoneo a pass bidirezionali.

C2.3a verificato 5/5 su d0d65fe (Studio 48274242484).

### C2.3b — match e riferimenti host (verificato)

Quattro nuove forme senza payload Type Haxe: AstMatch, AstHostRef, AstHostCall, AstHostSection. 24 costruttori Mira per 23/27 forme Haxe. Match conserva input e coppie tag/handler ordinate, non è ancora checked. Nuovo parse bodies:with host: con liste dei nomi per la sola risoluzione; nessuna concessione di extern, accesso a callable runtime o nuova authority. Provider, contratti, fold e rewrite Mira; bridge Haxe limitato ad ABI e costruzione HostEnvironment, da migrare in C6 o generare prima. Fixture JS/PHP e parser JS, controlli negativi, CI da verificare. Restano OptionalFieldGet, Validate, ValidateResult e Variant: richiedono un modello Type fedele, non una stringa sostitutiva. Origini per nodo e identità ancora mancanti, nessun pass di produzione.

C2.3b verificato 5/5 su 8aa4577 (Studio 48275822495).

### C2.3c.1 — algebra costruttiva Compiler Type (verificato)

19 costruttori Mira per 18/19 alternative Type Haxe (RecordType diviso aperto/chiuso). Riferimenti a somme finite con chiave dichiarativa esplicita e argomenti; futuro registro deve preservare identità e condivisione delle dichiarazioni Haxe, non inferirle dal nome. Intervalli con estremi espliciti, scelte testuali, strutture e firme. GrammarMachine non ancora rappresentata; nessuna validazione semantica, proiezione reale o inferenza. Children e fold preorder Mira, fixture JS/PHP e negativi, nessun nuovo Haxe. CI da verificare. Prossimo passo: proiezione Type con registro e completamento Expr per i tipi supportati, poi grammatiche e origini.

C2.3c.1 verificato 5/5 su d7811bc (Studio 48280011353).

### C2.3c.2 — proiezione Type per Validate (verificato)

AstValidate conserva input, tipo richiesto e due handler. Traversal e rewrite Mira preservano il tipo; TypeProjection.hx converte i Type non-somma/non-grammaticali al confine ABI temporaneo, senza JSON. Fixture Mira JS/PHP e test del parser JS per Number, refinement numerico nominale, scelte testuali e cardinalità lista; copertura del converter non esaustiva. CI da verificare. 24/27 forme Expr Haxe rappresentate, 25 costruttori Mira. Somme e grammatiche restano esplicitamente rifiutate: TypeTemplates.apply può copiare mappe mentre SumReference conserva il template condiviso, quindi separare identità nominale e template/istanza in un registro contestuale prima delle tre forme Expr residue. Origini per nodo e pass bidirezionali ancora mancanti. Nessuna nuova logica del checker.

C2.3c.2 verificato 5/5 su 0267203 (Studio 48281428944).

### C2.3c.3 — somme contestuali e forme Expr residue (verificato)

Parsed Projection conserva corpi e registro Compiler Sum Map; parse bodies: rifiuta in Mira una proiezione che perderebbe il registro. TypeProjection riserva una chiave per identità di mappa Haxe prima dei payload, locale alla proiezione; CtSumReference non espande il template. Nome canonico e chiave mappa restano distinti, anche per istanze dello stesso nominale. AstOptionalFieldGet, AstValidateResult, AstVariant e AstVariantNullary portano il modello a 29 costruttori per 27 forme Expr; grammatica e metadati delle dichiarazioni non ancora completi. Traversal e rewrite in Mira, adattamento ABI Haxe temporaneo, test costruttivi JS/PHP e parser JS, CI da verificare. Nessun checker o pass bidirezionale.

C2.3c.3 verificato 5/5 su 1c81ca5 (Studio 48283492950).

### C2.3c.4 — GrammarMachine (verificato)

CtGrammarRefined con Compiler Grammar Machine (rows, accepting, nfaStates) completa le alternative costruttive Type: 20 costruttori per 19 forme Haxe. Proiezione dei dati reali, copie delle tabelle, nessun nuovo compilatore grammaticale o runtime. Type fold considera il nodo foglia. Fixture Mira JS/PHP e test parser JS con sorgente flat della libreria grammar.mira, confronti con legacy AST e Grammar Lab; CI da verificare. La valutazione costante esistente del parser rimane invariata. Validità delle macchine costruite, identità di condivisione, origini e annotazioni non ancora garantite. Nessun pass bidirezionale.

C2.3c.4 verificato 5/5 su a7a54cb (Studio 48287808159).

### C2.4a — origini per occorrenza (verificato)

Parsed Projection conserva origins: [Expression Origin], indirizzo bodyIndex/path strutturale zero-based, anchor e extent espliciti opzionali, token delle label. Il bridge riusa ExpressionOrigins durante la conversione; niente fallback spacciati per origine, nessun secondo parser. I path non sono identità persistenti e non sopravvivono arbitrariamente a cambi di forma; il demo preserva la provenienza soltanto per rewrite a topologia invariata. Vista legacy parse bodies intenzionalmente priva di origini delle espressioni. Fixture Mira e golden del parser JS, CI da verificare. Prossimi passi: binding, annotazioni, origini multifile e percorso inverso verificato.

C2.4a verificato 5/5 su c8c83ee (Studio 48291455914).

### C2.4b — identità lessicali (verificato)

Parsed Projection conserva bindings, bindingOccurrences, globalReferences. ExpressionOrigins(true) raccoglie gli eventi del resolver esistente; chiavi locali per identità oggetto, non nome. Token esatti e flag dichiarazione distinguono shadowing e cattura; i globalReferences sono solo i riferimenti a valori registrati, non un indice completo dei simboli. Query references to binding:in: e riepilogo demo in Mira; adattamento ABI Haxe temporaneo. Test di identità e contesto, CI da verificare. Nessuna associazione diretta con path AST o propagazione per rewrite strutturali; annotazioni e percorso inverso restano da implementare.

C2.4b verificato 5/5 su 6d23442 (Studio 48292469854).

### C2.4c — annotazioni e firme risolte (verificato)

Declaration Annotation ed Expression Annotation in Parsed Projection, indirizzi bodyIndex/path, slot di tipo zero/uno, parametri generici e ancore esistenti. Riutilizzano Definition e ExpressionOrigins prima dell'inferenza, incluse firme separate e annotazioni sintetiche; non conservano necessariamente la sintassi originale degli alias o ogni range di annotazione. TypeProjection con registro delle somme condiviso. Test Mira e parser JS, CI da verificare; rewrite demo conserva metadati ma non garantisce validità del nuovo corpo. Rimangono associazioni binding/path, dichiarazioni/moduli completi, percorso inverso e validazione.

C2.4c verificato 5/5 su 1a0acee (Studio 48299747855).

### C2.4d — riferimenti lessicali nell'AST (verificato)

Expression Origin.bindingId contiene zero o un ID del registro lessicale. ExpressionOrigins associa il nodo Name all'identità già risolta durante il parsing, il bridge trasferisce la relazione senza join per nome o posizione. Query expression references to binding:in: in Mira; fixture Mira e golden JS per shadowing, cattura, underscore esplicito, nomi composti, piu corpi, globali e sintetici. CI da verificare. Siti dichiarativi ancora in tabella sorgente, non direttamente indirizzati nell'AST; nessuna nuova risoluzione o inferenza, nessun pass di produzione.

C2.4d verificato 5/5 su 8a9a609 (Studio 48312247522).

### C2.4e — siti dichiarativi strutturali (verificato)

Binding Site collega l'identità lessicale all'header della funzione, al parametro di Block o al nodo Local, con bodyIndex/path/kind/slot. Registrazione per identità oggetto nel frontend esistente, solo trackBindings; conversione ABI e query Mira declaration sites of binding:in:. Il path vuoto dell'header non si confonde con quello del blocco radice. Test Mira e golden JS, CI da verificare. Nessuna identità inventata per sintetici; ID e path rimangono locali e non sopravvivono arbitrariamente a trasformazioni. Restano metadati completi delle definizioni, validazione e percorso inverso per un sottoinsieme esplicito.

C2.4e verificato 5/5 su 48b1220 (Studio 48313533176).

### C2.5a — round trip strutturale chiuso (verificato)

Contratto Compiler / Round Trip e predicato closed expression subset: in Mira; otto costruttori senza binding o payload Type. Il provider Mira applica la policy prima dell'ABI JS; ExpressionImport.hx ricostruisce Expr nativi e Bridge li riproietta. Nessun sorgente, JSON, parsing, checker o emissione. Dati tipizzati fidati, non validazione semantica o di JSON arbitrario; origini e contesto non inclusi. Test JS/PHP del predicato e round trip reale JS, CI da verificare. Adattatore Haxe temporaneo. Prossimo incremento: verifica semantica ed emissione controllata del sottoinsieme, poi ampliamento alle dichiarazioni.

C2.5a verificato 5/5 su 365ffbc (Studio 48319516661).

### C2.5b — emissione controllata da AST Mira (verificato)

compile closed expression:for: accetta lo stesso sottoinsieme chiuso, con guardie ABI temporanee per lessici decimali portabili e chiavi duplicate. Ricostruisce una Definition sintetica result e invoca la pipeline comune Compiler.transpileCheckedDefinitions, estratta dal percorso sorgente, senza sorgente intermedio, parsing o esecuzione. Host vuoto, target JS/PHP, errori senza coordinate sintetiche. Policy e rewrite in Mira. Test di equivalenza esatta emissione e risultati runtime JS/PHP e negativi, CI da verificare. Non un ingresso arbitrario alla pipeline o pass di produzione; dichiarazioni complete, binding e origini restano esclusi.

C2.5b verificato 5/5 su 6ec06ee (Studio 48332632724).

### C3.1 — pass Mira post-risoluzione, pre-check (verificato)

Hook interno beforeCheck opzionale in transpileChecked. Contratto compile with pass:for:transform: in Mira, callback tipizzato, provider JS e bridge ristretto a una dichiarazione flat di valore con espressione chiusa e annotazione di risultato conservata. Nessun parsing ripetuto, nessuna Definition sintetica, nessuna attivazione di default. Policy Mira e guardie ABI temporanee; identità conserva l'Expr, sostituzione non attribuisce origini obsolete. Test di parità JS/PHP e verifica prima/dopo checker, CI da verificare. Non un sistema di macro pubbliche o pass di produzione. Prossimo: provenienza e pass conservativo misurato.

C3.1 verificato 5/5 su de11bec (Studio 48336157324).

### C3.2 — folding booleano conservativo (verificato)

Compiler / Boolean Folding in Mira puro, rewrite postorder AND/OR di due letterali Boolean. Non si nascondono errori pre-check con shortcut su operandi non letterali o eliminazione di rami. Callback opt-in C3.1, nessuna modifica Haxe. Fixture e test runtime JS/PHP, output equivalente e negativi; benchmark esplorativi ordinario/identità/folding, due dimensioni, mediana compile-only e byte emessi, senza soglia. CI da verificare. Rimangono provenienza e costo ABI; nessun pass di produzione migrato.

C3.2 verificato 5/5 su 8cba4d5 (Studio 48350041438).

### Decisione 9 dicembre 2026 — self-hosting prima del profiling

Non ottimizzare il debito tecnico destinato a scomparire salvo ostacolo concreto alla sua eliminazione. Il profiling dettagliato del confine Haxe–Mira (esperimento PR #381) è sospeso e non entra nella linea di migrazione; ripartire dalla revisione verde di #380. Conservare misure storiche e test/gate esistenti, privilegiare componenti reali in Mira. C4 e C6 possono avanzare per dipendenze in parallelo senza attendere la copertura totale del confine temporaneo. Dopo il bootstrap confrontare il compilatore Mira self-hosted con il riferimento Haxe congelato, a parità di target/runtime, funzionalità, corpus, opzioni e ambiente: tempo di compilazione, memoria, dimensioni, sorgenti e complessità, qualità e correttezza dell'emissione. Prima equivalenza e convergenza di bootstrap, poi profiling mirato.

### C4/C6.1 — parser dei percorsi modulo in Mira (candidato)

Compiler / Module Path implementa il contratto di ModulePath.read su Compiler Token, con indice start/next Integer, Result e diagnostica. Riusa la capability Text join esistente, nessun nuovo bridge Haxe o algoritmo native. Stato immutabile con fold, arresto logico al terminatore/primo errore, senza promettere short-circuit fisico del fold. Test differenziali con compilatore Haxe reale e risultati JS/PHP. Primo port indipendente del frontend, non sostituzione di produzione: ModulePath.hx resta il riferimento bootstrap. CI da verificare. Prossimo: comporre altri parser di header e un frontend Mira autonomo, eliminare dipendenze Haxe per componenti via via che il nuovo compilatore le integra.

### Mira Static guidata dal self-hosting

La roadmap resta la direzione architetturale, non una lista di prerequisiti da completare prima di migrare. Le esigenze reali del compilatore guidano priorità di tipi ricorsivi e parametrici, match, collezioni efficienti, stato locale non osservabile, moduli, interoperabilità, quote, introspezione, trasformazioni e specializzazione. Studio/Doc e applicazioni sentinella guidano GUI, asincronia, persistenza, remoting e lifecycle. Non introdurre una feature perché appare nella lista se il caso concreto è risolvibile con primitive già disponibili.

La CI conserva test semantici indipendenti dall'implementazione (positivi/negativi, diagnostica, proprietà/fuzzing e confronto differenziale quando applicabili); confronta JS/PHP e preserva sentinelle, anteprima e revisione. Benchmark di compilazione/esecuzione, memoria, dimensioni e overhead dei confini. Registrare sorgenti manuali per linguaggio, extern raw separati, codice generato separato e residui con tappa di rimozione. Il riferimento Haxe rimane attivo soltanto durante la transizione; dopo bootstrap verificato, conservarlo congelato come seme riproducibile, non come seconda implementazione evolutiva. Nessun test finito dimostra correttezza universale.

## Equilibrio e utilizzabilita continua (7 dicembre 2026)

**Mira deve essere utilizzabile oggi, migliore domani e più potente dopodomani.** Linguaggio, libreria e tooling crescono insieme: l'obiettivo è scrivere applicazioni complete a ogni revisione integrata di `main`, non aspettare il completamento di una roadmap teorica. Questo principio affianca, senza sostituirli, compile time first, runtime povero, semplicità, verifiche empiriche e riutilizzo pragmatico. Un'applicazione completa può usare librerie native; gli adapter di progetto seguono la decisione vincolante dell'8 dicembre. Non è necessario reimplementare in Mira ogni capacità o imporre la portabilità di tutte le API.

### Requisito permanente per main

Per i target dichiarati supportati deve esistere un percorso concreto, documentato e verificato che permetta di scrivere, compilare, eseguire e distribuire un'applicazione. Le funzionalità consolidate devono rimanere utilizzabili anche durante lo sviluppo di un nuovo sottosistema.

| Area | Minimo da preservare e consolidare |
|---|---|
| Linguaggio e tipi | Sintassi coerente, funzioni, dati, moduli, inferenza/checking e diagnostica; nessuna garanzia non dimostrata |
| Libreria Core / Soil | API fondamentali documentate, esempi verificabili, tipi e semantica degli errori |
| GUI | Widget, layout, componenti, form, stato, eventi, aggiornamenti e lifecycle |
| Persistenza | Storage locale e almeno un percorso DB reale, CRUD, errori e conservazione dei dati |
| Networking | HTTP, RPC/remoting, validazione dei confini, esiti di errore e cancellazione dove supportata |
| Toolchain | Compilazione checked, configurazione dei provider, build riproducibile, esecuzione e distribuzione spiegate |
| Studio e Mira Docs | Ambiente consultabile e utilizzabile, riferimento API, esempi, diagnostica e distinzione tra supportato e sperimentale |
| Interoperabilità e performance | Accesso esplicito alle capacità native, limiti per target, nessuna regressione significativa non spiegata |

Il requisito riguarda percorsi applicativi funzionanti, non la maturità universale di ogni singola feature. Per esempio GUI browser JS + server PHP/SQLite è un percorso valido senza imporre una GUI PHP nativa o un database nel browser. Un demo locale non certifica un servizio Internet pronto per la produzione: autenticazione, segreti, autorizzazioni e deployment produttivo vanno verificati separatamente.

### Applicazioni sentinella

Le sentinelle sono programmi d'uso reale o realistico, contemporaneamente test d'integrazione, esempi riproducibili, materiale didattico e carichi per benchmark quando opportuno. Partire da ciò che esiste; non creare quattro nuovi framework o duplicare gli esempi per adempiere alla regola.

| Sentinella | Base nel repository | Percorso di accettazione da verificare |
|---|---|---|
| GUI locale | studio/persistent-ledger.mira, studio/persistent-ledger.html | Aprire, inserire/modificare/rimuovere dati, validare, conservare stato e ritrovarlo dopo riapertura |
| Full-stack | examples/fullstack/, test/fullstack.test.mjs | Compilare client JS e server PHP, usare GUI con CRUD persistente SQLite, RPC reale, dati invalidi/errori e riavvio del server |
| Network-aware | studio/effects-demo.mira, lib/http/, test/effects.test.mjs | Richiesta a servizio reale controllato, successo/errore, concorrenza, cancellazione e assenza di risposte dopo smontaggio |
| Studio e Doc | Studio PWA, test/studio.test.mjs, test/ui-host.test.mjs | Aprire un esempio, editarlo, compilare/eseguire, osservare diagnostica e output, consultare API e usare anteprima GUI |

Questa è una matrice di accettazione, non un audit già concluso. Le basi esistono; la copertura di ogni scenario va verificata sulla revisione effettiva. Se un percorso manca, è parziale o non è documentato, diventa lavoro prioritario di consolidamento; non dichiararlo disponibile sulla sola base di una feature nel catalogo. Mantenere i test automatizzati e le verifiche di anteprima; esplicitare eventuali controlli manuali non ancora automatizzati.

### Roadmap multidimensionale

Le roadmap storiche rimangono nel [registro delle questioni aperte](open-questions.md) e nei relativi documenti di progetto. Non costituiscono una sequenza obbligatoria di feature o una promessa di release. Si seleziona il prossimo incremento dal bisogno applicativo e dalla maturità del percorso complessivo.

| Filone | Priorità | Criterio di avanzamento |
|---|---|---|
| Utilizzabilità di main | Permanente, massima | Ripristinare e preservare le sentinelle; chiudere ogni lacuna bloccante |
| Libreria, GUI, DB, networking e interoperabilità | Alta, in parallelo | Ampliare API e casi d'uso con esempi veri, riuso pragmatico e documentazione |
| Toolchain, Studio e Mira Docs | Alta, in parallelo | Ridurre attrito dalla prima riga al deploy; dogfooding e API consultabili |
| Type system avanzato, grammatica e metaprogrammazione | Progressiva | Aumentare espressività e garanzie quando emerge un bisogno concreto; preservare sintassi e semantica coerenti |
| Effect system completo | Obiettivo strategico, progressivo | Contratti e propagazione; effetti dichiarati, inferenza higher-order/polimorfica, vincoli e diagnostica; modello completo da progettare e verificare |
| Ottimizzazioni trasversali | Guidata dalle evidenze | Misurare su carichi rappresentativi; includere cattura selettiva delle closure, code motion, fusione e specializzazione quando motivate |
| Self-hosting e Compiler API | Strategica, permanente | Iniziare da C1; migrare pass e componenti, facendo emergere le feature di Mira Static necessarie; preservare main |
| Nuovi target e ricerca | Esplorativa | Casi d'uso espliciti, esperimenti isolati, costo/beneficio verificabile |

Il filone effetti ha dignità di obiettivo a lungo termine: non è escluso né il suo completamento è una precondizione per lavorare su GUI, DB, librerie o tooling. I report di riferimenti host e i contratti Cmd sviluppati su branch Soil sono evidenze utili ma non equivalgono a un effect system completo; la pila #313–#338 non è assunta integrata in main. Non dichiarare una funzione pura perché un report è vuoto.

### Profondità, larghezza e criterio di arresto

1. Partire da una sentinella o applicazione concreta, identificare un ostacolo.
2. Preferire il minimo incremento coerente di linguaggio, libreria o tooling; riusare prima di astrarre.
3. Per un'esplorazione in profondità, esplicitare domanda, beneficio atteso, criteri di verifica e punto di arresto prima di continuare.
4. Registrare risultati e scoperte inattese nella roadmap del filone appropriato, con stato, evidenza e condizioni per riprenderli. Un'opportunità scoperta non è automaticamente il prossimo compito.
5. Tornare alla larghezza quando il bisogno iniziale è risolto o i dati non giustificano ulteriori incrementi. Rivalutare le priorità sulle sentinelle e sulla capacità di sviluppare un'app completa.

### Definition of Done per main

Prima di ogni merge significativo: CI applicabile verde sulla revisione proposta, percorsi sentinella preservati, nuove API e cambiamenti documentati con esempi verificati, target dichiarati e build riproducibile, Studio/Doc e anteprima funzionanti, regressioni valutate con misure pertinenti, limiti e migrazioni espliciti. Nessuna funzionalità consolidata può rimanere inutilizzabile senza un equivalente documentato e verificato. La compatibilità pre-1.0 può evolvere, non al prezzo di interrompere il percorso applicativo. Rispettare la revisione dell'autore e il gate di anteprima esistente.

Nel riepilogo di PR indicare revisione, CI, sentinelle realmente provate (con comandi/report), documentazione, limiti o mancanze, priorità motivata e prossimo passo. Distinguere il requisito di revisione dall'automazione già disponibile: questa decisione non cambia i workflow e non attesta che tutti i criteri siano già coperti. Prima di dichiarare la baseline soddisfatta, eseguire un audit delle quattro sentinelle sul main effettivo e colmare le lacune.

## Operatori logici e valori funzione — implementato in 0.51

AND, OR, NOT sono parole riservate case-sensitive. La proposta precedente di & è stata superata prima dell'integrazione. AND e OR infissi sono short-circuit; NOT si abbassa alla condizionale canonica. Nel codice controllato gli operandi devono essere Boolean, non Number convertiti implicitamente.

```mira
Percentage :: Number where _ >= 0 AND _ <= 100;
invert = (NOT);
sum = fold: [1, 2, 3], with: (+), from: 0;
```

Le forme (+), (*), (AND), (OR), (NOT) sono funzioni di prima classe; le sezioni con placeholder come (_ * 2) rimangono disponibili. Gli argomenti di una normale funzione sono valutati prima della chiamata, anche quando la funzione rappresenta AND o OR. Questa differenza rispetto agli operatori infissi è intenzionale. Nessun nuovo dispatch.

## Precedenze — implementazione attuale e direzione concordata

In 0.52 accesso ~ e applicazione per giustapposizione precedono gli operatori binari preesistenti; aritmetica, confronti e >> condividono ancora il livello sinistro-associativo. Seguono NOT, AND, OR. Non confondere questa grammatica verificata con la proposta seguente.

Direzione: poche famiglie, precedenze e associatività configurabili. La configurazione iniziale proposta, dalla precedenza più alta alla più bassa, è accesso ~, aritmetica + - * / %, confronto == != < > <= >=, NOT, AND, OR, pipeline >>. L'aritmetica conserva l'ordine sinistro di Smalltalk (2 + 3 * 4 vale 20). Il posizionamento preciso del pipeline, le interazioni con selettori e il comportamento dei confronti concatenati vanno sperimentati prima di fissarli. Un confronto non associativo potrebbe richiedere parentesi o AND esplicito. Le parentesi conservano sempre la possibilità di disambiguare.

## Operatori personalizzati — sintassi proposta, non implementata

```mira
(**) :: {
  precedence: above arithmetic,
  associativity: right
};

a (Number) ** b (Number) -> Number =
  power: a, to: b;

exponentiation = (**);
```

La parte sinistra parentetica distingue le proprietà sintattiche di un operatore da una dichiarazione nominale ::. Le proprietà vengono raccolte prima del parsing dei corpi; l'implementazione usa = e le annotazioni ordinarie, senza duplicare la firma. La risoluzione produce AST canonico e chiamate statiche, senza tabelle a runtime. Con associazione destra 2 ** 3 ** 2 significa 2 ** (3 ** 2).

Preferire relazioni above, below, same as rispetto a numeri arbitrari. Possibile modello: grafo di precedenze con verifica di cicli; operatori non confrontabili richiedono parentesi, non una scelta arbitraria. Associatività left, right, none. Occorre ancora definire lessico dei simboli, regole di collisione, operatori prefissi/postfissi, scope e import espliciti: una libreria non deve cambiare silenziosamente il parsing del chiamante. Overloading basato sui tipi è un problema separato, da rinviare fino alla stabilizzazione del checker.

## Grammar Lab — direzione concordata, non implementata

Parametrizzare gradualmente il lexer e parser effettivi, senza scrivere un parser parallelo dimostrativo. Una tabella di operatori e un Pratt parser o precedence climbing sono candidati, non ancora scelte implementate. Profilo grammaticale serializzabile: caratteri degli identificatori, keyword, operatori, precedenze e associatività. L'AST semantico deve essere canonico e indipendente dal profilo.

Sperimentare identificatori Unicode (quantità, façade, etc.), con regole esplicite di caratteri ammessi, normalizzazione NFC, collisioni e mangling portabile JS/PHP. Non limitarsi ad accettare indiscriminatamente ogni carattere.

```mira
# Esempio ipotetico di profilo italiano, non codice ufficiale
Percentuale :: Number dove _ >= 0 E _ <= 100;
sconto (Percentuale) = 15;
```

Localizzare keyword e, eventualmente, tipi primitivi e costrutti; lasciare invariati gli identificatori scelti dall'utente quando si convertono profili. Distinguere grammatica ufficiale e profili sperimentali. Per ora non è deciso come distribuire profili fra moduli né come consentire nuove produzioni grammaticali.

Il laboratorio deve mostrare token, AST, raggruppamento, diagnostica, JS/PHP generati, differenze fra profili, compatibilità sul corpus esistente, collisioni, fuzzing, benchmark ed export/import. Un corpus di test non dimostra matematicamente l'assenza di ambiguità. Il profilo non è parte del runtime generato.

## Nominalità e proiezioni — implementato in 0.49 e 0.50

```mira
Pixels :: Number;
Size :: {width: Pixels, height: Pixels};
Window Size :: Size;
Image Size :: Size;
area of: size (Size) = size ~ width * size ~ height;
area structurally: size (~ Size) = size ~ width * size ~ height;
```

:: introduce identità nominali distinte. Un sottotipo può essere passato al tipo base, non viceversa né a un fratello. Le costruzioni annotate sono esplicite; le chiamate non rietichettano automaticamente i dati. Student Id e Request Id non sono intercambiabili anche se rappresentati entrambi da Number. ~ Tipo apre il record esterno, consente campi extra e preserva le identità nominali dei campi e i vincoli applicabili; non copia né elimina campi. La sintassi alternativa Window Size... non è stata adottata. Oggi ~ riguarda soltanto record nominali; eventuali predicati di record generali sono futuri e non devono essere cancellati dalla proiezione.

## Refinement — implementato in 0.51 e 0.52

```mira
Percentage :: Number where _ >= 0 AND _ <= 100;
Small Percentage :: Percentage where _ <= 10;
half of: p (Percentage) -> Percentage = p / 2;
average of: a (Percentage), and: b (Percentage)
  -> Percentage = (a + b) / 2;
```

I vincoli ereditati si compongono per intersezione; intervalli impossibili sono rifiutati. La 0.52 tiene separati tipo nominale e fatti numerici sulle espressioni. a e b hanno tipo Percentage e intervallo [0,100]; a + b ha tipo Number e intervallo [0,200]; (a + b) / 2 ha tipo Number e intervallo [0,100]. La costruzione del risultato Percentage è provata. Non si pretende che ogni operazione intermedia preservi il tipo nominale: si verifica il vincolo nel punto in cui è richiesto. I test confrontano l'emissione JS/PHP con e senza annotazioni.

La prova iniziale tratta intervalli finiti e +, -, *, /, con limiti conservativi rispetto a floating point e magnitudine portabile; non include divisioni con zero possibile, modulo, correlazioni, propagazione generica di fatti attraverso nomi non annotati o predicati arbitrari. Il checker è opt-in. Nessuna guardia runtime è ancora generata.

## Refinement — prossime decisioni

Tre esiti: vincolo dimostrato (nessuna guardia), certamente violato (errore di compilazione), non dimostrato (oggi rifiutato dal checker, in futuro costruzione verificata o validazione esplicitamente fallibile). Non dichiarare garantito un vincolo non verificato.

```mira
# Esempio futuro: Integer non ancora implementato
Request Id :: Integer where _ > 0;
Timeout :: Integer where _ >= 100 AND _ <= 60000;
Retry Count :: Integer where _ >= 0 AND _ <= 3;
Request :: {id: Request Id, timeout: Timeout, retries: Retry Count};
```

Le guardie dovrebbero essere inserite soltanto dove necessarie, valutando il valore una volta sola. Le violazioni di invarianti sono errori del programma; i dati invalidi prevedibili provenienti da GUI, rete o DB sono risultati fallibili, da rappresentare esplicitamente senza eccezioni. La sintassi seguente è soltanto un'ipotesi, così come Result e type narrowing.

```mira
result = validate: input, as: Percentage;
# Risultato desiderato: Result (Percentage, Validation Error)
if (is valid: input, as: Percentage)
  then (set volume: input)
  else (show error "Invalid volume");
```

I predicati dovrebbero essere puri, deterministici e verificabili; niente esecuzione arbitraria di codice host a compile time. Non introdurre un secondo linguaggio generale dei predicati se l'AST Mira può essere riutilizzato. Una garanzia già ottenuta non va ricontrollata inutilmente; ai confini host/RPC/persistenza vanno verificate le premesse non fidate. I prossimi temi sono Integer, narrowing, estensione dei predicati, guardie, validazione fallibile e integrazione dei contratti con GUI/RPC/DB. Non costituiscono una promessa di numeri di versione.

## GUI — direzione concordata

Generare updater specializzati quando le dipendenze sono determinabili a compile time; preservare nodi, identità stabile e granularità. Stato immutabile, separazione stato/view/effetti. Il runtime svolge soltanto confronti, aggiornamenti effettivi del DOM e gestione realmente dinamica (liste, componenti condizionali, effetti asincroni). Non ricostruire sistematicamente rappresentazioni intermedie se la riconciliazione è eliminabile staticamente. È una direzione di ottimizzazione, non la dichiarazione che tutte le view attuali abbiano già zero overhead.

## Due filoni, una roadmap

Tipi: nominali, strutturali, refinement numerici e prove aritmetiche già integrati; completare le garanzie statiche e la validazione al confine. Grammatica: AND/OR/NOT e valori funzione già integrati; tabella di precedenze, Grammar Lab, Unicode, localizzazione, operatori custom e possibile overloading da sviluppare separatamente. Alternare i due filoni senza abbandonarne uno. Mira Studio è manuale, IDE, esploratore del compilatore, laboratorio di tipi e grammatica, benchmark e storia del progetto.

Quaderno redatto con assistenza IA a partire dalle discussioni e dalla fonte di progetto «Mira — Principi architetturali e linee guida di sviluppo». La documentazione tecnica per le versioni implementate resta in grammar.md, type-checker.md e nelle rispettive suite di test.

## 0.53 — Integer: decisione di implementazione

Integer è un sottotipo numerico portabile limitato agli interi sicuri
di JavaScript, non un wrapper né un alias del tipo int nativo PHP.
Manteniamo Number come tipo ordinario dei letterali e delle operazioni:
le prove di integrità si affiancano alle prove degli intervalli.
Una costruzione Integer verifica sia l'integrità sia la magnitudine;
una costruzione di un refinement intero verifica anche i suoi limiti.
L'aritmetica intermedia non è automaticamente Integer. Sono state
preferite prove conservative all'inferenza generalizzata dei tipi
discreti. Divisione, overflow e confronti con Number non devono
nascondere differenze fra i target. L'uguaglianza stretta numerica
JS/PHP, i confini host, la validazione dinamica e le conversioni
implicite rimangono temi aperti. Vedi type-checker.md.

La prima CI 0.53 ha superato 227/228 test: il test di esecuzione chiamava
la funzione Mira next:, che collide con next() nativa PHP. Il fixture
usa ora increment retry:. La collisione di nomi con funzioni native PHP
resta un difetto di interoperabilità da risolvere separatamente, non un
errore nelle prove Integer. Non si modifica l'emitter in questo incremento.

## 0.54 — narrowing lessicale (integrato)

Una condizione non è soltanto controllo di flusso: può fornire
informazioni utilizzabili dal checker nel ramo in cui è vera
o falsa. Ad esempio normalize percentage: x (Number) -> Percentage
può restituire x nel ramo x >= 0 AND x <= 100 e 0 nell'altro.
La condizione esiste già nel programma: non aggiungiamo una guardia
per ripetere ciò che è stato dimostrato.

Conserviamo il tipo dichiarato e aggiungiamo fatti locali, copiati
per ramo. Alla ricongiunzione un inviluppo conservativo dei risultati
sostituisce i fatti specifici. Non assumiamo che il complemento
di una disuguaglianza sia valido per Number senza premesse di
finitezza: NaN e infinito richiedono attenzione. Evitiamo per ora
un solver generale, unioni disgiunte, bottom e tipi di ramo nuovi.
La validazione esplicita ai confini non fidati rimane un tema distinto.
Vedi type-checker.md; tutti i workflow della 0.54 sono verdi.

## 0.55 — overflow portabile e classificazione delle prove

JavaScript Number ha interi sicuri fino a 2^53-1; PHP int su
64 bit arriva a 2^63-1, oltre il quale passa a float. Il dominio
Integer di Mira è comune, non coincide con l'overflow nativo.
Le operazioni Number non sono rese modulari, saturanti o BigInt.
Il vincolo riguarda il confine di costruzione, come per Percentage.

Decisione concordata: dimostrato significa nessun costo aggiunto;
certamente violato significa errore a compile time; indeterminato
richiederà una guardia o una validazione esplicitamente fallibile.
La 0.55 implementa la classificazione, non ancora le guardie.
Le osservazioni fuori dominio non possono diventare nuove prove
aritmetiche: un intermedio non esatto può produrre un risultato
apparentemente valido. Prima di generare guardie occorre fissare
la semantica dei casi di precisione perduta e divisione per zero,
distinguere input non fidati da premesse tipizzate e scegliere
un percorso di compilazione checked esplicito. Nessun wrapper o
runtime aggiunto per le prove statiche. Vedi type-checker.md.

## 0.56 — guardie selettive (implementazione sperimentale)

La modalità --checked permette di distinguere un obbligo dinamico
da un errore statico, senza cambiare la transpilazione ordinaria.
Il checker e gli emitter condividono l'AST esistente e una mappa
di obblighi, non un nuovo interprete, un tipo di valore runtime
o una tabella di dispatch. Le verifiche ereditate si uniscono e
il valore è valutato una volta sola. Le prove riuscite producono
esattamente il codice non controllato.

Scelta conservativa: non usare una guardia finale per recuperare
l'esattezza matematica dopo un calcolo intermedio non portabile.
Per ora i calcoli Integer incerti supportati sono + - * di
operandi già dimostrati interi e portabili. Le guardie su valori
Number controllano la rappresentazione effettivamente ricevuta.
L'overflow possibile di x + 1 è verificabile al confine
Integer; il caso (MAX + 2) - 2 non viene reso valido con una
semplice guardia finale. Le firme host e parametri restano
premesse fidate. Le eccezioni rappresentano violazioni delle
invarianti; la validazione fallibile esplicita dei dati esterni,
le garanzie sulle interfacce RPC/DB e gli errori strutturati a
runtime restano incrementi distinti. Non adottiamo un runtime
universale per controllare ogni operazione. Vedi type-checker.md.

## 0.57 — validazione fallibile con due blocchi (esperimento)

Prima di progettare Result(T,E) e i tipi somma generali,
sperimentiamo una forma diretta:

```mira
validate: (input), as: (Percentage),
  then: {value | display percent: value},
  else: {error | 0}
```

Il tipo è sintassi statica; il ramo di successo riceve
il valore già garantito (non un Number da ricostruire),
il ramo di fallimento un messaggio Text. Si valutano
l'input una volta e un solo corpo di handler. I due
risultati si unificano come per if. Non si catturano
eccezioni arbitrarie né si convertono stringhe in numeri.
Le guardie e la validazione riutilizzano lo stesso
generatore di predicati, differendo solo nell'esito:
eccezione per l'invariante, ramo di errore per dati invalidi.

La scelta dei due blocchi è una decisione sperimentale
di implementazione, non un rifiuto della proposta Result
discussa in precedenza. Evita per ora un'algebra dei tipi
somma e un secondo meccanismo di pattern matching.
L'alternativa validate: input, as: Percentage con risultato
persistente resta aperta. Altri temi aperti: messaggi
strutturati e localizzati, validazione di record e liste,
composizione/accumulo degli errori, integrazione con GUI
e confini host/RPC, eliminazione statica di controlli
espliciti già provati. Vedi type-checker.md.


## Selettori con argomenti statici — intuizione concordata

La validazione 0.57 è stata integrata con tutti e tre i workflow
verdi. L'utente apprezza la forma validate:as:then:else: e le
continuazioni tipizzate: as: riceve un tipo risolto dal compilatore,
non un oggetto tipo a runtime. Il tipo determina a sua volta il
parametro del blocco di successo. Questa è una relazione semantica
tra argomenti, non una semplice chiamata ordinaria.

Possibile generalizzazione futura: selettori definibili dall'utente
con argomenti statici, valori runtime e blocchi i cui parametri
dipendono dagli argomenti statici. Esempi esplorativi, non sintassi
implementata: decode: json, as: Person; specialize: operation,
for: Integer; default value of: Window Size. Non introdurre
riflessione o oggetti tipo a runtime solo per rappresentare tali
argomenti. Studiare la dichiarazione, risoluzione e specializzazione
dei selettori prima di scegliere un meccanismo generale.

## Tipi somma e match discorsivo — proposta preferita

L'esperimento con due continuazioni non esclude i tipi somma.
Sono complementari: il consumo immediato può evitare la
materializzazione, mentre un valore somma di prima classe
può essere conservato, trasmesso e composto. Result e Option
potrebbero essere definiti in libreria sopra tipi somma nominali
generali, in futuro parametrizzati e ricorsivi. Non è ancora
decisa la sintassi delle dichiarazioni e dei costruttori.

```mira
Connection ::
  Disconnected |
  Connecting |
  Connected (Session) |
  Failed (Text);
```

Per il consumo esaustivo l'utente propone la seguente forma,
preferita alla sequenza di label di un selettore ordinario:

```mira
match: connection {
  disconnected: {| show login},
  connecting: {| show spinner},
  connected: {session | show dashboard: session},
  failed: {error | show error: error}
};
```

Il blocco esterno delimita una struttura di controllo con
alternative, non un record ordinario di callback. Le graffe
interne sono normali blocchi Mira. L'eliminatore deve verificare
staticamente alternative note, mancanti o duplicate, arità e
tipi dei payload, e compatibilità dei risultati. Lo scrutinee
è valutato una volta; si esegue soltanto il ramo selezionato.

Alternativa considerata:

```mira
match: connection, with: {
  disconnected: {| show login},
  connecting: {| show spinner},
  connected: {session | show dashboard: session},
  failed: {error | show error: error}
};
```

Questa seconda forma è indistinguibile in superficie da una
chiamata ordinaria match:with: a cui si passa un record. La
prima proposta preserva invece, come obiettivo di design,
la possibilità di dichiarare sia match: sia match:with: in
user space. Non riservare globalmente la parola match;
riconoscere la specifica costruzione grammaticale. Non
sostituire la normale risoluzione dei selettori.

Questione grammaticale aperta: Mira ammette applicazione per
giustapposizione anche a blocchi/record. Il parser deve quindi
distinguere la graffa esterna dal possibile argomento di
un'espressione callable; la forma speciale potrebbe avere
priorità quando la graffa è a livello zero dopo lo scrutinee,
con parentesi esplicite per disambiguare le chiamate utente e
gli scrutinee complessi. Verificare nel Grammar Lab con il
parser reale, non dare per risolta l'ambiguità. Anche validate:
oggi riserva il primo label: una futura generalizzazione dei
selettori statici potrebbe evitare tale riserva.

Pattern matching ML e narrowing per varianti rimangono
alternative o estensioni possibili, non prerequisiti del
match discorsivo. Per la rappresentazione runtime preferire
dati nativi con discriminante e payload quando il risultato
deve sopravvivere; quando costruzione ed eliminazione sono
locali, valutare fusione, eliminazione delle allocazioni e
inlining delle continuazioni solo dopo prove di equivalenza
(effetti, ordine e singola valutazione). Nessuna promessa di
zero overhead per casi dinamici. Applicazioni naturali:
Result, Option, stati di connessione, messaggi ed effetti MVU.


## Match — regola di disambiguazione concordata

La graffa a livello zero dopo lo scrutinee di match: apre
le alternative del costrutto speciale. Una graffa racchiusa
nelle parentesi dell'argomento appartiene all'espressione
ordinaria. La decisione deve essere grammaticale, non guidata
dai tipi inferiti. Esempi:

```mira
match: connection;
match: connection, with: handlers;
match: connection { disconnected: {| 0}, connected: {s | 1} };
match: (get connection: server) { disconnected: {| 0}, connected: {s | 1} };
match: (process {connected: {| 1}, disconnected: {| 0}});
```

Le prime due e l'ultima sono chiamate utente; la terza e
la quarta sono eliminazioni algebriche. Questa è la regola
concordata da verificare quando si implementerà match.
Resta da definire il comportamento per uno scrutinee che
sia esso stesso un record non parentetizzato e per le
chiamate con label successive a un argomento complesso.

## 0.58 — primo incremento dei tipi somma

Partiamo da tipi somma nominali chiusi, senza generici o
ricorsione. Le dichiarazioni con | a livello zero
sintetizzano costruttori ordinari: una variante senza
payload è un valore globale, una con payload è un
selettore unario. Non si introduce un secondo sistema
di risoluzione dei nomi o un registro runtime.

```mira
Session :: {user: Text};
Connection :: Disconnected | Connecting | Connected (Session) | Failed (Text);
session (Session) = {user: "Ada"};
initial = Disconnected;
active connection = Connected: session;
failure = Failed: "Timeout";
```

Scelta sperimentale: costruttori con iniziale maiuscola
e namespace ordinario dei valori/selettori. Il tipo somma
non è un record strutturale, anche se gli emitter producono
un record nativo con tag e, se presente, value. Non si può
costruire un Connection annotando un record arbitrario.
Questa rappresentazione è una prima scelta interna, non
un contratto wire stabile. Il prossimo incremento è
l'eliminazione esaustiva. Qualificazione dei costruttori,
payload multipli, generici, ricorsione, ottimizzazione e
collisioni dei nomi nativi PHP restano temi aperti.


## 0.59 — match contestuale esaustivo (implementazione proposta)

Il nodo Match implementa la proposta concordata: match:
value { ... } è riconosciuto sintatticamente, senza
consultare i tipi o riservare la parola match. Le chiamate
match: x e match: x, with: y rimangono definibili dall'utente.
Per la scansione iniziale si rispettano i delimitatori
annidati, e la virgola a livello zero interrompe la ricerca.
Una graffa iniziale che è l'intero argomento non è trattata
come lista di alternative. Parentetizzare i casi complessi.

Le label delle alternative riprendono il nome del costruttore
con la prima lettera minuscola, scelta sperimentale.
Non si introducono pattern generali: si riutilizzano i blocchi
e le annotazioni implicite dei payload, con controllo di
esaustività e dei risultati. Lo scrutinee è valutato una volta
e viene invocato un solo handler. Gli emitter usano confronti
stretti per evitare le conversioni implicite di PHP switch.
Per ora tutte le closure sono create; l'inlining e la fusione
con i costruttori richiedono prove successive di equivalenza.
La sintassi e il runtime sono distinti dall'eventuale futuro
match di ML. Vedi type-checker.md; CI richiesta prima del merge.

La prima PR 0.59 è stata sostituita dopo lo squash della
0.58 perché la base non era integrabile senza conflitti.
Il nome match è inoltre una keyword PHP 8: non va riservato
in Mira, ma tradotto deterministicamente nel mangler.
Il selettore match:with: non richiede una modifica.
Il test di convivenza deve eseguire il codice effettivo,
non limitarsi all'inferenza. Questo è un intervento mirato,
non una soluzione generale ai nomi riservati dei target.


## 0.60 — tipi somma parametrici (implementazione proposta)

La 0.59 è stata integrata con 241 test del compilatore e
tutti i workflow verdi, inclusi i selettori match: e
match:with: eseguiti su JS/PHP. La prossima estensione
è un insieme ristretto di tipi somma parametrici:

```mira
Result (T, E) :: Ok (T) | Err (E);
Option (T) :: Some (T) | None;
```

La forma delle dichiarazioni e delle applicazioni segue
le parentesi delle annotazioni già utilizzate da Mira.
I parametri restano a compile time. Non si genera
una classe o un costruttore runtime per ogni combinazione:
i tag e i payload conservano la rappresentazione nativa.
Le istanze sono invarianti e i costruttori utilizzano
l'inferenza polimorfica del checker, con variabili fresche.

Scelta circoscritta: generici dei soli tipi somma, non
una sintassi universale per tutte le dichiarazioni.
I parametri si applicano ai payload e a somme annidate
già note. La ricorsività richiede un incremento separato,
con analisi delle dichiarazioni e rappresentazione finita
dei tipi. Il nome Err è scelto negli esempi perché Error
può collidere con il costruttore nativo JS; non implica
la scelta definitiva dei nomi della libreria standard.
Nessuna nuova keyword Result o Option. Il passo futuro
verso la validazione materializzata dovrà riutilizzare
questi tipi, senza duplicare le continuazioni o la
logica dei predicati. Vedi type-checker.md.


## 0.60.1 — parametri di tipo discorsivi

Decisione: i parametri di tipo sono identificatori ordinari,
anche composti da più parole, senza imposizione di PascalCase.
La virgola delimita i nomi; lo scope resta quello della dichiarazione.
Si riutilizzano readWords, la separazione delle parti e il parser
delle annotazioni. Nessuna modifica alla IR o al runtime.
Il problema generale del mangling dei nomi host resta separato.


## 0.60.2 — indipendenza dai nomi host

Prima correzione centralizzata: il mangler distingue nomi
sorgente e nomi generati, protegge i simboli nativi usati
dagli emitter e un insieme esplicito di keyword e funzioni
comuni. Il prefisso interno viene escapato se usato dal
sorgente. Manteniamo la compatibilità dei nomi ordinari degli
adattatori JS/PHP. Un isolamento completo rispetto a estensioni
PHP o codice host arbitrario richiederà namespace/export espliciti.


## 0.61 — funzioni parametriche esplicite

Proposta implementativa: identity (Value Type): x (Value Type)
-> Value Type = x. Parametri dichiarati dopo la prima label,
selettore invariato. Riutilizzo del parser dei parametri delle
somme; variabili rigide durante il controllo e istanziazione
flessibile alla chiamata. Annotazioni complete richieste per
questa prima forma. Nessuna modifica agli emitter; ricorsione,
vincoli e annotazioni generiche nel corpo rimandati.


## 0.62 — risultato di validazione come valore

Forma breve validate: (x), as: (Type) che restituisce Result
(Type, Text), verificando la forma canonica della somma esplicita.
Niente prelude implicita: Result resta dichiarabile in Mira.
Si mantengono validate:as:then:else: e il suo predicato numerico.
Il nodo ValidateResult emette direttamente tag/value nel ramo
selezionato, con una sola valutazione dell'input e senza chiamare
costruttori o creare due continuation. Errori strutturati e altri
tipi di validazione sono separati da questa iterazione.


## 0.63 — tipi nominali parametrici con rappresentazione dati

Estendiamo il meccanismo di template delle somme a record
chiusi e liste nominali. Identità e argomenti sono verificati
staticamente; la rappresentazione rimane nativa. Si conserva
NamedType per le dichiarazioni esistenti e si distingue
ParametricNamedType con argomenti espliciti. Non introduciamo
alias trasparenti, applicazioni ricorsive o nuovi costi runtime.


## 0.64 — somme ricorsive regolari

Un riferimento nominale finito (SumReference) conserva il
nome, gli argomenti e la tabella condivisa delle alternative,
senza espandere ricorsivamente la definizione. L'espansione
esplicita di un solo livello serve a match; unificazione e
schema operano sui riferimenti nominali. Riutilizzo del
template sostitutivo, senza modifiche agli emitter. La prima
forma è volutamente limitata a ricorsione diretta regolare.


## Moduli — direzione concordata dopo la 0.64

La sperimentazione della PR #95 sui nomi puntati non costituisce la
grammatica ufficiale. Il fondamento sarà lo scope isolato del modulo,
non un separatore di qualificazione. Il progetto completo, il syntax
tour revisionato dall'autore e la roadmap sono in
[module-design.md](module-design.md); Mira Studio include quel documento
nel quaderno offline. Il nucleo di isolamento è descritto nella sezione 0.65; le sezioni piatte sono descritte nella 0.66, mentre i contratti completi restano pianificati.

## 0.65 — primo nucleo dei moduli isolati

La dichiarazione module con percorso discorsivo crea uno scope privato.
Le definizioni sono analizzate nel proprio scope e solo dopo la risoluzione
vengono convertite in dichiarazioni canoniche, mantenendo il percorso logico
nelle identità nominali. Il mangling è iniettivo e non richiede sintassi di
qualificazione nel sorgente. Nessun export o import selettivo ancora;
caricamento legacy esplicito, senza visibilità dei moduli dichiarati.

## 0.66 — sezioni piatte e appartenenza all'interfaccia

ModuleSections raccoglie riferimenti di export e dichiarazioni nominali
pubbliche prima di riusare il parser ordinario. Il flag isExported segue
l'identità canonica senza influenzare il codice emesso. Studio mostra
le dichiarazioni pubbliche e private, non ancora un contratto tipizzato
indipendente. L'import logico e la validazione delle firme pubbliche
sono incrementi separati.

## 0.67 — binding lessicali degli import

ModuleImport analizza percorsi e selettori. ImportBinding conserva alias
locale e dichiarazione originale; il resolver converte i riferimenti
all'identità canonica. Le tabelle dei tipi ricevono le identità originali,
senza copie nominali. Il resolver host sceglie i file. Gli emitter vedono
le globali locali e quelle importate, senza wrapper o oggetti modulo.
La convenzione editoriale degli import preferisce `square: ;` e
`add: by: => somma: a: ;`, pur accettando gli spazi facoltativi.

## 0.68 — contratti pubblici espliciti

PublicSignature risolve la firma nello scope dei tipi pubblici e la
trasferisce alla definizione prima della risoluzione dei corpi. Il checker
riusa annotazioni, rigidità delle variabili esplicite e inferenza esistenti.
L'uguaglianza delle annotazioni ripetute è strutturale per dati anonimi,
nominale per tipi dichiarati e confronta gli slot generici per posizione.
Nessun nuovo nodo AST o modifica agli emitter. La verifica delle fughe di
tipi privati resta separata, insieme all'opacità.

## 0.69 — visibilità nominale e vista opaca

TypeVisibility registra identità private e opache. Una vista del tipo
attraverso il confine del modulo sostituisce le rappresentazioni opache
con OpaqueType(name), anche in strutture annidate. Le firme pubbliche
sono controllate dopo l'inferenza, senza esaminare la rappresentazione
privata dietro un confine opaco. L'AST runtime e gli emitter non cambiano.
Prima forma: tipi nominali monomorfi e somme non parametriche.

## 0.69.1 — applicazioni opache e riferimenti anticipati

OpaqueType conserva gli argomenti del tipo. TypeTemplates, unificazione,
istanza e generalizzazione li trattano come gli altri tipi nominali.
La raccolta degli header permette riferimenti opachi finiti nelle forme
pubbliche, mantenendo le rappresentazioni in una tabella del checker.
Alias diretti pubblici verso rappresentazioni opache locali esclusi;
nessuna modifica del runtime.

## 0.70 — riesportazione statica

La tabella dei simboli esportati associa i nomi pubblici a definizioni
originali; la tabella dei tipi pubblici include gli alias riesportati.
ModuleImport analizza anche export. Le riesportazioni sono binding
lessicali e pubblici, non dichiarazioni sintetizzate. Il trace espone
la provenienza canonica. Il tree shaking resta un incremento separato.

## 0.70.1 — pruning a programma chiuso

TreeShaker riusa Dependencies senza richiedere il calcolo delle SCC:
visita iterativa di raggiungibilità, filtro stabile e pulizia delle
importedGlobals. Controllo dei tipi prima del pruning, whitelist di
inizializzatori innocui, entry e legacy preservati, opt-in esplicito.
Nessun sistema generale di effetti o euristica di purezza delle chiamate.

## 0.71 — Module Explorer

Il resolver registra le direttive di dipendenza su richiesta del trace.
Il bridge exploreModules unisce i metadati delle interfacce al report
checked, senza ricostruire i tipi dalla sintassi. La vista mobile mostra
archi navigabili, contratti, simboli privati e identità di tipi opachi e
alias. Due analisi del sorgente (trace e check), nessuna dipendenza web.

### Consolidamento 0.71

Indicizzazione delle dichiarazioni pubbliche e private per modulo in un
solo passaggio (anziché scansione completa per ogni modulo). Fixture
con dipendenza a diamante, benchmark per JS/PHP e test di identità opaca
attraverso due riesportazioni, proiezione negata e ciclo di dipendenze.
Non si introducono cache persistenti o compilazione incrementale.

## 0.72 — primo verificatore indipendente

ContractVerifier riusa ModuleSections (modalità frammento autonomo),
PublicSignature e TypeChecker. Un contratto è una lista di firme
esplicite; viene verificata una nuova istanza del programma, applicando
le firme ai soli simboli pubblici locali del provider. Non si confrontano
stringhe di tipi inferiti. Prima fase deliberatamente conservativa:
nessun matching per subtyping delle firme annotate, nessuna equazione
tra tipi nominali di provider differenti, nessuna selezione di provider.

## 0.73 — collegamento statico dei provider

ProviderBindings interpreta una configurazione di build. Modules risolve
il percorso di servizio al provider, riusa la sua tabella delle dichiarazioni
e costruisce una vista ristretta ai requisiti. PublicSignature.apply
inserisce i vincoli prima del checker nello stesso AST che raggiunge gli
emitter. Nessun wrapper, nessun nuovo costruttore Expr, nessuna seconda
compilazione di verifica. I binding richiedono modalità checked.

## 0.74 — interfaccia indipendente, implementazione ereditata

ModulePath condivide la grammatica del percorso tra module e implements.
ContractModule legge il sorgente del contratto con ModuleSections in
modalità standalone. Modules riusa direttamente i token dell'interfaccia
nella compilazione del provider, senza concatenare sorgenti sintetici.
Il manifest con solo provider verifica il percorso implements. L'opacità
e i tipi parametrici riusano TypeVisibility e il checker. Identità nominale
concreta per build; niente nuovi costruttori Expr o emitter.

## 0.75 — analisi prima del collegamento

ContractModule elabora la sola interfaccia in tipi nominali opachi e
Definition senza corpo, esplicitamente marcate. Dependencies non visita
corpi inesistenti; TypeChecker istanzia le firme dichiarate senza
inferire un corpo fittizio. Compiler.check consente contratti irrisolti;
i percorsi di emissione li rifiutano prima del pruning. Classificazione
comune degli header astratti con il provider. Il checker conserva
identità del contratto nell'analisi astratta, non tra build differenti.

## 0.76 — identità pubblica e accesso alla rappresentazione

DefinitionParser accetta identità nominali esplicite per i tipi astratti
realizzati. Le dichiarazioni pubbliche ereditate del provider selezionato
usano il namespace del contratto. TypeVisibility separa ownerOf dalla
qualificazione nominale, con un grant esclusivo per il provider selezionato.
Il resolver dei valori non cambia; provider non selezionati mantengono
identità proprie. Test di uguaglianza degli schemi pubblici, isolamento
tra provider e verifica JS/PHP. Nessuna cache persistente ancora.

## 0.77 — superficie pubblica canonica

InterfaceReport raccoglie i metadati dal resolver durante Compiler.parse,
usa gli schemi del checker per le firme e per i tipi pubblici e serializza
solo dati semantici versionati con ordinamento deterministico. SHA-256
è un'impronta della superficie tipizzata, non una chiave di cache di
compilazione. L'analisi resta completa; il confronto Studio è in memoria.

## Direzione dopo la 0.77

Roadmap concordata come ordine di priorità, non calendario né promessa di versioni.

1. Consolidare contratti, identità e confronto delle interfacce. Misurare prima di introdurre cache e compilazione separata.
2. Moduli host tipizzati e libreria standard pragmatica: riusare direttamente librerie native, estrarre astrazioni portabili solo da esigenze concrete, scegliere implementazioni a compile time quando possibile.
3. Unificare GUI e checker: tipi di modelli, view, binding, messaggi ed effetti; updater specializzati generati quando le dipendenze sono note.
4. Studio multifile e tooling: navigazione, tipi al cursore, diagnostica durante l'editing, workspace.
5. Applicazioni reali: Studio progressivamente in Mira, registro lezioni, deploy PHP, MiraHost/WebView. Separare prototipi da sistemi con dati reali.
6. Grammar Lab, operatori personalizzati e trasformazioni compile time; successivamente un eventuale backend Go motivato da casi concreti.

La correttezza prevale sulle ottimizzazioni. Ogni incremento: test positivi e negativi, JS/PHP, Studio, documentazione e integrazione solo con CI verde. La 1.0 è un traguardo di usabilità applicativa, non un numero di feature.

## 0.78 — impatto potenziale delle modifiche pubbliche

Il report delle interfacce espone anche le direttive di dipendenza già raccolte dal resolver, fuori dalla superficie hashata. Studio confronta due report riusciti, distingue aggiunte, rimozioni, modifiche di schema e cambio di provider, e percorre gli archi inversi logici di entrambi i grafi. I consumatori raggiunti sono candidati conservativi alla riverifica, non una decisione di cache. Il cambio di provider è segnalato separatamente per il collegamento. Il compilatore continua a controllare tutto; modifiche private, host, sorgente e opzioni non sono coperte da una semplice impronta.

## 0.79 — distinguere sorgenti, tipi e collegamento

Il report avvolge il resolver già esistente solo nel percorso di introspezione, registrando l'hash del testo realmente consegnato al compilatore. L'ordine delle letture è conservato, anche per richieste ripetute. Non si confondono identità logica del contratto e chiave fisica/logica del resolver. Studio separa cambi di sorgente, impatto potenziale sui tipi e collegamenti effettivamente osservati. Il confronto testuale dei manifest nella sessione è conservativo, non parte di una chiave di cache. Prima di implementare riuso reale, misurare le fasi del compilatore e la dimensione dei progetti applicativi. Nessuna promessa di riuso per modifiche private: codegen, inizializzatori, tree shaking e specializzazione possono richiedere lavoro globale.

## 0.80 — misurare prima di introdurre cache

Profilazione opt-in del percorso checked reale, con intervalli consecutivi in Compiler e riuso della fixture modulare di Studio. Separare raccolta/lexer/import, scope, espressioni, checker, pruning ed emissione. Non duplicare parser o checker, non misurare per sottrazione di due compilazioni indipendenti. Il timer non appartiene al runtime Mira. I dati sono esplorativi, la cache incrementale resta una possibilità da valutare su app concrete. Vedi performance.md.

## 0.81 — interoperabilità nativa a confini espliciti

Si riusa il manifest tipizzato e il resolver esistente, aggiungendo soltanto scope per capability. Un provider ordinario Mira implementa un contratto e chiama una funzione nativa registrata dall'host (Math.abs in JS, abs in PHP nel test); un provider Mira alternativo si può selezionare senza rendere visibile la capability al consumatore. Non si introduce sintassi extern, generazione di wrapper, package manager o un ABI universale. Il test confronta la funzione valore assoluto nativa con una normale funzione Mira su un input negativo; non costituisce una prova di equivalenza su tutti i valori numerici. I tipi dichiarati sono affidati all'host; eventuali boundary validator sono un incremento separato.

I primi campioni CI della 0.80 (66 moduli sintetici) mostrano circa 69.67 ms JS e 62.52 ms PHP checked senza pruning; con pruning 15.53 e 19.69 ms. L'emissione domina i campioni senza pruning (55 e 49 ms); type checker circa 4 ms. Timer interno grossolano (~1 ms), campioni singoli, non mediana. Priorità: interoperabilità applicativa, profilazione più fine degli emitter solo con misure ripetute. Nessuna cache incrementale introdotta.

## 0.82 — laboratorio dei moduli host

Prima di aggiungere servizi o sintassi extern, rendere osservabile la sostituzione statica dei provider. Host Module Lab riusa il compilatore browser, espone sorgenti, manifest, binding, impronte e output reali; l'esecuzione JS è isolata dal thread UI con un worker terminabile. PHP è ispezionabile in Studio ed eseguito nei test. Esempi numerici minimi, nessuna pretesa di equivalenza su ogni valore. Non introdurre un secondo sistema di moduli, binding o type checker.

## 0.83 — primo servizio nativo riutilizzabile: Text

Contratto Mira e provider concreto in lib/text, manifest con scope, adapter JS/PHP espliciti. Studio importa gli stessi file nel proprio bundle. Semantica Unicode scalare dichiarata, test differenziali dei due host su ASCII, accenti, emoji, combinanti, ZWJ, newline, NUL, ago vuoto e input non valido. Il conteggio non è una misura di grafemi. Riutilizzare native API quando la semantica coincide, adattare solo dove necessario; niente prelude, grammatica o nuovo runtime.

## 0.84 — decoder JSON specializzato da un contratto

Il contratto è l'unica fonte delle firme. Il generatore converte lo schema chiuso già verificato in un manifest host strutturale e riusa il medesimo schema per i validatori esistenti JS/PHP della 0.46. La capability nativa rimane confinata al provider. Non aggiungere Dynamic o un parser JSON proprio. Primo incremento concreto: eccezione al confine per dati non validi, non ancora Result; valutare un'estensione fallibile tipizzata quando si possa conservare un'unica firma senza duplicare l'algebra dei tipi nel manifest.

## 0.85 — errori JSON come valori

Il Result appartiene al contratto Mira, non al manifest. Si conserva l'ABI strutturale esistente e si usa un envelope privato {values: [payload], error: Text} a cardinalità zero/uno, costruito soltanto dall'adapter che valida. Il provider costruisce Ok/Err con i costruttori ordinari tramite fold. Nessuna duplicazione dei validatori o del tipo di successo nel manifest; il generatore verifica che i due decoder condividano lo schema. La firma del contratto contiene entrambe le dichiarazioni esplicite e un controllo di coerenza impedisce divergenze; non si introduce ancora alias di tipo strutturale. I dati non validi sono gestiti con match; i bug host inattesi non vengono trasformati indiscriminatamente in errori di dati. L'envelope non è zero-cost: è un adattatore pragmatico, non una proposta per un ABI generale.

## 0.86 — separare data civile, istante e durata

Date opaco in Services / Date, costruzione controllata dal provider e rappresentazione non osservabile dal consumatore. Nessuna dipendenza o nuova sintassi. Aritmetica nativa in UTC per evitare DST e timezone impliciti. Nessuna semantica implicita di ora corrente. Per ora valid date: permette un controllo preventivo, gli errori di costruzione/arithmetic sono eccezioni; introdurre Result e clock/Instant solo con contratti concreti. I Number usati per i giorni richiedono controllo runtime di integrità, finché il manifest host non espone Integer. L'uso di Date non implica che i dati serializzati siano già validati.

## 0.87 — persistenza testuale con provider sostituibili

Contratto minimo e provider Browser/Files separati, non un filesystem virtuale. L'applicazione non decide percorsi, namespace o backend. La lista a cardinalità zero/uno distingue assenza da testo vuoto senza tipi host nominali; non è una nuova Option implicita. Scrittura e rimozione sono effetti sincroni espliciti con true al successo e eccezione al fallimento. Non si presume purezza delle chiamate host, né si promettono transazioni o ordinamento tra dichiarazioni indipendenti: chiamare in risposta a eventi o concatenare dipendenze. Il laboratorio esegue solo programma repository-owned già compilato, non usa il worker (localStorage non è disponibile lì). Si rinvia l'integrazione con schema/versioning del registro esistente, un codec JSON generico, I/O asincrono e Result con errori strutturati.

## 0.88 — GET testuale come effetto

Il descrittore è costruito in Mira, senza Promise o URL nel linguaggio. La capability è associata dall'host a un endpoint fidato. Distinguere risposta HTTP anche non 2xx da errore trasporto; la decodifica JSON rimane separata. JS usa fetch/ReadableStream e cancellazione, PHP stream nativo sincrono con timeout di inattività. Non pretendere equivalenza temporale tra host, non introdurre scheduler PHP. Il modulo è puro e il runtime effects 0.35 può consumarne il descrittore senza modifiche. Il laboratorio usa direttamente lo stesso handler, non un nuovo runtime GUI. Il limite streaming non sostituisce i limiti dei trasporti o la difesa SSRF per URL arbitrari; non esporli. Nessuna grammatica o AST nuova.

## 0.89 — dogfooding: importare una lezione

Comporre cinque servizi già esistenti in un programma checked; nessuna estensione al compilatore. Serve uno schema JSON specifico della app (data aggiunta); generatore e adapter invariati, piccolo provider Mira ripete la conversione strutturale -> Result, candidato a riuso successivo. Il build compone manifest espliciti e rileva capability duplicate. HTML/JS conserva l'orchestrazione asincrona e la UI; la logica di dominio e la decisione di persistere sono Mira. Il record di riepilogo con accepted/error non è un nuovo tipo Result generale; si potrà migliorare dopo aver testato la comodità del sistema. Archiviazione di un singolo JSON originale evita introdurre un encoder speculativo. Il pilota non è un registro multi-lezione; è un test verticale delle librerie. Prossime necessità osservabili: composizione di manifest/decoder, schema e codec per più record, effetti tipizzati e UI checked, non nuove feature speculative.

## 0.89.1 — consolidare prima di espandere

Audit dei servizi 0.83–0.89: mantenere Text Unicode scalare, Date civile opaco, storage delimitato e GET a endpoint fidato; sono scelte documentate, non bug. Correggere invece il troncamento HTTP PHP e l'UX di retry/importazione, aggiungere test Chromium reali. La lunghezza dichiarata è verificata per risposte senza Transfer-Encoding (eccetto 204 senza corpo); la completezza di altri framing HTTP resta responsabilità dello stream nativo, non una garanzia per server malformati. Non cambiare la grammatica. Debito osservato: uguaglianza Number PHP vs JS (anche sezioni), errori prevedibili ancora eccezioni, duplicazione glue JSON/Result e composizione manifest manuale, precisione monetaria applicativa. Le vecchie PR sperimentali aperte non vengono chiuse né integrate automaticamente. La prossima iterazione deve dare precedenza alla correttezza dei valori prima del tooling multifile.

## 0.89.2 — uguaglianza Number indipendente da int/float PHP

Correggere il limite già documentato in 0.42. Non usare == PHP indiscriminatamente. Il checker produce un fatto locale di emissione per le rappresentazioni scalari risolte; PHP numerico checked usa confronto nativo, Text/Boolean stretto, fallback solo per polimorfismo eraso o unchecked. JS invariato. Nessuna nuova sintassi, AST, typeclass, helper globale o cambio dei contratti. Il fallback ha un costo runtime non misurato; il percorso specializzato non ha chiamate aggiuntive. La correttezza numerica generale resta separata.

## 0.89.3 — audit aritmetico e resto portabile

Scegliere la semantica Number di % già espressa da JS e riusare PHP fmod. Correzione in binarySource condiviso, nessuna nuova AST, guardia, libreria o modifica al solver. Il costo della funzione nativa PHP non è zero-cost dimostrato; non specializzare il resto intero senza una prova e una misura concrete. Conservare le precedenti regole statiche sui raffinamenti. La matrice differenziale copre casi finiti portabili, non dimostra l'equivalenza numerica generale. Divisione per zero, overflow e politica dei non finiti restano una decisione separata: non imporre fdiv o cast generalizzati per nascondere divergenze. Prima della 0.90 rimane la coerenza delle API/Result/Option (0.89.4 proposta).

## Direzione dopo la 0.89.3

La revisione complessiva è in [Consolidamento Mira 0.83–0.89.3](consolidation-089.md), incluso nel quaderno Studio. La 0.89.1–0.89.3 sono integrate con CI verde. Prossima proposta: 0.89.4, coerenza Option/Result senza nuove keyword; decisione separata per divisione per zero, non finiti e overflow. Poi 0.90 tooling multifile, 0.91 codec, 0.92 GUI checked, 0.93 effetti tipizzati, 0.94 workspace. Numerazione indicativa e priorità rivedibili: la 1.0 deve essere uno strumento di lavoro, non una conta di feature.

## Registro storico delle questioni aperte

[Registro delle questioni aperte 0.1–0.89.3](open-questions.md): indice permanente con ID, stato, riferimenti e distinzione tra questioni irrisolte, limiti parziali, rinvii, verifiche e risoluzioni. Incluso nel quaderno Studio; aggiornare le voci ad ogni incremento pertinente.

## 0.89.4 — vocabolario comune delle API (primo incremento)

Data / Outcome è un normale modulo Mira, non prelude implicita. Option e Result condividono identità nominale e rappresentazione tag/value già esistente. Necessario supportare import selettivi di tipi nei contratti indipendenti per il decoder applicativo. Si migra il pilota: JSON e data condividono Result, lettura storage espone Option. Date Safe e Storage Optional sono sottili facciate Mira sopra contratti nativi esistenti, senza nuovi adapter host. Le vecchie API restano disponibili; il generatore JSON accetta un'identità Result dichiarata nella configurazione e verifica ancora struttura e payload. Errori I/O Storage non vengono convertiti in None; rimangono eccezioni. Date Safe copre solo costruzione da testo; fallimenti add days e scrittura/rimozione restano aperti. L'envelope JSON privato, doppia validazione data e costo dei tag non sono zero-cost misurati. Non fingere di aver uniformato tutti gli errori in questa iterazione.

## 0.89.5 — persistenza fallibile con errori nominali

Dopo la 0.89.4, Services / Storage Safe dichiara try read text: -> Result (Option (Text), Storage Error), try save text:for: e try remove text: -> Result (Boolean, Storage Error). Data / Storage Outcome condivide la somma Storage Error (InvalidKey, InvalidText, ValueTooLarge, StorageFailure) e traduce gli envelope strutturali degli adapter. Il Boolean true è il successo già esistente, non una nuova unità; nessun payload di successo inventato in caso di errore. I provider Browser/Files riusano le operazioni esistenti, confinano le nuove capability e catturano le eccezioni previste del confine, non ogni eccezione del programma. La configurazione iniziale PHP non valida rimane errore di setup. Corretto il caso di directory scomparsa/inaccessibile prima di stat: non è assenza del dato. Rimangono limiti dei filesystem, race, permessi e distinzione tra errori di stat; nessuna garanzia universale. Le API storiche rimangono disponibili e il formato persistito non cambia. Il pilota gestisce errori di recupero, scrittura e rimozione senza confonderli con None né perdere la bozza; può riprovare. Nessuna nuova sintassi, AST, checker, emitter o dipendenza. Costi di envelope, match, allocazioni e controlli directory non misurati. La generalizzazione del codec host e la migrazione JSON/Date restano aperte.

## 0.89.6 — Date fallibile con identità opaca condivisa

Services / Date Safe diventa contratto indipendente: try date from: e try add days:to: restituiscono Result (Date, Date Error). Data / Date Outcome dichiara InvalidDate, InvalidDayCount e DateOutOfRange; date error code: converte in testo al confine UI. Si sostituisce la firma Text della facciata sperimentale 0.89.4, incompatibilità pre-1.0 documentata; il contratto originale Services / Date resta invariato. Il conteggio mantiene Number per restituire un errore nominale anche per valori frazionari o non finiti; MAX 3652058, calendario civile 0001–9999, nessun nuovo algoritmo o clock. Due capability scoped, stessi adapter nativi con DateFault, envelope strutturale privato e provider Mira. Non si catturano errori arbitrari del programma. Il provider Safe non possiede la rappresentazione di Date: la ricostruzione da ISO attraverso date from: ripete il parsing dopo il successo host. Non aggirare l'opacità né creare un secondo Date per risparmiare questa validazione; misurare prima di estendere il confine host o il contratto originale. Il pilota usa gli errori nominali e mantiene i messaggi esistenti. Nessuna modifica al compilatore, AST o emitter. Le nuove API sono disponibili nella composizione Studio; il tooling CLI multifile rimane aperto.

## 0.89.7 — consolidamento JSON e radici esplicite

I due decoder usano la stessa identità Data / Outcome / Result e la funzione parametrica decoded result: di Data / Decoder Outcome. Si elimina il fold duplicato nei due provider, non il lavoro runtime di conversione. L'envelope privato dei decoder fidati contiene zero o un valore; il helper non è un validatore di input arbitrari, e più valori darebbero l'ultimo. Restano Text e invalid_json_data perché oggi il decoder non distingue categorie di errore; non inventare un tipo nominale privo di informazioni aggiuntive. L'identità locale Services / Json / Result e i relativi export sono sostituiti (migrazione pre-1.0). Il generatore richiede per default l'identità comune e permette resultType esplicito per contratti storici, mantenendo i controlli strutturali. Gli adapter e la policy wire non cambiano. Per non duplicare i sorgenti comuni si anticipa un piccolo pezzo di 0.90: --module-root, ripetibile, solo per import logici; risoluzione ambigua rifiutata anche fra entry e libreria, symlink dei file non supportati, directory esplicite risolte rispetto al cwd, import legacy a file ancora relativi all'entry. Nessun package manager, nuova grammatica o sistema di serializzazione. Il CLI resta un host del resolver e il compiler core è invariato. Non è una cache di build: le impronte dei sorgenti continuano a rappresentare i contenuti logici effettivamente letti.

## 0.90 — dal programma al progetto

Il pilota delle lezioni ha reso evidente la duplicazione dell'assemblaggio di moduli, manifest e binding. scripts/project.mjs separa caricamento, composizione e compilazione. La configurazione format:1 dichiara entry, root/include, host e binding comuni/per target; il solo generatore JSON già necessario resta una fase opzionale. Il build Studio usa il manifest del pilota invece di elencare a mano i singoli moduli. Il comando standalone npm run build:project -- <manifest> <output> usa il medesimo bridge Haxe e assemblatore, senza costruire la PWA; test di uguaglianza esatta degli output e manifest, oltre ai test applicativi JS/PHP. Nessuna nuova sintassi Mira, AST, runtime, package manager o framework. Per ora build checked, scansione eager dei sottoalberi dichiarati, nessun import legacy a file nel nuovo formato, nessun cache o packaging host. Il costo del build e della scansione non è misurato. Duplicati e conflitti sono errori, non regole di precedenza. Vedi module-design.md e il manifest reale.

## 0.91 — nucleo indipendente di dati tipizzati

Si estrae la parte comune a JSON e RPC in runtime/js/typed-data.js e runtime/php/TypedData.php; scripts/data-schema.mjs condivide il controllo di ammissibilità degli schema a build time. Il decoder JSON non dipende più da MiraEffects o Mira/Rpc. Il runtime RPC mantiene le funzioni pubbliche di compatibilità, la policy HTTP e i limiti di trasporto; il suo bundle include il nucleo dati. decodeJson/encodeJson usano lo stesso schema strutturale del compilatore, con limite 16 KiB UTF-8 e profondità dei valori 30; nessuna coercizione. Il validatore checked rifiuta Unicode non scalare, liste sparse JS, record non semplici, record vuoti o chiavi numeriche e numeri non portabili. Gli errori JSON previsti restano invalid_json_data; non si catturano errori arbitrari dell'applicazione. L'encoder è per ora una funzione host utilizzabile con lo schema generato, non un nuovo selettore Mira o una generazione automatica di codec per ogni tipo. Parità dei valori dopo round-trip, non uguaglianza byte per byte del testo JSON: escaping, ordine campi e formattazione numeri possono differire, anche al limite dimensionale. Valori in-process fidati, non sandbox per oggetti JS ostili. Non cambiano grammatica, AST, checker, ABI o struttura degli schema. Rimangono aperti Integer, refinement, nominali, somme, tipi ricorsivi, gestione errori strutturati e integrazione form; misurare prima di generalizzare.

## Projection Lab — direzione concordata (27 novembre 2026)

Vedi il documento [Proiezione strutturale, UX e dogfooding](projection-editor.md) per l'editing diretto dell'AST, la proiezione HTML, gli snippet semantici e i typed holes, la navigazione, il toolkit grafico e i criteri ergonomici. La persistenza primaria AST/JSON/database resta una scelta aperta. Si tratta di una direzione progettuale, non di funzionalità implementate.

## 30 novembre — Knowledge Graph, Core Library e astrazioni statiche

Il [capitolo trasversale](knowledge/trajectory.md) ricostruisce il ciclo dal grafo scritto in Mira alla libreria nativa di liste/indici, allo Usage Index e ai tipi funzione, alias, firme separate, contratti GUI e vincoli generici. Integra le motivazioni, le alternative non adottate e i limiti del lavoro. Le PR 177–203 sono consultabili nell'Atlante e nei Percorsi; #203 rimane aperta alla fotografia. Non è una nuova versione del linguaggio.


## 3 dicembre 2026 — comparabilità numerica e inferenza dei letterali

Il caso reale `(length of: items) == 0` ha evidenziato la distinzione
fra identità dei tipi, assegnabilità direzionale e comparabilità scalare.
La [PR #258](https://github.com/Spyryto/Mira/pull/258) è integrata con CI
verde. Abbiamo scelto di aggiungere una sola relazione statica, non di
rendere Integer e Number unificabili: gli invarianti di collezioni,
firme e identità nominali rimangono intatti. Non si proietta indiscriminatamente
la rappresentazione numerica dei nominali, perché domini quali metri e
secondi non devono diventare intercambiabili per effetto di un operatore.

L'alternativa inizialmente discussa (inferire Integer per i letterali
interi, Number per i frazionari) non è stata adottata: contraddice la
policy intenzionale 0.53 e richiederebbe una decisione sulla propagazione
del tipo attraverso liste, condizionali e inferenza polimorfica.
I fatti numerici separati già consentono prove di integrità. Una futura
revisione dovrà essere motivata e testata autonomamente, non essere un
effetto collaterale della riparazione di ==.

La soluzione riusa ScalarEq e l'emissione numerica 0.89.2; nessuna
conversione runtime nuova. È un incremento circoscritto, non una
generalizzazione del subtyping o del sistema dei vincoli. I dettagli,
gli esempi positivi/negativi, i limiti e le prove CI sono nel
[manuale del type checker](type-checker.md#compatibilita-numerica-pr258).


## Native extern (sperimentale)

Una firma tipizzata, implementazioni JS/PHP delimitate come testo nativo, espressioni o corpi multilinea. Checked e permesso esplicito allowExterns; il corpo è fidato, non analizzato. Funzione diretta senza dispatch host, non ancora inline. Vedi [Native extern](externs.md) e la sezione dedicata in Mira Docs.


La sintassi concordata è `selettore: arg (Tipo) -> Tipo = extern { JS expression: "...", PHP body: "..." };`. Il costrutto appartiene al corpo della funzione; la forma prefissa iniziale è stata rimossa. Le etichette sono target e forma seguiti dai due punti. Nessuna modifica alla semantica o al modello di autorizzazione.

## Audit iniziale di utilizzabilità (7 dicembre 2026)

Baseline sorgente main: `145aaf9719adf94d846e70ef63a17893d040a36b`, package 0.108. La PR documentale #339 (head `04f7a38a9e02a0d0172e7bd26e55f91fa878fd14`) ha quattro workflow verdi: [full-stack](https://github.com/Spyryto/Mira/actions/runs/47821942501), [compiler](https://github.com/Spyryto/Mira/actions/runs/47821942535), [Studio](https://github.com/Spyryto/Mira/actions/runs/47821942764), [SDK](https://github.com/Spyryto/Mira/actions/runs/47821942858). È evidenza del codice invariato della PR documentale, non una nuova esecuzione indipendente sullo SHA main. La pila Soil #313–#338 resta esclusa. Audit del sorgente, dei test e delle istruzioni; non certificazione di un nuovo progetto costruito da zero o di un servizio produttivo.

| Area | Evidenza disponibile | Lacuna / priorità |
|---|---|---|
| GUI locale | Registro 0.34 compilato JS/PHP; adapter e controlli GUI testati separatamente; istruzioni in studio.md; Lesson Import provato in browser con localStorage | Mancava nella suite fullstack il ciclo browser del registro locale; questa candidata lo aggiunge (CI ancora necessaria). Il registro usa manifest render non checked e persistenza specifica dell'app; backup/sync non supportati |
| Full-stack | test/fullstack.test.mjs: Chromium reale, PHP, SQLite, quote RPC, aggiunta, lettura, ore, pagamento, rimozione, riavvio, errore rete, conflitto 409 e input invalidi | Snapshot JSON in una riga SQLite, non libreria DB relazionale; build dedicata al registro, compilazione client/server ordinaria non checked; autenticazione e deployment pubblico assenti |
| Network-aware | effects.test.mjs: commit prima del lancio, staleness, stop/remount, RPC e HTTP loopback, limiti e abort; ui-host.test.mjs monta demo compilata | Demo GUI usa timer simulato; import lezione usa HTTP reale ma non prova da solo il ciclo completo concorrenza/cancellazione. Unire in una sentinella reale senza duplicare scheduler; HTTP testuale GET a URL fidato, PHP sincrono |
| Studio / Doc | test/studio.test.mjs, UI host e workflow Studio con browser, editor, diagnostica, Doc offline, Windows | Percorso unico da progetto nuovo a build/deploy non ancora provato; riferimento API generato da contratti e costruttori, non guida completa di assemblaggio |
| Libreria e tooling | build:project checked con provider target e decoder opzionale; API Soil Text, Date, Storage, JSON, HTTP, GUI; README dei provider | build:project emette programmi/manifest, non assembla tutti gli adapter o una app full-stack; DB e remoting non hanno ancora un percorso riusabile equivalente al pilota completo |

### Riproduzione

Dal root, Haxe 4.3.7, Node >=22, PHP 8.3 con PDO SQLite, Chromium per il test browser (CHROME_BIN opzionale).

- `npm run test:fullstack`: test browser e backend reali. `npm run build:fullstack` e `php -S 127.0.0.1:8080 -t dist/fullstack/public`: percorso locale del registro; servire solo public. Non usare dati personali.
- `npm run build:studio` e `php -S 127.0.0.1:8081 -t dist/studio`: aprire persistent-ledger.html, effects-demo.html, lesson-import.html e la home Studio. I test statici si eseguono con `node --test test/studio.test.mjs test/ui-host.test.mjs` dopo la build.
- `npm run build` e `node --test test/effects.test.mjs`: confini HTTP/RPC e lifecycle; `npm run build:project -- examples/soil-storage/mira.project.json dist/soil-storage`: progetto checked con provider, non un bundle eseguibile autonomo senza host.
- [Studio e registro](studio.md), [interop](browser-interop.md), [moduli e build](module-design.md), [Core Library](core-library.md), [riferimento](reference/README.md).

### Priorità risultanti

1. Consolidare le sentinelle già presenti: test reale del registro locale, poi percorso network-aware con HTTP reale e lifecycle.
2. Rendere riproducibile la creazione di una piccola app checked full-stack partendo da un progetto nuovo; estrarre il minimo contratto DB riusabile (SQLite nativo, query parametrizzate, errori, transazioni dove necessarie), documentare remoting e adapter. Verificare prima i limiti del pilota, non introdurre ORM o package manager per principio.
3. Un percorso di avvio in Mira Docs con manifest, codice, host necessari, build, esecuzione e limiti dei target; verificare il percorso come test di accettazione. Separare sviluppo locale e distribuzione produttiva.
4. Rivalutare gli approfondimenti del linguaggio (effect system compreso) a partire dai problemi incontrati. Non subordinare le sentinelle al completamento di Soil.

Il nuovo test locale deve verificare CRUD di esempio, persistenza dopo reload, input vuoto e conservazione dell'archivio corrotto in Chromium reale. Non modifica il runtime, non prova multi-tab, backup o guasti del dispositivo; non sostituisce le verifiche di accessibilità, browser mobile o offline. Lo stato della candidata è in CI, non ancora una nuova baseline integrata.

### Sentinelle — consolidamento candidato dopo #340

La #340 ha quattro workflow verdi, incluso [full-stack con Chromium](https://github.com/Spyryto/Mira/actions/runs/47822951185). Il registro locale ora ha evidenza CI del ciclo aggiunta/ore/pagamento/rimozione, reload, input vuoto e protezione dell'archivio corrotto. Non è ancora integrato in main.

La candidata successiva estende lo stesso test browser con test/fixtures/network-sentinel.html e network-sentinel.js. Riutilizza il programma Mira del laboratorio effetti, il renderer e MiraHttpHost.textService senza riscrivere il reducer. Un server HTTP Node su loopback serve gli asset reali e trattiene le risposte fino al rilascio del test: seconda risposta prima della prima, incremento durante attesa, HTTP 503 e stop con richiesta pendente. Verifica stato e DOM, chiusura prematura della risposta lato server e segnale di abort lato browser, assenza di mutazioni dopo stop. Gli URL sono scelti dal fixture host e il payload del trasporto è true; la classificazione 503 in errore applicativo avviene nel bridge specifico della sentinella. Il laboratorio pubblico offline conserva il servizio simulato. Non è un nuovo servizio di produzione, né dimostra l'annullamento del lavoro remoto già iniziato. Nessuna modifica al compilatore, scheduler o adapter HTTP. Test candidato da verificare in CI. Dopo questo consolidamento la priorità passa al percorso DB riusabile e checked full-stack, non ad altra profondità sugli effetti.

### Database: primo percorso riusabile candidato

Dopo #341 (5/5 workflow verdi, incluso HTTP reale), la priorità passa al DB. Il contratto Services / Database è checked e riusa Result. Primo target PHP/PDO SQLite, query registrate, parametri testuali, righe testuali in ordine e conteggio di scrittura. Il registro migra il proprio accesso allo snapshot attraverso examples/fullstack/Database.mira compilato con buildProject; stesso schema, transazione e logica di revisione. Il test indipendente usa una tabella relazionale SQLite, testo con SQL e Unicode, errori, restrizione delle capability e rollback. Il provider non promette SQL arbitrario, tipi SQL completi o transazioni generiche. Limiti e istruzioni in [Database](../lib/database/README.md); API e Soil Docs aggiornate. Validazione candidata in CI, nessuna misura prestazionale. La prossima esigenza è un consumer relazionale applicativo più ricco, senza sviluppare un ORM.

### Database — secondo consumer relazionale candidato

La #342 ha cinque workflow verdi ([full-stack](https://github.com/Spyryto/Mira/actions/runs/47866394841)). Il nuovo examples/relational-lessons usa il contratto Database senza modificarlo: due tabelle STRICT, FK attiva, JOIN, LEFT JOIN e aggregazioni, dati persistiti tra processi PHP. La composizione enroll è Mira checked con Result; il CLI fidato gestisce SQL, transazione e rollback su Err. Le colonne INTEGER vengono proiettate esplicitamente a Text. Il test usa un DB temporaneo e prova anche fallimento della seconda INSERT, durata non valida, allievo assente, cancellazione vincolata e conteggio zero. Istruzioni riproducibili nel README dell'esempio e Mira Docs. Questa è una sentinella DB/CLI aggiuntiva, non un nuovo full-stack o prova di deploy. CI candidata necessaria. Non ampliare subito tipi SQL: il prossimo bisogno è rendere riusabile remoting/build per una nuova app checked.

### Remoting — secondo consumer candidato

La #343 ha superato full-stack, SDK e Haxe al momento dell'avvio; gli altri workflow erano ancora in corso. Il nuovo assembler build-rpc-project.mjs usa buildProject su un progetto PHP checked e generateRpcContract per registrazioni host, con descriptor fidato e lista esplicita di file. Output nuovo, public/private separati, nessuna compilazione unchecked del server. CLI e RPC condividono catalogo SQL e transazioni in application.php. Il test usa il runtime JS esistente su HTTP loopback e verifica errori, rollback, riavvio, parità CLI e accesso ai file privati negato. I contratti wire di kind host restano validati esplicitamente, non inferiti; niente GUI o deploy produttivo. CI candidata necessaria. Prossima priorità: GUI checked e guida da progetto nuovo.

### GUI checked — applicazione relazionale candidata

La #344 ha cinque workflow verdi. Il nuovo assembler supporta opzionalmente un progetto JS checked con lista esplicita di asset pubblici. Client.mira dichiara stato, messaggi, effetti, transizioni e View (Model) e riusa i costruttori GUI, il renderer e lo scheduler. Bridge JS specifico del consumer valida righe, chiavi, conteggi e normalizza il wire eterogeneo; non è inferenza RPC. Il test aggiunge Chromium con form, scrittura/lettura SQLite via RPC, JOIN, rollback, stop/restart server, recupero e reload. Limite 100 righe visualizzabili, nessuna autenticazione o deploy produttivo; CI necessaria. Non cambia compilatore, database o scheduler. Prossimo passo: guida e verifica da progetto nuovo.

### Mira-first — ridurre il codice infrastrutturale per applicazione

La #345 ha cinque workflow verdi. L'autore ha chiesto di evitare JS/JSON a ogni applicazione: priorità all'eliminazione del bootstrap duplicato, poi contratti RPC condivisi/manifest derivati, configurazione Mira ed entry point server. Il primo profilo rpc-table riusa il bridge e il manifest checked del registro, ma li rende SDK comuni: configurazione letterale Client Protocol.mira, HTML generato, nessuna modifica Client/App.mira. Tre file applicativi rimossi (client.js, index.html, client-host.json); tre descriptor JSON e codice PHP restano. Non generalizzare il profilo oltre il protocollo dichiarato; preservare validazione, percorso custom e sentinelle. Test candidato in CI; non dichiarare zero native code o zero JSON.

### Mira-first — contratto table condiviso candidato

#346 cinque workflow verdi. Il protocollo condiviso Protocol.mira sostituisce la mappa PHP e le dichiarazioni client duplicate; proiezioni pubblica/privata distinte, check delle firme esportate usando compiler.check e Result nominale, validazione runtime prima del commit via RpcTable.php. Scope: azioni Text, Result di righe Text o conteggi, modalità read/write dichiarata e non inferita. Nessun cambiamento a Client.mira, App.mira, scheduler o DB. CLI usa ora il bundle assemblato con contratto privato accanto a program.php; il compilatore standalone resta disponibile, percorso CLI migrato nella guida. Profilo legacy conservato. Test candidato con errori di firma, parità CLI/RPC e Chromium. Prossima priorità: Project.mira e riduzione bootstrap server.

### Mira-first — Project.mira candidato

Dopo #347 (full-stack, Haxe, SDK e performance verdi all'avvio, Studio ancora in corso), il registro sostituisce i tre descriptor JSON con Project.mira. Profilo esplicito sqlite-rpc-table, format 1, lettura letterale AST, espansione in memoria in descriptor esistenti, loadProjectConfig riusa la validazione del loader. Dipendenze SDK risolte dal repository, sorgenti relativi al progetto. Il test confronta tutti i byte del bundle con i tre JSON precedenti e conserva la sentinella Chromium. Nessuna nuova sintassi, compilatore o runtime; niente configurazione universale. I tre JSON non sono più necessari per questa app, mentre schema SQL, catalogo/transazioni e bootstrap PHP restano. Prossima priorità: bootstrap server generato, poi guida e nuova applicazione. CI candidata necessaria.

### Mira-first — server SQLite generato candidato

#348 cinque workflow verdi. Il profilo sqlite-rpc-table aggiunge la variante statements/database: catalogo SQL letterale Mira, metadata privati generati, endpoint e CLI SDK, lifecycle SQLite condiviso. Rimossi application.php, rpc.php, run.php del registro; services.mira punta al callable fisso miraTableRpc. Nessun cambiamento a Client/App/Protocol, schema o ABI Database. Validazione parametri e risultati RpcTable prima del commit; query_only sulle letture dopo inizializzazione. Non è un parser SQL né un sandbox; SQL fidato e modalità dichiarata. Compatibilità con precedente profilo native e JSON; test candidato verifica parità degli asset/programmi e le sentinelle reali sul bundle generato. Nessun PHP/JS/JSON/HTML specifico del registro, ma SQL esplicito e limiti del profilo restano. Prossimo passo una nuova applicazione indipendente senza infrastruttura nativa, poi guida. CI necessaria.

### Mira-first — secondo dominio candidato: inventario

#349 cinque workflow verdi. examples/inventory nasce usando solo il profilo sqlite-rpc-table: sei Mira e schema SQL, nessuna modifica a compiler, runtime, SDK o assembler. Articoli e movimenti, strict integer, FK e giacenza non negativa; Mira compone due Result e il runtime condiviso garantisce rollback su Err. Test candidato Chromium reale con carico/scarico, rollback e riuso del codice, input non valido, reload e parità CLI; asset SDK identici al registro. Il sorgente client ripete il pattern di stato/transizione e i nomi delle azioni: osservazione da registrare, non nuova astrazione obbligatoria. La prova copre il profilo esistente, non qualsiasi applicazione full-stack. Prossimo passo guida applicativa in Mira Docs con istruzioni riproducibili, dopo CI verde.

### Mira-first — guida applicativa candidata

#350 cinque workflow verdi. La sezione Applicazioni di Mira Docs è un documento checked (JS/PHP) con architettura, dieci capitoli, diagrammi, codice completo e laboratorio locale; la build legge i sette sorgenti dell'inventario direttamente, genera le misure e li pubblica nella cache offline. La sentinella Chromium ricrea l'applicazione da una directory nuova con i sorgenti pubblicati, anziché usare direttamente examples/inventory. Il test Studio controlla parità sorgenti e navigazione, quello offline controlla pagina e download senza rete. Nessun nuovo runtime o compilatore. La guida non esegue PHP nel browser; il laboratorio richiede server locale. La candidata deve superare CI e preview prima del consolidamento.

## Consolidamento dei due filoni (7 dicembre 2026)

Le candidate #338 (Soil/extern/ottimizzazioni/contratti/requirements) e #351 (utilizzabilità applicativa, database, profili full-stack, inventario e guida) discendono entrambe da main 145aaf9719adf94d846e70ef63a17893d040a36b. Tutti e cinque i workflow di ciascuna candidata sono verdi. Il merge di consolidamento conserva entrambi i genitori e combina le dieci modifiche concorrenti a documenti, build, loader e test. Non è una validazione del risultato congiunto: richiede nuova CI, inclusi compiler, SDK, performance, Studio offline e sentinelle applicative reali. Nessun aggiornamento a main prima di preview e revisione. Limiti invariati: profilo SQLite/RPC table locale, nessuna autenticazione o migrazione automatica; contratti di effetti e host requirements non provano purezza. La guida da sorgenti pubblicati e la catena Soil precedente devono sopravvivere insieme. Non chiudere automaticamente le PR alternative prima della revisione.


## Dogfooding dei generatori — primo incremento

Preferire Mira per i nuovi generatori e migrare progressivamente quelli esistenti, salvo impedimenti tecnici concreti. Il rendering dei tipi RPC portabili di scripts/data-schema.mjs passa al modulo checked scripts/data-type-emitter.mira, compilato con il bridge esistente e riusando Soil Text. La validazione del JSON grezzo (sottoinsieme wire, profondità e nomi) resta al confine JS; un adattatore produce un grafo postorder con indici sicuri. Il modulo Mira percorre il grafo e genera Text; accesso indicizzato nativo fidato e join Text riusano il target. Cache per identità del compilatore; nessun nuovo runtime o sintassi. Non è ancora metaprogrammazione a compile time: è un programma Mira eseguito dalla build. Test di parità testuale JS/PHP, profondità e casi negativi; i contratti generati continuano a essere verificati dal compilatore. Nessun accesso a filesystem o rete dal modulo Mira. CI candidata necessaria. Prima di migrare il controllo wire e altri generatori, valutare il costo del grafo/adattatore e le esigenze di tipi ricorsivi/ADT.
