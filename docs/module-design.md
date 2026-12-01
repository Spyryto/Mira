# Moduli Mira — progetto concordato e piano di implementazione

**Stato: nucleo modulare, contratti indipendenti e impronte pubbliche implementati; compilazione incrementale ancora da progettare.** La 0.65 introduce il nucleo di
identità e scope isolati; la 0.66 aggiunge sezioni piatte, export di
valori/selettori senza annotazioni e tipi nominali pubblici completi; la 0.67 introduce import selettivi,
import completi e alias di simboli; la 0.68 introduce firme pubbliche
esplicite, comprese quelle parametriche; la 0.69 aggiunge tipi opachi
monomorfi e controllo delle fughe di tipi privati; la 0.69.1 estende
l'opacità ai parametri e ai riferimenti annidati nei tipi pubblici.
La 0.70 introduce riesportazioni esplicite con alias e identità originale.
La 0.70.1 introduce tree shaking conservativo opt-in in modalità checked.
La 0.71 aggiunge il Module Explorer di Studio, con dati del resolver e del checker.
Vedi grammar.md per le funzionalità implementate.
Il campionario completo resta una proposta. Sostituisce la direzione sperimentale
della PR #95 (nomi puntati come fondamento del namespace), che non va integrata
nella sua forma attuale. Gli import statici della 0.30 continuano a funzionare
secondo la grammatica documentata per quella versione.

## Decisioni concordate

- Il percorso logico è una sequenza di nomi discorsivi: `module Music / Jazz Harmony;`.
  Non dipende dal percorso fisico del file. `Music` è un segmento, non uno
  scope padre: non deve esistere come modulo e non conferisce alcun accesso
  automatico. Ogni modulo ha uno scope isolato.
- `interface` e `implementation` delimitano sezioni piatte, senza graffe,
  indentazione obbligatoria o annidamento dell'implementazione.
- Prima i simboli esportati, incluse le riesportazioni; poi gli import
  dell'interfaccia; poi `implementation`. Le firme devono poter riferirsi
  ai tipi importati successivamente: prima si raccolgono le direttive, poi
  si risolvono le dichiarazioni. L'implementazione può usare anche gli import
  dell'interfaccia e aggiungere import privati all'inizio.
- L'interfaccia rende pubblici i tipi e le firme delle funzioni esportate.
  Non obbliga il programmatore a scrivere tutte le firme: inferenza e
  annotazioni esplicite possono convivere. Un'annotazione pubblica è un
  contratto che l'implementazione deve rispettare, non un semplice commento.
- Alias uniformi con `=>` per valori, tipi, selettori e moduli; anche
  gli alias di modulo sono discorsivi (`Float Num`). Nessun wrapper.
- Nelle firme, negli import e negli alias, gli spazi tra keyword sono
  facoltativi. `transpose:by:`, `transpose: by:`, `transpose:by: ;`
  e `transpose: by: ;` (con terminatore dove richiesto) denotano lo stesso
  selettore, con la stessa arità. Convenzione editoriale concordata:
  nei sorgenti degli import preferire sempre uno spazio dopo ogni label
  finale prima del punto e virgola e tra le label: `square: ;`,
  `add: by: => somma: a: ;`. Non è una restrizione grammaticale.
- I tipi nominali possono esporre la rappresentazione o tenerla opaca.
  Un alias non crea una nuova identità nominale.
- Visibilità privata per default; dipendenze esplicite, import non
  transitivi nello scope del consumatore. Nessun oggetto modulo, lookup
  o dispatch dinamico dovuto ai soli import statici.

## Syntax tour (proposta, non programma compilabile)

Riorganizzazione del campionario rivisto dall'autore: gli import pubblici
seguono le esportazioni. Gli esempi di import sono alternative dimostrative:
in un modulo reale si evitano import doppi o collisioni con dichiarazioni
locali. Le funzioni sono illustrative, non tutte le operazioni qui mostrate
sono implementate o verificate dal checker 0.64.

