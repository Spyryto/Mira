# Soil Collections — Lists

Modulo concreto Data / Lists: non è un servizio ambientale, non richiede
binding, adapter, autorizzazione extern o nuove primitive compiler.

| Selettore | Semantica |
| --- | --- |
| empty list: | Boolean, true per lista vuota |
| find first:satisfying: | Option (T), primo elemento che soddisfa il predicato |
| count matching:satisfying: | Number, numero degli elementi che soddisfano il predicato |

Tutti e tre hanno firme parametriche pubbliche. find first non costruisce
una lista filtrata: usa fold e conserva il primo Some; dopo il primo hit
il predicato non viene più chiamato, ma fold continua a visitare gli
elementi. Costo O(n) anche con hit iniziale; non promette terminazione
anticipata del ciclo. count matching visita ogni elemento una volta,
senza lista intermedia. Le primitive mantengono le proprie guardie;
empty list delega a length of. Niente mutazioni della lista, nessuna
uguaglianza generica implicita; il predicato definisce la selezione.
Si conserva il significato Smalltalk di select e collect.

```sh
npm run build:project -- examples/soil-lists/mira.project.json dist/soil-lists
```

L'esempio usa le stesse funzioni con liste Number, Text e record di
lezioni. I test confrontano JS/PHP, ordine, numero di chiamate al predicato,
lista vuota, assenza e rifiuto statico di tipi incompatibili. Non è ancora
una migrazione di Lesson Import e nessuna misura temporale è disponibile.
Accesso indicizzato, Dictionary, Set e ricerca a terminazione anticipata
restano incrementi separati: evitare un builtin senza un carico reale.

La prima CI (47575564584) ha rilevato che il match nel callback fold non dispone ancora del tipo della somma. Un helper generico privato annota esplicitamente Option (T), senza modificare il type checker o il comportamento. Nuova CI da verificare.
