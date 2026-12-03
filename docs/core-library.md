# Mira Core Library

Primo incremento post-0.108. La libreria fondamentale cresce attraverso casi reali (Knowledge Graph, documentazione, GUI), con semantica comune JS/PHP, tipi espliciti, test positivi e negativi e misure riproducibili.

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


## Tabelle tipizzate — primo incremento sperimentale

Una tabella in memoria è una lista immutabile con uno schema di riga.
`lib/table/table.mira` dichiara `Table (R) := [R]` e
`Table Lookup (K, R) := (K) -> Table (R)`: alias trasparenti, non nuovi
tipi runtime. Il parametro R è normalmente un record nominale, ma
l'alias non impone che sia un record. Il checker già esistente verifica
campi, predicati, proiezioni e identità nominali. Non richiede una nuova
grammatica, un interprete di query o modifiche agli emitter.

```mira
# In-memory typed tables. Transparent aliases, existing immutable lists.
# A record row schema is a convention, not a new kind constraint.
Table (R) := [R];
Table Lookup (K, R) := (K) -> Table (R);
Table Relation (L, R) := {row: L, matches: Table (R)};

# Grouped left join: reuse a prebuilt lookup, preserve left and bucket order.
relate rows (L, K, R): by: using: ::
  (Table (L), (L) -> K, Table Lookup (K, R)) -> Table (Table Relation (L, R));

relate rows: rows, by: key, using: lookup =
  collect: rows, with: {row |
    {row: row, matches: ((row >> key) >> lookup)}
  };

Student Id :: Text;
Lesson Id :: Text;
Student :: {id: Student Id, name: Text};
Lesson :: {id: Lesson Id, student: Student Id, hours: Number};

students (Table (Student)) = [
  {id: "a", name: "Ada"},
  {id: "b", name: "Bruno"},
  {id: "c", name: "Carla"}
];
lessons (Table (Lesson)) = [
  {id: "l1", student: "a", hours: 2},
  {id: "l2", student: "b", hours: 1},
  {id: "l3", student: "a", hours: 3}
];
student key: s (Student) -> Student Id = s ~ id;
lesson student: l (Lesson) -> Student Id = l ~ student;
lesson lookup (Table Lookup (Student Id, Lesson)) =
  index: lessons, by: (lesson student: _);
related = relate rows: students, by: (student key: _), using: lesson lookup;
billable = select: lessons, if: {l (Lesson) | l ~ hours >= 2};
result = collect: related, with: {entry |
  {name: (entry ~ row ~ name),
   hours: (fold: (entry ~ matches), with: {total, l | total + l ~ hours}, from: 0)}
};
```

Risultato atteso: Ada 5 ore, Bruno 1, Carla 0. `select:if:` filtra,
`collect:with:` proietta. L'indice testuale già disponibile
(`index:by:`) costruisce i bucket una volta; la sua firma preserva
la chiave nominale (Student Id non è Lesson Id).
`relate rows:by:using:` è una relazione sinistra raggruppata:
una riga per elemento di sinistra, lista di corrispondenze eventualmente
vuota, ordine e duplicati preservati. La funzione accetta una lookup
tipizzata; la semantica dei bucket dipende dalla lookup fornita.
Non è una join SQL piatta, né un vincolo di unicità o chiave esterna.
La costruzione dell'indice costa un passaggio sulle righe destre;
la relazione invoca una lookup per riga sinistra. Il costo di
consumare/serializzare tutti i match dipende dalla cardinalità del risultato.
Nessuna nuova guardia o wrapper dovuta agli alias, ma le primitive
esistenti mantengono le proprie verifiche; prestazioni da misurare.

Il sorgente dell'esempio è in `examples/typed-tables/lessons.mira`:
per eseguirlo concatenare prima `lib/table/table.mira`, quindi compilare
in modalità checked. Test dedicati per entrambi i target e controllo nel
bridge di Studio. Il documento è pubblicato anche nel notebook Core Library
di Studio. Stato: candidato sperimentale, validazione CI richiesta.

Prossimi incrementi separati: join piatta e aggregazioni (misurare i costi
delle liste), chiavi uniche e integrità referenziale, ordinamento tipizzato,
IR delle query e provider SQL parametrizzato, poi adattatore GUI/Data Grid.
Non è ancora possibile convertire automaticamente callback arbitrarie in SQL.
