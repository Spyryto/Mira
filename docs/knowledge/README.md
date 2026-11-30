# Mira Knowledge Graph — incremento 1

Primo esperimento di dogfooding: **tutta la semantica del grafo in Mira**. Nessun nuovo DSL, database, framework o algoritmo di grafo in JS/PHP.

- `lib/graph/graph.mira`: grafo parametrico, ID nominali distinti, ricerca, adiacenze, audit e raggiungibilità.
- `model.mira`: tipi somma della conoscenza, relazione narrativa distinta dalle relazioni di implementazione, ripresa e successione.
- `pilot.mira`: estratto reale della roadmap dopo 0.89.3 (versioni, PR 126–136 e 173, HOST-02 e TOOL-01). Le date sono date di merge delle PR, non date dei commit; le proposte non hanno una data propria.
- `scripts/knowledge-runner.mjs`: solo orchestrazione del compilatore, I/O, timing e serializzazione. In questa fase i file Mira vengono concatenati per compilare il programma chiuso; il passaggio a moduli pubblici è successivo.

## Verifica

```sh
npm run build
node --test test/knowledge-graph.test.mjs
node scripts/benchmark-knowledge.mjs
```

I programmi sono compilati con `--checked` sui due target. Le proprietà globali (identità univoche ed estremi esistenti) sono verificate a runtime; il checker verifica la forma e le identità nominali. La raggiungibilità assume un grafo validato e termina anche con cicli. L'ordine restituito è quello deterministico di scoperta, non un ordinamento topologico o una BFS. Nel pilot la catena narrativa è lineare; l'ordine è editoriale e distinto dalla parentela Git.

Gli algoritmi iniziali usano scansioni di liste: non si presume che siano scalabili. Il benchmark usa catene con archi in ordine inverso e misura tempi di compilazione checked, processo completo e byte emessi, non memoria né prestazioni isolate. Il report CI conserva i campioni grezzi; niente soglie arbitrarie. Il JSON è un output, non l'implementazione.

## Limiti / prossimi incrementi

Il pilot non è l'intero atlante: le fonti originali restano intatte. Importazione integrale e lossless, controllo delle relazioni tipologiche fra categorie, indici, benchmark comparabili al nativo e visualizzazione in Mira sono passi successivi. Prima estendere il modello sulla base delle esigenze verificate, poi migrare le rappresentazioni. Il laboratorio non viene ancora pubblicato come pagina.

## Riscontro dal dogfooding

Il pilot ha fatto emergere la mancanza di `length of:` come selettore eseguibile. Dopo l'integrazione della PR #181, utilizza la primitiva nativa per la cardinalità, rimuovendo il conteggio mediante `fold`. I test negativi verificano prima che il prefisso di libreria e modello compili, per non confondere un errore della libreria con il rifiuto del caso negativo.

Il checker inferisce i callback prima di unificarli con il tipo della lista: una proiezione strutturale non basta a riconoscere un record nominale parametrico. Il pilot usa accessori con firme generiche esplicite (e annotazioni concrete dove possibili), preservando l'identità nominale senza modificare il compilatore. I payload delle somme sono costruiti con annotazioni esplicite. La PR documentale 127 è collegata con Documents, non Implements. La correzione è soggetta alla CI.

La cardinalità restituisce `Integer`, mentre il letterale numerico `0` è inferito `Number`. L'uguaglianza richiede ancora l'unificazione simmetrica dei tipi, diversamente dai confronti ordinati. L'audit usa `length of: ... <= 0` (cardinalità non negativa). Si conserva il contratto del checker; la possibile uniformazione dell'uguaglianza fra `Integer` e `Number` è una questione separata per Core Numbers.

I numeri delle PR sono dichiarati esplicitamente `Integer` prima di inserirli nel record nominale: il checker dimostra il literal a livello di dichiarazione ma non propaga ancora la prova numerica dentro tutti i campi di un record. Il modello mantiene la precisione del tipo e non ricorre a conversioni runtime.

## Profilazione per fase (incremento 2)

