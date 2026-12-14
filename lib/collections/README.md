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

Prima CI Dictionary (47576194176): il pipeline verso un campo funzione non era ancora inferito durante l'analisi del corpo. Annotazioni esplicite nelle implementazioni generiche di Dictionary, preservando contratto e opacità. Nuova CI da verificare.

Diagnosi precisa del secondo run (47576307767): il rifiuto di FieldGet come destinazione del pipeline è sintattico, in ExpressionParser, non un problema di inferenza. Il campo callable viene legato a un nome locale immutabile prima dell'applicazione. Le firme esplicite restano; nessun cambiamento alla grammatica o al checker. CI da verificare.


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


## Concat e flatten — g6e.3j

`concat (T): with: :: ([T], [T]) -> [T]` conserva ordine e duplicati,
senza appiattire gli elementi annidati. `flatten (T): :: ([[T]]) -> [T]`
elimina esattamente un livello. Input validi e immutabilità semantica;
nessuna promessa di copia profonda o identità fisica. Implementazione
portabile di riferimento in Mira via fold/append, non ancora ottimizzata:
il bootstrap e il frontend Mira rifiutano esplicitamente extern generici.
Il controllo nativo Number con guardie host rimane nel progetto dogfood,
non fa parte dell'API Soil. Nessuna autorizzazione extern necessaria per
Data / Lists, nessuna modifica al sorter. CI e benchmark da verificare.

CI e42a92d: 322/323 test statici; corretto l'esempio negativo con
`(0 - 3)` e il separatore namespace PHP duplicato nelle guardie dogfood.
Attese invariate, CI nuova da verificare.

CI e52648c: suite principale 323/323, dogfood 18/19 per mismatch
realm JS. Il confronto g6e.3j usa ora tutte le varianti nello stesso
realm del chiamante; rifiuto cross-realm verificato esplicitamente.
Guardie e contratti invariati, nuova CI da verificare.

CI 68939e3 verde (5/5 workflow, 11/11 job): 36 misure per target
in Mira Docs. Extern generici: candidato minimo nei due parser,
validazione CI ancora necessaria prima di migrare Data / Lists.

## Provider generici — g6e.3k candidato

CI 97a1253: 5/5 workflow, 11/11 job applicabili, dogfood 19/19.
Services / Lists espone concat e flatten con lo stesso contratto parametrico.
Providers / Lists Reference delega al riferimento Data / Lists via alias;
Providers / Lists Extern usa API native JS/PHP, guardia della forma della
lista e composizione Mira. Selezione a compile time con binding esistente.
Nessuna modifica ai consumer Data / Lists o al permesso extern di default.
JS: liste dense ordinarie nello stesso realm, intrinsics fidate, no accessors
o override constructor/spreadability; PHP: array_is_list. Non valida T,
non difende da Proxy ostili o mutazioni host arbitrarie. Fixture Mira,
runner transitorio JS/PHP, tipi incompatibili e permesso. Nuova CI da
verificare; misure del provider reale e migrazione consumer ancora separate.

## Migrazione pilota — g6e.3l candidato

5638b11: tutti e cinque i workflow verdi, dogfood 19/19.
Compiler / Catalog Selection usa concat del contratto Services / Lists
al posto di un fold/append, senza modificare l'algoritmo. Il manifest
dogfood seleziona Reference; List Pilot confronta anche Extern sul
medesimo modulo nel realm JS del chiamante, con fixture e golden
indipendenti. Misure mediane delle primitive reali e del caso wildcard,
JS/PHP, byte emessi, nessuna soglia instabile. CI e risultati da
verificare prima della selezione nativa predefinita. Nessun merge.

## Risultati e consolidamento — g6e.3m

5cfef55 verificato 5/5 workflow, dogfood 19/19. Tutte le 84 misure
del pilot e i byte emessi sono in Mira Docs, con quattro grafici.
Reference resta il binding del frontend JS/PHP: wildcard JS favorisce
Reference, PHP ha esito misto. Extern rimane opt-in per grandi liste
fidate; nessuna soglia runtime o nuovo profiling. Body Exports e Module
Links riusano concat e collect senza modificare ordine o diagnostiche.
Due golden per direttive pubbliche/private con un lato vuoto. CI nuova
da verificare; bootstrap invariato, nessun merge.