```mira
module Music / Jazz Harmony;

interface

# Riesportazione
export Music / Theory {
  Note;
  Chord;
};

# Valori: inferiti ed espliciti
standard tuning;
default voicing;
octave size (Integer);
reference frequency (Number);

# Tipi opachi
Jazz Chord;
Voicing;
Collection (Element Type);

# Tipi nominali pubblici
Pitch Class :: Integer where _ >= 0 AND _ <= 11;

Interval :: {
  semitones: Integer,
  name: Text
};

Chord Quality ::
  Major | Minor | Dominant | Diminished | Augmented;

Pair (First Type, Second Type) :: {
  first: First Type,
  second: Second Type
};

Result (Success Type, Failure Type) ::
  Ok (Success Type) | Err (Failure Type);

Tree (Element Type) ::
  Leaf (Element Type) | Branch ([Tree (Element Type)]);

# Selettori inferiti
normalize note:;
transpose: by: ;
notes of:;
default chord: ;

# Selettori con firma esplicita
interval between: and: :: (Note, Note) -> Interval;
make chord:with: :: (Note, Chord Quality) -> Jazz Chord;
parse chord: :: (Text) -> Result (Jazz Chord, Text);

# Selettori parametrici
identity (Value Type): :: (Value Type) -> Value Type;
make pair (A, B):with: :: (A, B) -> Pair (A, B);

# Operatore e metadati (proposta da consolidare separatamente)
(**) :: (Number, Number) -> Number;
(**) :: {
  precedence: above arithmetic,
  associativity: right
};

# Import selettivi
import Music / Theory / Note;
import Music / Theory / transpose: by: ;
import Math / Integer {
  remainder: by: ;
  absolute value: ;
};

# Alias, anche delle keyword
import Music / Theory {
  Chord => Accord;
  transpose: by: => trasponi: di: ;
};

# Import completo e alias di modulo
import Data / Collections {
  *
};
import Math / Floating Point => Float Num;

implementation

# Import privati
import Music / Internal / Chord Parser {
  parse: ;
};
import Math / Power {
  power: to: ;
};

# Import compile time (proposta, non ancora implementata)
import compile time Language / Tools {
  transform: ;
};

# Rappresentazioni private dei tipi opachi
Jazz Chord :: {root: Note, quality: Chord Quality};
Voicing :: [Note];
Collection (T) :: [T];

# Tipo privato
Internal State :: {notes: [Note], position: Integer};

# Valori pubblici
standard tuning = [40, 45, 50, 55, 59, 64];
default voicing (Voicing) = [];
octave size = 12;
reference frequency = 440;

# Valori e funzione privati
minimum pitch = 0;
maximum pitch = 127;

clamp pitch: n =
  if (n < minimum pitch)
    then minimum pitch
    else (if (n > maximum pitch) then maximum pitch else n);

# Funzioni con firma inferita
normalize note: n = remainder: n, by: octave size;
transpose: note, by: interval = clamp pitch: (note + interval);
notes of: voicing (Voicing) = voicing;
default chord: root = make chord: root, with: Major;

# Firma pubblica utilizzata come tipo atteso
interval between: first, and: second = {
  semitones: second - first,
  name: "Interval"
};

# Annotazioni compatibili anche nell'implementazione
make chord: root (Note), with: quality (Chord Quality)
  -> Jazz Chord = {root: root, quality: quality};

parse chord: text = parse: text;

identity: value = value;
make pair: first, with: second = {first: first, second: second};

(**) = power: _, to: _;
```

## Semantica e invarianti da verificare

1. **Identità.** Il modulo è il percorso completo, non l'ultimo segmento;
   ogni dichiarazione risolta possiede un'identità canonica indipendente dal
   nome con cui viene importata. Distinguere valore, selettore e tipo.
   Gli alias dei selettori conservano arità e ordine degli argomenti.
   La scelta del separatore di qualificazione nelle espressioni è indipendente.
