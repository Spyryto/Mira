# Mira Compiler API — C1.1 verificato, AST Toolkit C2.1 candidato

Contratti sorgente Mira, provider sostituibile, un consumer reale in `examples/compiler-api/App.mira`. Si riusa il lexer Haxe effettivo, non una seconda implementazione. Nessuna nuova sintassi.

- `Compiler / Lexical Data`: alias strutturali Compiler Token e Lexer Diagnostic. Token Word, Number, Text, Symbol, End (kind Text per ora); valore decodificato come nel lexer; coordinate 1-based, intervallo semiaperto nelle unità UTF-16 del bridge JS. Non promette coordinate in grafemi/byte, token dei commenti o recupero multiplo. Il token End è incluso. Gli errori lessicali prevedibili diventano un Result nominale condiviso; gli errori interni inattesi propagano.
- `Compiler / Lexer`: tokenize: (Text) -> Result ([Compiler Token], Lexer Diagnostic).
- `Providers / Haxe Lexer`: extern tipizzato di una sola chiamata diretta a globalThis.MiraStudioCompiler.lexRecords; conversione dell'envelope in Result e tutte le elaborazioni del consumer sono Mira. Il bridge Haxe fa solo proiezione degli enum/token/diagnostica e gestione MiraError; non serializza JSON e non cambia la vecchia API tokens. Il codice Haxe aggiunto è debito ABI temporaneo, da rimuovere quando il lexer sarà implementato in Mira (C6), o prima se una generazione di binding lo rende superfluo. Il runner JS è debito di integrazione del test, con fixture indipendenti in Mira; conservarlo solo come riferimento/strumento di confronto.
- Perimetro iniziale JS/Node o browser fidato con il bridge Haxe caricato. PHP non è supportato da questo provider: compilazione rifiutata, non fallback RPC. Non abilitare extern per programmi non fidati. Nessun sistema di pass, AST mutabile o macro già disponibile.

## Verifica riproducibile

```sh
npm run build
npm run build:studio
node --test test/dogfood.test.mjs
npm run build:project -- examples/compiler-api/mira.project.json dist/compiler-api
```

Il consumer espone scan (Result) e kinds (proiezione Mira). Il test confronta il lexer reale precedente (proiezione JSON) con quello a record, verifica fixture Mira indipendenti, input vuoto, commenti, stringhe Unicode/raw, operatori, diagnostica, tipi errati, autorizzazione extern e rifiuto PHP. Include una misura esplorativa end-to-end (100 righe, 100 invocazioni dopo warm-up) e byte generati; non misura il costo isolato del confine o memoria e non pone soglie temporali. CI 5/5 verde sulla revisione 074a534 (run Studio 48167137360). Campione esplorativo: legacy JSON 0,16464011 ms, provider Mira a record 0,06810299 ms per chiamata, 2704 byte JS emessi; circa 2,42x nel singolo campione, non overhead isolato o garanzia generale. C1 non è conclusa: integrazione AST e provider per altri ambienti restano passi successivi.

## C2.1 — algebra costruttiva e attraversamento (candidato)

`Compiler / Expression` è il primo sottoinsieme tipizzato dell'algebra Expr Haxe: 12 alternative, Name, Numeric (lessico Text non normalizzato), Text, Boolean, FieldGet, Conditional, Sequence, Block, Binary, Call, Apply con argomento e Apply nullario. Le ultime due rappresentano le due forme del campo nullable Haxe. Non è un'altra IR per la pipeline. I costruttori sono Mira, non invocano il parser. Le altre alternative, posizioni, identità di simboli/tipi e validazione delle invarianti sintattiche/semantiche non sono ancora modellate. Non trattare le espressioni costruite come programmi già checked o corretti rispetto alla semantica del linguaggio.

- `expression children:` restituisce i figli immediati nell'ordine strutturale.
- `map expression children:with:` ricostruisce un livello, conserva i metadati non ricorsivi e non visita ricorsivamente i nodi restituiti.
- `fold expression:with:from:` visita in preorder e accumula un valore generico con callback unario a record state/node (>> è unario).
- `rewrite expression:with:` ricostruisce dal basso verso l'alto, una visita per occorrenza originale; non riscrive nuovamente i risultati del callback.

Fixture `test/fixtures/compiler-ast.mira` costruisce tutte le alternative, controlla conteggi e riscritture; harness esistente confronta JS/PHP e aspettative indipendenti, rifiuto di payload/callback errati e match non esaustivo. Nessun nuovo Haxe, extern o runtime. Ricorsione e ricostruzione possono allocare e consumare stack; non promettere ottimizzazione, fusione o supporto a profondità arbitraria. CI candidata da verificare.

Prossimo passo: acquisire una proiezione dell'AST del parser reale su questo modello, rifiutare esplicitamente le alternative non ancora rappresentate, preservare origini e identità prima di abilitarne l'ingresso nella pipeline. Nessun reparse, parser parallelo o trasformazione di produzione in questa tappa.

### Limite emerso dal fold e correzione candidata

Il fold generico ricorsivo ha evidenziato TYPE-09: T non visibile nelle annotazioni del blocco annidato (usiamo inferenza contestuale), poi rifiuto esplicito della ricorsione generica. Il candidato estende solo la ricorsione diretta a istanza invariata, riusando la firma rigida attiva del checker Haxe. Nessun workaround con liste intermedie o perdita di genericità. Il gate del bootstrap è debito fino alla migrazione del checker C6. Test positivi e negativi in `test/types.test.mjs`, fixture Mira `test/fixtures/generic-recursion.mira`, CI da verificare.
