# Soil Number (primo incremento sperimentale)

Contratto Services / Number, provider Providers / Number Extern. Nessun adapter
separato, nessuna dipendenza esterna e nessuna nuova primitiva compiler.

| Selettore | Semantica |
| --- | --- |
| finite number: | Valore numerico finito, senza coercizione |
| safe integer: | Intero esatto nel dominio portabile ±9007199254740991 |
| absolute value: | Valore assoluto |
| floor of: | Arrotondamento verso meno infinito |
| ceiling of: | Arrotondamento verso più infinito |
| minimum:and: / maximum:and: | Estremo di due valori |
| try clamp:between:and: | Some del valore limitato, None per intervallo invertito o input non valido |

Confine numerico: JS Number finito; PHP float finito oppure int entro il
dominio degli interi sicuri. Gli int PHP oltre tale dominio sono rifiutati
per evitare perdita di precisione al passaggio verso JS; un float finito
oltre tale dominio è ammesso ma non è un safe integer. Nessuna promessa
sulla portabilità del segno di zero o del tipo int/float PHP. Le operazioni
numeriche falliscono con Expected finite portable Number su input non
validi, mentre try clamp ritorna None. Questo non modifica il tipo Number
del compilatore. Round e range sono rinviati: richiedono scelte esplicite
su pareggi, limiti e dimensioni.

```sh
npm run build:project -- examples/soil-number/mira.project.json dist/soil-number
```

Il progetto esplicita allowExterns e seleziona il provider su JS/PHP. App
contiene un candidato per il controllo dei giorni civili di Date (intero
sicuro e valore assoluto <=3652058); nessun consumer Date è ancora migrato.
I test esercitano valori malformati forniti dall'host, parità, limiti,
assenza di adapter, opt-in e rifiuto statico di Text. Nessun benchmark
temporale ancora eseguito.

## Verifica del contratto

Il primo run della PR #306 (47574299143) ha rilevato un errore di ordine sintattico nel modulo: gli export dell'interfaccia devono precedere gli import. Corretto senza cambiare la grammatica. Il catalogo Native API classifica Number separatamente e rimanda alla relativa sezione di Mira Docs. Nuova CI da verificare.
