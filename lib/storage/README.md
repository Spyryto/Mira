# Storage testuale (Mira 0.87)

Services / Storage ha tre selector: read text:, save text:for:, remove text:.
read ritorna [] per chiave assente e [testo] per chiave presente;
scrittura e rimozione (anche di chiave assente) ritornano true al successo.
Errori: invalid_key, invalid_text, value_too_large, storage_failure.
Chiavi ASCII [a-z][a-z0-9_-]{0,63}, testo Unicode valido di massimo 64 KiB UTF-8.
Nessun accesso a percorsi scelti dal programma. Le chiamate sono effetti
sincroni: invocare esplicitamente, senza affidarsi a ordine tra dichiarazioni indipendenti.

Dal root, dopo npm run build:

```sh
node dist/mira.cjs lib/storage/App.mira js --checked --tree-shake --host lib/storage/host.json --bindings lib/storage/bindings-browser.json
node dist/mira.cjs lib/storage/App.mira php --checked --tree-shake --host lib/storage/host.json --bindings lib/storage/bindings-files.json
```

JS: caricare storage-host.js e passare MiraStorageHost.browser(storage, namespace)
come __miraHost, con Storage esplicito. PHP: require storage-host.php e
assegnare a $GLOBALS["__miraHost"] il risultato di Mira\Storage\files(directory).
La directory preesistente deve essere privata e fidata, fuori dalla root web;
una chiave corrisponde a un file .txt. Si scrive in un file temporaneo nella
stessa directory, poi rename (sostituzione atomica dove il filesystem la
supporta). Non fsync, non transazioni, non isolamento, non backup né sincronizzazione.
Il controllo symlink è difensivo ma non protegge da race con processi locali
ostili. Browser: spazio e durata dipendono da quota/policy dell'origine;
non è un archivio cifrato. Il namespace va scelto dall'host, non dall'utente.

## API fallibile 0.89.5

Services / Storage Safe aggiunge try read text: -> Result (Option (Text), Storage Error), try save text:for: e try remove text: -> Result (Boolean, Storage Error), true al successo. Data / Storage Outcome dichiara InvalidKey, InvalidText, ValueTooLarge, StorageFailure e storage error code:. Provider Browser/Files riusano gli adapter esistenti tramite envelope strutturale privato {values, error}; i costruttori nominali restano Mira. None significa soltanto chiave assente; Some("") è un valore. La configurazione iniziale non valida della directory resta un errore di setup; la perdita di accessibilità durante le operazioni è StorageFailure. Non si promette distinzione perfetta di errori stat/race su filesystem ostile. Nessuna migrazione dei dati, nessun cambiamento ai selettori legacy; nuove capability e binding sono espliciti. Costi non misurati.

## Mira Soil — primo provider browser sperimentale

Il contratto Services / Storage Safe è invariato. Providers / Soil Storage Browser è selezionabile con un binding; Data / Soil Storage Policy contiene la validazione delle chiavi, la policy Unicode e il limite 64 KiB, incluso il testo letto da storage esterno. Il nuovo adapter espone tre capability private e il bridge di namespace/eccezioni. Il controllo ASCII della chiave resta anche al confine JS per difesa. Namespace e dati persistiti sono invariati. Le capability raw sono fidate, non una API per chiamanti unchecked; solo il provider applica la policy del valore.

Il progetto examples/soil-storage/mira.project.json compone Text e Storage. JS usa Soil, PHP conserva Files storico ma compila anche le stesse funzioni di policy. Dal root: `npm run build:project -- examples/soil-storage/mira.project.json dist/soil-storage`. Registrare insieme MiraTextHost e MiraSoilStorageHost.browser(storage, namespace) su JS, text-host.php e Mira\\Storage\\files(directory) su PHP. Percorso Studio e provider storico invariati. I refinement grammaticali modulari non sono ancora disponibili; la policy usa una normale funzione Mira con characters of: e fold. Migrazione Files e consumer rinviata.

## Soil — Files e policy condivisa

I provider Soil Browser e Soil Files sono ora selezionati dal progetto di esempio. Le operazioni soil read:using:, soil save:for:using: e soil remove:using: condividono le decisioni in Mira. PHP espone soilFiles(directory), che riusa le operazioni native del provider storico ma rimanda validazione dei valori a Soil; per il percorso storico files(directory) i controlli restano immutati. Le letture raw sono limitate a 65537 byte, le chiavi sempre verificate al confine e le scritture usano la stessa sostituzione atomica. Il limite di lettura può troncare un carattere UTF-8 in un file oltre misura, come nel percorso storico; la classificazione può quindi essere InvalidText invece di ValueTooLarge. Le capability raw sono private e fidate, non API pubbliche unchecked. I consumer Studio restano invariati. Nessun nuovo compilatore o promessa di miglioramento prestazionale. Vedi la sezione Mira Soil in Mira Docs.

## Benchmark

Dopo build:studio, eseguire `node scripts/benchmark-soil-storage.mjs` per ripetere il confronto e generare dist/soil-storage-benchmark.json. La build Docs lo esegue sui sorgenti correnti e pubblica il proprio report in docs/soil/storage-benchmark.json. Stesso contratto checked e tree shaking, binding diverso. Node Map (non localStorage), PHP filesystem temporaneo; chiave invalida senza I/O e cicli save/read/remove su 11 e 65536 byte. Mediane di sette campioni dopo due warm-up, senza soglie di velocità. Nessuna conclusione mobile o browser da questi dati.

