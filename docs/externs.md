# Native extern — interoperabilità statica

## Mira 0.109: extern generici

Mira 0.109 estende il supporto già presente agli extern con parametri di tipo espliciti, senza una nuova sintassi. Si riusano le normali firme parametriche, il checker e la selezione statica del target.

```mira
native identity (T): x (T) -> T = extern {
  JS expression: "x",
  PHP expression: "$x"
};

native concat (T): left ([T]), with: right ([T]) -> [T] = extern {
  JS expression: "left.concat(right)",
  PHP expression: "array_merge($left,$right)"
};

numbers = native concat: [1,2], with: [3];
texts = native concat: ["a"], with: ["b"];
```

Il compilatore verifica le istanziazioni di T e la compatibilità dei contratti dei provider; un solo corpo nativo per target serve tutti i tipi ammessi. Non sono introdotti dispatch dinamico o specializzazioni runtime. Il corpo resta fidato e opaco: il checker non dimostra che implementi la firma, che sia puro o che preservi le invarianti. Restano obbligatori checked e `allowExterns: true`. Le firme devono essere completamente annotate. I test positivi e negativi JS/PHP sono ripresi dal ramo self-hosting. La PR [#388](https://github.com/Spyryto/Mira/pull/388) è integrata; la [release SDK 0.109](https://github.com/Spyryto/Mira/releases/tag/sdk-v0.109) è stata pubblicata il 17 dicembre 2026 dopo [CI Linux e Windows verde](https://github.com/Spyryto/Mira/actions/runs/50177990681). Il bootstrap resta sperimentale; per gli extern usare direttamente il compilatore checked e un manifest fidato. Vedi [il manuale SDK](../sdk/README.md#checked-compilation-and-native-externs) nel repository.

## Primo incremento storico

La dichiarazione resta una normale funzione Mira: `= extern { ... }` è una forma speciale del corpo, non un modificatore della firma né un'espressione generale. Una firma, una o più implementazioni target. La sintassi iniziale delimita il codice con Text (anche raw multilinea con tre doppi apici), anziché tentare di analizzare delimitatori di JavaScript e PHP con il lexer Mira.

```mira
double: x (Number) -> Number = extern {
  JS expression: """x * 2""",
  PHP expression: """$x * 2"""
};

sum below: n (Integer) -> Number = extern {
  JS body: """
    let total = 0;
    for (let i = 0; i < n; i++) total += i;
    return total;
  """,
  PHP body: """
    $total = 0;
    for ($i = 0; $i < $n; $i++) $total += $i;
    return $total;
  """
};
```

Solo compilazione checked e autorizzazione esplicita del chiamante con host JSON `{"allowExterns":true}`. Non impostare questa autorizzazione per sorgenti non fidati: il corpo nativo può eseguire qualsiasi operazione disponibile al target. Il compilatore non esegue né interpreta il corpo, non dimostra che soddisfi il contratto, non lo rende sandboxed. I parametri sono identificatori semplici non rimappati; PHP usa il prefisso $. Una sola definizione per selector; i generici espliciti non erano ammessi nell'incremento storico (vedere 0.109 sopra). Un target mancante è un errore in emissione se il selector rimane nel programma. Il codice raw non può contenere il delimitatore di tre doppi apici; usare Text JSON escapato se necessario.

Si riusano firme, risoluzione dei selettori, moduli, provider e tree shaking. Ogni extern rimasto dopo pruning emette una funzione del target, con return per expression e corpo verbatim per body. Non usa __miraHost. In questo incremento storico non veniva ancora effettuato inlining delle espressioni: valutazione degli argomenti ed effetti restano quelli di una normale chiamata. Il corpo non può riferire simboli Mira impliciti; solo i parametri e le API del target sono il contratto supportato. Le capability dinamiche restano disponibili. Il bridge di Studio permette compilazione/check soltanto quando il chiamante fornisce il permesso; non abilitiamo gli extern nelle UI non fidate.

PR #299 verificata con cinque workflow verdi; PR #300 verifica il provider Text e il manifest di progetto. Prossimi incrementi: misure con riferimento nativo, integrazione progressiva dei consumer fidati, eventuale emissione diretta per espressioni con ordine/numero di valutazioni preservati. La forma prefissa `extern nome: ...` del primo prototipo è sostituita, senza alias di compatibilità.

La pagina Mira Docs → Native extern usa il renderer statico; nessun esempio di codice nativo è eseguibile nel browser da quella pagina.

## Regola di utilizzo — 8 dicembre 2026

Gli extern tipizzati sono binding verso API native, non un mezzo per nascondere implementazioni applicative scritte in JS/PHP. Il precedente esempio sum below documenta la sintassi sperimentale, non una strategia ammessa per nuovi algoritmi. Il codice generato da logica Mira è distinto da raw body nativo scritto a mano. Le conversioni ABI e le protezioni di confine indispensabili possono restare temporaneamente, con ostacolo documentato, test e tappa di rimozione; mai eliminare controlli necessari soltanto per ridurre LOC. Migrare gli extern esistenti secondo la [direttiva Mira come unica fonte](design-notes.md#mira-come-unica-fonte-implementativa-8-dicembre-2026).

## Primo provider reale: Soil Text

Il progetto examples/soil-text-extern usa `allowExterns: true` nel proprio manifest fidato (non nella lista dei manifest capability). Providers / Text Extern implementa il contratto Text con chiamate native e composizione Mira; il provider host precedente resta per confronto e applicazioni non fidate. La build pubblica text-comparison.json, con byte di codice emesso e mediane su un carico misto. I due programmi Mira usano la stessa entry e tree shaking. Non viene abilitato il codice nativo negli editor.


## Risultati storici verificati (#300)

[Preview con grafici](https://spyryto.github.io/Mira-Preview/revisions/pr-300/02ec676400a5f6d8185475d4721f7b0357682008-47545367632/docs/externs/) · [Dati originali](https://spyryto.github.io/Mira-Preview/revisions/pr-300/02ec676400a5f6d8185475d4721f7b0357682008-47545367632/docs/externs/text-comparison.json).

| Target | Host (ns) | Extern (ns) | Tempo risparmiato | Speedup | Host + adapter (B) | Extern (B) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| JS | 2120 | 1514 | 28,6% | 1,40× | 4348 | 5968 |
| PHP | 17013 | 11079 | 34,9% | 1,54× | 4929 | 6257 |

Run 47545367632, Node 22.23.5, PHP 8.3.37, Linux x64; 2 warm-up, 7 campioni, 1000 iterazioni. Tutti i cinque workflow verdi. Il tempo è per il gruppo degli otto risultati di App.mira, non per il singolo builtin; JS variabile, PHP stabile. Risparmio = 100 × (1 − nuovo/storico); speedup = storico/nuovo. Throughput stimato = 10^9 / mediana in ns. La dimensione emessa cresce, anche includendo gli adapter storici. Non misura Storage o l'intero ecosistema.

## Confronto a tre implementazioni

Il nuovo benchmark usa 10000 iterazioni, sette campioni, due warm-up, ordine ruotato, medesimo realm JS e processi PHP separati. Aggiunge scripts/soil-text-native.js e .php: stesso gruppo di risultati e stesse verifiche Unicode, lista e budget. I fixture nativi mantengono le validazioni ripetute invece di sostituirle con un controllo unico; sono un riferimento pragmatico, non un limite teorico. I test verificano anche input malformati e limiti 64/66 byte. Il JSON schema 2 conserva campioni, ambiente, byte emessi o sorgente nativo, byte inclusi adapter, rapporti rispetto al riferimento, speedup e throughput derivato. Mira Doc mostra grafici generati nella build; i risultati storici restano separati. Nessun gate temporale; la nuova misura è da validare via CI.


### Misura verificata con riferimento nativo (#302)

Run 47546943633, Intel Xeon 6975P-C, Node 22.23.5, PHP 8.3.37, Linux x64; 10000 iterazioni, 7 campioni, 2 warm-up, CI 5/5 verde. Mediane in ns per gruppo di otto risultati:

| Target | Host | Extern | Nativo | Extern / nativo | Extern / host |
| --- | ---: | ---: | ---: | ---: | ---: |
| JS | 1305 | 1559 | 1296 | 1,203× | 1,195× |
| PHP | 17008 | 11068 | 10936 | 1,012× | 0,651× |

Il guadagno PHP rispetto a host è del 34,9% in tempo; il divario dal
nativo è dell'1,2%. Il risultato JS non conferma il vantaggio del run
#300; campioni e macchine differiscono. Non attribuire la differenza
al JIT senza profiling. I byte totali JS sono 4348/5968/1111 e PHP
4929/6257/1492 (host/extern/nativo). Il riferimento misura questo
programma equivalente, non un limite teorico né l'intera Soil.
[Grafici e JSON verificati](https://spyryto.github.io/Mira-Preview/revisions/pr-302/8d4b228a2f0c761dc9e7436a1def924139130db3-47546943633/docs/externs/).


### Composizioni e primo builtin inline

[Run 47571004830 verificato](https://spyryto.github.io/Mira-Preview/revisions/pr-305/6b10a575a7c9375f58e2038cb5823464818242d9-47571004830/docs/externs/): JS 1375 → 1373 ns, PHP 11147 → 10351 ns; nativo 1378/10985 ns; byte 5968 → 5500 e 6257 → 5783. Tre wrapper eliminati; CI 5/5 verde. Nel nuovo incremento solo la forma PHP expression esatta strlen($parametro) può essere emessa direttamente, con checked e tree shaking. Nessuna sostituzione arbitraria del sorgente, nessuna nuova sintassi; la validazione resta. Section, root e altre forme conservano la definizione. JS non cambia. Il nuovo confronto controllato è da validare.


### Estensione dei builtin Text

[Run 47571607117 verificato](https://spyryto.github.io/Mira-Preview/revisions/pr-305/461b160a0646e8a40930a277c281a64da71c3945-47571607117/docs/externs/): PHP 10410 → 10093 ns, 5783 → 5414 byte; nativo 11009 ns. JS codice identico, tempi variabili. CI 5/5 verde. Nuovo incremento sperimentale: riconoscimento esatto di str_contains, str_starts_with, str_ends_with con parametri invertiti, emessi tramite argomenti nominati PHP per preservare l'ordine degli effetti, e preg_split Unicode a pattern e flag costanti. Le validazioni non cambiano. Il confronto include baseline 461b160 e quattro wrapper eliminabili in PHP; JS resta invariato. Da validare.