2. **Risoluzione.** Nessuna visibilità implicita dal padre, dai fratelli o
   dalle dipendenze transitive. Le esportazioni esplicite costituiscono
   l'unica porta pubblica. Una riesportazione pubblica esplicitamente
   l'identità originale. Proposta: collisioni di simboli distinti nello
   stesso scope sono errori, mai "ultimo import vince" o overload per tipo.
3. **Contratto.** Firme inferite ed esplicite producono un'interfaccia
   elaborata. La firma esplicita guida la verifica del corpo; eventuali
   annotazioni ripetute devono essere compatibili. L'inferenza può essere
   riutilizzata per i consumatori senza esporre l'AST dell'implementazione.
   Proposta: rifiutare firme pubbliche che fanno trapelare tipi privati.
4. **Opacità.** Un tipo opaco ha la stessa identità dentro e fuori, ma il
   consumatore non può usare la rappresentazione privata per costruzione,
   proiezione, conversione al tipo base o pattern matching. Restituire un
   tipo opaco non autorizza automaticamente i costruttori. Un tipo somma
   pubblico richiede una regola esplicita di esposizione dei costruttori;
   dettagli ancora da definire. Nessun wrapper a runtime per il solo
   incapsulamento statico.
5. **Caricamento.** Il resolver host associa percorsi logici a sorgenti
   o interfacce; il compilatore non accede a filesystem o rete. Conservare
   coordinate originali e diagnostica per modulo. Proposta iniziale:
   grafo aciclico, dichiarazioni duplicate di modulo rifiutate, inizializzazione
   deterministica delle dipendenze prima dei consumatori.
6. **Emissione.** Riutilizzare il grafo delle dipendenze e gli emitter
   esistenti; i nomi risolti possono inizialmente essere stringhe canoniche
   non esprimibili dal sorgente. Non è necessario introdurre subito un
   nuovo tipo Symbol ID in ogni nodo AST. Mangling iniettivo e portabile,
   inclusi i selettori PHP case-insensitive; preservare le convenzioni
   pubbliche JS/PHP preesistenti ove possibile.
7. **Fasi.** Le estensioni grammaticali non possono mutare silenziosamente
   il codice di altri moduli. Precedenza, associatività e trasformazioni
   sono risolte prima di analizzare i corpi che le utilizzano; l'import
   compile time resta un incremento separato.
8. **Tree shaking.** L'import non implica necessariamente l'emissione;
   rimuovere soltanto codice provatamente non necessario, tenendo conto
   di valori funzione, dipendenze transitive, export per l'host e
   inizializzatori con effetti. Obiettivo da misurare, non promessa.

## Scelte aperte (non adottate implicitamente)

- Sintassi del riferimento qualificato nelle espressioni, specialmente
  con alias discorsivi: punto, doppia barra o altra forma. La barra singola
  è già divisione; nei percorsi delle direttive è contestualmente non
  ambigua. Non imporre spazi per distinguere la divisione.
- Distinzione sintattica tra valore, tipo, selettore a zero argomenti e
  costruttore nullario nella lista di esportazioni (evitare di affidarsi
  alle sole maiuscole se non già previsto dalla grammatica).
- Esportazione selettiva dei costruttori, opacità di tipi somma,
  collisioni tra categorie, eventuali riesportazioni con alias.
- Composizione di contratti, moduli parametrici/functor, package manager,
  compilazione incrementale e dipendenze grammaticali: sviluppi successivi.
  Contratti indipendenti e selezione statica dei provider esistono dalla 0.72–0.76 entro i limiti descritti sotto.
- Moduli senza interfaccia: proposta, tutti i simboli privati e punto
  d'ingresso esplicito. Precisare effetti top-level e compatibilità
  con i vecchi import a percorso file prima dell'implementazione.

## Roadmap indicativa

