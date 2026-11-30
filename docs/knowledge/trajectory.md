# Mira — Dal Knowledge Graph alle astrazioni statiche

## Perimetro e provenienza

Consolidamento del 30 novembre 2026, fotografia delle PR 177–203. Questo capitolo riunisce il percorso Knowledge/Grafo/Liste e quello su tipi funzione, firme separate, alias e vincoli. Fonti: decisioni recuperabili delle due conversazioni, documenti tecnici e metadati GitHub. È una ricostruzione ragionata, non una trascrizione completa; non attribuisce all'autore ogni proposta dell'assistente. Gli stati valgono alla fotografia. Nessuna nuova feature è introdotta da questo aggiornamento.

## 1. L'obiettivo: un solo modello, molte viste

L'autore vuole consultare la storia e le ragioni progettuali di Mira senza aprire continuamente il repository. Un modello di conoscenza tipizzato in Mira deve essere la fonte comune di atlante, percorsi, Usage Index e consultazione del vicinato. JSON è la serializzazione, non il linguaggio del modello; HTML, grafi e documentazione sono proiezioni. La decisione esplicita del 29 novembre è scrivere grafo, elaborazione e visualizzazione in Mira, con test e benchmark JS/PHP; gli host svolgono I/O, clock, serializzazione, escaping e integrazione browser. Non introdurre un DSL o una riscrittura algoritmica in JS per aggirare limiti del linguaggio. Il motore generale del grafo non deve conoscere le categorie della conoscenza.

PR #177–179: documentazione centrale, atlante espandibile e percorsi narrativi. Il tronco delle versioni e i rami progettuali non equivalgono al grafo Git; una proposta senza data resta senza data. Non inferire implementazione dalla sola associazione PR-versione. Versione numerata invariata: 0.108.

## 2. Primo grafo checked, prima necessità di libreria

PR #180: Graph (T, R), Graph Node (T), Graph Edge (R), Node Id ed Edge Id nominali; audit e raggiungibilità su liste. Knowledge Entity e Knowledge Relation sono somme tipizzate, separate dalla libreria generica. Il pilot storico è un estratto reale, non l'intera storia. Invarianti globali (identità univoche ed estremi esistenti) sono verificate dall'audit; non si promette che il checker provi ogni proprietà del grafo.

PR #181: length of: ritorna Integer; primitiva nativa per cardinalità, con fatti riusati nei refinement. Il vecchio fold usato per contare non era un'astrazione soddisfacente. Integer e Number non sono automaticamente unificati dall'uguaglianza; non cancellare la precisione del tipo per evitare un errore di annotazione. Il precedente selettore Text omonimo è stato rinominato.

PR #182: la baseline CI del caso a 256 nodi, catena inversa, mostrava circa 41,37 ms JS contro 8495,75 ms PHP nel processo completo (workflow 46313190543). Non sono tempi puri della visita né misure RAM. Prima di ottimizzare si separano costruzione, audit, raggiungibilità e serializzazione; clock monotoni, campioni grezzi, ordini degli archi diretti e inversi. I benchmark non sono algoritmi riscritti nei target.

PR #183–184: any:satisfies: e all:satisfy: rendono esplicito lo short-circuit, invece di fold che continua a invocare il predicato. JS some/every, PHP foreach con return anticipato. Ogni elemento è esaminato al massimo una volta; any [] è false, all [] true. Confronto appaiato con la baseline; nessuna nuova collezione per anticipare un problema.

## 3. Indici e rappresentazioni native

PR #186: index:by: costruisce una closure che mappa una chiave Text (anche nominale) a una lista di elementi. Ordine e duplicati conservati, chiave assente restituisce lista vuota. JS Map, PHP array associativo con prefisso sulle chiavi. Scelta pragmatica: riusare strutture native dietro un contratto comune, non imporre un Dictionary generale. Nessuna enumerazione o modifica persistente dell'indice; lookup atteso costante rispetto al numero di chiavi, non al costo di chiave/bucket.

PR #187: adiacenze indicizzate e BFS su frontiera, con cicli, autoarchi e archi paralleli; equivalenza dell'insieme raggiunto, non necessariamente dell'ordine. La lista immutabile dei visitati e le copie possono ancora avere costi quadratici: non dichiarare O(V+E). Misurare costruzione dell'indice inclusa; mantenere la variante scan come riferimento. Set, Dictionary, builder, persistent vector e structural sharing sono ipotesi motivate da futuri profili, non implementazioni approvate.

PR #185 è una correzione Studio indipendente, mantenuta nella cronologia senza attribuirle una causalità artificiale.

## 4. Perché e dove è utilizzata una funzionalità

