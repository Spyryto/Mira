# Mira Text (0.83)

Contratto Services / Text, provider Providers / Text Native e due adapter host.
Import esplicito, binding statico; nessuna modifica al compilatore o al runtime generale.

Dal root del repository, dopo npm run build:

```sh
node dist/mira.cjs lib/text/App.mira js --checked --tree-shake --host lib/text/host.json --bindings lib/text/bindings.json
node dist/mira.cjs lib/text/App.mira php --checked --tree-shake --host lib/text/host.json --bindings lib/text/bindings.json
```

Per eseguire, registrare le capability prima di invocare il programma: in JS
caricare text-host.js e fornire globalThis.MiraTextHost come __miraHost;
in PHP assegnare a $GLOBALS["__miraHost"] la mappa restituita da require
'lib/text/text-host.php' prima di caricare il codice generato.
Per un altro progetto, rendere disponibili i due file .mira nei rispettivi
percorsi logici del resolver e combinare manifest/binding esplicitamente.
Non è un package manager.

| Selettore | Semantica |
| --- | --- |
| code points: | Numero di punti di codice Unicode |
| contains:in: | Sottostringa esatta |
| starts with:in: | Prefisso esatto |
| ends with:in: | Suffisso esatto |

Unicode scalare valido, ricerca case-sensitive senza normalizzazione; ago
vuoto sempre vero. Nessuna segmentazione in grafemi. I due adapter
rifiutano input non stringa e Unicode malformato. Queste sono verifiche
al confine host, non un invariante globale di Text. PHP richiede PHP 8
e PCRE standard, non mbstring. Il ritorno del conteggio è Number.

## Mira Soil — primitive testuali per Storage

| Selettore | Semantica |
| --- | --- |
| valid scalar text: | Verifica Unicode scalare, senza normalizzazione |
| utf8 bytes: | Numero di byte UTF-8, rifiuta testo malformato |
| join text:with: | Concatenazione di una lista di Text con separatore (lista vuota: testo vuoto) |
| fits utf8:within: | Text valido e dimensione UTF-8 non superiore al budget Number |

Le prime tre operazioni riusano API native; la quarta è una normale funzione Mira che compone le prime due. Il limite è inclusivo e viene confrontato come Number, senza arrotondamento; non definisce da solo una policy Storage. La validazione rifiuta surrogate isolate in JS e UTF-8 invalido in PHP; gli input esterni restano non fidati. JS usa TextEncoder, PHP strlen sul testo verificato. PHP richiede almeno 8.1 per array_is_list nel join. Nessun nuovo builtin o sintassi; provider e manifest esistenti estesi. Le vecchie firme rimangono invariate. La migrazione di Storage, inclusi namespace, grammatica delle chiavi ed errori I/O, è un incremento successivo.

`characters of:` restituisce una lista di punti di codice Unicode come Text (non grafemi; lista vuota per testo vuoto). Riusa Array.from e preg_split sul testo validato.

## ASCII span

`ascii span: value, in: alphabet` restituisce il numero di caratteri iniziali appartenenti all'insieme ASCII esplicito (non una regex e non intervalli: "a-z" contiene a, trattino e z). Un insieme vuoto produce zero; il primo carattere fuori dall'insieme termina la scansione. Entrambi gli argomenti devono essere Text Unicode scalare; un alfabeto non ASCII viene rifiutato. JS usa una scansione senza lista intermedia, PHP strspn su byte ASCII. La policy Storage rimane in Mira e usa due span, lunghezza UTF-8 e limiti. Nessun nuovo builtin del compilatore; nessun dato persistito cambia.

## Provider sperimentale extern

`Providers / Text Extern` è selezionato dal progetto fidato `examples/soil-text-extern`. Le validazioni scalar Unicode e lista sono conservate, le API native sono dichiarate nel sorgente Mira. `fits utf8` rimane composizione Mira. Il provider storico resta disponibile; il confronto in Mira Docs Native extern è generato in build. ASCII span implementa il contratto ampliato nella PR #297. Nessuna modifica ai binding dei consumer esistenti.


Il confronto prestazionale storico #300 (CI verde) mostra −28,6% tempo mediano JS e −34,9% PHP sul carico misto Text; non si tratta di un benchmark dell'intera Soil. Mira Docs Native extern conserva il run storico e aggiunge un riferimento nativo scritto a mano con medesimi controlli, 10000 iterazioni e grafici generati dalla build. Vedi [Native extern](../../docs/externs.md).