| Incremento | Obiettivo |
|---|---|
| 0.65 | Percorsi discorsivi e scope isolati, identità canoniche |
| 0.66 | Sezioni piatte interface / implementation |
| 0.67 | Import selettivi e alias |
| 0.68 | Firme pubbliche inferite ed esplicite |
| 0.69 | Tipi opachi e incapsulamento |
| 0.70 | Riesportazione statica |
| 0.70.1 | Tree shaking conservativo |
| 0.71 | Esplorazione delle interfacce elaborate in Mira Studio |
| 0.72–0.76 | Contratti indipendenti, binding statico, opacità e identità stabili |
| 0.77 | Impronte delle superfici pubbliche |
| 0.78 | Confronto delle superfici e impatto potenziale sulle dipendenze |
| 0.79 | Impronte dei sorgenti letti e confronto del collegamento |

Le versioni possono cambiare se un incremento necessita di un prerequisito.
Non dichiarare completo l'isolamento prima che tutte le vie d'accesso
(valori, sezioni, tipi e costruttori) siano verificate. Test positivi e
negativi, diagnostica con file/riga/colonna, JS/PHP, Studio e CI verde
prima di ogni integrazione. Confrontare codice emesso e benchmark a parità
di programma; nessun nuovo meccanismo runtime per la sola risoluzione.

## Ispirazioni, non dipendenze

Pascal (interface/implementation e uses separati), F# (firme inferite
o esplicite), OCaml e Standard ML (tipi astratti e contratti di modulo),
Dart ed Elm (import selettivi, alias), Go (indipendenza delle unità),
Racket (fasi di compilazione). Non si vuole importare integralmente il
sistema di nessuno di questi linguaggi.

## Contratti indipendenti — direzione 0.72

Prima fase sperimentale: verifica autonoma di firme esplicite utilizzando
il checker reale. Non richiede ancora sintassi di dichiarazione del
contratto o binding. Separare la verifica dal successivo collegamento
statico. Rimangono aperti: sintassi per i contratti nominati e per la
selezione delle implementazioni; identità di tipi astratti del contratto
rispetto a quelli dei provider; eventuale più ampia relazione di
compatibilità; uso del contratto durante la compilazione del consumatore.
Non considerare questi aspetti implementati nella 0.72.

### 0.73 — primo collegamento di contratti

Manifest sperimentale esterno per scegliere provider e firme esplicite.
Import logici invariati; risoluzione canonica al provider e verifica nel
build effettivo. Rimandati contratto nominale indipendente, equazioni di
tipo, qualificazione di modulo e sintassi dichiarativa per la selezione.

## Decisione concordata — 0.74

Il contratto è un modulo con interface e senza implementation. Un provider
dichiara implements seguito dal percorso, quindi implementation, senza
ripetere l'interfaccia. Prima implementazione: un solo contratto, nessun
export aggiuntivo, firme esplicite per valori e selettori, tipi astratti,
manifest di build senza duplicazione del contratto. Restano da definire
identità astratte indipendenti dalla selezione, analisi senza provider,
import/re-export nelle interfacce autonome e composizione di contratti.

### 0.75 — verifica senza provider

La sola interfaccia può alimentare il checker dei consumatori prima
che esistano provider. Nessuna emissione senza collegamento. Identità
astratta stabile per percorso durante l'analisi, ancora distinta dalle
identità concrete della compilazione. Cache e compilazione incrementale
restano da progettare. La disambiguazione di header parametrici non
utilizzati richiede una decisione sintattica ulteriore.

### 0.76 — identità stabili durante la selezione

Il provider selezionato realizza le identità nominali del contratto;
gli altri provider mantengono identità separate. La rappresentazione
rimane accessibile esclusivamente al proprietario concreto. Le firme
del consumatore possono quindi essere confrontate prima e dopo il binding
senza rinominare i tipi. Non è ancora compilazione incrementale.

### 0.77 — interfacce elaborate e impronte

Report `--interfaces`, formato 1, JSON canonico e SHA-256. Prima fase
per progettare invalidazione e cache: distingue cambiamenti pubblici da
modifiche private senza saltare il controllo. Il provider è metadato di
collegamento separato dalla superficie del contratto. Resta da definire
la chiave completa di analisi e il riuso sicuro delle interfacce.