L'autore ha chiesto commenti sul perché delle implementazioni e la possibilità di ricavare esempi dagli utilizzi reali, con posizione e contesto di 11 righe (cinque prima, riga dell'occorrenza, cinque dopo, ai confini del file). Non basta un grep sui nomi.

PR #188–191: Usage Index ricavato da riferimenti risolti dal compilatore; identità canoniche, chiamante, categoria, coordinate, snippet, fingerprint e link immutabile al commit quando verificabile. Dichiarazioni omonime distinte, selettori nativi condivisi; nessun falso positivo da stringhe/commenti. Corpus esplicito, catalogo, programmi reali; HTML statico generato in Mira, link dalle feature attraverso usageSelectors espliciti. Una chiamata a fold in un esempio GUI non prova che fold implementi la GUI. L'assenza di occorrenze nel corpus non dimostra assenza di utilizzi. Resta da coprire operatori, valori, tipi, campi, applicazioni dinamiche e altri sorgenti.

PR #192–194: il Knowledge Graph integra Source, Symbol, Occurrence e Feature con relazioni Contains, References, Exposes, Illustrates. Il testo sorgente resta nel Usage Index, non duplicato. Browser del vicinato con ancore stabili, archi entranti e uscenti, categorie da match esaustivo; niente canvas di migliaia di archi come primo strumento. Audit semantico verifica categorie e direzione oltre agli estremi, distinguendo Narrative, Implements, Documents, Resumes e Successor. Un arco che documenta non implementa. Importazione lossless dell'intero Atlante ancora da fare; preservare ID, date nullable, stati, fonti e distinzione fra ordine narrativo e parentela Git. PR aperte o chiuse senza merge non sono Merged.

## 5. La libreria Graph genera nuove esigenze del linguaggio

PR #195: annotazioni di tipi funzione (T1, T2, ...) -> R, freccia associativa a destra, tupla vuota per funzione nullaria. Riutilizzo di FunctionType; niente currying implicito, nuova rappresentazione o varianza aggiuntiva.

PR #196: factory tipizzate per node lookup, incoming e outgoing, riusate da visita, audit e vista. Il contratto preserva Node Id e il payload, anche dopo costruzione dell'indice. La libreria è ancora concatenata come sorgente legacy. Il test non garantisce che ogni ulteriore chiamata sia gratuita.

```mira
Node Lookup (T) := (Node Id) -> [Graph Node (T)];
Edge Lookup (R) := (Node Id) -> [Graph Edge (R)];

index incoming (T, R): g (Graph (T, R))
  -> Edge Lookup (R) =
    index: (g ~ edges), by: (edge target: _);
```

L'autore ha chiesto prima la possibilità di separare firma e corpo per leggibilità, poi di nominare firme molto lunghe. Ha chiesto perché non riutilizzare :: e se := rappresenti identità strutturale. La distinzione maturata è nominalità vs trasparenza: :: crea una nuova identità, := non crea alcuna identità e conserva quelle già presenti. Un alias di un nominale non lo rende strutturale. Si è considerato l'uso del solo ::, ma avrebbe alterato la compatibilità desiderata; := ha dunque una funzione separata. La proiezione ~ su un record nominale è una terza operazione, distinta dall'alias.

PR #197: alias parametrici risolti dal parser in tipi canonici, nessuna nuova variante Type. Test di emissione identica JS/PHP. PR #198: firme separate per selettore, prima o dopo il corpo; nomi dei parametri appartengono all'implementazione, generici e alias alla firma. Rifiuto di duplicati, corpi mancanti e conflitti. Riutilizzo del parser delle firme pubbliche. Le tre forme (inferenza, inline, separata) convivono.

```mira
Point :: {x: Number, y: Number};
Position := Point;
Transformation (A, B) := (A) -> B;

identity (T): :: Transformation (T, T);
identity: x = x;
```

## 6. Dai tipi ai moduli e ai contratti applicativi

PR #199: alias pubblici e privati, import selettivo, wildcard, rinomina e riesportazione, contratti indipendenti. Ambiente dei template distinto dalle identità nominali; fingerprint pubblico include arità e schema, senza fabbricare una nuova identità. Non esportare indirettamente un nominale privato. Le forme storiche piatte restano valide.

PR #200: Functional / Types contiene soltanto Predicate (T), Transformation (A,B), Reducer (A,T), Action (T). Import esplicito, niente prelude. Firme separate nelle implementazioni modulari; l'interface determina la visibilità. Esempio reale con select, collect, fold e callback generico, incluso offline in Studio. Select mantiene il senso di filtro e collect quello di trasformazione, non invertire i significati Smalltalk.

