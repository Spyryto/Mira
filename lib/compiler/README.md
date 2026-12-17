# Mira Compiler API — C1, primo incremento candidato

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

Il consumer espone scan (Result) e kinds (proiezione Mira). Il test confronta il lexer reale precedente (proiezione JSON) con quello a record, verifica fixture Mira indipendenti, input vuoto, commenti, stringhe Unicode/raw, operatori, diagnostica, tipi errati, autorizzazione extern e rifiuto PHP. Include una misura esplorativa end-to-end (100 righe, 100 invocazioni dopo warm-up) e byte generati; non misura il costo isolato del confine o memoria e non pone soglie temporali. CI e misure da verificare. C1 non è conclusa: AST, compatibilità dei tipi ricorsivi e provider per altri ambienti restano passi successivi.