### 0.78 — confronto e dipendenti potenziali

Il report include le direttive del resolver come metadati separati. Per il confronto in Studio si normalizzano i percorsi dei provider selezionati alla superficie logica; si percorre l'unione dei grafi precedenti e successivi in direzione dipendenza → consumatore. Si escludono gli archi implements (realizzazione già rappresentata nella superficie) e i file legacy, segnalati come non coperti. Un cambio di provider a parità di impronta non è una modifica del tipo pubblico, ma richiede considerazioni di linking/codegen. Non saltare controlli sulla base di questo rapporto.

### 0.79 — tre livelli di cambiamento

Superficie pubblica, testo sorgente effettivamente letto e collegamento dei provider sono informazioni distinte. Una modifica privata non implica un cambiamento dell'impronta pubblica; non certifica però la riutilizzabilità del codice emesso o degli esiti del checker. Il cambio di provider può conservare il contratto e alterare rappresentazioni, funzioni o dipendenze concrete. I manifest vengono confrontati testualmente in Studio; il report non è completo per cache o compilazione separata. Mantenere il controllo completo finché non esiste una strategia di invalidazione dimostrata e misurata.

### 0.81 — adattatori host tipizzati

Uno scope esplicito nel manifest restringe la risoluzione delle capability al modulo concreto del provider, prima del checker. Il contratto pubblico rimane un normale modulo Mira indipendente. Il provider alternativo può essere scritto in Mira e selezionato staticamente. La registrazione runtime __miraHost resta a carico dell'host; non aggiungiamo dispatch o wrapper automatici, né dichiariamo sicurezza contro codice host arbitrario. Vedi grammar.md.

## 0.89.4 — dipendenze di tipo nei contratti indipendenti

Primo sottoinsieme concreto di MOD-02: import logico selettivo di tipi, risolto prima di elaborare le firme astratte e riusato quando il provider eredita l'interfaccia. Token e coordinate originali, stesso controllo cicli e alias; niente wildcard, import file, re-export o valori. I tipi importati non diventano esportazioni locali. Test confronto fingerprint con e senza binding, identità comune in due servizi indipendenti, casi negativi e codice JS/PHP. Composizione generale dei contratti, re-export e import di valori rimangono aperti. Nessuna cache o link runtime nuovo.

## 0.89.7 — radici di libreria esplicite nella CLI

--module-root directory è ripetibile; le directory esplicite sono relative al cwd, devono esistere, vengono risolte a percorsi reali e deduplicate. Un import logico cerca la convenzione path.mira nella directory dell'entry e in tutte le radici aggiuntive; due file candidati sono un errore, non una precedenza implicita. I symlink dei file e sottopercorsi restano rifiutati. Gli import a file tra virgolette continuano a usare soltanto la directory dell'entry. Vale per analisi, report e compilazione; nessun accesso al filesystem nel core. Il primo utilizzatore è lib/json con --module-root lib/common. I test includono conflitti, radici mancanti, deduplicazione, symlink e comportamento legacy. Configurazione di progetto, composizione dei manifest, build per target e cache sono ancora aperti.

## 0.90 — configurazione dichiarativa dei progetti

Il formato JSON 1 descrive entry, moduleRoots (root e include), hosts, bindings comuni, targets js/php con bindings specifici, treeShake opzionale (default true) e decoder opzionale. Tutti i percorsi sono relativi al manifest, non al cwd. Le directory include sono sottopercorsi della root esplicita; i file .mira vengono enumerati deterministamente e tradotti in nomi logici, senza includere automaticamente gli App.mira dimostrativi delle librerie. Moduli duplicati, include fuori root e symlink nei sottoalberi sono rifiutati; root e entry sono canonicalizzati. Il formato è per progetti fidati locali, non sandbox. Il loader non supporta ancora import legacy tra virgolette o un resolver lazy per il progetto, e non esegue codice della configurazione. Host e binding vengono composti da file JSON o oggetti inline, senza override impliciti, preservando firme e scope; entry orfane, duplicati e campi di configurazione ignoti sono errori. Il compilatore continua a verificare tipi, import e provider. Il generatore JSON esistente è una fase opzionale esplicita, per ora un solo decoder e contratti analizzabili senza provider; nessuna infrastruttura generica di plugin.

