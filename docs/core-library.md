# Mira Core Library

Primo incremento post-0.108. La libreria fondamentale cresce attraverso casi reali (Knowledge Graph, documentazione, GUI), con semantica comune JS/PHP, tipi espliciti, test positivi e negativi e misure riproducibili.

## Lists — length of:

```mira
xs = [1, 2, 3];
n = length of: xs;
```

Firma inferita: `([T]) -> Integer`. Il selettore è riservato, non richiede un host, accetta liste omogenee e liste raffinate visibili. La lista vuota vale zero. Non modifica la lista, valuta l'argomento una sola volta e usa la cardinalità nativa JS (`.length`) e PHP (`count`), con le guardie di rappresentazione già adottate dalle altre primitive. Non si assume il costo costante della guardia PHP su input host non packed.

Il checker riutilizza l'intervallo già noto della cardinalità (letterali, append, collect, select, liste raffinate) per dimostrare refinement numerici del risultato; quando non dispone di informazioni più precise usa l'intervallo non negativo portabile. Le sezioni restano polimorfiche ma non conservano un contratto dipendente dall'argomento. Non introduce narrowing dei predicati sulla lunghezza.

## Lists — any e all

```mira
xs = [1, 2, 3];
exists = any: xs, satisfies: (_ > 2);
every = all: xs, satisfy: (_ > 0);
```

Firma di entrambi: `([T], (T) -> Boolean) -> Boolean`. Il predicato è invocato in ordine di lista al massimo una volta per elemento, con arresto al primo true per any o false per all; sulla lista vuota any è false e all è true. Nessuna lista intermedia e nessun host. JS usa some/every, PHP un ciclo foreach con return anticipato. I callback non Boolean sono rifiutati dal checker e, nei programmi unchecked, dalla guardia runtime quando invocati. Entrambi i selettori sono riservati; non si introduce un nuovo costrutto sintattico.

Motivazione: le verifiche di appartenenza del Knowledge Graph ora usano fold, che continua a invocare il callback anche quando il risultato è noto. La nuova primitiva rende esplicito il contratto di arresto anticipato. La sostituzione nel grafo e il confronto con la baseline sono incrementi separati; non si attribuisce a priori una riduzione misurata dei tempi.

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
