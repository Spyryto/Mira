# Build and transpilation timings

Mira's CI collects **two distinct kinds of measurements**:

1. **Haxe build wall time**, measured by `scripts/build.mjs` while invoking
   `haxe build.hxml`. This includes starting the Haxe process but excludes
   npm startup, checkout and dependency installation.
2. **Mira frontend timings**, measured inside the already-running Node process
   by `Benchmark.hx`, from `Compiler.transpile(source, target)` entry to
   generation of JS/PHP output. Each configuration runs ten warmups followed
   by 100 timed iterations.

The measured transpiler path includes **lexing, parsing, selector resolution
and code emission**. It excludes reading input files, writing generated files,
starting Node, and building the compiler with Haxe.

## Workloads

- `small`: the checked-in `examples/arithmetic.mira` fixture
- `medium-100`: 100 dependent definitions generated deterministically from
  an arithmetic selector

Each workload is measured with both the **JavaScript** and **PHP** backends.
The script reports the median and 95th-percentile (p95) latency in milliseconds.

## Run locally

```sh
npm run build           # writes dist/build-metrics.json
node --test             # correctness tests
node scripts/benchmark.mjs
```

Or run `npm run benchmark` to build and benchmark in one command.

Raw results are written to `dist/benchmark-results.json`. GitHub Actions
also puts a Markdown table into the workflow run's **Job summary** and uploads
both JSON files as the `mira-timings` artifact. CI fails if compilation,
transpilation or the existing correctness tests fail.

## Interpreting the numbers

These timings are **observability metrics**, not strict performance budgets.
Hosted runners vary in CPU load and hardware. Before setting pass/fail
thresholds for regression detection, accumulate several comparable runs on
`main` and establish a stable baseline. Comparing median/p95 values for the
same fixture and runner is more useful than comparing a single cold CLI launch.

The small sample reflects fixed compiler overhead; the larger sample is more
useful for detecting superlinear growth as the resolver evolves.

## Esecuzione JS/PHP e righe di Mira al secondo

Da Mira 0.4 il benchmark della CI include anche:

- **Righe Mira compilate al secondo**: righe fisiche non vuote e non
  commentate divise per la mediana in secondi di `Compiler.transpile`.
  Non sono istruzioni macchina, token né righe del JavaScript/PHP
  generato: una riga di Mira può contenere espressioni complesse.
- **Esecuzione JavaScript**: tempo per chiamata di una funzione `run:`
  scritta in Mira e compilata in JS. Il codice JS viene inizializzato
  una sola volta, fuori dall'intervallo cronometrato.
- **Esecuzione PHP**: stesso programma Mira compilato in PHP e
  misurato con `hrtime(true)`, caricando le funzioni una sola volta.
  Non include avvio di PHP, lettura dei file o parsing della sorgente
  generata.

I tre carichi condivisi fra PWA e CI si trovano in
[`studio/benchmark-cases.js`](../studio/benchmark-cases.js): 5, 50
e 100 passi di funzione. Ogni programma contiene anche `run:` e
`result`. Prima di misurare si verifica che entrambi i backend
restituiscano lo stesso risultato.

Per l'esecuzione si usano 200 chiamate di warmup, poi 21 batch di
chiamate con **input variabili e checksum** del risultato, per evitare
che il JIT elimini calcoli apparentemente inutilizzati. Il numero di
chiamate per batch viene calibrato per ridurre il rumore del timer. Sono mostrati mediana, p95 e chiamate/secondo,
non una media di processi lanciati ripetutamente.

Il report `dist/benchmark-results.json` contiene sia `samples`
(compilazione) sia `runtime` (esecuzione) con target JS e PHP. La
workflow CI pubblica i risultati nel sommario della run.

### Benchmark direttamente nella PWA