PR #201: Transition (S) := (S) -> S e Binding (S,V) := (S,V) -> S, motivati dai pulsanti e input esistenti. Stato immutabile, callback riutilizzabili, emissione identica con alias espansi, eventi e conservazione dei controlli DOM, transizioni PHP senza DOM. Nessun framework MVU aggiuntivo.

PR #202: View (S) e No State nominano le identità opache già usate dal checker, con precedenza delle dichiarazioni lessicali omonime. Non sono alias di record, non permettono falsificazione dei descrittori o accesso ai campi interni. Root senza stato genitore; state introduce un proprietario figlio. Il renderer e l'ABI verificata restano invariati. Il tipo di stato non è automaticamente una prova di proprietà per generici rigidi. Validator e migrazione della GUI non sono introdotti solo per simmetria.

## 7. Vincoli espliciti: stato della PR #203

Proposta implementata nel branch, non integrata alla fotografia: T where ScalarEq e S where GUI state riusano predicati del checker. AND significa entrambe le proprietà; ordine canonico, duplicati rifiutati, fingerprint indipendente dall'ordine. Funzioni inline/separate, contratti pubblici e indipendenti. Un parametro rigido non assume proprietà non dichiarate. Nessun nuovo Type o dizionario di dispatch. La prima CI ha segnalato una diagnostica regressiva, corretta; la CI successiva ha superato compiler, SDK e full-stack ma fallito un test Studio del componente congiunto (workflow 46330667879). Non attribuire a main il supporto esplicito finché non integrato.

```mira
# Esempio di sintassi della PR #203, non ancora su main.
same (T where ScalarEq): left (T), as: right (T) -> Boolean =
  left == right;

action button (S where GUI state): update: ::
  (Text, Transition (S)) -> View (S);
action button: caption, update: transition =
  button: caption, update: transition;
```

## 8. Residui e proposte, non una promessa

KG-01 — Importazione lossless del patrimonio storico; includere stati delle PR, questioni, decisioni, proposte, roadmap e percorsi. Distinguere dati autorevoli e relazioni editoriali; audit e viste in Mira. Questo aggiornamento estende le fonti dell'Atlante, non il pilot storico.

KG-02 — Uso reale come documentazione automatica: estendere il corpus e le categorie di riferimento senza inferire relazioni da semplici coincidenze testuali. Navigazione, ricerca e filtri scalabili. Documentare il perché, non solo cosa fa il codice.

CORE-01 — Completare la libreria da casi concreti (find, slice, accesso sicuro Option, concatenazione, sort; Text/Numbers; Set e Dictionary). Prima verificare semantica, rappresentazioni target, immutabilità e misure. Rivedere uniformità Number/Integer separatamente.

TYPE-13 — Alias forward/ricorsivi, nomi originali in diagnostiche e Studio; firme separate di valori e tra file, vincoli su parametri di tipi nominali e alias. Non confondere le forme già integrate con questi residui.

TYPE-11 — Predicati utente. Primo passo plausibile: nominare congiunzioni di predicati esistenti, espanse staticamente; la sintassi, scope, export/import, cicli e fingerprint non sono ancora decisi. Poi predicati strutturali (T possiede campo id di tipo K) che dimostrino una proprietà del tipo astratto. Una proprietà del valore, come maggiore di zero, appartiene invece ai refinement. OR/NOT richiedono un modello esplicito di disgiunzione e implicazione, non scelta arbitraria di ramo. Comparable, Serializable, Numeric sono esempi ipotetici, non primitive implementate.

TYPE-12 — Metaprogrammazione statica scritta in Mira: prima un caso reale e una semantica decidibile/limitata, poi purezza, terminazione, risorse, diagnostica e portabilità. Non adottare typeclass, trait, protocolli o runtime dictionaries preventivamente.

GUI-11 — Rendere i contratti GUI sempre più esprimibili in Mira senza aprire l'identità opaca o creare due ABI; distinguere stato concreto, proprietario e vincolo generico. Niente alias View strutturale e niente Validator speculativo.

## 9. Regola di consolidamento

Il ciclo è esigenza concreta → misurazione → astrazione minima → verifica JS/PHP e Studio → dogfooding → documentazione. Ogni PR resta separata dalla sua motivazione e dagli esiti effettivi. Conservare le decisioni negative, i limiti e i prossimi passi, oltre agli esempi compilabili. Il registro 0.89.3 rimane storico: gli aggiornamenti correnti si aggiungono, non alterano retroattivamente la fotografia. L'importazione di queste informazioni nel Knowledge Graph sarà verificata separatamente.