La baseline CI su 256 nodi, catena inversa, ha mostrato una forte divergenza tra JS e PHP (mediane del processo completo: 41,37 ms e 8495,75 ms, workflow 46313190543). Prima di cambiare l'algoritmo, `node scripts/profile-knowledge.mjs` misura separatamente costruzione del record grafo da liste già disponibili, audit, raggiungibilità e serializzazione, con clock monotoni del target. Tre processi indipendenti per ogni dimensione, target e ordine degli archi (diretto/inverso). Il risultato della visita viene verificato integralmente. L'harness non contiene algoritmi di grafo; chiama le funzioni emesse dal compilatore. I campioni grezzi sono conservati in `dist/knowledge/profile.json`. Non si misurano memoria, costruzione dei letterali o avvio del processo in questo profilo. La modifica non altera la baseline o il modello.

## Appartenenza con arresto anticipato (incremento 3)

`has node id:` e `has edge id:` utilizzano `any:satisfies:` invece del precedente fold. Gli ID restano nominali e il comportamento osservabile del grafo non cambia. Il profiler v2 confronta le due varianti con lo stesso compilatore, gli stessi dati e tutte le altre funzioni identiche. Il vecchio codice Mira è conservato soltanto in `test/fixtures/graph-membership-fold.mira`; non è un secondo algoritmo di produzione. Tre coppie di processi per ogni dimensione, ordine e target (72 misurazioni), alternando l'ordine delle varianti. L'output conserva il campo `variant`. L'algoritmo di raggiungibilità resta a scansioni ripetute: non si sostiene di aver risolto la complessità asintotica. Misurare prima di valutare Set e Dictionary.

## Adiacenze indicizzate (incremento 4)

`reachable indexed:from:` crea una sola funzione di lookup con `index:by:` sulle sorgenti degli archi e visita la frontiera a livelli. Ogni nodo raggiunto entra nella frontiera una volta; gli archi uscenti vengono letti quando si espande il nodo. Gli ID visitati rimangono una lista immutabile, dunque ricerca lineare di appartenenza e copie delle liste possono ancora costare O(V² + E V) nel caso peggiore. Non si promette O(V+E). Il numero di iterazioni esterne è limitato al numero dei nodi; come prima, si assume un grafo validato. L'ordine BFS può differire dalla scoperta del vecchio algoritmo; `reachable:from:` e la proiezione narrativa restano invariati fino a decisione esplicita sul loro contratto. I test verificano cicli, autoarchi, archi paralleli, nodi isolati, radice assente, identità nominale ed equivalenza dell'insieme raggiunto.

`node scripts/profile-knowledge-indexed.mjs` confronta scan e indexed su catene dirette e inverse da 16/64/256 nodi, JS/PHP, tre coppie per configurazione. Il tempo reachMs include la costruzione dell'indice; il profiler precedente rimane disponibile. Entrambi i benchmark eseguono codice Mira compilato, non algoritmi riscritti nei target. Report grezzo: `dist/knowledge/indexed-profile.json`. Nessuna soglia artificiale di velocità e nessuna conclusione prima della CI.


## Incremento 5 — Usage Index nel Knowledge Graph

Il modello estende la somma Knowledge Entity con Source, Symbol, Occurrence e Feature. Il programma checked `docs/knowledge/usage.mira` compone il pilot storico con tutti i file del corpus, un nodo per identità canonica del simbolo, un nodo per occorrenza e i metadati delle feature del catalogo. Contains collega file e occorrenza; References collega occorrenza e simbolo (anche per sezioni, senza pretendere esecuzione runtime); Exposes deriva esclusivamente da usageSelectors espliciti; Illustrates descrive la provenienza didattica di un'occorrenza. Non è una relazione di implementazione della feature. Le identità hanno namespace distinti e l'identità dell'occorrenza è la stessa chiave canonica già usata dal deduplicatore del Usage Index. Le coordinate sono Number al confine host, già validate dal produttore. Snippet, dichiarazione, unità, URL e fingerprint completi rimangono nel JSON Usage, raggiungibili per occurrenceId; il grafo non duplica il testo sorgente. Il pilot storico conserva i nodi e le relazioni originali; non vengono inventati archi fra storia e codice corrente. Il sito pubblica il JSON `docs/knowledge/graph.json`; la visualizzazione e l'importazione integrale dell'atlante sono incrementi distinti.

