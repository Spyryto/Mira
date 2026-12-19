# Mira Soil

Mira Soil è il nome della libreria fondamentale, non un nuovo runtime o un nuovo linguaggio. Core indica concettualmente AST, tipi fondamentali e semantica del linguaggio. Nessuna riorganizzazione fisica o modifica dei link esistenti.

Primo incremento post-0.108. La libreria fondamentale cresce attraverso casi reali (Knowledge Graph, documentazione, GUI), con semantica comune JS/PHP, tipi espliciti, test positivi e negativi e misure riproducibili.

## Regola implementativa — 8 dicembre 2026

La libreria standard Core/Soil deve essere integralmente scritta in Mira o generata da Mira, inclusi i provider e le dichiarazioni dei binding. Riutilizzare le API native senza riscriverne gli internals; portabilità soltanto quando utile. Algoritmi, policy e orchestrazione non devono restare in adapter o raw extern scritti a mano. Il codice host esistente è debito transitorio con motivazione, test e tappa di rimozione; le dipendenze native esterne non sono debito. I generatori devono avere logica in Mira, anche se emettono JS/PHP. Primo nuovo filone: Mira Compiler API, poi AST Toolkit e pass del compilatore. Le descrizioni storiche seguenti restano evidenze, non deroghe alla [nuova direttiva](design-notes.md#mira-come-unica-fonte-implementativa-8-dicembre-2026).

## Lists — length of:

```mira
xs = [1, 2, 3];
n = length of: xs;
```

Firma inferita: `([T]) -> Integer`. Il selettore è riservato, non richiede un host, accetta liste omogenee e liste raffinate visibili. La lista vuota vale zero. Non modifica la lista, valuta l'argomento una sola volta e usa la cardinalità nativa JS (`.length`) e PHP (`count`), con le guardie di rappresentazione già adottate dalle altre primitive. Non si assume il costo costante della guardia PHP su input host non packed.

Il checker riutilizza l'intervallo già noto della cardinalità (letterali, append, collect, select, liste raffinate) per dimostrare refinement numerici del risultato; quando non dispone di informazioni più precise usa l'intervallo non negativo portabile. Le sezioni restano polimorfiche ma non conservano un contratto dipendente dall'argomento. Non introduce narrowing dei predicati sulla lunghezza.

La [correzione #258](type-checker.md#compatibilita-numerica-pr258) rende
la cardinalità confrontabile direttamente con i letterali Number:

```mira
empty: items = (length of: items) == 0;
non empty: items = 0 != (length of: items);
a = empty: [];
b = non empty: [1, 2];
```

Entrambi i risultati sono true e hanno tipo Boolean. Il risultato di
`length of:` rimane Integer; nessuna conversione o nuovo controllo runtime.
L'unificazione delle liste e le identità nominali restano invariate.

## Lists — any e all

```mira
xs = [1, 2, 3];
exists = any: xs, satisfies: (_ > 2);
every = all: xs, satisfy: (_ > 0);
```

Firma di entrambi: `([T], (T) -> Boolean) -> Boolean`. Il predicato è invocato in ordine di lista al massimo una volta per elemento, con arresto al primo true per any o false per all; sulla lista vuota any è false e all è true. Nessuna lista intermedia e nessun host. JS usa some/every, PHP un ciclo foreach con return anticipato. I callback non Boolean sono rifiutati dal checker e, nei programmi unchecked, dalla guardia runtime quando invocati. Entrambi i selettori sono riservati; non si introduce un nuovo costrutto sintattico.

Motivazione: le verifiche di appartenenza del Knowledge Graph ora usano fold, che continua a invocare il callback anche quando il risultato è noto. La nuova primitiva rende esplicito il contratto di arresto anticipato. La sostituzione nel grafo e il confronto con la baseline sono incrementi separati; non si attribuisce a priori una riduzione misurata dei tempi.

## Index — index:by: (primo incremento associativo)

```mira
items = [{category: "a", value: 1},
         {category: "b", value: 2},
         {category: "a", value: 3}];
lookup = index: items, by: {item | item ~ category};
matches = "a" >> lookup;
missing = "unknown" >> lookup;
```

Contratto: da una lista e una proiezione in chiavi Text si ottiene una funzione di ricerca. La proiezione può restituire un tipo nominale basato su Text, che rimane il tipo del parametro della funzione risultante. I valori mantengono il tipo originale. Costruzione in un passaggio, ogni proiezione invocata una volta per elemento; i bucket mantengono l'ordine e i duplicati. Una chiave assente restituisce una lista vuota. La rappresentazione è privata alla closure; JS Map e PHP array associativo con prefisso fisso sulle chiavi per evitare conversioni numeriche. Le liste sono immutabili secondo il contratto Mira; mutazioni esterne JS non sono coperte. Le guardie runtime rifiutano chiavi non testuali.

Non è ancora un Dictionary/Set generale: niente aggiornamento persistente, enumerazione delle chiavi, uguaglianza arbitraria, serializzazione della closure o vincolo generico esplicito per sottotipi Text. La ricerca hash ha costo atteso costante rispetto al numero di chiavi, non rispetto alla lunghezza della chiave o al consumo del bucket. L'indice può essere condiviso e riutilizzato; non ricostruirlo ad ogni ricerca. La scelta di una closure evita un nuovo tipo nel compilatore e prepara la sperimentazione delle adiacenze. Prestazioni ancora da misurare.

## Roadmap guidata dalle necessità

| Area | Operazioni da valutare |
| --- | --- |
| Lists | accesso sicuro (Option), find, slice, ordinamento, concatenazione |
| Text | join, split, trim, sostituzione, casing; precisare Unicode |
| Numbers | min/max, abs, round, floor, ceiling, range, clamp; precisare dominio e arrotondamento |
| Records, Set, Dictionary | lookup, appartenenza, indici e aggiornamento immutabile; precisare identità e rappresentazioni |

Nomi, firme e primitive future non sono ancora contratti. Implementare in Mira ciò che si compone efficientemente, usare primitive per operazioni fondamentali e provider per capacità ambientali. Non introdurre DSL o dipendenze generiche preventive. I benchmark del grafo restano il primo caso di scala; il microbenchmark isolato della cardinalità è un incremento successivo.

## Compatibilità

`length of:` diventa un selettore riservato per liste. Il precedente esempio del Projection Lab definiva una funzione omonima per Text: è stata rinominata `text length of:` (conta punti di codice Unicode mediante il servizio esistente). Non si introduce overload implicito; i programmi che definivano il vecchio selettore devono rinominarlo.

## Riscontro dal Knowledge Graph (30 novembre 2026)

PR #181, #183 e #186 integrate; #184 e #187 usano rispettivamente arresto anticipato e adiacenze indicizzate. La factory di lookup (#196) usa firme funzione esplicite e alias parametrici (#195, #197). La scelta di una closure di sola lettura precede un Dictionary generale. Il [percorso consolidato](knowledge/trajectory.md) collega le esigenze reali, i benchmark e le scelte di tipo. Il significato Smalltalk di select (selezionare gli elementi che soddisfano il predicato) e collect (trasformare ciascun elemento) rimane il riferimento, come nelle primitive attuali. Le proposte della tabella roadmap non sono ancora tutte implementate.

## Text — primo incremento Mira-first per Storage

Il contratto Services / Text espone valid scalar text:, utf8 bytes: e join text:with: tramite capability native. fits utf8:within: è invece una funzione Mira: verifica il testo e poi confronta la dimensione in byte con il limite. Nessuna nuova primitiva nel compilatore.

La distinzione tra punti di codice e byte è essenziale per il limite di 64 KiB di Storage. Testo malformato non deve diventare testo sostitutivo tramite TextEncoder. La concatenazione usa join/implode del target, non un fold che ricopia ripetutamente il prefisso. Il prossimo incremento trasferirà le policy Storage al codice Mira mantenendo le protezioni I/O e di namespace al confine. Non è ancora una migrazione degli adapter Storage e non si dichiarano riduzioni di LOC o prestazioni non misurate. Vedi [Mira Text](../lib/text/README.md).

## Storage — primo provider Soil

Il provider browser sperimentale usa tre capability raw; la policy delle chiavi e dei valori è nel modulo Data / Soil Storage Policy. PHP conserva Files storico nel progetto di confronto, che compila la stessa policy su entrambi i target. Il vecchio adapter è conservato per compatibilità; non c'è ancora una riduzione netta del repository. Confronto circoscritto degli adapter browser: 43 righe JS storiche contro 21 righe JS Soil (incluse righe vuote e commenti); policy e provider nuovi sommano 69 righe Mira, oltre ai moduli comuni riusati e al manifest. Non è un confronto dell'intera libreria: il nuovo adapter implementa solo il percorso Safe. Misure di codice generato e tempi ancora aperte. Vedi [Storage](../lib/storage/README.md).

## Storage — secondo target e policy comune

Il progetto Soil usa ora entrambi i provider Soil. Le tre funzioni condivise in Data / Soil Storage Policy ricevono callback native tipizzate, preservando la validazione prima degli effetti e l'interpretazione degli esiti. PHP riusa il codice filesystem storico, incluso il limite di lettura, la difesa sul percorso e la sostituzione atomica; il ramo raw rinvia la policy del testo a Mira. I due adapter storici rimangono per i consumer esistenti. La pagina Mira Docs Soil è scritta in Mira (docs/mira-doc/soil.mira), compilata checked su JS/PHP e pubblicata come HTML statico, con conteggi sorgente JSON generati durante la build. Nessuna misura temporale nuova.

## Storage — primo consumer Soil

Lesson Import usa ora Soil Browser e Soil Files tramite i binding del progetto. Il sorgente applicativo App.mira è invariato. Si conserva il namespace browser e il formato dei file; regressioni verificano i valori del provider precedente e l'API fallibile legacy rimane testata separatamente. La build confronta la dimensione UTF-8 del programma checked/tree-shaken con lo stesso App, manifest e compilatore, variando il binding Storage Safe. Mira Docs mostra i quattro conteggi calcolati dalla build e li esporta in data.json; non sono tempi di esecuzione o byte degli adapter. La rimozione dei provider storici rimane aperta.

## Storage — benchmark riproducibile

PR #294, build verificata: Lesson Import emette 18330 → 26064 byte JS (+42,2%) e 23230 → 35386 byte PHP (+52,3%); esclusi adapter e asset. Il benchmark confronta invece l'API Storage Safe checked con due binding sullo stesso sorgente. Node usa una Map; PHP usa la directory temporanea reale. Tre scenari: chiave invalida senza I/O, ciclo con testo Unicode breve, ciclo con 64 KiB UTF-8. Due warm-up, sette campioni, mediana ns per richiesta o ciclo (visualizzata in µs). I risultati sono verificati durante l'esecuzione; nessuna soglia temporale. Mira Docs pubblica tabella e JSON con campioni, ambiente e revisione. PHP assente: marcato non misurato, non inventare valori. Ripetizione autonoma dopo build:studio: node scripts/benchmark-soil-storage.mjs. Non misura localStorage reale, tempo di compilazione o avvio, né RAM. Le prestazioni determinano quali ottimizzazioni approfondire, non il semplice rapporto di LOC.

## Storage — eliminazione della lista intermedia nella validazione

Il campione CI della PR #296 (run 47536920322, revisione di merge 8ecbca87e244953c0b00e17caee970ebf828bb16) ha misurato JS storico/Soil: 3,654/5,214 µs per chiave invalida, 2,029/5,984 µs per ciclo breve, 51,842/51,142 µs per ciclo 64 KiB; PHP: 5,305/220,442 µs, 75,283/210,678 µs, 156,723/250,883 µs. Non sono soglie; Node Map e PHP filesystem sono ambienti distinti. La validazione a fold con liste e callback è un candidato evidente, non un profilo isolato. Si sostituisce con la primitiva Text generica ascii span:in: (PHP strspn, JS scansione senza lista); l'insieme iniziale, l'insieme ammesso, il limite in byte e la decisione restano Mira. Si conservano i controlli Unicode e i controlli difensivi nativi sul percorso. La build ripete lo stesso benchmark per verificare l'effetto. I confronti tra run separati sono esplorativi; nessun miglioramento dichiarato prima della misurazione.

## Storage — consolidamento dei consumer Studio

Il campione CI #297 (run 47537898388, Xeon Platinum 8370C) misura JS storico/Soil 5,562/2,206 µs per chiave invalida, 2,829/6,923 per ciclo breve, 119,025/122,872 per ciclo 64 KiB; PHP 7,802/14,037, 190,373/257,547, 279,172/332,228. I rapporti intra-run indicano un costo relativo PHP per chiave invalida 1,80× anziché 41,55× nel campione #296 su CPU diversa. Non è uno speedup controllato fra macchine. Lesson Import emette ora 24513 byte JS e 33218 PHP Soil, rispetto a 26064/35386 precedenti, stessi byte storici.

Il laboratorio Storage di Studio usa lib/storage/Safe.mira e i binding Soil del progetto di esempio. Le operazioni producono Result e Option; la GUI usa il codice errore esposto da Mira, preserva il testo dell'utente in caso di errore, mantiene il namespace studio-lab-v1 e non migra i dati. Lesson Import e laboratorio non caricano più storage-host.js; il file rimane distribuibile per compatibilità e test. I test legacy compilano separatamente il contratto originario. Il benchmark conserva i provider storici come baseline. Nessuna modifica al compilatore; nessuna eliminazione prematura di API pubbliche. Prossimo dominio: Number.


### Confronto controllato del compilatore su Soil Storage

La build confronta Storage Safe legacy e Soil corrente e, se le revisioni Git sono disponibili, Soil compilato con due varianti dei file TypeChecker.hx e SourceEmitter.hx: #300 (prima delle proiezioni) e #302 (prima del match diretto). Tutti usano librerie, progetto, adapter, Haxe, checked e tree shaking della stessa build. Le due revisioni differiscono nel compilatore solo per TypeChecker; da #302 alla prima versione match differisce solo SourceEmitter. Le varianti si compilano in directory temporanea, non modificano il sorgente di lavoro e non scaricano revisioni. Git shallow/archivio: confronto storico esplicitamente indisponibile; la CI statica richiede le revisioni. Node stesso realm, Map senza I/O; PHP filesystem reale, processi separati; ordine ruotato, sette campioni dopo due warm-up. Il JSON schema 2 conserva byte, riferimenti agli handler e siti di guardia, oltre alle misure. Sono indicatori statici, non conteggi di allocazioni runtime. Nessun gate temporale, nessuna attribuzione di speedup prima della nuova CI. Il confronto non altera i provider dei consumer.


### Evidenza #305 e prossimo incremento

Run 47556041444, AMD EPYC 9V74, Node 22.23.5, PHP 8.3.37, CI 5/5 verde. Tempi mediani ns legacy/Soil: JS invalid 4249/1573, small 1870/4713, large 122258/130160; PHP 5887/10473, 298834/344474, 368594/423624. Le tre varianti Soil hanno stessa dimensione (11877 JS, 17570 PHP) e stessi contatori (16 riferimenti handler, 6 guardie campi). Non attribuire differenze temporali alle prime due ottimizzazioni. Il prossimo incremento specializza i rami con catture: mantiene le guardie e richiede un effetto osservabile nel codice Storage, non un miglioramento temporale obbligatorio. Il report aggiunge hash SHA-256.

[Preview e dati storici](https://spyryto.github.io/Mira-Preview/revisions/pr-305/2b8d4651e96bdb70addf82af48633ce1782cae44-47556041444/docs/soil/).


### Evidenza del primo lowering dei blocchi

Run 47564466477, AMD EPYC 7763, Node 22.23.5, PHP 8.3.37: il benchmark
Studio pubblicato misura JS 11548 → 11544 B; PHP 17465 B invariati con
SHA-256 identico. Il ciclo breve JS passa da 4833 a 4727 ns, variazione
modesta. Nessun vantaggio PHP attribuibile al pass. CI complessiva 4/5:
fixture con nome locale shadowed non ammesso, corretto come test
negativo. L'incremento successivo sostituisce le catture globali PHP
con snapshot locali in coda; mantiene il confine host e richiede
cambiamento reale del codice PHP, non una soglia di velocità.
[Misure della revisione](https://spyryto.github.io/Mira-Preview/revisions/pr-305/7d8ed923337edc45dba12aa86c27f87ea869e101-47564466477/docs/soil/storage-benchmark.json).


### Prima specializzazione della rappresentazione in Soil Storage

La policy privata usa ora StorageTextCheck (tre alternative scalari nominali 0/1/2) per il controllo del testo, con il supporto scalar variants già disponibile. Evita la costruzione del Some intermedio e il dispatch su tag di Option nel percorso interno di read/save; None era già una costante, non un'allocazione per invocazione. L'API storage text issue mantiene Option (Storage Error), il contratto pubblico mantiene Result (Option (Text), Storage Error) e Result (Boolean, Storage Error). Nessuna modifica agli adapter, ai limiti, alla precedenza degli errori o al compilatore. Le alternative restano esaustive; il tipo non è esportato. Il benchmark confronta la policy storica dalla revisione 359da52 con quella scalare usando lo stesso compilatore e gli stessi adapter; le vecchie varianti compiler usano tutte la policy storica. Aggiunto il caso di testo malformato senza I/O e test su rappresentazione pubblica e privacy. Non si presume un guadagno: CI e misurazioni da verificare. Righe della policy Mira 66 → 80, adapter JS/PHP invariati; solo sorgenti della policy, non libreria intera.


### Decisione sulla policy scalare e confronto Text Extern in Storage

Run 47573023047, CI 5/5 verde: policy Option/scalare, byte JS 10973/11676, PHP 17468/21446. Mediane ns JS invalid 1658/1648, invalidText 556/566, small 4016/3936, large 71304/82114; PHP 8994/9290, 10924/10948, 108067/110576, 181967/193928. L'aumento di codice e l'assenza di un vantaggio consistente non giustificano l'adozione. Ripristinata la policy Option (identica alla revisione 359da52); la policy scalare resta riproducibile dalla revisione d8de910 nel benchmark. Nuova variante soilExtern usa il provider Text Extern con autorizzazione esplicita solo nel progetto di benchmark, stesso compilatore e policy Option; il runner non registra l'adapter Text. Test parità JS/PHP su assenza, testo vuoto, Unicode, errori, precedenza della chiave e limite. I binding dei consumer restano invariati. Nessun cambiamento del compilatore o degli adapter, nessuna nuova cifra prima della CI.

[Misure storiche verificate](https://spyryto.github.io/Mira-Preview/revisions/pr-305/d8de9100fd3701d47ccc5a7fcfb2a66b7936a95d-47573023047/docs/soil/).


## Consolidamento Text e Storage — run 47573655766

CI 5/5 verde. Stessa policy Option e compilatore, Text Host / Extern:
JS mediane ns invalid 1570/1535, invalidText 574/523, small 4192/3971,
large 136157/116486; PHP 9894/6961, 11884/8956, 333194/321123, 400532/393117.
Byte JS 10973/12585, PHP 17468/18692 (esclusi adapter); Extern non carica
l'adapter Text, non cambia i binding dei consumer. Risultato promettente,
non garanzia di vantaggio universale. La policy scalare resta un esperimento
non predefinito. [Preview verificata](https://spyryto.github.io/Mira-Preview/revisions/pr-305/619f26922dc97a2bbfd30d054e9f02881e9b67d7-47573655766/docs/soil/).

## Number — primo contratto Soil

Contratto esplicito, provider extern e composizioni Mira per min/max e
clamp fallibile, senza nuovi builtin. Il confine accetta Number finiti,
con int PHP limitati agli interi sicuri; safe integer verifica ±2^53−1.
Niente coercizioni, NaN o infinito. Floor/ceiling sono verso infinito
negativo/positivo; try clamp restituisce Option, None per input non valido
o intervallo invertito. Nessuna modifica alla semantica del tipo Number.
Round e range restano da decidere. Il primo esempio riusa la policy del
limite giorni civili come candidato per una futura migrazione Date,
non modifica ancora Date. Vedi [Number](../lib/number/README.md).
Test CI da verificare; nessuna misura prestazionale dichiarata.


## Soil Date Safe — primo consumer sperimentale di Number

Il provider alternativo Providers / Soil Date Safe usa safe integer e absolute value del contratto Number per verificare in Mira il conteggio civile (±3652058 giorni). Il percorso invalido ritorna Err prima di invocare l'aritmetica; verifica comunque la data per preservare InvalidDate prima di InvalidDayCount, anche su valori opachi malformati forniti dall'host. La costruzione fallibile usa valid date e date from del servizio già esistente. Per un conteggio valido si riusa la capability nativa try add days, compresi i controlli difensivi di data e conteggio, gli esiti di overflow e il calendario gregoriano. Nessun algoritmo calendario duplicato o cambiamento del tipo Date. L'adapter e i binding dei consumer esistenti restano identici; una sola scope host è estesa al nuovo provider. La piccola conversione di envelope è duplicata temporaneamente rispetto a Date Safe Native per mantenere il baseline indipendente; condividere tale codice solo se si adotta il provider. Il progetto examples/soil-date abilita extern esplicitamente, confronta entrambi i provider su JS/PHP, inclusi date bisestili, estremi 0001–9999, valori non numerici e precedenza errori. Nessun vantaggio temporale presunto: il percorso valido ripete il controllo numerico al confine, quello invalido evita l'aritmetica. CI da verificare. Nessun consumer migrato.


## Collections — primo modulo parametrico concreto

Data / Lists (lib/collections) esporta empty list:, find first:satisfying:
e count matching:satisfying: con firme parametriche esplicite. Non è un
contratto ambientale e non richiede provider/host/extern. Riusa length of,
fold e Option. La ricerca conserva il primo Some e non richiama il
predicato dopo il primo hit, ma continua il fold O(n); nessuna promessa
di short circuit del traversal. Il conteggio non alloca una lista filtrata.
L'esempio usa Number, Text e record di lezioni; test di parità, ordine,
assenza, callback e rifiuto statico. Nessuna migrazione dei consumer,
nessun benchmark temporale. Accesso indicizzato, ricerca nativa a
terminazione anticipata, Dictionary e Set restano da valutare. Vedi
[Collections](../lib/collections/README.md).


## Dictionary — primo incremento di sola lettura

Data / Dictionary esporta il tipo opaco parametrico Dictionary (T) e tre operazioni:
dictionary from: costruisce da associazioni {key: Text, value: T};
lookup key:in: restituisce Option (T); has key:in: restituisce Boolean.
Le chiavi sono Text esatto, senza conversioni numeriche o normalizzazione.
Duplicati: ultima associazione vince. None distingue assenza da testo vuoto o zero.
Il modulo usa index:by: esistente, quindi Map JS e array associativo PHP
con chiavi prefissate e bucket ordinati. La rappresentazione privata è un
record che conserva la closure di lookup. Costruzione O(n) attesa a parte
la lunghezza delle chiavi; accesso al bucket O(1) atteso, lookup O(k)
per k associazioni con la stessa chiave, has key usa la cardinalità.
Non è un dizionario persistente generale: niente aggiornamento, rimozione,
enumerazione o serializzazione; non si promette O(1) per duplicati.
La semantica è di sola lettura in Mira, non protegge da mutazioni arbitrarie
di valori esterni. Nessun nuovo builtin, extern o adapter. Esempio con
chiavi numeriche testuali, Unicode, chiave vuota, __proto__, duplicati,
Number/Text/record e test di opacità. CI da verificare, nessuna misura
temporale o migrazione consumer ancora dichiarata.


## Text Set — insieme di sola lettura sopra Dictionary

Data / Text Set esporta un tipo opaco Text Set e quattro operazioni:
set from: ([Text]), member:is in:, all members:contained in:,
any member:contained in:. Il modulo usa Dictionary (Boolean) e conserva
privata la rappresentazione; non aggiunge una seconda hash table, host,
extern o primitive compiler. La costruzione proietta ogni elemento
in un'associazione con valore true; i duplicati non cambiano la membership,
ma occupano ancora spazio nei bucket del Dictionary. Non si promette
deduplicazione fisica. Le quantificazioni riusano all:satisfy: e
any:satisfies:, con short circuit; all su lista vuota è true, any è false.
Chiavi Text esatte, nessuna normalizzazione. Costruzione O(n) attesa con
lista temporanea, membership O(1) attesa rispetto al numero di chiavi,
query su m membri O(m) al massimo (oltre al costo delle stringhe).
Niente cardinalità, enumerazione, unione, intersezione o aggiornamenti
persistenti in questo incremento. Non è un Set (T) generico: non
introduce ancora hashing/uguaglianza arbitrari. Esempio di ruoli e test
positivi/negativi JS/PHP; CI da verificare, nessuna misura temporale.

La forma canonica scelta per la membership è member:is in:, coerente con all members:contained in: e any member:contained in:. Evitiamo alias equivalenti in questa prima API, non ancora integrata. Semantica, ordine dei parametri e rappresentazione invariati.


## Soil JSON — codec bidirezionale da un contratto

Il generatore generateJsonDecoder accetta facoltativamente encoderSelector/encoderCapability e fallibleEncoderSelector/fallibleEncoderCapability. Il primo deve avere esattamente il tipo di risultato del decoder come parametro e Text come risultato; il secondo deve accettare lo stesso parametro e restituire il Result nominale condiviso (Text, Text). Niente schema duplicato, inferenza dal JSON ricevuto o nuova sintassi compiler. Il generatore riusa lo schema canonico e produce firme host e scope; collisioni e contratti discordanti sono rifiutati. I progetti solo decoder conservano gli stessi campi e le stesse capability. Gli adapter JSON riusano encodeJson/decodeJson esistenti in runtime TypedData; solo DataFault diventa envelope di errore, Mira usa decoded result: per costruire Ok/Err. Il contratto Services / Lesson Codec con alias Lesson Data e provider Native è un primo caso reale di roundtrip; examples/soil-json compila JS/PHP. Limiti wire invariati: 16 KiB, profondità schema 30, tipi chiusi concreti, niente coercizioni, Unicode scalare, interi sicuri, niente null/nominali/refinement/record opzionali. JSON equivalente semanticamente, non necessariamente identico in byte. Nessun cambio a Lesson Import, nessun codec generico scelto a runtime e nessuna nuova prestazione dichiarata. La validazione è ancora interpretata tramite schema nel runtime; la specializzazione statica resta un passo successivo. CI da verificare.


## Validazione statica — esperimento separato

La PR #311 (run 47578219717) è verde 5/5. Il passo successivo è un prototipo che usa lo schema canonico del codec per emettere un validatore JS (.mjs) e PHP (file che restituisce una closure). Non si modifica il runtime TypedData, il generatore dei manifest, il contratto o i consumer. Il generatore riusa requirePortable, con controllo addizionale dei nomi Unicode dei campi; deduplica sottoalberi di tipo identici, emette chiavi letterali sicure e mantiene i controlli dinamici necessari. Non esegue codice ricevuto via JSON, né usa eval a runtime. Il benchmark e i test caricano il codice appena generato in un ambiente fidato. JS e PHP conservano le differenze del confine preesistente (liste dense, record e rappresentazioni native); test differenziali con l'interprete, chiavi insolite, dati invalidi, profondità e schemi non portabili. Misure: solo matchesType su valori in memoria (lezione, errore di tipo, 256 tag); due warmup, sette campioni, ordine alternato, checksum, mediana, byte del validatore, niente gate temporali. Il report è in Mira Docs con sorgenti generati e campioni JSON. Non si presume alcun vantaggio sul codec completo. Il generatore è provvisoriamente JS nello strato build esistente: 56 righe manuali JS, 0 Mira, 0 Haxe o PHP di produzione aggiunti, rispetto a zero righe di generatore specializzato precedente; runner/test esclusi. La duplicazione delle condizioni native rispetto a TypedData è deliberata solo per il confronto e non andrà mantenuta come seconda policy senza giustificazione; se l'esperimento funziona, consolidare la fonte delle regole e valutare implementazione Mira. CI e risultati da verificare.


## Codec specializzato opt-in

Run 47579244412, CI 5/5 verde. Validazione isolata mediane ns interpretato/specializzato: JS 456/213, 130/50, 8991/6329; PHP 8126/3641, 2462/968, 183875/131894. Sorgenti 943/1048 byte. Il nuovo esperimento collega il validatore allo stesso codec attraverso un argomento nativo opzionale e fidato; host verifica l'identità strutturale dello schema del modulo prima di esporre capability. Non è un meccanismo per installare codice non fidato o una prova della correttezza del callback. Configurazione del progetto decoder.specializeValidation true (nel file codec.json dell'esempio) genera validator.mjs/PHP per i target richiesti; il setup applicativo deve importarli esplicitamente e passarli a MiraJsonDecoder.host(binding, specialization) o Mira\\Json\\host($binding, $specialization). Default invariato. Parsing, Unicode, budget 16 KiB, conversioni wire, copia dati e serializzazione preservati. La funzione generata verifica i dati, non elimina il confine di fiducia. Il benchmark separato misura le capability fallibili host (roundtrip piccolo/256 tag, encode/decode invalido), non il dispatch Mira; mediana di sette campioni dopo due warmup, stesso schema e runtime. Test di parità del programma Mira compilato e rifiuto schema errato. Nessuna migrazione di Lesson Import o RPC. Generatore ancora JS provvisorio con duplicazione delle condizioni native; da consolidare se il beneficio end-to-end lo giustifica. Nessuna misura nuova o CI verde dichiarata prima della verifica.


## Emitter JSON in Mira — migrazione incrementale

Run 47580604925: CI 5/5 verde, roundtrip host mediane ns interpretato/specializzato JS small 6827/5975, large 87892/79822, invalid decode 11006/10824, invalid encode 7303/7181; PHP 52413/38913, 1170759/1042232, 16471/14371, 6782/4728. Bundle 1205/2040 byte. Preview verificata: https://spyryto.github.io/Mira-Preview/revisions/pr-312/20b8930a1ee0c6d3375c429b2874245267530144-47580604925/docs/soil/#json-codec-specialized .

Il generatore di produzione ora separa un piano normalizzato JS (requirePortable, visita, deduplicazione, nomi, escaping, compilazione e cache) dall'emitter Mira tipizzato, che usa Soil Text per concatenare i frammenti. Il generatore precedente resta congelato in test/fixtures/json-validator-reference.mjs, non viene chiamato dalla build. Contratto del piano privato: nomi e letterali già escaped, tipi supportati e dipendenze in ordine topologico. Il piano non proviene dai dati JSON ricevuti. Il compilatore è passato esplicitamente al generatore; il programma emitter è compilato checked con extern abilitato soltanto per il provider Text fidato. Non è abilitato extern nel progetto consumer. La build lo esegue su JS; il test compila lo stesso emitter su PHP ed esige identità dei quattro sorgenti (validatori e bundle) rispetto al riferimento, su schema reale, tipi primitivi, nesting, deduplicazione e chiavi insolite. La policy di validazione resta espressa in frammenti target dentro le stringhe Mira; non è codice portabile e non è stata consolidata con TypedData. Nessun cambio a parser/compilatore, codec, adapter o semantica wire. Conteggio comparabile del generatore (esclusi test e codice generato): prima 62 righe JS, 0 Mira; dopo 53 righe JS e 57 righe di sorgente Mira che includono i template nativi. Non è una riduzione dimostrata della complessità totale né una nuova accelerazione: il requisito è identità byte per byte. CI da verificare.


## Piano dei validatori: trasformazione del grafo in Mira

Run 47630762705: CI 5/5 verde, primo emitter Mira verificato byte per byte su JS/PHP rispetto al riferimento; validatori 943/1048 byte, bundle 1205/2040 byte. [Preview verificata](https://spyryto.github.io/Mira-Preview/revisions/pr-312/6e261fa174c18da5223bbbde42a089e7e7321d34-47630762705/docs/soil/#json-emitter).

Nuovo incremento: createJsonValidatorGraph produce un DAG internato con ordinali interi postorder, lista delle dipendenze (anche ripetute), campi con chiavi escaped, riferimento al figlio della lista e schema escaped. La trasformazione in Validator Plan (nomi vN, cardinalità dei campi, riferimenti, catture uniche nell'ordine della prima occorrenza) è ora Mira tipizzato. Due extern build-only riusano String/(string) e Set/array_unique, su ordinali fidati. Il Map JS che interna gli schemi resta al confine, insieme a requirePortable, visita e escaping, per non sostituirlo con una scansione o copia quadratica. Nessun nuovo servizio pubblico o builtin, nessuna modifica al runtime JSON. Deduplicazione del grafo distinta da deduplicazione delle catture: quest'ultima è nel generatore Mira con implementazioni native. Il test aggiunge grafo [0,1,0] e un record con 64 campi, verifica l'identità di validator e bundle da JS e PHP con il riferimento congelato. Righe del generatore (test e codice generato esclusi): prima 53 JS + 57 sorgente Mira, dopo 51 JS + 102 sorgente Mira (inclusi template target ed extern privati). Non è una riduzione dimostrata della complessità totale né una nuova accelerazione. CI nuova da verificare.


## Soil HTTP — policy degli esiti e primo consumer

Il modulo concreto Services / Http Outcome non richiede un provider,
adapter, extern o nuova primitiva. body from response: riusa successful:
del modulo Http e restituisce Result (Text, Http Failure): Ok del body
per status 2xx (anche vuoto), Err HttpStatus con lo status originale
negli altri casi. Il record è quello già validato dal trasporto fidato;
questa funzione non è un validatore wire di record arbitrari.
http failure from: converte i codici di errore del trasporto in varianti
nominali (HttpTransport, HttpRedirect, HttpTimeout, HttpTooLarge,
HttpInvalidText, HttpCancelled, InvalidHttpPayload); codice sconosciuto
diventa UnknownHttpFailure. http failure code: proietta i codici stabili;
HttpStatus conserva il numero nella variante ma viene proiettato a
http_status; UnknownHttpFailure diventa http_unknown. Non viene
catturato alcun errore del runtime né introdotto un nuovo scheduler.
Lesson Import usa body from response: e http failure code: per decidere
se decodificare la lezione; risultato pubblico invariato. La conversione
dei codici di trasporto è disponibile ma non ancora collegata al
dispatcher degli effetti di Studio. Il test esegue il modulo puro
su JS/PHP, verifica status, body vuoto, Unicode, varianti, codici,
rifiuti statici e usa la pipeline di build/dogfood del consumer esistente.
Nessuna nuova chiamata di rete nei test del modulo e nessuna modifica
a URL fidati, redirect, streaming, budget, UTF-8 o cancellazione negli
adapter esistenti. Nessuna misura temporale dichiarata. CI da verificare.