Esempio reale: examples/lesson-import/mira.project.json. Comando dal repository:

```sh
npm run build:project -- examples/lesson-import/mira.project.json dist/lesson-import
```

Il comando compila il bridge Haxe di Studio in una directory temporanea, poi riusa scripts/project.mjs, senza costruire l'intera PWA. Scrive program.js, program.php, host.json, bindings-js.json, bindings-php.json e, se previsto, decoder.json soltanto dopo che tutti i target hanno compilato. Non avvia il programma e non impacchetta gli adapter host, non produce un'app autonoma. Non è una scrittura transazionale degli artefatti e non rimuove vecchi file di output; usare una directory dedicata. Le configurazioni CLI precedenti restano valide. La risoluzione dei moduli tramite mappa virtuale riusa il bridge esistente, non introduce un secondo type checker o emitter. Workspace interattivo, packaging, cache, dipendenze versionate e build incrementale restano aperti.

## Vocabolario funzionale condiviso

Il modulo [Functional / Types](../lib/common/Functional/Types.mira) contiene
quattro alias trasparenti: Predicate (T), Transformation (A, B),
Reducer (A, T), Action (T). Non introduce identità, valori, wrapper o
funzioni runtime. Non è un prelude implicito: si importa esplicitamente.

```mira
import Functional / Types {
  Predicate;
  Transformation;
};
```

L'esempio reale [App](../examples/functional-types/App.mira) usa tutti e
quattro gli alias con select, collect, fold e una funzione generica
con firma separata. Per compilarlo:

```sh
npm run build
node dist/mira.cjs examples/functional-types/App.mira js --checked --module-root lib/common
node dist/mira.cjs examples/functional-types/App.mira php --checked --module-root lib/common
```

In Studio → Module Explorer → **Tipi funzionali** viene caricato lo stesso
sorgente dell'esempio. La libreria è inclusa come risorsa del compilatore
browser, quindi l'import funziona senza rete; un modulo virtuale esplicito
può ancora sostituirla secondo le regole del resolver esistente. Il modulo
mostra gli alias pubblici separati dai tipi nominali e dalle funzioni.
Il report canonico contiene corpo e arità degli alias.


## Checked predefinito e moduli unsafe

Riferimento: [decisione del 27 novembre](decisions.md#checked-predefinito-e-unsafe-module), registrata il 1 dicembre. **Progetto, non grammatica implementata.**

```mira
module Applicazione;
```

```mira
unsafe module Mia Nonna;
```

L'eccezione deve essere locale al modulo. Il consumatore checked deve continuare ad avere un confine pubblico esplicito; non deve inferire un tipo affidabile dal corpo non verificato. Restano da definire: firme obbligatorie e complete dei simboli esportati, trattamento di tipi nominali/opachi e valori generici, import/riesportazioni transitive, cicli e callback, validazione o fiducia dichiarata al confine, diagnostica e impronte delle interfacce, semantica dei due target. Queste sono questioni progettuali, non requisiti di una soluzione già adottata.

Prima di rimuovere flag globali o checkbox legacy, censire gli esempi non verificati e decidere la loro collocazione; preservare gli strumenti di analisi e test, senza promuovere unchecked a seconda semantica ordinaria. Nessuna migrazione automatica a unsafe per eludere un errore del checker. Test di accettazione futuri: modulo ordinario rifiuta errori di tipo; la deroga resta locale; un confine non dichiarato non fornisce garanzie checked; JS/PHP concordano sul contratto stabilito. La strategia concreta richiede un ulteriore progetto e revisione.