Il nuovo audit graph indexed costruisce indici di ID per verificare duplicati e dangling edges, preservando ordine e contratto dell'audit precedente (ancora usato nei benchmark storici). Non si sostiene una complessità lineare complessiva: le liste immutabili e la deduplicazione possono ancora avere costi quadratici. Test differenziali JS/PHP verificano audit e grafo completo, integrità, associazioni del corpus e conservazione del pilot. L'adattatore host si limita a I/O, proiezione dei record di ingresso e join testuale; nessun algoritmo di grafo viene scritto in JS/PHP.


## Incremento 6 — consultazione del vicinato del grafo

`docs/knowledge/view.mira` produce HTML statico dal grafo tipizzato, senza duplicare la struttura dei dati. Costruisce quattro indici (nodi per ID, archi entranti/uscenti, nodi per categoria); ogni scheda ha una destinazione stabile base64url dell'ID e link agli estremi delle relazioni in entrambe le direzioni. Ogni arco compare due volte nella vista, non nel modello. Le categorie e le etichette derivano dalle somme del modello con match esaustivo. I simboli e le occorrenze rimandano ai frammenti nel Usage Index. Il build genera `docs/knowledge/index.html` e il JSON invariato, con la stessa sorgente Mira compilata checked su JS/PHP nel test differenziale. L'host fornisce soltanto join, escaping, formattazione numerica e codifica delle ancore. Niente layout di forza o rendering di migliaia di archi su canvas; si privilegia la navigazione locale su schermi piccoli. Tutti i nodi sono presenti nell'HTML: questa prima vista non implementa ancora ricerca dinamica, virtualizzazione o importazione della storia completa.


## Incremento 7 — integrità semantica delle relazioni

Il controllo generico del grafo verifica identità univoche ed estremi esistenti, ma non il significato degli archi. `invalid knowledge relations:` costruisce un indice dei nodi una volta, verifica che entrambi gli estremi siano univoci e usa un match esaustivo sulla relazione per controllare categorie e direzione. Il tipo dell'entità è ricavato dalla variante della somma, non dal prefisso dell'ID. Narrative collega Merged/Proposal; Implements e Documents collegano Merged a Version; Resumes collega Merged a Proposal; Successor collega Version a Version. Contains, References, Exposes e Illustrates mantengono le direzioni documentate. Il report aggiunge invalidRelations e il flag valid richiede sia l'audit strutturale sia quello semantico. I test differenziali includono estremi validi ma invertiti o incompatibili, mancanti e duplicati.

Prima di importare tutta la storia occorre estendere esplicitamente il vocabolario: le 176 PR dell'evidence includono aperte e chiuse non integrate, che non devono essere rappresentate come Merged; le 41 diramazioni, 78 questioni, 20 roadmap, 21 percorsi e relativi passi sono entità editoriali distinte, non commit. Le 126 versioni sono documentate dall'atlante. La relazione di associazione fra PR e versione non implica implementazione: conservare collocazione e provenienza, e distinguere ordine narrativo da cronologia Git. L'importazione dovrà preservare gli ID originali, le date nullable, gli stati e i riferimenti alle fonti. Il pilot resta invariato in questo incremento; non viene dichiarata l'importazione completa.

## Incremento 8 — contratti espliciti delle funzioni di lookup

La libreria generica espone tre factory di funzioni, `index nodes:`, `index incoming:` e `index outgoing:`. Le firme esplicite ritornano rispettivamente `(Node Id) -> [Graph Node (T)]` e `(Node Id) -> [Graph Edge (R)]`: le identità nominali e il tipo dei payload restano nel contratto, anche dopo la costruzione dell'indice. Un indice si costruisce una volta per chiamata della factory e si consulta più volte; conserva ordine e duplicati, restituendo una lista vuota per chiavi assenti. La BFS indicizzata, l'audit semantico e il browser del vicinato usano le stesse primitive. Non viene aggiunto un nuovo runtime, un nuovo tipo di collezione o un algoritmo diverso; non si presume che la chiamata aggiuntiva sia gratuita né si dichiara un miglioramento prestazionale misurato. Le funzioni di scansione restano come riferimento e per ricerche singole. Test differenziali verificano parità con le scansioni, chiavi assenti, duplicati, istanze con payload di tipi differenti e rifiuto statico di Edge Id o firme incompatibili. Il file di libreria rimane concatenato dal runner, non ancora un modulo pubblico autonomo.

