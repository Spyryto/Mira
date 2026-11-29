# Mira Core Library

Primo incremento post-0.108. La libreria fondamentale cresce attraverso casi reali (Knowledge Graph, documentazione, GUI), con semantica comune JS/PHP, tipi espliciti, test positivi e negativi e misure riproducibili.

## Lists — length of:

```mira
xs = [1, 2, 3];
n = length of: xs;
```

Firma inferita: `([T]) -> Integer`. Il selettore è riservato, non richiede un host, accetta liste omogenee e liste raffinate visibili. La lista vuota vale zero. Non modifica la lista, valuta l'argomento una sola volta e usa la cardinalità nativa JS (`.length`) e PHP (`count`), con le guardie di rappresentazione già adottate dalle altre primitive. Non si assume il costo costante della guardia PHP su input host non packed.

Il checker riutilizza l'intervallo già noto della cardinalità (letterali, append, collect, select, liste raffinate) per dimostrare refinement numerici del risultato; quando non dispone di informazioni più precise usa l'intervallo non negativo portabile. Le sezioni restano polimorfiche ma non conservano un contratto dipendente dall'argomento. Non introduce narrowing dei predicati sulla lunghezza.

## Roadmap guidata dalle necessità

| Area | Operazioni da valutare |
| --- | --- |
| Lists | accesso sicuro (Option), any/all, find, slice, ordinamento, concatenazione |
| Text | join, split, trim, sostituzione, casing; precisare Unicode |
| Numbers | min/max, abs, round, floor, ceiling, range, clamp; precisare dominio e arrotondamento |
| Records, Set, Dictionary | lookup, appartenenza, indici e aggiornamento immutabile; precisare identità e rappresentazioni |

Nomi, firme e primitive future non sono ancora contratti. Implementare in Mira ciò che si compone efficientemente, usare primitive per operazioni fondamentali e provider per capacità ambientali. Non introdurre DSL o dipendenze generiche preventive. I benchmark del grafo restano il primo caso di scala; il microbenchmark isolato della cardinalità è un incremento successivo.

## Compatibilità

`length of:` diventa un selettore riservato per liste. Il precedente esempio del Projection Lab definiva una funzione omonima per Text: è stata rinominata `text length of:` (conta punti di codice Unicode mediante il servizio esistente). Non si introduce overload implicito; i programmi che definivano il vecchio selettore devono rinominarlo.
