# Design decisions — historical record and agreed decisions

The early prototype sections below are historical snapshots, not current requirements. For active guidance and workflow gates see [the synchronized project principles](design-notes.md#principi--direzione-concordata), [AGENTS.md](../AGENTS.md) and [application readiness](design-notes.md#equilibrio-e-utilizzabilita-continua-7-dicembre-2026). In particular Haxe and the handwritten parser describe the bootstrap implementation, not a ban on generated parsers or self-hosting.

## Accepted for the prototype

- Mira is a separate repository, versioned independently of NailLang.
- Multiword identifiers and complete keyword selector labels are syntactic concepts.
- `add: x, and: y` and `add (x) and (y)` resolve to the same selector `add:and:`.
- Parsing uses declared selector signatures and explicit argument boundaries, **not** inferred types.
- Ambiguous unparenthesized multiword arguments are rejected, not guessed.
- Compile the limited supported subset directly to JavaScript and PHP without a VM.
- **Compiler source in Haxe**, compiled to Node-compatible JavaScript for CI and the CLI.
- Handwritten, modular lexer / definition parser / expression parser with a distinct selector resolver.
- Keep the grammar in readable documentation and verify examples with executable tests, rather than introducing a second parser.
- **Mira 0.2:** `_` is a complete missing selector argument; keyword sections produce first-class functions and `~` lowers to `Apply(right, left)`.
- Multiple holes produce distinct parameters; generated binders are hygienic on JS/PHP; PHP captures enclosing parameters with arrow-function lexical capture.
- The parser rejects direct multi-hole sections used as unary pipeline functions without asking a type checker.

## Open questions

These questions are preserved as originally recorded; anonymous blocks, operator sections, records, the independent language and later module/type facilities have since advanced. Use the [backlog](open-questions.md) with its dated updates rather than treating this list as live.

- General anonymous functions, operator sections such as `(_ + 1)`, and implicit omitted-argument syntax such as `join, with " "`.
- Full currying, partial application and the type discipline of pipelines.
- Record literals, blocks and DSLs using `{}` without type-directed parsing.
- Whether `type` is syntax or a compile-time constructor.
- The role of Mira: Nail frontend, reboot, or independent language.
- User-defined unary/binary `defop` and operator resolution.

At this prototype stage, no backward-compatibility, shared IR, macro system or full runtime was promised before 1.0. Current policy permits intentional pre-1.0 changes with documented migration, not arbitrary compatibility breaks.

## Direzione applicazioni (0.30)

La ricerca prestazionale GUI lascia spazio alle applicazioni complete. Priorità: import e moduli, manipolazione ergonomica dei dati immutabili, liste GUI con identità stabile, interoperabilità e persistenza, tipizzazione progressiva e client/server JS/PHP. In questa fase (0.30) il registro lezioni era proposto; dalla 0.34 esiste un primo pilota locale. Gli import statici a namespace condiviso sono il primo passo; namespace, export e privacy vanno progettati separatamente. Le ottimizzazioni GUI ulteriori saranno motivate dalle misure su app reali.

## Stato e direzione (0.34)

Decisioni adottate e relativo compromesso; le proposte rimangono distinte dalle implementazioni. [Guida](reference/language.md) · [Laboratory](https://spyryto.github.io/Mira/laboratory.html) · [Registro](https://spyryto.github.io/Mira/persistent-ledger.html).

| Versione | Scelta | Alternativa non adottata / limite |
| --- | --- | --- |
| 0.29 | CSS-only sul Laboratory, content-visibility + altezza ricordata | Nessuna applicazione globale; stima di scroll variabile, non virtualizzazione |
| 0.30 | Import statici DFS, resolver fornito dall'host, coordinate per file | Nessun namespace/export/private, nessun linker separato o I/O runtime; editor non multifile |
| 0.31 | update:with: intrinseco, copia superficiale nativa | Nessuna fusione ricorsiva, deep freeze, nuovo nodo AST o runtime proprietario |
| 0.32 | Liste native JS/PHP, predicato Boolean, fold esplicito | Nessun HAMT/persistent vector; vecchie capability dichiarabili esplicitamente (fold degli alberi) |
| 0.33 | each:identified by:view: nella libreria, chiave locale al dato | Nessun contatore globale/ID DOM, nessuna convenzione implicita sul campo id; widget statici posizionali |
| 0.34 | select filtra, collect trasforma, rimosso collect:if: | Niente alias semanticamente contraddittori; map/filter coerenti mantenuti |
| 0.34 | Adapter LocalStorage esplicito dopo commit dello stato radice | Nessuna nuova primitiva di storage, niente accesso dall'editor arbitrario, niente sync o backend server |

### Identità

Il contatore autoincrementante appartiene alla creazione del dato, non alla generazione della view: cambiare ordine non deve cambiare la sua identità. Identità per fratelli e tipo; numero 1 e stringa "1" distinti; duplicati rifiutati prima del commit. Rimozione disattiva callback, reinserimento riparte dallo stato iniziale. Lo state.key storico resta token di reset. Il riordino non garantisce la composizione IME sui vecchi browser. La specializzazione keyed è rinviata.

### Prestazioni delle collezioni

Il modello immutabile non obbliga a copiare fisicamente tutta la struttura a ogni aggiornamento. Per ora usiamo copie superficiali di array/record nativi e PHP beneficia del copy-on-write, quando applicabile. Accesso indicizzato nativo tipicamente O(1); append immutabile e patch di record O(n) nel caso generale; collect/select/fold O(n) più il costo delle callback. Costruzione con n append che copiano i precedenti elementi: O(n²) (n(n+1)/2 elementi nel modello di copia completa, contando l'inserimento); builder mutabile O(n) ammortizzato, esclusi altri costi. È un modello teorico, non un benchmark di Mira. In futuro si possono confrontare builder, structural sharing, vettori persistenti, fusioni di operazioni e mutazioni interne provate non osservabili. Queste ottimizzazioni e i benchmark 100/1000/10000/100000 elementi JS/PHP sono stati esplicitamente rinviati. Nessuna scelta di nuova rappresentazione è stata fatta. Conservare la semantica indipendente dall'implementazione.

### Roadmap applicativa (proposta, non promessa)

Priorità immediata: interoperabilità asincrona ed effetti, errori espliciti, HTTP/servizi esterni e transizioni del modello. Poi remoting JS/PHP e deploy reale, evoluzione del registro con form e validazione, navigazione, layout responsive e componenti riutilizzabili. Ancora da progettare: namespace, export/private, editor multifile, tipi/inferenza/generici/tipi somma/pattern matching, Result/optional, sincronizzazione e backup, database, test/debugger/formatter/language server. Dialoghi e notifiche, SVG/grafici e temi sono desiderabili; animazioni, virtualizzazione e nuove ottimizzazioni solo quando motivate da app e misure. Il pilota non è un gestionale di produzione: tariffa fissa, limite 100 lezioni, nessuna cifratura o backup. Non usare dati personali reali.

Nessun ulteriore sviluppo in questa revisione documentale.

## Decisioni successive (dalla 0.39)

Il [quaderno di progettazione](design-notes.md) raccoglie le decisioni
concordate sui tipi, sugli operatori, sul Grammar Lab e sul principio
compile-time-first, distinguendo implementazioni verificate, proposte
e questioni aperte. È consultabile anche da Mira Studio.
Le sezioni storiche precedenti conservano la prospettiva delle versioni
a cui si riferiscono, non rappresentano tutte lo stato attuale.

La [direzione dopo la 0.77](design-notes.md#direzione-dopo-la-077) e il [progetto dei moduli](module-design.md) documentano quel percorso; per le priorità attuali vedere la [roadmap multidimensionale](design-notes.md#roadmap-multidimensionale).

## Consolidamento dopo la 0.89.3

[Rapporto di consolidamento](consolidation-089.md): stato verificato, decisioni, limiti, alternative e roadmap aggiornata. Le correzioni 0.89.1–0.89.3 sono integrate. Al momento del rapporto Option/Result comuni erano una proposta; il vocabolario comune è stato poi introdotto in 0.89.4 e usato nei servizi successivi (`lib/common/Data/Outcome.mira`). La politica completa dei non finiti resta distinta. Il rapporto conserva la direzione applicativa di quella fase; le priorità attuali sono nella [roadmap multidimensionale](design-notes.md#roadmap-multidimensionale).

Il [registro storico delle questioni aperte](open-questions.md) è il backlog trasversale corrente; non confondere le vecchie liste Open questions con lo stato attuale.


## Numerazione delle versioni (decisione del 27 novembre 2026)

La numerazione prosegue per incrementi interi del secondo componente: 0.98, 0.99, 0.100, 0.101 e così via. Non avviene alcun passaggio automatico alla 1.0. La 1.0 richiederà una decisione esplicita sulla maturità del linguaggio. Le versioni non sono numeri decimali; ordinarle per componenti numeriche, preservando il terzo componente per le patch.

Roadmap indicativa: 0.96 dati dichiarativi; 0.97 somme con rappresentazione scalare; 0.98 somme con rappresentazioni native disgiunte; 0.99 record e contratti; 0.100 e successive migrazione progressiva della GUI ai meccanismi generici di Mira. Vedi [analisi della rappresentazione dei tipi](type-representation.md). I numeri associati alle funzionalità restano indicativi, mentre la progressione delle versioni è una decisione esplicita.


## Grammatiche invece di regex esposte (27 novembre 2026)

Decisione esplicita: in Mira le grammatiche sono valori dichiarativi, componibili e riutilizzabili. Le regex non sono un costrutto della sintassi pubblica né l'astrazione del linguaggio; possono essere un dettaglio di emissione dove conveniente, come automi o parser. I selettori discorsivi sono normali funzioni della libreria, non nuove keyword. Separare AST grammaticale, semantica di riconoscimento e strategia di esecuzione. Iniziare con un nucleo regolare non ricorsivo e con il Grammar Lab in Mira Studio. Vedi [grammatiche 0.104](type-representation.md#composable-grammars-0104). Refinement grammaticali e catture/produzione di AST sono incrementi successivi.

## Consolidamento Knowledge Graph, Core Library e tipi (30 novembre 2026)

Decisioni recuperate dalle discussioni: un modello semantico tipizzato in Mira e proiezioni, JSON solo serializzazione, host come adattatori; grafi e algoritmi in Mira, primitive native quando motivate; misurare prima di generalizzare le collezioni. Documentare i perché e i riferimenti reali con contesto. La distinzione fra :: (nominalità) e := (trasparenza) è deliberata; firme separate si associano al selettore, gli alias non alterano l'identità, le interfacce determinano la visibilità, niente prelude implicito. View rimane opaco. Le PR 195–202 sono integrate, #203 è ancora aperta alla fotografia. Predicati utente e metaprogrammazione statica restano proposte, non decisioni di sintassi. Vedi [ricostruzione del percorso](knowledge/trajectory.md) per fonti, alternative e limiti.


## Checked predefinito e unsafe module

Decisione del 27 novembre 2026, recuperata e registrata il 1 dicembre 2026 dalla discussione di progetto. **Direzione approvata; non ancora implementata.** L'utente ha accettato checked come obiettivo, mantenendo le esigenze degli esempi storici separate, e ha proposto esplicitamente `unsafe module Mia Nonna;`. Il modulo ordinario sarà checked implicitamente; la deroga unsafe sarà locale, dichiarata nel sorgente, non una proprietà contagiosa di tutto il programma. Non occorre una sintassi `checked module`.

La proposta di progettazione al confine è che un consumatore checked non erediti automaticamente l'assenza di verifica del provider unsafe: dovrà accedere tramite un contratto pubblico esplicito, distinguendo una garanzia dimostrata da una promessa. Validazione a runtime e contratto fidato esplicito erano alternative discusse, non una scelta definitiva. La rimozione progressiva delle opzioni globali checked/unchecked dalla CLI e dal normale Studio è una conseguenza progettuale, subordinata alla migrazione e alla verifica degli strumenti; le API interne di analisi e test possono restare distinte.

La sintassi non è accettata dal compilatore attuale. Il tipo checker opera ancora sul programma secondo la modalità scelta. Nessuna garanzia di soundness al confine, nuova versione o scadenza viene dichiarata. Vedi [progetto moduli](module-design.md#checked-predefinito-e-moduli-unsafe), [questione MOD-SAFE-01](open-questions.md#aggiornamento-1-dicembre-2026) e [ramo evolutivo](https://spyryto.github.io/Mira/docs/evolution/#ramo-r21).
