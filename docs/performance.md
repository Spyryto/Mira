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

## Soil Commands

`node scripts/benchmark-soil-commands.mjs` dopo `npm run build:studio`: confronto checked direct/mapped/packed, byte JS/PHP, costruzione con entrambe le callback, sole callback pre-costruite e roundtrip scheduler JS in memoria. Sette campioni con warmup, checksum e parità semantica; processi PHP separati per dichiarazioni canoniche. Report `dist/soil-commands-benchmark.json` nel workflow full-stack. Nessuna soglia di tempo o promessa zero-cost; non misura allocazioni, I/O o DOM. Risultati da verificare in CI.

### Primo run verificato (#334)

[Report CI](https://github.com/Spyryto/Mira/actions/runs/47796701099/artifacts/16049842107), run 47796701099, revisione di merge CI `ae7e758591b18930eab06aab7b73c454b73f8d73`, Node 22.23.5 / PHP 8.3.37, AMD EPYC 7763. Mediane di sette campioni.

| Variante | JS costruzione + callback (ns) | PHP costruzione + callback (ns) | JS callback (ns) | PHP callback (ns) | JS roundtrip (ns) | Byte JS | Byte PHP |
|---|---:|---:|---:|---:|---:|---:|---:|
| Direct | 51 | 4102 | 24 | 1521 | 11851 | 1262 | 1383 |
| Mapped | 110 | 8389 | 54 | 4293 | 11969 | 2269 | 2519 |
| Packed | 108 | 9043 | 54 | 4271 | 12567 | 2664 | 2973 |

Decisione: mantenere Cmd opaco, fondere esplicitamente le due proiezioni pure del consumer quote. Il benchmark aggiunge packedTwice e packedFused, con due operazioni aritmetiche identiche e stesso wrapper. Nessuna riscrittura automatica del compilatore. Misure nuove da verificare; i risultati storici non sono soglie o garanzie di prestazioni.

### Fusione verificata (#335)

[Report CI](https://github.com/Spyryto/Mira/actions/runs/47798330172/artifacts/16050815304), run 47798330172, revisione di merge CI `0439a0df042fccf589593b614b9c593c74174e2d`, Node 22.23.5 / PHP 8.3.37, Intel Xeon Platinum 8573C. Mediane di sette campioni; confrontare le varianti nello stesso run, non con #334 su CPU diversa.

| Variante | JS costruzione + callback (ns) | PHP costruzione + callback (ns) | JS callback (ns) | PHP callback (ns) | JS roundtrip (ns) | Byte JS | Byte PHP |
|---|---:|---:|---:|---:|---:|---:|---:|
| Direct | 42 | 3475 | 20 | 1298 | 9318 | 1262 | 1383 |
| Mapped | 93 | 7122 | 45 | 3697 | 9425 | 2269 | 2519 |
| Packed | 97 | 7643 | 51 | 3698 | 10019 | 2664 | 2973 |
| PackedTwice | 202 | 11306 | 103 | 6125 | 10529 | 2814 | 3123 |
| PackedFused | 100 | 7704 | 48 | 3708 | 10037 | 2670 | 2979 |

Decisione: mantenere la fusione esplicita e non aggiungere una riscrittura generale del compilatore. Esperimento successivo: `packedCaptured` compila lo stesso sorgente di `packedFused` con una variante di Data / Effects che cattura separatamente le callback. La libreria effettiva non cambia. Si verificano anche byte e parità JS/PHP del preventivo reale. Non è una misura della memoria trattenuta o della latenza GUI; tempi nuovi da verificare in CI. L'equivalenza presuppone record checked Mira immutabili, non oggetti host mutabili.

### Cattura diretta verificata (#336)

[Report CI](https://github.com/Spyryto/Mira/actions/runs/47809618286/artifacts/16056020100), revisione `a0501ed5b424836000f60ae93d58d2846e666b01`, Intel Xeon Platinum 8370C, Node 22.23.5, PHP 8.3.37. Mediane in ns, Fused/Captured: costruzione + callback JS 154/153, PHP 8499/8610; sole callback JS 51/27, PHP 3870/2795; roundtrip JS 12885/12934. Preventivo reale: parità semantica, byte JS 5712/5794, PHP 7331/7405. Manteniamo il mapper di produzione: invocazione ripetuta più veloce non implica beneficio per il ciclo completo. Nessuna misura di memoria. Il nuovo report dei riferimenti host riusa Dependencies e riguarda il tooling, non cambia l'emissione; costo ancora da misurare.

### Opportunità trasversale: cattura selettiva delle closure

La #336 ha misurato una riduzione del costo delle sole callback pre-costruite (JS 51 → 27 ns, PHP 3870 → 2795 ns per coppia di invocazioni), non del ciclo completo. Potenziali consumer futuri: trasformazioni di collezioni, grafi, loop di elaborazione e pipeline con closure riutilizzate molte volte. Non estrapolare questi tempi a tali workload senza misure reali. Un eventuale code motion deve provare immutabilità, assenza di effetti e di eccezioni anticipate, preservando scope, ordine e semantica dei valori host. La memoria trattenuta non è stata misurata. Opportunità documentata, non obiettivo immediato di Soil.