## Consumer Studio consolidati

Il laboratorio usa lib/storage/Safe.mira, i binding Soil Browser/Files e gli stessi manifest del progetto examples/soil-storage. Il namespace studio-lab-v1 è invariato. La UI interpreta Result/Option, preserva il valore editato in caso di errore e riusa storage error code: per la diagnostica. Lesson Import usa già Soil. I due consumer non caricano più l'adapter JS storico; questo rimane disponibile per compatibilità e benchmark. I test compilano separatamente l'API legacy e verificano la lettura reciproca dei dati. Non si rimuovono i contratti storici in questo incremento.


### Confronto controllato del compilatore su Soil Storage

La build confronta Storage Safe legacy e Soil corrente e, se le revisioni Git sono disponibili, Soil compilato con due varianti dei file TypeChecker.hx e SourceEmitter.hx: #300 (prima delle proiezioni) e #302 (prima del match diretto). Tutti usano librerie, progetto, adapter, Haxe, checked e tree shaking della stessa build. Le due revisioni differiscono nel compilatore solo per TypeChecker; da #302 alla prima versione match differisce solo SourceEmitter. Le varianti si compilano in directory temporanea, non modificano il sorgente di lavoro e non scaricano revisioni. Git shallow/archivio: confronto storico esplicitamente indisponibile; la CI statica richiede le revisioni. Node stesso realm, Map senza I/O; PHP filesystem reale, processi separati; ordine ruotato, sette campioni dopo due warm-up. Il JSON schema 2 conserva byte, riferimenti agli handler e siti di guardia, oltre alle misure. Sono indicatori statici, non conteggi di allocazioni runtime. Nessun gate temporale, nessuna attribuzione di speedup prima della nuova CI. Il confronto non altera i provider dei consumer.


### Prima specializzazione della rappresentazione in Soil Storage

La policy privata usa ora StorageTextCheck (tre alternative scalari nominali 0/1/2) per il controllo del testo, con il supporto scalar variants già disponibile. Evita la costruzione del Some intermedio e il dispatch su tag di Option nel percorso interno di read/save; None era già una costante, non un'allocazione per invocazione. L'API storage text issue mantiene Option (Storage Error), il contratto pubblico mantiene Result (Option (Text), Storage Error) e Result (Boolean, Storage Error). Nessuna modifica agli adapter, ai limiti, alla precedenza degli errori o al compilatore. Le alternative restano esaustive; il tipo non è esportato. Il benchmark confronta la policy storica dalla revisione 359da52 con quella scalare usando lo stesso compilatore e gli stessi adapter; le vecchie varianti compiler usano tutte la policy storica. Aggiunto il caso di testo malformato senza I/O e test su rappresentazione pubblica e privacy. Non si presume un guadagno: CI e misurazioni da verificare. Righe della policy Mira 66 → 80, adapter JS/PHP invariati; solo sorgenti della policy, non libreria intera.


### Decisione sulla policy scalare e confronto Text Extern in Storage

Run 47573023047, CI 5/5 verde: policy Option/scalare, byte JS 10973/11676, PHP 17468/21446. Mediane ns JS invalid 1658/1648, invalidText 556/566, small 4016/3936, large 71304/82114; PHP 8994/9290, 10924/10948, 108067/110576, 181967/193928. L'aumento di codice e l'assenza di un vantaggio consistente non giustificano l'adozione. Ripristinata la policy Option (identica alla revisione 359da52); la policy scalare resta riproducibile dalla revisione d8de910 nel benchmark. Nuova variante soilExtern usa il provider Text Extern con autorizzazione esplicita solo nel progetto di benchmark, stesso compilatore e policy Option; il runner non registra l'adapter Text. Test parità JS/PHP su assenza, testo vuoto, Unicode, errori, precedenza della chiave e limite. I binding dei consumer restano invariati. Nessun cambiamento del compilatore o degli adapter, nessuna nuova cifra prima della CI.

[Misure storiche verificate](https://spyryto.github.io/Mira-Preview/revisions/pr-305/d8de9100fd3701d47ccc5a7fcfb2a66b7936a95d-47573023047/docs/soil/).


## Consolidamento Text e Storage — run 47573655766

CI 5/5 verde. Stessa policy Option e compilatore, Text Host / Extern:
JS mediane ns invalid 1570/1535, invalidText 574/523, small 4192/3971,
large 136157/116486; PHP 9894/6961, 11884/8956, 333194/321123, 400532/393117.
Byte JS 10973/12585, PHP 17468/18692 (esclusi adapter); Extern non carica
l'adapter Text, non cambia i binding dei consumer. Risultato promettente,
non garanzia di vantaggio universale. La policy scalare resta un esperimento
non predefinito. [Preview verificata](https://spyryto.github.io/Mira-Preview/revisions/pr-305/619f26922dc97a2bbfd30d054e9f02881e9b67d7-47573655766/docs/soil/).


## Storage commands

Services / Storage Command adds checked read/save descriptors with typed callbacks. The optional MiraStorageHost.commandServices adapter delegates to the existing validated browser operations. Read uses the existing zero/one list ABI; no change to Storage Safe or Soil providers. A mixed RPC/HTTP/Storage integration fixture uses a Map-backed storage double. The batch is not a transaction and does not guarantee completion ordering; stop suppresses late replies, not completed writes. Pure command types compile for JS/PHP; only the browser command adapter is supplied in this increment.