La vista [Bench](https://spyryto.github.io/Mira/#/benchmark)
permette di lanciare un benchmark indipendente sul dispositivo:

- Mira→JS e Mira→PHP: 5 warmup, 25 misure, calcolate nel
  compilatore Haxe già caricato nel browser.
- Mira→JS runtime: 200 warmup e 21 batch di esecuzione in un
  Web Worker. Non si cronometrano creazione del worker o compilazione
  dinamica del JavaScript.
- Il pulsante **Schermo intero** usa un overlay CSS fissato al
  viewport e funziona anche in modalità PWA standalone su iOS.
  **Esc** oppure il pulsante di chiusura riportano alla vista normale.

**Limiti:** i carichi sono sintetici, non misurano DOM, network o
reazioni UI, e la velocità in righe/s cambia molto con la complessità
del sorgente. Le frequenze del processore, il JIT e la precisione del
timer influenzano il risultato: usare più misure e distinguere CI,
dispositivo e target. PHP non è eseguibile dal browser e non viene
spacciato per un benchmark locale della PWA.

## Mira 0.80: profilazione della pipeline checked

`node dist/mira.cjs app.mira js --checked --profile` restituisce JSON con output e profile; accetta anche PHP, tree shaking, manifest host/provider e locations. Il percorso normale non misura tempi. Studio espone l'ultimo parametro facoltativo withProfile di compile; Module Explorer → Scalabilità misura progetti a diamante di 6, 18 e 66 moduli, entrambi i target con e senza pruning.

Fasi consecutive, misurate nello stesso passaggio:
- collect: inizializzazione, lexer, dichiarazioni, import, risoluzione moduli (incluse eventuali letture del resolver);
- scopes: tabelle di simboli per modulo;
- expressions: parsing e risoluzione delle espressioni, canonicalizzazione;
- checking: preparazione guardie, inferenza e verifica;
- pruning: tree shaking quando abilitato;
- emission: tabella globale dei simboli ed emitter.

La mediana di cinque campioni alternati per modalità, dopo un warmup per modalità, è mostrata per ogni fase e totale. Le mediane separate non sono necessariamente additive. Il tempo esterno della chiamata include anche preparazione manifest/resolver e bridge. La CI verifica output identico alla compilazione ordinaria, ordine delle fasi, tempi finiti non negativi, somma dei singoli intervalli e risultato eseguito JS/PHP. I log CI contengono campioni singoli di profiling; non sono un benchmark di regressione con soglie. Le fasi aggregano operazioni realmente intercalate: non attribuiamo tempi distinti a lexer e resolver senza strumentazione più fine. Nessuna cache, nessuna promessa di velocità e nessun codice di profiling nei programmi generati.

### Primo campione CI (0.80)

Log [Studio PWA, run 45903729632](https://github.com/Spyryto/Mira/actions/runs/45903729632): progetto sintetico a diamante, 66 moduli, campioni singoli (non mediane).

| Target | Checked ms | Checked + pruning ms | Emissione checked ms | Type checker checked ms | Byte prima → dopo |
| --- | ---: | ---: | ---: | ---: | --- |
| JS | 69.67 | 15.53 | 55 | 4 | 48610 → 13786 |
| PHP | 62.52 | 19.69 | 49 | 4 | 81372 → 17100 |

La risoluzione del timer Haxe in quel contesto è circa 1 ms: zeri non significano costo nullo. Risultato esplorativo, con potenziali effetti di JIT e ordine delle prove. Non inferire complessità asintotica o speedup generalizzabile. L'emissione merita un'indagine prima di progettare cache del checker.

## Consolidamento 0.89.1–0.89.3: correttezza prima della misura

La matrice aritmetica è un test di correttezza, non un benchmark. L'uguaglianza checked PHP risolta staticamente non introduce un wrapper; il fallback polimorfico/unchecked e fmod hanno costi non ancora misurati. Anche l'envelope Result dei decoder e le nuove validazioni hanno costo non quantificato. Non si dichiara zero-cost o un miglioramento di latenza. Misure future: compilazione, byte emessi, esecuzione con warmup e mediane, scenari applicativi e confronto a semantica equivalente. Vedi [rapporto di consolidamento](consolidation-089.md).

## Storage Safe 0.89.5

Gli adapter fallibili riusano le operazioni native; introducono un envelope strutturale, conversione in somma Mira e controllo directory PHP. Il costo non è stato misurato; non è zero-cost dimostrato. I test di assenza, testo vuoto ed errore sono test semantici, non prestazionali.

## Date Safe 0.89.6

Le operazioni native di calendario sono riusate. Il risultato di successo passa attraverso un envelope e date from: per conservare l'opacità, quindi viene analizzato di nuovo. Costo di parsing, allocazioni e match non misurato; non dichiarare zero-cost. Verificare su carichi reali prima di modificare il confine dei tipi nominali.

## Nucleo dati 0.91

La condivisione del validatore elimina dipendenze architetturali, non il lavoro runtime di controllo. L'encoder JS costruisce una copia guidata dallo schema prima di serializzare, PHP converte record/list in valori wire; il decoder usa parser nativi. Limite 16 KiB del testo UTF-8, profondità 30 dei valori. Nessun benchmark di throughput/copie in questa iterazione; misurare su payload realistici prima di specializzare i codec.


## Esperimento DATA-03 — costo delle liste immutabili (2 dicembre 2026)

Misura isolata delle rappresentazioni native usate da `SourceEmitter.collectionCall("append:to:")` (spread di array JS, append a una copia per valore PHP con copy-on-write). **Non è un benchmark del compilatore né del codice Mira effettivamente generato**: il microbenchmark riproduce le operazioni native con controllo di lista; non include dispatch, parsing, inferenza o altre trasformazioni.

Eseguire `node scripts/benchmark-immutable-lists.mjs` con Node e PHP disponibili. Output JSON; nessuna dipendenza aggiuntiva. Sette campioni (mediana); singolo append e builder: 30 operazioni per campione; append ripetuto: una costruzione completa per campione. Due warmup con 1000 elementi. Verifica fuori dal cronometro del contenuto finale e dell'immutabilità della lista originale nel caso singolo. Le copie intermedie non vengono conservate. Il builder muta soltanto la propria lista privata; il confronto ha senso quando è osservabile solo il risultato finale. Il caso quadratico è limitato a 10.000 elementi per contenere il costo dell'esperimento.

Misura locale, AMD EPYC 9V74, x86-64, ambiente virtualizzato, Node v22.16.0 e PHP 8.4.24. Tutte le durate sono millisecondi, non soglie di regressione:

| Elementi | JS append singolo | JS append ripetuti | JS builder | PHP append singolo | PHP append ripetuti | PHP builder |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 0.000185 | 0.00961 | 0.00163 | 0.000150 | 0.0110 | 0.000857 |
| 1000 | 0.00420 | 0.694 | 0.0215 | 0.000865 | 0.436 | 0.00803 |
| 10000 | 0.0162 | 77.14 | 0.0263 | 0.00731 | 40.03 | 0.0796 |
| 100000 | 1.109 | — | 1.082 | 0.415 | — | 1.064 |

A 10.000 elementi le operazioni isolate suggeriscono un vantaggio notevole per una costruzione locale: circa 2900x JS e 500x PHP in questo campione, non uno speedup generalizzabile per programmi Mira. L'append ripetuto copia complessivamente un numero quadratico di elementi; il builder privato ha costo ammortizzato lineare. Un append isolato rimane molto più economico. Il copy-on-write di PHP non elimina la copia quando si deve conservare il valore precedente. Tempi piccoli risentono di JIT, risoluzione e ordine; non confrontare direttamente i runtime come classifica. Nessuna misura di memoria, GC separato, snapshot conservati, record o dispositivi mobili.

**Direzione proposta:** non sostituire gli array nativi né introdurre subito HAMT/vettori persistenti. Preferire `collect:`, `select:` e operazioni di costruzione in blocco quando esprimono il problema. Come passo sperimentale successivo verificare sul codice Mira reale il caso di una riduzione che accumula con append; valutare una trasformazione del compilatore soltanto se può dimostrare che l'accumulatore precedente non sfugge, non è catturato e non è osservabile. Non cambiare semantica pubblica né introdurre mutabilità osservabile. Conservare il percorso ordinario quando la prova manca. Prima di decidere misurare anche le versioni storiche conservate, le modifiche puntuali e i carichi reali.

DATA-03 e QA-02: prima misura nativa, restano aperte le misure sul codice emesso e sui record. Nessuna modifica al compilatore o al runtime, nessun nuovo contenitore deciso.


### Primo candidato: specializzazione di fold/append checked

Implementazione candidata nello stesso emitter, dopo risoluzione e type checking, senza estensione del parser o del runtime. Riconosce soltanto la chiamata intrinseca `fold:with:from:` con seed letterale `[]`, blocco binario il cui intero corpo è `append: value, to: accumulator`, e value composto esclusivamente da letterali, parametro elemento e aritmetica elementare. Rifiuta letture dell'accumulatore, catture esterne, chiamate, blocchi annidati, proiezioni di record, seed non vuoti, collisioni dei nomi emessi e guardie sul blocco/seed/append. Il proiettore mantiene i nodi AST originali del valore e le relative guardie numeriche. Percorso unchecked invariato; il resto usa l'emissione ordinaria.

JS usa reduce con accumulatore privato e push, non map (preserva il comportamento con buchi); PHP usa foreach con append locale evitando copie COW successive. Mantiene il controllo lista e l'ordine di visita. Si assume il contratto delle liste native ordinarie e degli host fidati; non si promette equivalenza in presenza di override arbitrari di metodi/prototipi JS o mutazione host fuori contratto.

Prova locale separata dei frammenti nativi equivalenti (non compilazione Haxe): 20 confronti JS e 16 PHP, input vuoti, valori frazionari, lista da 10000, proiezione identità/doppio/costante/resto; JS anche array con buchi. Verificata conservazione dell'input e rifiuto di non-liste. Mediana di sette costruzioni per proiezione doppio, input già pronto, checksum fuori dal timer: a 10000 elementi JS 81,99 → 0,130 ms; PHP 40,86 → 0,271 ms. Campioni esplorativi, non throughput universale. Il test CI in types.test.mjs deve compilare ed eseguire sorgenti Mira reali su JS/PHP in entrambe le modalità, verificando risultato e presenza/assenza del builder per casi positivi e fallback. Haxe non disponibile nell'ambiente locale: emissione reale e regressioni compiler/Studio da verificare prima del merge. Nessuna dichiarazione di speedup del compilatore; resta da misurare il codice effettivamente generato e la frequenza del pattern su applicazioni reali.


### Snapshot storici: misurare prima di introdurre un persistent vector

Eseguire `node scripts/benchmark-list-history.mjs` (Node 22.16.0, PHP 8.4.24 nel campione locale). Due strategie native, stesso risultato osservabile: append immutabile a ogni passo con conservazione dei checkpoint; builder privato con copia JS / snapshot copy-on-write PHP soltanto ai checkpoint. Cinque campioni alternati, mediana, due warmup piccoli, tutte le versioni verificate fuori dal cronometro. Il caso con tutte le versioni è limitato a 2000 elementi; nessun benchmark di RAM o del compilatore.

| Elementi | Versioni | Slot logici conservati | JS append / builder (ms) | PHP append / builder (ms) |
| ---: | ---: | ---: | ---: | ---: |
| 1000 | 1000 | 500500 | 10.099 / 7.009 | 1.405 / 1.365 |
| 2000 | 2000 | 2001000 | 42.001 / 12.688 | 7.887 / 7.354 |
| 10000 | 100 | 505000 | 86.188 / 0.304 | 43.162 / 0.550 |
| 10000 | 10 | 55000 | 85.269 / 0.070 | 41.488 / 0.294 |
| 10000 | 1 | 10000 | 79.985 / 0.048 | 40.605 / 0.283 |

Gli slot logici sommano le lunghezze delle versioni; non sono byte allocati o una misura del picco di memoria. Conservare tutte le versioni implica n(n+1)/2 elementi logici; con rappresentazione piatta e copie indipendenti il costo resta quadratico anche con builder. Checkpoint più radi consentono invece di evitare gran parte delle copie intermedie. PHP condivide inizialmente l'array e lo copia alla scrittura successiva, mentre JS richiede una copia esplicita per impedire alias mutabili. I numeri non costituiscono un confronto assoluto tra target o una garanzia per programmi applicativi.

Decisione proposta per DATA-03: mantenere array nativi come default e specializzazione conservativa; studiare una struttura con condivisione soltanto per carichi con molte versioni simultaneamente vive e accesso frequente a esse. Prima valutare delta log/checkpoint nei casi di undo, senza assumere che siano equivalenti a un persistent vector con accesso casuale. Il benchmark non autorizza una trasformazione di programmi con accumulatori osservabili: la specializzazione checked della sezione precedente resta invariata.