Con l'integrazione degli alias trasparenti `:=`, le firme ripetute diventano `Node Lookup (T)` ed `Edge Lookup (R)`. La vista del vicinato riusa gli stessi alias per le annotazioni dei callback; il checker continua a verificare la firma canonica e rifiuta le identità nominali o i payload incompatibili. Nessuna nuova rappresentazione runtime.

## Consolidamento documentale (30 novembre 2026)

Il [percorso progettuale nel perimetro recuperabile](trajectory.md) collega le richieste dell'autore, le PR 177–203, i motivi delle primitive di lista e indice, la documentazione degli utilizzi reali, le astrazioni di tipo e i residui. L'Atlante e i Percorsi aggiornano la propria fotografia a 203 PR; questo non significa che il grafo storico pilot sia già lossless. Importazione e nuovo vocabolario semantico restano KG-01. Le fonti storiche non sono sostituite.

## Incremento 9 — importazione di versioni, PR e questioni

Il pilot rimane un fixture immutato per i test e per le relazioni esplicitamente attestate. Nel grafo pubblicato, `history.mira` costruisce le entità a partire dalle fonti `evolution/data.json` ed `evolution/evidence.json`, usando gli stessi identificativi v-, pr- e proposal-: nessuna copia duplicata del pilot. Importa tutte le versioni (126), PR (203) e questioni storiche (78) della fotografia del 30 novembre. Le PR distinguono Integrated (data di merge), Open e Closed (chiusa senza merge), con data di apertura, URL, versione associata e collocazione. L'adattatore verifica i dati nullable e rinomina le colonne; non decide le relazioni del grafo. Le questioni mantengono codice, stato storico, origine, testo e fonte; non ricevono una data inventata.

Successor segue tutte le versioni reali, Associated è un'associazione editoriale PR-versione, non Implements. La PR #152 conserva l'etichetta ipotetica 0.109 nel payload ma non crea una versione implementata; non ha un arco Associated fino a un eventuale nodo reale. Question At segue il registro esplicito per versione. Le relazioni Narrative, Implements, Documents e Resumes attestate dal pilot sono conservate; il vecchio sottoinsieme Narrative non pretende di rappresentare tutta la sequenza. Lo stesso modello alimenta le schede del vicinato, con stati PR distinti e link ai percorsi. Test differenziali JS/PHP confrontano il grafo e l'HTML; il nuovo test confronta ogni payload e le associazioni con la fonte. Non si modifica ancora l'Atlante o la sua proiezione JS esistente. Diramazioni, roadmap, percorsi, passi, questioni correnti aggiunte dopo la fotografia storica e relazioni narrative complete sono incrementi successivi; KG-01 resta parziale. Non si dichiara importazione lossless dell'intero patrimonio.

## Incremento 10 — memoria progettuale

`planning.mira` aggiunge 9 ere, 41 diramazioni, 20 roadmap, 26 percorsi e 52 passi alla fotografia del 30 novembre (148 entità oltre alle 407 dell'incremento 9). Le ere conservano titolo, intervallo, date, commento e successione delle versioni; le diramazioni mantengono l'ancoraggio editoriale, origine, destinazione, stato, fonte, eventuale numero ipotizzato e nota. I campi opzionali di testo della fonte (nota e numero ipotizzato) usano stringa vuota per assenza; nella fotografia nessun valore presente è vuoto. Le roadmap conservano realizzato e residuo. I percorsi e i passi preservano gli elenchi ordinati di riferimenti; nessuna data è attribuita alle idee.

Nuove relazioni: Era Member; Branch Origin, Branch Destination, Branch Evidence, Branch Question; Journey Anchor, Journey PR, Journey Step, Step Question, Step Resumption. L'audit controlla categorie e direzione. Branch Evidence non significa Implements; Step Resumption ammette soltanto una PR integrata, come nel registro sorgente. La sequenza narrativa completa non è ancora un arco nel grafo: si conservano gli ordini espliciti dei percorsi, non si inventa una parentela Git. L'HTML del vicinato espone le nuove categorie e collega Atlante e Percorsi. L'adattatore decodifica le colonne, mentre entità, identità, relazioni, audit e rendering restano Mira. Test confrontano ogni payload e collegamento con i dati originali, oltre alla parità JS/PHP già esistente. Rimangono fuori questioni correnti post-registro, metadati editoriali delle viste e migrazione delle proiezioni Atlas/Journeys: KG-01 non è ancora chiuso.
