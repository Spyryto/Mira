# Mira 0.39 — nucleo di inferenza

Il checker Haxe analizza l'AST risolto dopo il parser, prima dei backend,
ma in questa versione è un'operazione **opt-in separata**: la normale
transpilazione rimane invariata e non è garantita la tipizzazione di tutti
i programmi Mira. Nessuna modifica alla grammatica.

```sh
npm run build
node dist/mira.cjs example.mira --check
```

Output JSON: nome, tipo, riga, colonna e file della dichiarazione.
Gli errori hanno posizione a livello di dichiarazione, non ancora del
singolo nodo AST. In Studio il laboratorio dei tipi esegue lo stesso
checker senza eseguire il programma.

<a id="mira-0110-numeric-migration"></a>

## Mira 0.110 — inferenza numerica e migrazione

N2 ([PR #389](https://github.com/Spyryto/Mira/pull/389)) e N3
([PR #391](https://github.com/Spyryto/Mira/pull/391)) sono integrati
in main. Il merge N3 c2352a3 ha CI push 5/5 verde e ha pubblicato
Studio e la documentazione; Soil 7/7 è verificato sulla revisione
pre-merge, con compilatore Studio identico byte per byte.
L'[SDK 0.110](https://github.com/Spyryto/Mira/releases/tag/sdk-v0.110) è stato
pubblicato il 22 dicembre 2026; il bootstrap del checkout può rimanere
pinnato a 0.109 (vedere il manuale SDK). Le sezioni storiche sottostanti descrivono le
regole e gli esiti delle rispettive revisioni, non lo stato corrente.

| Espressione | Tipo 0.110 |
| --- | --- |
| 2 | Integer, entro il dominio portabile |
| 2.0 | Number |
| 6 / 2 | Integer, se la prova garantisce integralità e portabilità |
| 5 / 2 oppure 6 / 2.0 | Number |
| [1, 2.5] oppure [2.5, 1] | [Number] |

N2 separa il join numerico dall'unificazione; N3 estende il percorso
a forme immutabili chiuse e foglie numeriche condivise nei generici
nel perimetro verificato. Il piano locale sceglie il candidato prima
di applicare i vincoli ordinari. Nominalità, refinement e contravarianza
rimangono vincoli; nessuna conversione Number -> Integer, rebranding,
sintassi, dipendenza, emitter o runtime nuovo. Non promettiamo
simmetria globale di righe aperte, tipi invarianti o gruppi a varianza mista.

La migrazione è intenzionalmente incompatibile per alcune firme inferite:
`Some: 2` non annotato può ora produrre Option(Integer), distinto
da Option(Number). Dichiarare il dominio al produttore:

```mira
Option (T) :: Some (T) | None;
consume: o (Option (Number)) = match: o {some: {x | x}, none: {| 0.0}};
value (Option (Number)) = Some: 2;
result = consume: value;
```

Verificare il report checked, mantenere le annotazioni di dominio nelle
firme pubbliche e nei modelli persistenti o View che devono accettare
valori frazionari. Al confine RPC attuale il sottoinsieme wire supporta
Number, non Integer (usare, ad esempio, 0.0 dove il contratto richiede Number).
Non mutare i valori nominali già costruiti e non allargare le firme
host per aggirare un errore: i binding nativi restano dichiarazioni fidate.
Il [manuale SDK](../sdk/README.md) include istruzioni, il quickstart
numeric.mira e come conservare la versione 0.109 installata.

## Inferenza

Gli esempi e i tipi attesi di questa sezione sono storici (0.39); per la
versione corrente si veda la migrazione 0.110 sopra.

```mira
identity: x = x;
name of: person = person ~ name;
a = name of: {name: "Ada", age: 37};
b = name of: {name: 42};
```

Tipi attesi: identity: ('a) -> 'a; name of: ({name: 'a | 'b}) -> 'a;
a: Text; b: Number. Il simbolo dopo la barra è la coda aperta del record.
I nomi di variabili sono locali alla rappresentazione di ciascun tipo.

Il nucleo implementa variabili fresche, sostituzioni, unificazione con
occurs-check, funzioni e arità, record strutturali chiusi/aperti,
liste omogenee, proiezioni e scope lessicale. Le definizioni globali
acicliche sono generalizzate e istanziate a ogni uso; i binding locali
restano monomorfi. Le dipendenze si risolvono su richiesta e le cicliche
sono rifiutate. Inferenza di sezioni, operatori numerici, condizionali
Boolean, map/collect, select/filter/remove, fold, append e update di
record chiusi. L'aggiornamento chiuso può sostituire il tipo di un campo.

Da NailLang 0.61 riprendiamo l'idea di inferire requisiti strutturali
aperti e mantenere le annotazioni esplicite per una fase successiva;
non importiamo codice o l'interprete di Nail. Il checker lavora direttamente
sull'AST Mira, è indipendente da JavaScript/PHP.

## Confini

Questa è una prima implementazione sperimentale, non una prova formale
di soundness. Nessuna promessa di tipi principali per tutto il linguaggio.
Ricorsione, polimorfismo locale, firme host, unioni, tipi nominali, annotazioni
e aggiornamento di record aperti non supportati. L'uguaglianza richiede
uno scalare già noto. Number non distingue interi da decimali o rappresentazioni
JS/PHP. Le liste eterogenee, condizioni non booleane, accessi a campi mancanti
e arità incompatibili sono rifiutati nel sottoinsieme controllato, anche se
la normale transpilazione può accettarli. Non si usa un tipo Dynamic
implicito per nascondere i casi non supportati. Il checker non verifica
ordine di inizializzazione runtime, effetti, portabilità del valore o
contratti RPC. I record aperti richiedono ulteriore verifica di casi limite
e formalizzazione delle restrizioni sulle righe.

Prossime tappe: test generativi dell'unificazione, posizioni precise dei
nodi, gruppi ricorsivi, firme host, update strutturale, annotazioni e
derivazione dei validatori RPC dai tipi.

## 0.40: gruppi ricorsivi e vincoli sulle righe

Questa evoluzione supera il limite della ricorsione indicato nella
descrizione storica 0.39. Il passaggio Dependencies raccoglie riferimenti
globali rispettando gli scope lessicali e identifica le componenti
fortemente connesse (Tarjan). Le componenti sono elaborate in ordine di
dipendenza. Ogni componente ottiene tipi provvisori condivisi; tutti i
membri vengono verificati prima della generalizzazione. I riferimenti
interni sono monomorfi, quelli a componenti già completate sono
istanziati. È ammessa ricorsione diretta o mutua tra funzioni, non la
ricorsione polimorfa o le componenti cicliche contenenti valori globali.

```mira
even: n = if (n <= 0) then true else (odd: (n - 1));
odd: n = if (n <= 0) then false else (even: (n - 1));
```

Entrambe inferiscono (Number) -> Boolean. Nessuna analisi di terminazione.

Le variabili di riga portano un insieme di etichette vietate (lacks).
Le restrizioni si propagano quando una variabile viene legata a un'altra
variabile o a un'estensione di record e sono conservate durante
l'istanziazione. Una coda non può reintrodurre un campo già presente.
La suite include sei permutazioni deterministiche dei campi, proiezioni
multiple, errori per campi assenti o incompatibili, shadowing e ricorsione.
Non è una dimostrazione formale di soundness né un fuzzer completo.

Restano da progettare update di righe aperte (distinguere sostituzione
da aggiunta senza perdere informazioni), generalizzazione locale,
diagnostica a livello di espressione e firme host. Il checker rimane
opt-in; nessuna modifica alla semantica dei backend.

## 0.41: polimorfismo locale e aggiornamenti

I binding locali contengono uno schema di tipo: tipo e insieme delle
variabili quantificate. Per generalizzare si sottraggono le variabili
libere dell'ambiente lessicale e delle componenti ricorsive attive.
Ogni uso istanzia soltanto le variabili quantificate. Le variabili
catturate restano condivise; i parametri sono monomorfi.

```mira
result = () >> {|
    id = {x | x};
    {number: (1 >> id), text: ("ok" >> id)}
};
```

Il risultato ha tipo {number: Number, text: Text}. Si applica una
value restriction conservativa: generalizzazione locale solo per
letterali, nomi, blocchi, accessori e aggregati di valori; non per
chiamate, applicazioni o espressioni calcolate. Gli effetti host non
sono ancora verificabili. La politica delle definizioni globali
rimane invariata.

```mira
rename: r = update: r, with: {name: "Ada"};
result = rename: {name: 42, age: 37};
```

Il tipo di rename è ({name: 'a | 'b}) -> {name: Text | 'b}.
Il risultato conserva age: Number. La patch deve essere un record
chiuso noto. Per una base chiusa sono ammessi aggiunte e sostituzioni.
Per una base aperta o ignota, una patch su un campo non noto richiede
che il campo esista nella base, salvo che un vincolo ne provi già
l'assenza. È una scelta conservativa: può rifiutare aggiunte valide
a runtime, ma non perde la coda del record e non inventa un tipo
di campo. I tipi dei campi sostituiti possono cambiare. Non si
introducono vincoli differiti di overwrite, righe opzionali o nuove
primitive. Nessuna modifica ai backend o alla sintassi.

La CI verifica generalizzazione, catture monomorfe, value restriction,
sostituzioni multiple, campi mancanti e conservazione di campi extra;
anche il bridge browser esegue il checker. Restano da progettare
vincoli degli operatori, firme host, diagnostica precisa ed effetti.

## 0.42: vincoli di tipo

L'uguaglianza e la disuguaglianza (==, !=) unificano i tipi degli
operandi e richiedono il predicato statico ScalarEq. Sono ammessi
Number, Text e Boolean; liste, record e funzioni sono esclusi.
Questa sezione descrive la 0.42 storica: per Integer e la compatibilità
numerica attuale vedere [la correzione #258](#compatibilita-numerica-pr258).
Il predicato può essere risolto immediatamente oppure associato a
una variabile ancora libera. Si propaga durante il binding, anche
attraverso alias; l'istanziazione degli schemi copia il vincolo
soltanto per le variabili quantificate. Le variabili catturate e
le componenti ricorsive attive conservano i vincoli condivisi.
I vincoli di riga e ScalarEq sono incompatibili.

```mira
same: a, as: b = a == b;
n = same: 2, as: 2;
t = same: "Ada", as: "Mira";
```

Tipo inferito: ('a, 'a) -> Boolean where 'a: ScalarEq.
La clausola where e ScalarEq sono soltanto notazione diagnostica,
non nuova sintassi Mira. Il predicato è una famiglia chiusa di tipi,
non un sistema generale di typeclass, overload o dizionari runtime.
L'inferenza risolve il vincolo in Number se altri operatori lo
richiedono. L'ordinamento e l'aritmetica rimangono numerici.
I tipi sono stampati con predicati sulle variabili che compaiono
nel tipo esposto; non si espongono vincoli interni non osservabili.

Gli emitter non sono stati modificati: == e != usano gli operatori
stretti dei target. ScalarEq garantisce l'ammissibilità dei tipi
nel sottoinsieme controllato, non l'identità semantica di tutte
le rappresentazioni numeriche. Per esempio JS considera 1 e 1.0
lo stesso Number, mentre PHP distingue int e float nell'uguaglianza
stretta. La normalizzazione numerica richiede una decisione separata.
Nessuna uguaglianza strutturale implicita per liste o record.

La suite verifica istanziazioni indipendenti, funzioni di ordine
superiore, campi strutturali, closure, ricorsione e rifiuto di tipi
incompatibili. Il checker resta opt-in. Non sono ancora disponibili
firme host, annotazioni o generazione dei validatori RPC.

## 0.43: diagnostica delle espressioni

La normale AST Expr non cambia. Durante Compiler.check il parser
registra un'ancora per nodo in una mappa di identità locale al
check; i parser ricorsivi condividono la mappa e sectionify
trasferisce l'ancora ai nodi riscritti. La normale transpilazione
non alloca questa mappa. Il lexer conserva anche la fine esclusiva
del token originale, incluse le stringhe con escape.

Quando il checker entra in un'espressione cambia l'ancora corrente,
ripristinandola dopo una inferenza riuscita. Una incompatibilità
su un operatore segnala il token operatore; una proiezione segnala
il primo token del nome del campo; una chiamata a selettore segnala
il primo token del selettore. Una applicazione per giustapposizione
segnala il primo token dell'argomento; >> segnala l'operatore.
Le condizioni non booleane, i rami incompatibili e gli elementi
incompatibili di liste segnalano l'ancora dell'espressione coinvolta.
Per errori di gruppi ricorsivi o vincoli risolti soltanto alla fine
della dichiarazione rimane la posizione della dichiarazione.

```mira
x = 1;
y = x + "a";
```

Errore: Type check: expected Number, got Text at 2:7.

CLI precedente --check invariata (testo su stderr per errori).
Nuova CLI: node dist/mira.cjs program.mira --check-json.
Restituisce {ok, types, diagnostics}; per un errore di sorgente
o di tipo ritorna exit code 1 e diagnostica su stdout. Errori di
I/O, manifest host o invocazione fuori dal check conservano la
gestione CLI precedente. Il bridge Studio conserva ok/output/message
e aggiunge diagnostic (oggetto singolo) per MiraError.

Campi: code (source_error o type_error), message (senza suffisso
posizionale), file, line, column, endLine, endColumn. Coordinate
1-based, fine esclusiva; file null indica il sorgente principale.
Su JS le colonne sono in unità UTF-16, non ancora coordinate LSP
zero-based. Gli errori privi di token hanno coordinate null.
Studio seleziona il token per errori del sorgente principale, senza
inventare una selezione per un file importato.

Limiti: sono ancore di token, non intervalli completi di tutte
le espressioni; si riporta il primo errore, senza recupero multiplo.
Non c'è ancora una catena delle origini dei vincoli né una API LSP.
Nessuna modifica al linguaggio o alla semantica dei backend.

## 0.44: firme host

Il manifest JSON esistente mantiene values, callables e selectors.
Il campo facoltativo types descrive i tipi dei nomi già registrati:

```json
{
  "values": ["rate"],
  "callables": ["format"],
  "types": {
    "rate": "Number",
    "format": {"parameters": ["Number"], "result": "Text"}
  }
}
```

```mira
quote: hours = format (hours * rate);
result = quote: 2;
```

quote: (Number) -> Text; result: Text.
CLI: node dist/mira.cjs program.mira --check --host host.json.
In Studio il Laboratorio tipi permette di modificare il manifest.

HostTypeCodec decodifica direttamente in Type: Number, Text, Boolean,
{"list": type}, {"record": {"field": type}}, {"parameters": [type],
"result": type}. I record sono chiusi, i tipi delle funzioni possono
essere annidati (callback), i callable possono avere zero parametri.
I selettori richiedono arità identica al numero di etichette.
Non sono ammesse firme per nomi non registrati; le firme non
autorizzano accesso a nuove capability. Una firma mancante è
un errore del checker, non della normale transpilazione.
Le firme malformate sono rifiutate anche durante la compilazione
ordinaria; il manifest legacy senza types resta supportato.

Le firme sono monomorfe e chiuse: niente variabili di tipo, righe
aperte, Unit, null, tipi opachi o effetti dichiarati in questa fase.
Un record con campi extra rispetto a una firma chiusa può essere
rifiutato conservativamente. Le firme sono una promessa dell'host,
non validatori runtime: l'host deve fornire valori e implementazioni
conformi. Nessun nuovo emitter, wrapper o costo nel codice generato.
Gli errori di firma sono host_type_error (senza coordinate Mira);
gli errori nelle espressioni restano type_error con ancore.
La CLI valida il manifest prima di --check-json, quindi errori di
manifest restano su stderr come nella 0.43.

La suite verifica chiamate, sezioni, callback, campi e arità,
manifest non validi, compatibilità delle firme mancanti e
esecuzione su host JS/PHP. Il bridge usa lo stesso checker.
Prossimo passo: esportare tipi chiusi inferiti in un formato
riutilizzabile per derivare i contratti RPC e i validatori runtime,
senza interpretare la stringa diagnostica dei tipi.

## 0.45: esportazione dei tipi

Ogni voce di Compiler.check e --check-json conserva il campo type
leggibile e aggiunge schema. Il formato descrive direttamente
l'algebra dei tipi dopo le sostituzioni: Number, Text, Boolean
({kind}), List ({kind,item}), Function ({kind,parameters,result}),
Record ({kind,fields:[{name,type}],tail}) e Variable
({kind,id,scalarEq,row,lacks}). La coda null indica record chiuso.
I campi e i vincoli lacks sono ordinati per nome; gli id delle
variabili sono numerati in ordine di visita e locali a uno schema.
row distingue una variabile di riga da una variabile ordinaria.
Non si interpreta la stringa di pretty printing.

Il bridge espone specialize(source, selector, argsJson, hostJson?,
modulesJson?): inferisce il programma, istanzia la funzione
e unifica i tipi degli argomenti forniti (formato chiuso del
manifest host). Restituisce name, type, schema per la firma
specializzata; non esegue il programma. Il type checker non
promette che il risultato sia chiuso: una lista vuota non
vincolata, ad esempio, conserva una variabile libera.

Il generatore RPC usa specialize sulle funzioni Mira esposte,
con i campi Number derivati dall'attuale policy integer.
Verifica la compatibilità del contratto con la funzione reale e
rifiuta firme di rete non concrete, funzioni, record aperti o
vuoti e chiavi numeriche. Produce rpc-types.json nella directory
private del bundle: version 1, methods, parameters, result,
integerPolicy. Le capability host restano fuori da questo export.
I vincoli min/max e interi restano una policy di confine distinta
da Number. Il runtime PHP non cambia: continua a controllare
gli interi con i limiti dichiarati; non valida ancora il risultato
rispetto allo schema inferito. La metadata non è ancora consumata
dal client. Non si elimina services.mira in questa versione:
la scelta dei servizi esposti rimane esplicita.
Il laboratorio permette di visualizzare gli schemi JSON.

## 0.46: validazione runtime RPC

Il generatore usa gli stessi schemi della 0.45 per produrre
MiraRpcTypes nel binding JavaScript e inserire i contratti nelle
closure PHP generate. I validatori sono due piccoli interpreti
dello schema, uno per runtime; nessuna duplicazione manuale
della firma e nessun secondo checker statico. Il contratto JSON
privato resta disponibile per tooling e documentazione.

Il client verifica la portabilità del payload, il tipo chiuso
e la policy integer prima della fetch. Dopo la risposta verifica
la portabilità e il tipo del risultato prima di consegnarlo
all'applicazione. L'adattatore PHP invokeTyped conserva prima
checkParams per gli errori 400 già pubblicati, verifica lo schema,
chiama l'handler e verifica il risultato. Un risultato incompatibile
provoca un errore interno (HTTP 500, internal_error), non un 400
e non una risposta di successo. Nessuna coercizione.

I tipi ammessi sono Number finito (interi sicuri), Text, Boolean,
liste e record chiusi non vuoti. Il controllo dei record richiede
esattamente i campi dichiarati; i campi extra sono rifiutati.
Corretto anche il controllo a build time delle chiavi numeriche.
La policy integer rimane distinta: PHP continua a richiedere
is_int, mentre JS usa Number.isSafeInteger; JSON.stringify
serializza un numero JS intero senza suffisso decimale.
Una richiesta esterna con 2.0 può quindi essere rifiutata da PHP.

Le capability host come ledger.command restano non tipizzate
da questo generatore e conservano la validazione applicativa.
I contratti generati sono metadata fidate di build, non input
di rete. Nessuna garanzia di autenticazione, autorizzazione,
version negotiation, assenza di overflow o correttezza totale
del programma. I controlli riguardano il confine RPC, non ogni
operazione Mira. services.mira conserva la scelta esplicita
dei servizi e la policy numerica. Test negativi sui due runtime,
payload non inviati, risultati malformati e integrazione reale.

## 0.47: annotazioni esplicite

Dall'esperienza di Nail 0.61: un'annotazione deve vincolare la
firma prima dell'inferenza, non scegliere un tipo dopo l'analisi.
In Mira la grammatica è nome (Tipo) per parametri e valori
globali, e -> Tipo prima di = per il risultato di una funzione.
La stessa regola vale per nomi composti; il parser condivide
annotatedName fra i due contesti. La precedente proposta
(parametro: Tipo) e nome -> Tipo per valori è stata scartata
prima del merge: non si mantengono due sintassi.

```mira
rate (Number) = 30;
quote: p ({hours: Number}) -> {total: Number} =
  {total: (p ~ hours * rate)};
empty ([Text]) = [];
multiply: first number (Number), by: second number (Number)
  -> Number = first number * second number;
```

Sono ammessi Number, Text, Boolean, [Tipo] e {campo: Tipo, ...},
anche annidati. I campi possono essere multiword o stringhe.
I record annotati sono strutturali chiusi, non nominali.
Parametri e risultati non annotati restano inferiti.
Le annotazioni diventano direttamente Type; le firme provvisorie
delle componenti ricorsive usano questi tipi, e il corpo viene
unificato con il risultato dichiarato. Non si introducono cast,
coercizioni o validatori impliciti. Il parser condivide il lexer
e distingue i separatori di selettore dai delimitatori annidati.

Il checker resta opt-in (--check, --check-json, Studio).
La compilazione ordinaria verifica la grammatica delle annotazioni
ma non la loro correttezza semantica; le cancella nell'emissione.
I test confrontano l'output JS/PHP annotato e non annotato byte
per byte ed eseguono entrambi i target. L'AST inspector continua
a mostrare i nomi dei parametri e il corpo; lo schema del checker
mostra la firma risultante.

Decisione provvisoria: niente nuovi tipi nominali, unioni, alias,
annotazioni locali, tipi funzione espliciti, righe aperte esplicite
o refinements in questa fase. Prima di introdurre interi positivi,
intervalli, testi non vuoti e invarianti, va distinta la parte
provabile staticamente da quella che richiede controlli runtime.
I contratti RPC della 0.46 conservano la policy integer separata.

## 0.48: annotazioni locali

La grammatica nome (Tipo) della 0.47 vale anche per i parametri
dei blocchi e per le dichiarazioni locali immutabili:

```mira
result = 2 >> {hours (Number) |
  rate (Number) = 30;
  hours * rate
};
names = () >> {|
  students ([Text]) = [];
  students
};
```

Il parser riutilizza annotatedName; il lookahead bindingEnd
riconosce il suffisso solo in un contesto di binding (prima
di =, oppure di , o | nell'intestazione del blocco).
Una normale chiamata f (1 + 2) rimane una chiamata. Il controllo
dei riferimenti in avanti riconosce anche i locali annotati.
Scoping, immutabilità, collisioni dei nomi e restriction sui
valori locali non annotati rimangono invariati.

I tipi chiusi dei parametri inizializzano direttamente i tipi
del blocco. Una dichiarazione locale annotata viene unificata
con il tipo dell'inizializzatore prima di introdurre il binding;
la diagnostica in caso di incompatibilità punta al token del
tipo. La firma chiusa non introduce variabili generalizzabili.
Le annotazioni non modificano Expr: quando il checker è attivo
ExpressionOrigins conserva una mappa di identità aggiuntiva
solo per le espressioni annotate. La normale transpilazione
convalida la sintassi ma non alloca questa mappa e cancella
le annotazioni. Nessuna modifica agli emitter JS/PHP.

Test di blocchi misti, tipi annidati, closure, collezioni,
errori di scope, chiamate con parentesi ed equivalenza byte
per byte del codice emesso. Restano fuori le annotazioni
esplicite dei risultati dei blocchi, tipi funzione e refinements.
Il controllo resta opt-in come nella 0.47.

## 0.49: tipi nominali

```mira
Identifier :: Number;
Student Id :: Identifier;
Request Id :: Identifier;
student (Student Id) = 42;
request (Request Id) = 7;
read student: id (Student Id) = id;
result = read student: student;
```

Ogni dichiarazione :: introduce un'identità nominale distinta
anche con identica rappresentazione. I nomi sono multiword.
Il namespace dei tipi è separato da quello dei valori ed è
condiviso dai moduli importati (come le dichiarazioni globali).
Le dichiarazioni di tipo devono precedere il loro uso nelle
intestazioni globali e nelle altre dichiarazioni di tipo.
I tipi ricorsivi, riferimenti in avanti nelle intestazioni,
duplicati e ridefinizioni di Number/Text/Boolean non sono ammessi.
I blocchi vengono risolti dopo la raccolta delle dichiarazioni.

Type.NamedType(name,base) contiene solo tipi chiusi. L'unificazione
rimane simmetrica e i tipi nominali unificano solo con se stessi.
La relazione direzionale accept consente il passaggio al tipo
di base e ai suoi antenati, non a un fratello né al figlio.
Le annotazioni esplicite di valori, locali e risultati sono
punti di costruzione nominale: un valore della rappresentazione
può acquisire il nome dichiarato; un antenato può essere ristretto
esplicitamente; un fratello non viene automaticamente rietichettato.
Una chiamata non introduce implicitamente una nuova identità.
Le annotazioni dei parametri esprimono requisiti, non costruzioni.

I tipi di campi nominali di un record devono già essere conformi:
non si costruiscono ricorsivamente nuove identità nei campi.
La proiezione di campo usa la rappresentazione esterna, conservando
i tipi dei campi. Gli operatori numerici accettano sottotipi di
Number e restituiscono Number (o Boolean per confronti); l'uguaglianza
rimane rigorosa rispetto all'identità nominale.
La compatibilità direzionale riguarda i confini espliciti e le
chiamate dirette; le callback e l'unificazione di record/liste
in altre operazioni restano conservative. L'aggiornamento di un
record nominale non è ancora supportato dal checker.
Gli schemi esportati usano {kind:"Named",name,base}.
I contratti RPC e manifest host non importano ancora nomi nominali;
il generatore RPC continua a rifiutare questo nuovo tipo.
Le dichiarazioni :: non sono valori e non entrano nell'AST eseguibile.
Non ci sono wrapper JS/PHP e il controllo statico rimane opt-in.

La proiezione strutturale ~ Tipo e i predicati where sono rinviati
a incrementi distinti. Per ~ si intende conservare i campi nominali
interni e i futuri vincoli, ammettendo campi extra; non cancellare
ricorsivamente tutte le identità. Nessun controllo runtime dei
refinements è ancora implementato.

## 0.50: proiezione strutturale

```mira
Size :: {width: Number, height: Number};
Window :: {width: Number, height: Number, title: Text};
window (Window) = {width: 12, height: 10, title: "Mira"};
area of: size (~ Size) = size ~ width * size ~ height;
result = area of: window;
```

~ Tipo richiede una dichiarazione nominale la cui rappresentazione
finale è un record chiuso. La proiezione ignora il nome esterno,
ammette campi extra e verifica la compatibilità direzionale di
ciascun campo richiesto. Un campo Student Id non è soddisfatto
da Request Id né da Number. L'eventuale sottotipo nominale del
campo è invece ammesso. Un campo record chiuso conserva i suoi
requisiti esatti: non si applica ~ ricorsivamente.

StructuralType(name,fields) rappresenta un requisito aperto con
campi noti, non un record chiuso né una variabile di riga
generalizzabile. Il nome serve al rendering e allo schema.
L'unificazione tra due proiezioni richiede la stessa struttura;
acceptShape implementa la compatibilità direzionale più ampia.
Il corpo può leggere soltanto i campi dichiarati, anche se il
valore effettivo ne possiede altri. Nessuna copia o rimozione
dei campi a runtime; le annotazioni sono cancellate come prima.
Il report JSON usa kind Structural, name, fields e open true.

La proiezione è ammessa come annotazione intera di parametri,
valori e risultati, anche nei blocchi e locali. Non ancora
come tipo di base di una nuova dichiarazione :: o dentro altri
tipi. Non si assume la presenza di campi ignoti in una riga
aperta. L'unificazione con record inferiti, aggiornamenti,
callback e altre operazioni rimane conservativa: una vista
non può essere spacciata per un record chiuso. Gli schemi
aperti non sono contratti RPC validi. Nessun cambiamento al
runtime JS/PHP. I predicati where e la loro conservazione
saranno il prossimo incremento, non sono ancora implementati.

## 0.51: refinement numerici

```mira
Percentage :: Number where _ >= 0 AND _ <= 100;
Small Percentage :: Percentage where _ <= 10;
volume (Percentage) = 80;
small volume (Small Percentage) = 5;
```

Il primo sottoinsieme di predicati usa confronti fra _ (lo
stesso valore in ogni confronto) e costanti numeriche decimali:
>, >=, <, <=, ==, combinati con AND. Il parser riconosce questo
sottoinsieme direttamente, senza eseguire codice arbitrario.
Sono ammessi solo tipi con rappresentazione numerica. I limiti
sono finiti e nel range degli interi sicuri JS; intervalli
contraddittori anche rispetto alla base sono rifiutati.
where è riservato nella sintassi dei tipi. Sono ammessi anche
refinement anonimi come annotazione intera, non ancora nei campi
dei record o nelle liste. Integer e predicati generali, != e OR
nei refinement sono rinviati.

Nelle espressioni ordinarie AND, OR e NOT sono parole riservate
case-sensitive. AND e OR sono short-circuit e si traducono nei
corrispondenti operatori nativi JS/PHP; NOT si abbassa a Conditional.
Precedenza: operazioni preesistenti > NOT > AND > OR.
Le precedenze di aritmetica, confronto e pipeline rimangono quelle
della 0.50 in questo incremento. Non sono ancora configurabili.
Gli operatori binari aritmetici, di confronto e logici sono valori
funzione tra parentesi, ad esempio (+), (AND), (OR); (NOT) è un
blocco unario. I valori funzione hanno argomenti valutati prima
della chiamata, diversamente dall'infisso short-circuit.
& e && non sono sintassi di congiunzione. Nessun dispatch dinamico.

RefinedType(base,range) conserva la base (inclusa eventuale
identità nominale). NumericRange normalizza le congiunzioni
in intervalli aperti/chiusi e calcola intersezione e implicazione.
Le costruzioni esplicite accettano un letterale decimale conforme
oppure un tipo già provato che implica il vincolo. Un letterale
incompatibile produce un errore di violazione; un'espressione
non dimostrata viene rifiutata. In particolare anche 50 + 10
non è ancora valutato staticamente. Non vengono generate guardie
runtime in questa versione. La compatibilità ai confini non
crea implicitamente identità nominali. Lo schema JSON Refined
contiene base e range con estremi null quando illimitati.
Il checker resta opt-in: la transpilazione ordinaria senza
checker non garantisce i vincoli, esattamente come per gli altri
tipi. Nessun validatore RPC/host o runtime ancora generato.
La proiezione strutturale rimane limitata ai record; i vincoli
numerici nei tipi nominali dei campi non sono rimossi.

Passi successivi: analisi delle espressioni e propagazione
degli intervalli (rispettando la semantica JS/PHP), predicati
più generali, poi guardie runtime e validazione fallibile.

## 0.52: prove aritmetiche

```mira
Percentage :: Number where _ >= 0 AND _ <= 100;
half of: p (Percentage) -> Percentage = p / 2;
complement of: p (Percentage) -> Percentage = 100 - p;
volume (Percentage) = 50 + 30;
result = half of: volume;
```

Il checker conserva fatti numerici per espressione in una ObjectMap
privata, senza introdurre varianti nella rappresentazione Type o
modificare le firme inferite dei valori Number ordinari. I letterali
hanno intervalli puntuali; le espressioni di tipo raffinato possono
fornire i loro limiti. +, -, *, / calcolano i limiti dai quattro
angoli degli intervalli finiti. Gli estremi dei risultati sono chiusi
anche quando quelli degli operandi sono aperti: l'arrotondamento
floating point potrebbe raggiungere un estremo. Non si analizzano
divisori che includono o sfiorano zero, risultati fuori dalla
magnitudine degli interi sicuri JS, né modulo o intervalli illimitati.
Il calcolo dei limiti non esegue codice host.

Un fatto interamente contenuto nel vincolo prova la costruzione;
un intervallo disgiunto prova una violazione; sovrapposizione parziale
o assenza di fatti significa non dimostrato e viene rifiutata.
Le espressioni non annotate mantengono il normale tipo Number:
non si propagano automaticamente fatti attraverso variabili non
annotate o ritorni di funzioni non annotati. Non c'è ancora narrowing
dei rami, analisi di correlazioni (p - p), Integer, predicati
generali o guardie runtime. Il checker resta opt-in. I contratti
dichiarati presuppongono un ambiente host conforme.
Nessun cambiamento al codice generato: test confrontano byte per byte
JS e PHP con la versione priva di annotazioni, ed eseguono i risultati.

### Vincolo al confine, non a ogni operazione

```mira
Percentage :: Number where _ >= 0 AND _ <= 100;
average of: a (Percentage), and: b (Percentage)
  -> Percentage = (a + b) / 2;
```

| Espressione | Tipo | Intervallo dedotto |
| --- | --- | --- |
| a, b | Percentage | [0, 100] |
| a + b | Number | [0, 200] |
| (a + b) / 2 | Number | [0, 100] |
| risultato annotato | Percentage | [0, 100] |

La somma può superare 100; non è un errore, perché è Number.
Il vincolo è richiesto soltanto dal risultato annotato.
L'analisi conserva i fatti intermedi senza trasformarli in tipi
nominali. La costruzione finale è dimostrata staticamente.
Si veda anche il [quaderno di progettazione](design-notes.md).

## 0.53: Integer portabile

```mira
Request Id :: Integer where _ > 0;
Retry Count :: Integer where _ >= 0 AND _ <= 3;
retry (Retry Count) = 2;
next retry: r (Retry Count) -> Integer = r + 1;
result = next retry: retry;
```

Integer rappresenta un valore matematicamente intero nel dominio
comune JS/PHP da -9007199254740991 a 9007199254740991.
È accettato direzionalmente dove è richiesto Number, non viceversa.
Non è il tipo nativo int di PHP; un valore numerico come 3.0 può
soddisfare Integer. L'uguaglianza stretta conserva per ora le regole
precedenti, incluso il limite noto della distinzione int/float in PHP.
Il checker resta opt-in e non vengono ancora generate guardie.

Le espressioni numeriche ordinarie mantengono Number, anche per
letterali interi: una costruzione esplicitamente annotata Integer
usa fatti separati di integrità e intervallo. Non si cambia il tipo
inferito di tutti i programmi esistenti. Le chiamate con parametro
Integer richiedono un valore già tipizzato Integer o un suo
sottotipo; non si esegue ancora la costruzione implicita da letterali.

+ - * conservano l'integrità di operandi interi quando la prova
aritmetica resta nella magnitudine sicura. / è provata solo nei
casi puntuali con risultato intero o divisore unitario in valore
assoluto. Non si deduce divisibilità generale, e non si promuove
automaticamente un risultato Number a Integer. Il checker restringe
i limiti dei tipi interi alla griglia discreta, ad esempio 0 < x < 4
diventa [1,3], e rifiuta tipi vuoti come 0 < x < 1.

Il tipo nominale Request Id resta distinto da Retry Count. Non
si cambia il runtime, e si confronta l'emissione JS/PHP con
l'equivalente non annotato. Codec host/RPC, guardie runtime, narrowing
e propagazione dei fatti attraverso nomi non annotati restano futuri.

### Compatibilità tra Integer e Number nell'uguaglianza

Vedi anche la [regola attuale e i test](#compatibilita-numerica-pr258)
per la correzione successiva alla 0.53 (PR #258).

```mira
empty: items = (length of: items) == 0;
count (Integer) = 2;
amount (Number) = 2.0;
same = count == amount;
different = amount != count;
```

Gli operatori `==` e `!=` ammettono operandi dei due tipi numerici
primitivi Integer e Number, in entrambi gli ordini. La compatibilità
scalare è distinta dall'unificazione: non cambia i tipi inferiti dei
letterali, delle liste o delle firme generiche. Il predicato ScalarEq
continua a richiedere un tipo scalare comune per gli operandi generici;
l'identità nominale non viene cancellata per rendere confrontabili due
tipi distinti. La specializzazione numerica JS/PHP introdotta nella
0.89.2 è riutilizzata senza conversioni o wrapper aggiuntivi.

## 0.54: narrowing numerico

```mira
Percentage :: Number where _ >= 0 AND _ <= 100;
normalize percentage: x (Number) -> Percentage =
  if (x >= 0 AND x <= 100) then x else 0;
```

Una condizione fornisce fatti numerici lessicali ai rami.
Si riconoscono confronti ordinati fra un nome locale/parametro
e un letterale decimale portabile, anche in ordine inverso.
Nel ramo vero di AND e nel ramo falso di OR si accumulano
le informazioni di entrambi gli operandi; NOT, che si abbassa
a una condizionale booleana, scambia i rami. Il complemento
di un confronto è usato soltanto quando il valore ha già
limiti finiti portabili: con NaN, ad esempio, NOT (x < 0)
non implica x >= 0. Un Number senza limiti può essere
ristretto nel ramo vero di due confronti, ma un solo estremo
non prova la finitezza (potrebbe includere infinito).

Le informazioni sono conservate in copie degli schemi
lessicali dei rami, non modificano il tipo nominale né
fuoriescono dal ramo; un nome ombreggiato non eredita
i fatti del nome esterno. Alla ricongiunzione dei rami si
usa l'inviluppo chiuso dei due intervalli, quando entrambi
sono noti, e si conserva l'integrità se entrambi la provano.
La condizionale continua a richiedere tipi di ramo unificabili.
Non si introduce il tipo bottom per rami impossibili.

Il narrowing riguarda per ora soltanto i fatti numerici, non
i tipi nominali in generale. Non comprende ancora l'analisi
del secondo operando short-circuit, unioni disgiuntive di
intervalli, confronti fra due variabili, campi dei record,
uguaglianza (differenze JS/PHP), o guardie runtime. Nessuna
modifica agli emitter: la condizione originale è sufficiente,
quando dimostra la costruzione del risultato. I test verificano
l'identità byte per byte di JS/PHP con e senza annotazioni.

## 0.55: esiti delle prove numeriche

NumericProof distingue Proven, Violated e Unknown. Un intervallo
contenuto nel vincolo è una prova, un intervallo disgiunto è una
violazione, altrimenti manca una dimostrazione. Per Integer si
distingue anche un intervallo senza interi dal dominio superato.

```mira
good (Integer) = 9007199254740990 + 1;
bad (Integer) = 9007199254740991 + 1;
increment: x (Integer) -> Integer = x + 1;
```

good è dimostrato; bad supera certamente il dominio portabile;
increment potrebbe superarlo. In questa versione entrambi i casi
negativi sono rifiutati dal checker, ma con diagnostica distinta.
I campi JSON proof (violated/unknown) e reason (integer_overflow,
integer_fractional, integer_unproven, refinement_disjoint,
refinement_unproven) si aggiungono al codice type_error esistente.

Le osservazioni oltre la magnitudine sicura ottenute da letterali
finiti o da una singola operazione su operandi portabili sono
usate solo per diagnosticare violazioni certe. Non partecipano
alle successive prove: non si assume che un risultato nuovamente
nel dominio dopo un intermedio non portabile sia esatto. I fatti
sui valori Number non sono nuovi vincoli intermedi. La divisione
per zero, i risultati non finiti e l'analisi incompleta rimangono
casi non dimostrati. L'aritmetica non annotata resta nativa.

Nessuna guardia a runtime e nessuna modifica agli emitter.
La futura compilazione con guardie deve distinguere l'obbligo
dinamico da un errore statico, valutare una sola volta il valore
e non assumere equivalenza dopo perdita di precisione. Un controllo
del solo risultato non garantisce esattezza dopo un intermedio
non portabile. Validazione fallibile e gestione degli errori
di esecuzione rimangono da progettare.

## 0.56: guardie numeriche

```mira
Percentage :: Number where _ >= 0 AND _ <= 100;
bounded value: x (Number) -> Percentage = x;
increment checked: x (Integer) -> Integer = x + 1;
half of: p (Percentage) -> Percentage = p / 2;
```

La compilazione controllata è distinta dal controllo strettamente
statico e dalla transpilazione ordinaria.

```sh
node dist/mira.cjs example.mira js --checked
node dist/mira.cjs example.mira php --checked
```

Compiler.transpileChecked riutilizza lo stesso AST tra checker
ed emitter, con una ObjectMap di obblighi NumericGuard per identità
dell'espressione. Il flag --locations funziona anche con --checked.
L'API Studio compile accetta checked come sesto argomento Boolean
(default false); il Type Lab offre due pulsanti per osservare
l'emissione JS e PHP senza eseguire il codice.

Proven: nessuna guardia, emissione identica alla transpilazione
ordinaria. Violated: errore di compilazione. Unknown: guardia
solo alle costruzioni esplicite supportate, altrimenti ancora errore.
Non si introducono nuove conversioni implicite negli argomenti.

Le guardie sono funzioni native inline che ricevono il valore una
volta sola, verificano tipo numerico e finitezza; Integer richiede
anche dominio sicuro e parte frazionaria nulla. I limiti ereditati
ancora da dimostrare si fondono nello stesso controllo. Una
violazione lancia Error in JS e RuntimeException in PHP. Il valore
originale viene restituito, senza wrapper. Nessuna libreria runtime
aggiuntiva o tabella di tipi. Le condizioni già provate non
richiedono una seconda verifica.

Per questo primo incremento si ammettono valori (nomi, riferimenti
host, campi, risultati di chiamata/applicazione) e singole
operazioni su operandi di cui è nota la portabilità. Per Integer,
le operazioni non dimostrate sono limitate a + - * su operandi
di integrità provata. Una divisione di integrità incerta,
una divisione con possibile zero o un intermedio non portabile
non sono automaticamente accettati. Le guardie sui valori Number
validano il valore effettivo, non dimostrano l'esattezza della
sua storia di calcolo. Non si promette aritmetica esatta oltre
i limiti JS, né uniformità generale della semantica Number.

Le premesse delle firme di parametri/host già tipizzate sono
fidate: non si validano automaticamente le chiamate provenienti
da codice esterno. Nessuna convalida generale di record/list,
guardia fallibile Result, o inserimento di verifiche implicite
ai confini RPC/DB. Il normale --check conserva il comportamento
strettamente statico. La modalità checked resta sperimentale.

## 0.57: validazione fallibile

```mira
Percentage :: Number where _ >= 0 AND _ <= 100;
display percent: p (Percentage) = p + 0;

read percent: input =
  validate: (input), as: (Percentage),
    then: {p | display percent: p},
    else: {error | 0};

result = read percent: 120;
```

La forma esplicita validate:as:then:else: valuta l'input una volta,
verifica tipo numerico, finitezza, integrità e limiti applicabili
e invoca soltanto il blocco pertinente. Il valore non viene
convertito: la stringa "42" non è un Number. Il fallimento del
predicato non genera eccezioni. Il blocco then riceve un valore
del tipo richiesto, inclusa l'identità nominale; else riceve un
Text con un messaggio generico. I due risultati devono unificarsi.
Il tipo del parametro dei blocchi è assegnato dal checker, non
va annotato. I blocchi devono avere un solo parametro.

Sono obbligatorie le parentesi intorno all'input e al tipo, i
due punti e le virgole; il primo label validate è riservato.
Il tipo è risolto staticamente, non un valore o un nome host.
Sono supportati Number (finito), Integer e i relativi sottotipi
e refinement numerici. Il checker accetta anche input non
numerici, che possono fallire normalmente; non permette il
rebranding diretto fra identità nominali estranee.

Il nodo Validate contiene il tipo già risolto e due Block;
il checker verifica entrambi i rami e ne inferisce il risultato.
L'emitter riutilizza il predicato delle guardie 0.56 e seleziona
la funzione con una condizionale nativa, senza runtime condiviso,
senza catturare eccezioni e senza introdurre un tipo Result.
Le callback possono catturare lo scope lessicale. La validazione
è una operazione esplicita e viene emessa anche nella transpilazione
ordinaria; le garanzie di tipo dei rami richiedono il checker.
Non si elimina ancora il predicato quando il valore è provato.
Gli errori durante il calcolo dell'input o nei blocchi non sono
intercettati: solo il fallimento della validazione è previsto.

Questa forma è un primo eliminatore con due continuazioni, non
un valore Result di prima classe. Tipi somma, pattern matching,
errori strutturati, accumulo di errori, parsing di testo, validazione
ricorsiva di record e confini RPC/persistenza sono futuri.
Il Type Lab include un esempio; la suite verifica JS/PHP, input
singolo, lazy handlers, identità nominale e diagnostica.


## 0.58: tipi somma nominali

```mira
Session :: {user: Text};
Connection :: Disconnected | Connecting | Connected (Session) | Failed (Text);
session (Session) = {user: "Ada"};
initial = Disconnected;
active connection = Connected: session;
failure = Failed: "Timeout";
states = [initial, active connection, failure];
```

Il checker distingue nominalmente Connection dagli altri
tipi somma. Tutti i costruttori restituiscono Connection;
Connected: richiede Session, Failed: richiede Text.
Una variante senza payload è un valore globale; una con
payload è un selettore unario. Il separatore | a livello
zero distingue la somma dalla dichiarazione nominale
ordinaria. Per una somma con una sola alternativa usare
una barra iniziale (Only :: | Single;). Le alternative
iniziano con una lettera maiuscola, sono uniche e possono
avere nomi discorsivi. Le annotazioni dei payload si
riferiscono a tipi già dichiarati.

DefinitionParser sintetizza Definition con body Variant;
Compiler.parse non riparsa questi body. Si riutilizzano
il resolver, le annotazioni dei parametri e il checker
ordinario. I costruttori sono soggetti alle collisioni
ordinarie di valori e selettori, senza qualificazione.
Lo schema strutturato usa kind Sum, name e alternatives
ordinate per tag, con payload null per le alternative
senza dati.

JavaScript usa oggetti e PHP array associativi con tag
e, per le varianti con dati, value. Non si espongono i
campi della rappresentazione al type checker; un record
con la stessa forma non è un valore del tipo somma.
Le garanzie valgono nei programmi controllati, non per
dati host arbitrari. Nessuna libreria runtime aggiuntiva.
I costruttori sono emessi anche se inutilizzati, senza
ottimizzazioni in questa versione. Il formato non è un
contratto RPC o persistente stabile.

Non sono ancora supportati match, generici, tipi somma
ricorsivi, pattern annidati o payload multipli (usare
un record come singolo payload). Il Type Lab mostra i
tipi e lo schema; i test verificano l'identità nominale,
i costruttori, il rifiuto di record falsificati e la
rappresentazione JS/PHP. Il quaderno registra la regola
grammaticale concordata per il futuro match.


## 0.59: match esaustivo

```mira
Connection :: Disconnected | Connecting | Connected (Text) | Failed (Text);
connection = Connected: "Ada";
result = match: connection {
  disconnected: {| "offline"},
  connecting: {| "waiting"},
  connected: {name | name},
  failed: {error | error}
};
```

Match è un costrutto contestuale, non un nuovo selettore
riservato. Una graffa a livello zero dopo uno scrutinee
non vuoto apre le alternative; una virgola a livello zero
interrompe la ricerca. Una graffa racchiusa in parentesi
resta parte dell'argomento ordinario. Per esempio:

```mira
match: x = x;
match: x, with: y = y;
ordinary = match: 42;
other = match: 42, with: 7;
```

Le chiamate ordinarie restano valide. Uno scrutinee
complesso può essere parentetizzato. Le alternative sono
separate da virgole, etichettate con la prima lettera
minuscola del costruttore (Connected → connected), e
hanno come corpo un blocco normale di zero o un parametro.
Non sono ammesse annotazioni dei parametri dei blocchi:
il checker assegna il tipo del payload. I duplicati sono
rifiutati dal parser; il checker richiede un tipo somma
noto, esattamente tutte le alternative, arità corretta e
risultati unificabili. La verifica di esaustività richiede
--check oppure --checked, come gli altri controlli di tipo.

L'AST Match mantiene scrutinee, tag e blocchi. Gli emitter
generano una funzione nativa inline che riceve il valore
una volta e confronta il discriminante con uguaglianza
stretta, invocando soltanto il ramo selezionato. I blocchi
sono creati come closure; non sono ancora eliminati tramite
inlining. Nessun registro o libreria runtime. Un valore
host falsificato non è validato dal match: le premesse dei
tipi restano fidate. Un discriminante non riconosciuto
produce un'eccezione. La rappresentazione tag/value non
costituisce un contratto wire.

Non sono ancora supportati wildcard, pattern annidati,
guardie dei pattern, inferenza del tipo somma dalle sole
etichette, generici o ricorsione. Type Lab mostra un esempio
ed espone l'AST. I test verificano esaustività, shadowing
dei selettori ordinari, payload, tipi dei risultati,
singola valutazione dello scrutinee e selezione del ramo
su JS/PHP.

Il nome match è riservato da PHP 8, non da Mira: il mangler
traduce il selettore unario match: (anche nelle varianti
maiuscole/minuscole) in un identificatore prefissato, uguale
nei due target. La risoluzione delle collisioni generate resta
quella ordinaria. Il test esegue insieme selettori utente
e costrutto algebrico su entrambi i target. Il problema più
generale delle collisioni con nomi nativi rimane distinto.


## 0.60: tipi somma parametrici

```mira
Result (T, E) :: Ok (T) | Err (E);
Option (T) :: Some (T) | None;

a (Result (Number, Text)) = Ok: 42;
b (Result (Text, Number)) = Ok: "Mira";
empty (Option (Number)) = None;
present = Some: 7;

result = match: a {
  ok: {n | n},
  err: {error | 0}
};
```

I parametri di tipo sono identificatori, locali alla
dichiarazione, distinti fra loro e dai tipi già noti.
Dalla 0.60.1 possono contenere più parole, con la stessa
sintassi degli altri nomi (vedi sotto).
Le applicazioni esplicite richiedono tutti gli argomenti
di tipo: Result (Number, Text), Option (Number).
Sono ammesse applicazioni annidate a somme dichiarate prima,
anche nei payload di record e liste. Le somme con parametri
diversi sono nominalmente lo stesso costruttore di tipo,
ma le istanze sono invarianti negli argomenti.

I costruttori sono polimorfici: Some: 7 inferisce
Option (Number), mentre Ok: 42 inferisce Result (Number, 'a),
con il tipo di errore ancora libero; None può essere
usato in istanze diverse. Le annotazioni o il contesto
vincolano i parametri liberi. La dichiarazione di un
costruttore non lega le variabili di altre istanze.
Il match richiede ancora un tipo somma noto; il payload
del ramo riceve il tipo concreto o inferito dell'istanza.

TypeParser effettua una sostituzione pura degli slot di
template (id negativi locali, distinti dagli id di inferenza).
TypeChecker istanzia i costruttori con variabili fresche
e riutilizza unificazione, occurs check, free variables
e generalizzazione esistenti. Lo schema JSON Sum conserva
alternatives e aggiunge arguments per i tipi parametrici.
Nessuna informazione dei parametri di tipo viene emessa
a runtime: resta la rappresentazione tag/value della 0.58.
Non occorre un costruttore JS/PHP diverso per ogni istanza.

La sintassi Result/Option è un esempio definito nel
programma, non una nuova libreria implicita. Per ora i
costruttori condividono il namespace ordinario, e si
usano Ok/Err per evitare una collisione con Error di JS.
Non sono ancora disponibili annotazioni di funzioni
con parametri di tipo dichiarati esplicitamente, alias
generici, somme ricorsive, qualificazione dei costruttori
o conversioni automatiche da validate a Result. Il
Type Lab include un esempio interattivo. Test positivi
e negativi coprono istanze indipendenti, arità, inferenza,
payload annidati, identità nominali, match e output
JS/PHP; integrare soltanto dopo CI verde.


## 0.60.1: parametri di tipo discorsivi

```mira
Result (Success Type, Failure Type) ::
  Ok (Success Type) | Err (Failure Type);
Option (element type) :: Some (element type) | None;
```

I nomi dei parametri seguono la grammatica ordinaria degli
identificatori: una o più parole, separate da spazi; la virgola
separa i parametri. Non è richiesta una convenzione tipografica.
Il nome completo è locale alla dichiarazione, case-sensitive e
non può duplicare un parametro o un tipo noto. La parola where
è esclusa perché delimita i refinement nelle annotazioni.
Il parser riutilizza readWords e TypeParser già riconosce
nomi composti; rappresentazione, inferenza ed emissione sono
invariate. I nomi dei parametri sono eliminati a compile time.
Il Type Lab usa un esempio discorsivo; i nomi brevi restano validi.


## 0.60.2: protezione dei nomi host

Il mangler protegge le keyword JavaScript, gli identificatori
nativi utilizzati dagli emitter e un insieme esplicito di
nomi comuni PHP. Esempio:

```mira
Result (Success Type, Failure Type) ::
  Ok (Success Type) | Error (Failure Type);
failure (Result (Number, Text)) = Error: "timeout";
```

Il costruttore Error conserva il tag originale e viene emesso
come __miraEsc_Error. Anche i nomi sorgente che iniziano con
__mira vengono escapati, salvo il sentinel riservato __miraHost;
match conserva la mappatura della 0.59. I nomi host espliciti
restano chiavi originali del registro di capability. Nessuna
modifica alla grammatica, al checker o alla rappresentazione,
nessun costo runtime. Err rimane la convenzione degli esempi.
La protezione non costituisce un namespace PHP completo:
estensioni PHP arbitrarie, simboli dell'applicazione ospite e
collisioni fra selettori che differiscono solo per maiuscole
restano temi separati. Le normali collisioni di mangling
continuano a essere diagnosticate.


## 0.61: funzioni parametriche esplicite

```mira
identity (Value Type): x (Value Type) -> Value Type = x;
singleton (Element Type): x (Element Type) -> [Element Type] = [x];
a = identity: 42;
b = identity: "Ada";
```

La lista di parametri di tipo, separati da virgole e anche
composti da più parole, segue la prima etichetta del selettore.
Non fa parte dell'identità del selettore e non compare nella
chiamata. Tutti i parametri valore e il risultato devono avere
un'annotazione in una funzione esplicitamente generica.
Il checker usa variabili rigide nel corpo, per verificare che
la funzione sia valida per qualsiasi tipo scelto dal chiamante;
una nuova istanza flessibile della firma è creata a ogni uso.
Non è lecito imporre aritmetica, uguaglianza scalare o una forma
record non dichiarata a un parametro di tipo arbitrario.
Liste, record e somme parametriche sono ammesse nella firma.
Nessun codice dei parametri di tipo viene emesso; il test
confronta l'output con la variante a inferenza implicita.
In questa iterazione non sono ammessi gruppi ricorsivi con
funzioni esplicitamente generiche, annotazioni dei parametri
di tipo nel corpo, argomenti di tipo espliciti nelle chiamate,
o vincoli sui parametri. L'inferenza ordinaria resta invariata.


## 0.62: validazione con Result

```mira
Result (Value Type, Failure Type) :: Ok (Value Type) | Err (Failure Type);
Percentage :: Number where _ >= 0 AND _ <= 100;
validation = validate: (42), as: (Percentage);
result = match: validation {
  ok: {p | p + 0},
  err: {message | 0}
};
```

La forma breve validate:as: restituisce Result (Percentage, Text)
nel caso illustrato. Richiede una dichiarazione esplicita di Result
con due parametri e precisamente Ok con il primo payload ed Err
con il secondo, indipendentemente dai nomi dei parametri. Non
introduce un tipo implicito o una prelude. La forma con then:else:
resta disponibile senza Result. I due modi condividono la verifica
numerica finita, i refinement, Integer e il divieto di rebranding
nominale tra tipi estranei nei programmi controllati.
Il nuovo nodo ValidateResult conserva il tipo richiesto e la somma
concreta; l'emitter produce una sola funzione inline che valuta
l'input una volta e seleziona un solo record tag/value nativo.
Non genera chiamate ai costruttori o closure per i due rami.
Non intercetta eccezioni durante il calcolo dell'input. Err contiene
il messaggio Text già usato dalla forma lunga. Record, liste,
errori strutturati e validazione ricorsiva restano futuri.


## 0.63: record e liste nominali parametrici

```mira
Pair (First Type, Second Type) :: {
  first: First Type,
  second: Second Type
};
Bag (Element Type) :: [Element Type];

make pair (A, B): x (A), with: y (B) -> Pair (A, B) =
  {first: x, second: y};
a = make pair: 42, with: "Ada";
b (Bag (Number)) = [1, 2];
result = a ~ first;
```

Una dichiarazione parametrica non somma richiede in questa
iterazione una rappresentazione record chiusa o lista.
I parametri possono essere discorsivi e sono locali alla
dichiarazione. Sono ammesse applicazioni annidate di tipi
già dichiarati. Le istanze nominali sono invarianti negli
argomenti. Una costruzione annotata verifica la rappresentazione
e attribuisce l'identità nominale; una chiamata richiede
l'identità dichiarata, non soltanto la forma del record.
Il checker sostituisce gli slot anche nella rappresentazione
e mantiene la coerenza degli argomenti nelle nuove istanze.
Lo schema Named aggiunge arguments per le istanze parametriche.
I record e le liste generati sono identici a quelli ordinari:
nessun wrapper, tag nominale o parametro di tipo a runtime.
Si rinviano alias di tipo arbitrari (es. Box (T) :: T),
refinement parametrici, ricorsione e proiezione strutturale
esplicita ~ di un tipo parametrico. L'accesso ai campi di
un record nominale parametrico è già supportato.


## 0.64: tipi somma ricorsivi

```mira
Tree (Element Type) ::
  Leaf (Element Type) | Branch ([Tree (Element Type)]);

sum tree: tree (Tree (Number)) -> Number =
  match: tree {
    leaf: {n | n},
    branch: {children |
      fold: children, with: {acc, child | acc + (sum tree: child)},
      from: 0
    }
  };

a = Branch: [(Leaf: 2), (Branch: [(Leaf: 3), (Leaf: 4)])];
result = sum tree: a;
```

Una somma può riferirsi a se stessa nei payload, anche dentro
liste o record. Per la prima iterazione è ammessa la ricorsione
nominale diretta e regolare: una somma parametrica deve usare
gli stessi parametri nello stesso ordine nel riferimento a sé.
SumReference contiene nome, argomenti e riferimento alla
tabella della dichiarazione; la tabella viene completata una
sola volta dal parser. Il riferimento viene espanso di un
livello solo quando match richiede le alternative. Unificazione,
sostituzione, inferenza e descrizione JSON non attraversano
ricorsivamente la tabella; lo schema usa un nodo SumReference
con nome e argomenti. I payload sono ancora record nativi
tag/value, senza metadati nominali o nuovi helper a runtime.
I test verificano costruzioni annidate, match esaustivo,
invarianza, ricorsione di funzioni a tipo concreto ed emissione
JS/PHP identica tra checked e unchecked. Restano fuori ricorsione
mutua tra dichiarazioni, ricorsione non regolare, dichiarazioni
nominali non somma ricorsive e funzioni esplicitamente generiche
ricorsive. Non si garantisce terminazione delle funzioni runtime.

Nota: il match richiede che il tipo somma dello scrutinee sia già noto.
Nei callback generici come fold, l'inferenza è ancora bottom-up:
se il corpo del callback contiene un match sul parametro, può servire
un'annotazione esplicita, ad esempio child (Tree (Number)).

## Mira 0.89.2: uguaglianza scalare portabile

Sostituisce la limitazione di rappresentazione documentata nella 0.42. Per Number e Integer nel dominio numerico portabile, 1 == 1.0 è vero e 1 != 1.0 è falso su JS e PHP. Text e Boolean usano uguaglianza stretta. Storicamente il checker richiedeva ScalarEq e unificava gli operandi; la [correzione #258](#compatibilita-numerica-pr258) ammette anche la coppia primitiva Integer/Number senza unificarla. Non si aggiungono nuove conversioni. Durante l'inferenza registra il tipo dell'operando per espressioni e sezioni di uguaglianza; dopo l'inferenza risolve le rappresentazioni note nel contesto del modulo, senza cambiare AST, schemi o fingerprint. PHP checked emette ==/!= nativo per tipi numerici noti, ===/!== per Text/Boolean, senza helper né guardia. Vale la normale premessa di firme host corrette. Un corpo polimorfico non viene monomorfizzato; PHP usa una piccola funzione che valuta ciascun operando una volta, confronta strettamente e consente confronto numerico soltanto per una coppia int/float. Anche unchecked usa il fallback, senza coercizione di Text/Boolean; non cambia il comportamento storico di valori non scalari unchecked, che rimangono fuori dal contratto checked. JS mantiene ===/!==. Non è una promessa di equivalenza di tutta l'aritmetica Number: overflow oltre interi sicuri, divisione per zero, NaN, modulo e arrotondamento restano da verificare separatamente. Nessuna normalizzazione globale o dizionario runtime. Test differenziali su entrambi i target, checked/unchecked/tree-shake e Studio.

## Mira 0.89.3: resto numerico e matrice differenziale

Il simbolo % indica il resto con quoziente troncato verso zero (come JS %), non il modulo euclideo. Su PHP % converte gli operandi in interi e può perfino sollevare DivisionByZeroError per un divisore non nullo come 0.5. PHP emette ora fmod(a,b) anche per sezioni e programmi unchecked; JS rimane invariato. Nel dominio finito portabile il risultato conserva la frazione e il segno del dividendo. fmod con divisore zero restituisce NaN come JS, non un intero; non si aggiunge una garanzia di finitezza a Number. Il risultato PHP è float anche per operandi interi; l'uguaglianza 0.89.2 lo gestisce. Un adapter host che pretende int nativo non deve confondere quella rappresentazione con Number Mira. Nessun wrapper, ma una chiamata alla funzione nativa PHP anziché un operatore; costo non misurato. Non vengono aggiunte prove per % o modificati NumericRange, Integer e raffinamenti.

Matrice CI: +, -, *, / e % su coppie di numeri positivi/negativi, frazioni binarie, decimali, zero come dividendo e limite degli interi sicuri, escludendo risultati fuori dal dominio; sezioni e funzioni, checked/unchecked/tree-shake, Studio e test preesistenti. Il confronto normalizza il segno dello zero soltanto nel test JSON: non prova l'identità bit per bit, né tutti i casi limite. Il resto per zero è verificato tramite auto-disuguaglianza di NaN.

### Audit nativo (Node 22.16 / PHP 8.4.24)

Misurazione locale degli operatori host prima della modifica (non benchmark di Mira):

| Operazione | JS | PHP prima | PHP fmod |
| --- | --- | --- | --- |
| 5.5 % 2 | 1.5 | 1 | 1.5 |
| -5.5 % 2 | -1.5 | -1 | -1.5 |
| 5.5 % -2 | 1.5 | 1 | 1.5 |
| 0.75 % 0.5 | 0.25 | DivisionByZeroError | 0.25 |
| 1.5 % 0.5 | 0 | DivisionByZeroError | 0 |
| 5 % 0 | NaN | DivisionByZeroError | NaN |

Altre divergenze osservate, NON corrette in questo incremento: 1 / 0 produce Infinity JS e DivisionByZeroError PHP; fdiv PHP 8 sarebbe una possibilità ma cambierebbe esplicitamente la politica di divisione. 9007199254740991 + 2 produce 9007199254740992 JS e 9007199254740993 PHP (int64). Il risultato è fuori dal dominio degli interi sicuri. Non normalizzare indiscriminatamente tutti i Number né trasformare ogni operazione in un wrapper. Occorre decidere politica dei risultati non finiti e della precisione fuori dominio, distinta dalle prove Integer già disponibili. La matrice non è una dimostrazione formale di equivalenza.

Stato: 0.89.2 e 0.89.3 integrate con CI verde. Per la distinzione tra semantica implementata, prove, limiti e proposte di politica numerica, vedere [rapporto di consolidamento](consolidation-089.md).


## Annotazioni esplicite dei tipi funzione

Il dogfooding del Knowledge Graph ha motivato l'estensione del parser delle annotazioni. La sintassi è `(T1, T2, ...) -> R`; una tupla vuota indica zero parametri, le frecce sono associative a destra. L'annotazione di un binding ha ancora le parentesi esterne abituali. Non viene introdotta una sintassi di applicazione generica multiparametro: i tipi rappresentano anche callback multiparametro già supportati da fold e sezioni.

```mira
apply twice: value (Number), with: f ((Number) -> Number) -> Number =
  (value >> f) >> f;
double ((Number) -> Number) = {x | x * 2};
result = apply twice: 3, with: double;
```

Il parser riutilizza FunctionType, già impiegato dall'inferenza e dai contratti host; non cambia la regola di compatibilità (invarianza delle firme), non aggiunge wrapper o guardie runtime. Sono possibili annotazioni di parametri, valori, risultati di selettori, binding locali, campi e liste, nonché contratti pubblici e funzioni genericamente annotate. L'inferenza rimane disponibile. Non sono introdotti currying implicito, tipi funzione varianti o grouping generico di tipi. Test positivi e negativi, parità JS/PHP, uguaglianza del codice emesso nel caso dimostrativo e utilizzo reale nella vista Knowledge Graph.

## Alias trasparenti di tipo

`:=` introduce un nome per un tipo esistente, senza creare identità nominale. `::` mantiene la semantica nominale.

```mira
Predicate (T) := (T) -> Boolean;
Number Predicate := Predicate (Number);
positive (Number Predicate) = {x | x > 0};
result = select: [1, 0, 3], with: positive;
```

Gli alias possono essere parametrici e comporsi con funzioni, liste, record, tipi nominali e somme già dichiarate. Un alias di un tipo nominale mantiene l'identità originale, non la cancella. L'ambiente delle dichiarazioni conserva un template sintattico con arità e corpo; TypeParser lo espande con la sostituzione dei parametri già usata dal compilatore. Il checker e gli emitter ricevono soltanto i tipi canonici esistenti. I test confrontano anche il codice emesso con quello dell'annotazione espansa.

Primo incremento: scope piatto (incluse annotazioni locali e file legacy importati); dichiarazioni prima dell'uso nelle firme, nessun alias ricorsivo o forward, esportazione/import logico nei moduli rinviati e rifiutati esplicitamente. Il report dei tipi mostra l'espansione canonica: conservare l'alias nel report di Studio e nella diagnostica è un miglioramento distinto. Nessuna modifica alle regole nominali o alla compatibilità dei tipi funzione. Le firme separate restano un incremento successivo.

## Firme separate dall'implementazione

Il selettore identifica la funzione, i nomi dei parametri appartengono al corpo. La dichiarazione separata usa la stessa notazione delle firme pubbliche dei moduli.

```mira
Transformation (A, B) := (A) -> B;

apply twice (T): with: ::
  (T, Transformation (T, T)) -> T;

apply twice: value, with: f =
  (value >> f) >> f;

result = apply twice: 3, with: {x | x * 2};
```

Una firma può precedere o seguire la definizione nello stesso file piatto. Le dichiarazioni dei tipi usati dalla firma devono precedere la firma, come per le annotazioni inline. Si possono indicare i parametri di tipo sul primo segmento del selettore; è possibile anche usare un alias trasparente per l'intero tipo funzione, per esempio `identity (T): :: Transformation (T,T);`. Il parser riusa PublicSignature per applicare le annotazioni alla Definition esistente, senza creare un simbolo eseguibile e senza marcare la funzione come esportata. Il checker e i backend restano invariati. Le annotazioni inline eventualmente presenti devono coincidere con la firma separata. Sono errori firme duplicate, corpi mancanti o duplicati, arità incompatibile e conflitti di annotazione. In questo incremento sono supportati soltanto selettori di funzioni in file piatti, non firme separate di valori, né dichiarazioni attraverso file distinti, né nuove forme nelle implementazioni di moduli logici. Le interfacce pubbliche mantengono le regole esistenti. Il catalogo e i test confrontano l'emissione checked JS/PHP con la forma inline.

## Alias nei moduli

`:=` è ammesso sia nella sezione interface (alias pubblico) sia nella implementation (alias privato). Gli alias pubblici sono importabili selettivamente, anche con rinomina, o tramite wildcard; un modulo facade può riesportarli. Le firme pubbliche possono usare gli alias nelle annotazioni, comprese quelle parametriche. I contratti indipendenti condividono lo stesso elaboratore. Gli alias non vengono registrati come tipi nominali: ogni modulo ha un ambiente di template separato e l'espansione mantiene le identità nominali eventualmente contenute nel corpo. Un alias pubblico non può rendere visibile un tipo privato; la verifica di visibilità opera sul tipo espanso.

Il report `--interfaces` aggiunge `surface.aliases` soltanto se il modulo espone alias, con nome, arità e schema canonico del corpo; il fingerprint include questa parte dell'API. Gli indici delle variabili rispettano l'ordine dichiarato anche se il corpo riordina o non usa un parametro. Il trace di Studio aggiunge `typeAliases` senza fabbricare identità nominali. Le rappresentazioni precedenti rimangono invariate per i moduli senza alias. Nessun nuovo nodo Type e nessun cambiamento ai backend. Le firme separate nelle implementazioni e l'alias che nomina l'intera firma sono oggetto dell'incremento dedicato.

## Firme separate nelle implementazioni modulari

La forma `selector: :: (T) -> R;` è ammessa anche nel corpo di un modulo,
compresa la forma con un alias importato. La firma e il corpo devono
appartenere alla stessa unità sorgente. L'annotazione non esporta il
selettore: l'interface rimane l'unica sede delle decisioni di visibilità.
Se l'interface specifica anche una firma, deve coincidere con quella
dell'implementazione. Le firme di valori separate rimangono fuori
dall'incremento. L'esempio `examples/functional-types/App.mira` e i test
differenziali JS/PHP utilizzano il modulo comune `Functional / Types`
e confrontano l'emissione con le annotazioni espanse.

## Callback GUI come alias trasparenti

La libreria canonica `lib/gui.mira` dichiara due alias senza aggiungere
costruttori o wrapper runtime:

```mira
Transition (S) := (S) -> S;
Binding (S, V) := (S, V) -> S;
```

`Transition` rappresenta il callback di un pulsante con update;
`Binding` rappresenta il callback dei controlli che ricevono un nuovo
valore (Text per input/select/tabs, Boolean per checkbox/toggle, Number
per slider/stepper). Entrambi restituiscono lo stesso tipo di stato.
Non introducono nuove identità, non cambiano l'ABI dei descrittori e
non sostituiscono la verifica contestuale del proprietario dello stato.
Il tipo interno opaco #GUI.View resta inaccessibile come normale record:
non viene introdotto un alias View artificiale, né un Validator senza
un concreto contratto di validazione condiviso.

L'esempio interattivo del catalogo GUI checked, **Transizioni e binding
tipizzati**, condivide tre callback nominati tra costruzione dei
descrittori ed esecuzione. Le firme espanse devono produrre lo stesso
codice JS/PHP. I test esercitano gli eventi DOM, la conservazione dei
controlli e le transizioni dei descrittori anche in PHP, senza DOM.
Il prefisso eseguibile della libreria rimane identico; il fingerprint
verifica la nuova libreria completa e conserva la compatibilità con
la versione precedente esatta. Nessun indebolimento della protezione
contro descrittori contraffatti.

## Annotazioni esplicite delle viste GUI

`View (S)` è il nome sorgente dell'identità opaca già esistente
`#GUI.View`; `No State` è il nome sorgente di `#GUI.NoState`, il
marcatore della radice senza proprietario di stato. Non sono
dichiarazioni nominali aggiuntive né alias di record. Il parser
risolve questi due nomi come fallback dopo le dichiarazioni
lessicali, per non rendere incompatibili programmi che usano già
View o No State come nomi di tipi. Non è necessaria una nuova
rappresentazione semantica né una modifica ai backend o al runtime.

```mira
View Factory (S) := (S) -> View (S);

wrap (S): :: (View (S)) -> View (S);
wrap: child = column: [child];

counter: n (Number) -> View (Number) =
  wrap: (button: "+1", update: {old | old + 1});

app (View (No State)) = state: 0, view: (counter: _);
render app;
```

Il tipo si usa in firme inline, separate, alias parametrici e
interfacce modulari. La libreria GUI verificata rimane l'unica
sorgente ordinaria dei costruttori fidati. Una annotazione non
permette di convertire un record in vista, proiettare i campi
opachi, cambiare il tipo di stato o usare una transizione alla
radice. L'annotazione di un parametro generico non aggiunge da sola
la garanzia di un proprietario di stato: i componenti generici che
creano binding devono ancora usare l'inferenza o un tipo di stato
concreto. I report conservano i nomi canonici #GUI.View e
#GUI.NoState; il sistema GUI legacy resta piatto e non viene
migrato a moduli da questo incremento. Il catalogo aggiorna
l'esempio Transizioni e binding tipizzati con firme esplicite.


## Firme host polimorfe esplicite

Il codec accetta una quantificazione universale esterna solo sulle firme di callable e selector, per esempio `{"forall":["a"],"parameters":[{"var":"a"}],"result":{"var":"a"}}`. Le occorrenze della stessa variabile condividono il tipo nella singola firma; ogni riferimento o chiamata istanzia variabili fresche con l'inferenza esistente. I template usano identificatori negativi, distinti dagli ID non negativi del checker, e non vengono unificati direttamente. I manifest monomorfi restano validi. Niente Dynamic, riflessione o nuove rappresentazioni runtime; quantificazione annidata, tipi di ordine superiore polimorfi e vincoli sui parametri del manifest non sono introdotti. I valori host generici non sono ammessi. Le firme restano promesse del provider, non prove del comportamento host. Test su variabili condivise, istanziazione indipendente, callback, input invalidi e JS/PHP.


<a id="compatibilita-numerica-pr258"></a>

## Compatibilità numerica nell'uguaglianza — PR #258 (3 dicembre 2026)

Stato: implementata e integrata in main, [PR #258](https://github.com/Spyryto/Mira/pull/258), commit di merge [2b945a3](https://github.com/Spyryto/Mira/commit/2b945a3de017bcd176eb84c5e2a7e5b41c3152c1), nella linea 0.108. Nessun nuovo numero di versione attribuito alla correzione.

### Problema e riproduzione

```mira
empty: items = (length of: items) == 0;
a = empty: [];
b = empty: [1];
```

Risultati attesi: a = true, b = false; entrambi Boolean. `length of:`
restituisce Integer, mentre il letterale 0 ha tipo Number. Prima della
correzione il confronto falliva perché l'unificazione richiede tipi
compatibili per identità, non semplicemente domini numerici comuni.

### Tre relazioni distinte

| Relazione | Responsabilità | Integer e Number |
| --- | --- | --- |
| unify | Risoluzione di variabili e uguaglianza dei tipi | Non unificabili come due tipi concreti distinti |
| accept | Compatibilità direzionale nei confini tipizzati | Integer accettato come Number; non il contrario in generale |
| comparableScalars | Compatibilità degli operandi di == e != | Ammessi simmetricamente |

L'eventuale costruzione annotata di Integer a partire da Number richiede
le prove o le guardie già previste; la comparabilità non costituisce una
conversione o una prova di integrità.

```mira
count (Integer) = 2;
amount (Number) = 2.0;
same = count == amount;
reverse = amount == count;
different = count != 2.5;
fraction = 2.5 == count;
```

| Espressione | Esito |
| --- | --- |
| same, reverse | true |
| different | true |
| fraction | false |
| count == "2" | Errore di tipo |
| false != count | Errore di tipo |
| [count, 2] | Errore nella PR #258 storica; [Number] nel candidato N2 |
| Meters == Seconds (valori di identità nominali distinte) | Errore di tipo |

Nella PR #258 storica la lista era volutamente omogenea; il confronto non modificava la sua inferenza. Il candidato N2 introduce una relazione distinta di tipo comune, descritta sotto.
Non si usa la rappresentazione sottostante per cancellare identità nominali.
Anche il confronto tra un nominale numerico e un primitivo resta soggetto
alla precedente regola di unificazione.

### Implementazione ed emissione

In [TypeChecker.hx](../src/mira/types/TypeChecker.hx), binary invoca
comparableScalars per == e !=. Il helper esamina i tipi dopo prune:
solo la coppia IntegerType/NumberType (nei due ordini) evita unify;
tutti gli altri casi seguono unify e requireScalarEq come prima.
Il predicato resta un vincolo statico chiuso, senza dizionari runtime.
Binary e OperatorSection condividono la regola. Le informazioni di emissione
già registrate in comparisonInputs vengono risolte dopo l'inferenza.

JS conserva ===/!==, PHP checked usa il confronto numerico nativo per i
tipi noti e conserva il fallback scalare precedente nei corpi polimorfici.
Non vengono aggiunti cast, guardie, wrapper, nodi AST, dipendenze o nuovi
percorsi negli emitter. Nessun nuovo lavoro runtime introdotto dalla
correzione; non è stato eseguito un microbenchmark isolato del checker.

### Inferenza e limiti deliberati

I letterali numerici non annotati, compresi 0 e 42, mantengono Number.
La policy della 0.53 conserva separatamente i fatti di intervallo e
integrità; cambiarla globalmente altererebbe firme e inferenza di liste,
record e funzioni. Non è stato introdotto un nuovo algoritmo di inferenza
contestuale, di join numerico, di widening o di vincoli tra coppie generiche.

Per esempio la firma inferita di `same: a, as: b = a == b;` resta
`('a, 'a) -> Boolean where 'a: ScalarEq`. Le applicazioni passano
attraverso le regole direzionali esistenti: non si garantisce che una
funzione generica accetti sempre tipi misti in entrambi gli ordini.
La compatibilità simmetrica documentata riguarda gli operatori quando i
due tipi primitivi sono noti. Nessun nuovo narrowing da == o !=, nessuna
uguaglianza strutturale e nessuna nuova politica per NaN/overflow.

### Verifica e riproducibilità

La regressione in [test/types.test.mjs](../test/types.test.mjs), test
"scalar equality: primitive Integer and Number are comparable without
unifying types", controlla i tipi, la lunghezza di liste vuote/non vuote,
entrambi gli ordini, sezioni, parametri annotati, decimali, errori nominali,
testo/Boolean e invarianti delle liste/chiamate. Esegue il programma
generato su Node e PHP, in checked e checked + tree shaking, confrontando
11 risultati booleani attesi.

CI della PR #258, prima del merge: cinque workflow conclusi con successo:

| Workflow | Evidenza |
| --- | --- |
| Compilatore Haxe, test e timing | [Run 47094552104](https://github.com/Spyryto/Mira/actions/runs/47094552104) |
| Mira Studio PWA | [Run 47094552125](https://github.com/Spyryto/Mira/actions/runs/47094552125) |
| Full-stack | [Run 47094552135](https://github.com/Spyryto/Mira/actions/runs/47094552135) |
| Performance e knowledge profiling | [Run 47094552181](https://github.com/Spyryto/Mira/actions/runs/47094552181) |
| SDK | [Run 47094552237](https://github.com/Spyryto/Mira/actions/runs/47094552237) |

Per riprodurre: `npm run build` e
`node --test --test-name-pattern="primitive Integer and Number" test/types.test.mjs`.
In Studio: Laboratorio tipi, esempio di cardinalità, Controlla tipi;
Compila checked JS/PHP per ispezionare l'emissione. Il notebook della
PWA include questo documento. La CI verde della PR non equivale da sola
a una verifica della pubblicazione Pages o a una prova formale generale.


## Specializzazione delle proiezioni di record freschi (sperimentale)

Il compilatore checked riusa la mappa `provenPresence` già introdotta
per i campi opzionali. Ora può emettere direttamente anche una proiezione
di un campo obbligatorio quando la presenza fisica è garantita da una
costruzione fresca, senza affidarsi alla sola firma del tipo.

```mira
value = ({a: 42, b: 0}) ~ a;
choose: flag (Boolean) =
  (if (flag) then {a: 1} else {a: 2}) ~ a;
local = () >> {| r = {a: 7}; r ~ a};
```

Per le costruzioni fresche dirette, i rami che costruiscono entrambi il
campo e la proiezione immediatamente successiva a un binding locale
fresco, l'emettitore usa l'indicizzazione nativa, una sola valutazione
del ricevente e nessuna nuova closure/guardia. Non si eliminano le
espressioni degli altri campi del record: possono avere effetti.

```mira
read: r ({a: Number}) -> Number = r ~ a;
```

La funzione sopra mantiene il controllo runtime: un parametro tipizzato
non dimostra che un chiamante esterno rispetti l'ABI. Rimangono anche
le guardie per risultati di chiamate, valori globali, alias non provati,
closure e accessi dopo un possibile effetto, per questa nuova
ottimizzazione dei campi obbligatori. Non si cambia la precedente
politica dei campi opzionali. Unchecked resta invariato. Nessuna nuova
sintassi, inferenza interprocedurale o eliminazione di allocazioni.
I test confrontano JS/PHP checked e unchecked, dimensioni del codice,
ordine/numero di valutazioni dei campi, conservazione delle guardie
e mutazione attraverso host JS. CI e benchmark temporale ancora da
validare.


## Specializzazione dei rami match chiusi

Per il solo codice checked, se tutti i rami sono blocchi a espressione
singola, senza riferimenti lessicali liberi e con zero o un parametro,
SourceEmitter emette direttamente i rami del dispatcher. Una funzione
immediatamente invocata valuta il discriminante una sola volta; i
parametri del payload sono binding locali. Non alloca le closure dei
singoli handler. Si conservano i predicati per tag, encoding scalare,
payload nativo e proiezioni opzionali fuse, nonché l'errore per tag
sconosciuti. Rimangono le guardie del corpo, l'ordine degli effetti e
l'esecuzione di un solo ramo. I blocchi con catture o istruzioni
mantengono il percorso precedente per preservare le semantiche di
cattura PHP e JS; unchecked non cambia. Nessuna nuova sintassi o nodo AST.

I test verificano codice emesso, dimensione del fixture, parità
checked/unchecked, payload, optional, encoding scalare, effetti,
catture, blocchi a più istruzioni e tag sconosciuti. L'ottimizzazione
non implica un miglioramento prestazionale universale; CI e misure
della nuova revisione ancora da validare.


### Estensione ai rami con catture

La prima specializzazione (#305, run 47556041444, tutti i workflow verdi)
non raggiungeva i match di Soil Storage: per tutte le varianti 11877 byte JS,
17570 byte PHP, 16 riferimenti a handler e 6 siti di guardia. Il confronto
corrente estende i rami a espressione singola anche alle catture lessicali.
JS usa la cattura lessicale del dispatcher; PHP passa le variabili libere
come argomenti dopo il discriminante, rispettando la precedente cattura
per valore. Binding di payload locale, shadowing e closure restituite
restano validi; possibili collisioni native e Steps conservano il fallback.
Non cambia la rappresentazione delle somme o la validazione dei tag.
Il nuovo test dogfood richiede meno riferimenti agli handler di Storage
e mantiene il conteggio delle guardie sui campi; SHA-256 rende verificabile
la differenza di codice. Nessuna soglia temporale, risultati da validare.


## Abbassamento dei blocchi immediati in coda (sperimentale)

Solo nelle funzioni nominate checked, un Apply di un Block senza parametri
con Steps in posizione di ritorno può diventare direttamente istruzioni
e return, anche nei rami di Conditional. Si riusa expression per ogni
inizializzatore, effetto e valore finale: nessun nuovo nodo AST, nessun
riordino di argomenti o operandi. Guardie sul blocco/applicazione/condizionale
e collisioni native conservano il fallback. PHP limita il pass a catture
dei parametri della funzione: le catture globali della closure precedente
sono per valore e un host potrebbe mutare il globale durante il blocco.
JS mantiene la semantica lessicale; non si appiattiscono blocchi in
posizione arbitraria. Le closure restituite mantengono i binding locali.
Unchecked resta invariato. Il benchmark Storage aggiunge la revisione
fb762e0 (prima del pass); richiede una differenza nel codice JS reale,
non una soglia di velocità. CI ancora da validare.


### Snapshot dei globali PHP in coda

Nel run 47564466477, Studio ha pubblicato il benchmark della prima
versione del lowering: JS 11548 → 11544 byte, PHP hash e dimensione
identici (17465 byte). Il test compiler ha rifiutato il fixture con
shadowing locale vietato; corretto come test negativo, non cambiata
la grammatica. L'estensione successiva preserva la cattura per valore
anche per globali PHP: legge in ordine di scope i valori catturati
prima di eseguire gli effetti, poi usa unset sul binding locale
importato e riassegna la copia. I temporanei usano il prefisso
riservato. Non modifica il globale, né espone la copia fuori dalla
funzione salvo closure effettivamente restituite. Solo percorsi di
ritorno: nessun accesso successivo al vecchio alias. Mantiene il
fallback per collisioni native, host sentinel e guardie. Test host
muta il globale durante il blocco e controlla sia valore catturato
sia globale aggiornato; test di closure restituita. Richiede
differenze di hash nel benchmark Storage JS e PHP, senza togliere
guardie né imporre miglioramenti temporali. Nuova CI da verificare.


## Inoltro esatto post-check e potatura (sperimentale)

Il run 47566133523 è verde 5/5: JS 11548 → 11544 byte, PHP 17465 →
18019 byte; tempo sostanzialmente simile, nessun vantaggio dimostrato
dalle copie PHP. Il nuovo pass Forwarders opera solo dopo il checking,
prima del tree shaker. Candidati: funzioni di moduli importati che
inoltrano esattamente tutti i parametri in ordine a un HostCall o Call
risolto, senza guardie sulla definizione o sui suoi argomenti; esclusi
extern, GUI primitive, scalar constructors, builtin e cicli.
Solo i call site con letterali/nome lessicale senza guardia vengono
riscritti: non anticipare il dispatch rispetto a una valutazione con
effetti, non spostare letture globali. Le section e i call site non
eleggibili mantengono le definizioni. La riscrittura conserva le quattro
mappe di prove dell'emettitore; il tree shaker rimuove solo le funzioni
non più raggiungibili. Nessuna autorizzazione host aggiuntiva: si
riutilizzano i binding risolti e verificati nel modulo originario.
Il benchmark Storage include una variante prima del pass e richiede
una differenza negli hash, nessuna soglia temporale. CI da verificare.


### Inoltri di callable host

La prima CI del pass (dd87880, run Studio 47570024486) ha fallito il controllo dogfood: hash Storage JS identico al baseline. Le primitive Text più usate, valid scalar text e utf8 bytes, sono callable host (Apply(HostRef, argument)), non HostCall di un selettore. Forwarders ora riconosce questa forma, preserva l'Apply e risolve le catene verso il callable. Gli argomenti devono comunque essere lessicali o letterali privi di guardie. I test verificano il provider reale, la sostituzione del callable durante un argomento con effetti (il dispatch deve restare successivo), e il rifiuto di accesso diretto dal sorgente di un modulo non autorizzato. Il test Storage resta obbligatorio. Nuova CI da verificare.


### Composizioni unarie di extern

La revisione 89b654b (CI 5/5 verde) riconosce gli inoltri a callable host; la preview con le nuove cifre non era ancora verificata al momento del nuovo incremento. Forwarders ora riconosce anche un template di due Call a extern risolti, outer(inner(x)), in un modulo importato. Il parametro compare una volta; si escludono guardie sui nodi del template, parametri multipli, callback e altre forme. I call site restano limitati a letterali e nomi lessicali privi di guardie, senza espandere codice nativo o alterare il controllo dei tipi. I nodi nuovi ricevono le prove del call site; non si perde alcuna prova intermedia perché il template è solo Call/Name senza guardie. TreeShaker conserva le due funzioni native e ogni wrapper ancora usato. Il benchmark Text include una variante prima del pass con gli stessi input e controlli, nello stesso runner. La CI verifica che i tre wrapper reali spariscano, oltre alla parità e alla validazione negativa. Nessun gate temporale, nuova CI da verificare.


### Prima specializzazione di espressioni native PHP

Run 47571004830, CI 5/5 verde: le composizioni riducono JS 5968 → 5500 byte, PHP 6257 → 5783; mediane JS 1375 → 1373 ns (nativo 1378), PHP 11147 → 10351 ns (nativo 10985). Nessuna generalizzazione oltre il carico. Il prossimo pass riconosce unicamente l'extern expression PHP esatto strlen($parametro), una forma unaria con builtin non sostituibile, senza riscrivere il testo nativo. Una ObjectMap di emissione per compilazione collega Call al builtin; conserva l'AST originale e le prove, ignora l'arco soltanto nella reachability checked con tree shaking, mantiene section e root. L'argomento è valutato una sola volta prima della funzione; anche un controllo Unicode con effetti resta eseguito. Altre espressioni, body e JS non cambiano. Il benchmark Text aggiunge la revisione 6b10a57 come baseline controllato, con verifica del wrapper reale e parità JS. CI nuova da verificare.


### Builtin Text PHP con ordine di valutazione conservato

Run 47571607117 CI 5/5 verde: strlen diretto PHP 10410 → 10093 ns, 5783 → 5414 byte; JS 5500 byte identici, tempi variabili. Nuovo incremento: quattro forme esatte di expression PHP (tre str_* a due parametri invertiti, preg_split Unicode a un parametro con costanti). Le prime emettono argomenti nominati needle e haystack, nell'ordine originario dei parametri Mira. Non si riordina la valutazione e il primo errore impedisce la valutazione del secondo argomento. Il pattern split usa flag costante; le funzioni native sono qualificate assolutamente. La prova di emissione e la potatura già esistenti vengono riutilizzate. Test positivi e negativi, section, traccia degli effetti e benchmark controllato con baseline 461b160. Nessuna nuova sintassi, JS non cambia. Nuova CI da verificare.

## N2 — tipo comune numerico (candidato)

`joinResults` distingue il tipo comune dall'identità. Liste, rami if e
match con tipi primitivi concreti Integer e Number ammettono la miscela
in entrambi gli ordini e restituiscono Number come tipo comune. Se tutte
le alternative sono Integer, il risultato resta Integer. Nessun cast o
helper runtime nuovo. Le altre combinazioni mantengono l'unificazione;
non si cancellano nominalità o refinement e non si cambia la politica
per i generici. La raccolta dei tipi precede l'unificazione delle
alternative: la suite completa deve verificare eventuali regressioni
dell'inferenza e dell'ordine diagnostico. Append, validate e join
ricorsivo di contenitori restano fuori da N2.

La politica N3 approvata, non implementata in N2, distingue letterali
interi e decimali: 2 inferirà Integer se portabile, 2.0 Number. Due
operandi Integer producono Integer solo con prova di integralità e
portabilità del risultato; quindi 6 / 2 inferirà Integer, 6 / 2.0 e
5 / 2 Number. Nessuna nuova sintassi. Test candidati in types.test.mjs,
parità JS/PHP checked e tree shaking; CI e benchmark da verificare.

## N3 — inferenza numerica lessicale e dimostrativa (candidato separato)

Base N2 01c51572cbf96762c6872e33e302f3bda1fb0858: CI 4/4 verde,
384 test compiler, 85.168 s; build Haxe 514.77 ms. Benchmark transpilazione
8 righe JS mediana 0.273 ms (p95 0.701), PHP 0.259 (0.706);
103 righe JS 3.591 (5.710), PHP 3.632 (4.909).
Misure di CI, non confronto A/B del checker. Studio artifact disponibile;
Pages/Windows saltati, SDK non avviato.

Il candidato N3 inferisce Integer per letterali interi portabili senza
punto, Number per decimali. Per un'espressione aritmetica binaria con
entrambi gli operandi di tipo intero, usa i fatti NumericRange: +, -, *,
divisione con prova di divisibilità, resto puntuale con divisore non zero.
Un risultato fuori dominio o non dimostrato rimane Number. I letterali
decimali non diventano Integer per arrotondamento del parser Float.
Una costruzione esplicita continua a usare le prove/guardie esistenti.
Si propagano intervalli provati per binding interi immutabili locali e
globali nello stesso modulo. Nessuna specializzazione di sezioni o
funzioni generiche irrisolte; nessuna modifica agli emitter.

Cambio intenzionale dell'inferenza, non ancora consolidato. Le golden
storiche che assumono Number e i consumer di record invarianti, somme
generiche, fold, append, API host e Studio richiedono audit e migrazione.
Non allentare unificazione o nominalità per ottenere una CI verde.
Test N3 candidati JS/PHP; benchmark comparativo e pubblicazione non
verificati. N2 resta separato; nessun merge.

## N3a — compatibilità numerica contestuale (candidato)

Il primo N3 c0c33e6 ha 310/385 test riusciti, 75 falliti. Il test
dedicato passa su JS/PHP; Studio e full-stack falliscono sul record
iniziale di examples/soil-http/App.mira (campi Number, letterali Integer).
N2 rimane verde e separato. Dettagli e misure nella PR 391.

Il candidato N3a distingue compatibilità direzionale di forme immutabili
da unificazione. Riusa unifyRecords con controllo direzionale dei campi
comuni e conserva il controllo esatto delle righe e delle identità.
Nessuna conversione Number -> Integer, nessun rebranding nominale,
nessuna varianza di parametri nominali. Per le funzioni il controllo
dei parametri è in direzione inversa e quello del risultato in direzione
diretta, limitatamente alla compatibilità numerica strutturale.
Append usa il dominio numerico comune; fold verifica seme e risultato
rispetto al parametro accumulatore, evitando un accumulatore troppo
stretto. Collect, select e index controllano i callback direzionalmente.
I parametri generici direttamente condivisi, non rigidi e ancora liberi,
possono risolversi a Number per argomenti numerici concreti misti.
Nessun allargamento di una variabile già risolta. Validate usa il join
già presente per i risultati alternativi. Test candidati JS/PHP e negativi.
Restano da verificare regressioni, golden, ABI host e contratti generici
annidati; nessun merge prima di CI verde e review.

## N3b — tipo comune delle forme immutabili (candidato)

N3a c20d0a2: compiler 342/386, 44 falliti contro 75 del primo N3.
I due test numerici mirati passano su JS/PHP. Studio e full-stack
superano il precedente errore di costruzione di Soil HTTP ma falliscono
in Lesson Import, dove un ramo restituisce record con campi Integer
e l'altro campi Number. Il profiling passa. CI e dettagli nella PR 391.

Il candidato N3b riusa il join numerico per append, vincoli diretti
dei generici e risultati alternativi. Estende il join ricorsivo a
liste anonime e record chiusi con gli stessi campi; non allarga
argomenti nominali, non introduce unioni o campi opzionali.
Aggiorna solo alcune golden direttamente obsolete (tipi di letterali,
schemi e ritorni, resto puntuale ora dimostrabile, parametro Integer
che accetta un letterale intero ma non un decimale). Altre golden
e regressioni restano da esaminare. Nessuna nuova sintassi o emissione.
CI, benchmark e preview del candidato da verificare.

## N3c — vincoli numerici condivisi nei callback (candidato)

N3b 6950870: compiler 354/387, 33 falliti, tre test mirati verdi.
Studio e full-stack superano Lesson Import e si fermano nel fixture
GUI di Mira Doc, state iniziale 0 e callback/view con vincolo Number.
Misure CI N3a c20d0a2: build Haxe 409.63 ms, mediane transpile small
JS/PHP 0.318/0.232 ms, medium 3.065/3.109 ms.
N3b: 367.47 ms, small 0.167/0.228, medium 2.155/2.208.
Runner distinti; non prova dell'overhead del checker.

Il candidato N3c raccoglie vincoli numerici concreti per variabili
ancora libere prima dell'accettazione. Posizioni di input del callback
invertono direzione; parametri nominali corrispondenti impongono
identità. Se le evidenze concrete sono miste, cerca Integer oppure
Number che soddisfi tutti i vincoli raccolti. La verifica ordinaria
resta obbligatoria; nessuna varianza di parametri nominali, riscrittura
di variabili risolte o specializzazione di rigidi. Il caso GUI non
richiede cambiare il valore iniziale in 0.0. Restano costruzioni
contestuali di somme generiche, vincoli strutturali più complessi,
audit host e applicativo. Aggiornate golden selezionate con motivazione;
non eliminati test negativi. CI, benchmark e preview da verificare.

## N3d — istanziazione contestuale dei produttori (candidato)

N3c 549254d: compiler 374/388, 14 falliti; quattro test mirati verdi.
Studio build, browser e docs passano; verify-static 308/324, 16 fail.
Full-stack arriva al contratto RPC e fallisce; profiling verde.
Build Haxe 418.85 ms; mediane transpile small JS/PHP 0.307/0.234 ms,
medium 3.046/3.064 ms (runner distinti, non benchmark A/B checked).

N3d prova a propagare il tipo atteso alle chiamate, senza re-inferire
le espressioni. Il contesto nominale corrispondente può fissare Number
per slot freschi del risultato di una chiamata, prima degli argomenti.
Il parametro resta invariato una volta costruito il valore: un nome
di tipo Option(Integer) non soddisfa Option(Number). Contesti di
record/lista propagano il tipo dei componenti senza rebranding.
La validazione di cardinalità usa la compatibilità degli elementi,
non la loro identità esatta. Aggiornate golden selezionate e rese
esplicite alcune firme di valori nominali che devono essere Number.
Non estendere la varianza nominale per ottenere CI verde.
Restano GUI con stato strutturale e RPC, audit e misure; CI del
candidato e preview non ancora verificate.

## N3e — ancore strutturali e stato persistente (candidato)

N3d e716ff6: compiler 386/389, tre fallimenti; cinque test mirati verdi.
Studio verify-static 317/324; build, browser e docs passano.
Full-stack fallisce nel contratto RPC per il reducer Ledger.
Profiling N3d verde: Haxe 377.33 ms, transpile median small JS/PHP
0.186/0.175 ms, medium 2.082/2.203 (runner distinti, non A/B checked).

N3e risolve prima un vincolo strutturale invariante, se il parametro
è ancora libero e condivide altri vincoli. L'ancora di uguaglianza
non cambia la nominalità e il passaggio ordinario verifica comunque
tutti gli argomenti. Append riusa joinResults anche per le forme
immutabili. Il modello persistente Ledger riceve una firma esplicita
per il suo dominio Number (revisioni, identificativi, ore), evitando
che la prima costruzione domini l'intero stato. Il test del grafo
richiede Node Lookup(Integer) per nodi inferiti Integer e verifica
anche che Node Lookup(Number) non sia intercambiabile.
Golden Studio aggiornate solo per i tipi ora inferiti Integer;
test GUI negativi conservati. CI, benchmark e preview N3e da verificare.

## N3f — CI completa e revisione del sistema numerico

Commit 10547e64c3fa63eb11c9da9b777a71fe1635c89f (18 dicembre 2026).
N3e aveva 390/390 test del compilatore e Studio verdi; full-stack 14/15.
Il solo fallimento rimasto era il fixture di estensione dello schema RPC:
`discount: 0` ora inferisce Integer, che il sottoinsieme wire esistente
non supporta. N3f usa `discount: 0.0` per il dominio Number previsto,
e verifica esplicitamente il rifiuto di Integer. Non si aggiunge una
conversione implicita, né si estende il contratto di rete senza la
validazione corrispondente. I limiti dei parametri RPC restano una
policy separata di frontiera.

Attestazioni del candidato N3f:

- [Compilatore, test e tempi](https://github.com/Spyryto/Mira/actions/runs/50304036703).
- [Studio, browser, documentazione e Windows](https://github.com/Spyryto/Mira/actions/runs/50304036796).
- [Full-stack JS/PHP/SQLite](https://github.com/Spyryto/Mira/actions/runs/50304036815).
- [Profiling](https://github.com/Spyryto/Mira/actions/runs/50304037022).

Tutte le quattro workflow completate con successo. Il test CodeMirror
su telefono è inizialmente fallito per timeout durante il completamento
e poi passato al retry senza variazioni di codice. Il candidato ha
[un'anteprima scaricabile](https://github.com/Spyryto/Mira/actions/runs/50304036796/artifacts/17229809113);
la pubblicazione Pages non è verificata. Non è stato eseguito alcun merge.

### Benchmark A/B controllato N2 → N3f

Non confrontiamo le mediane di runner diversi. Usiamo i compiler.js
prodotti realmente dalla CI di N2 01c5157 (artifact 17171357950) e
N3f 10547e6 (artifact 17229971774). Verificato che il compiler.js
N3e è identico a N3f. Bundle: 585825 e 609966 byte (+4,12%).

```sh
node scripts/benchmark-checked-ab.mjs n2/compiler.js n3f/compiler.js > report.json
```

Due contesti VM, stesso processo Node v24.24.0, warm-up, 12 batch per
build/caso/modalità; 100 iterazioni/batch per small, 30 per gli altri.
L'ordine alterna AB/BA. La mediana è calcolata sui tempi medi dei batch,
non su latenze individuali; il p95 è anch'esso relativo ai batch.
Check comprende parsing, checker e serializzazione; compile esegue
anche emissione checked/tree shaking. Nessuna soglia temporale di CI.

| Carico | Modalità | N2 ms | N3f ms | Delta |
| --- | --- | ---: | ---: | ---: |
| 7 righe | check | 1,417 | 1,493 | +5,4% |
| 7 righe | JS | 1,551 | 1,631 | +5,2% |
| 7 righe | PHP | 1,578 | 1,627 | +3,1% |
| 103 righe | check | 6,490 | 7,165 | +10,4% |
| 103 righe | JS | 7,519 | 7,827 | +4,1% |
| 103 righe | PHP | 7,479 | 8,219 | +9,9% |
| 57 righe, record e generici | check | 4,049 | 4,288 | +5,9% |
| 57 righe, record e generici | JS | 5,012 | 5,040 | +0,6% |
| 57 righe, record e generici | PHP | 5,964 | 6,599 | +10,6% |

Replica con lo script archiviato, medesimi hash e carichi: delta check
+0,9%, +2,6%, +13,5%; JS +0,7%, +15,5%, +6,6%; PHP +2,2%, -2,3%, -0,2%.
La dispersione vieta di attribuire ogni differenza temporale al checker.
Misure indicative, non un profilo isolato del risolutore o della memoria.

Codice emesso identico byte per byte in entrambe le sessioni:
JS 234/4124/2938 byte e PHP 206/4835/4764 byte rispettivamente
per i tre carichi. Nessun costo runtime aggiunto da N3 su questi
programmi; non è una garanzia per tutti i programmi. Hash SHA-256
dei bundle (N2, N3f):

```text
bd2c30e2c089b7c8c0e19450343152c31dd31ab2bffffda8c2880e1aae52c8ca
7b9d5fc04663c3f0ef87a1b9877e2ea93b56f7c8cff89ee4eef123b4c620f290
```

### Revisione architetturale: quattro domande distinte

| Operazione | Domanda | Proprietà |
| --- | --- | --- |
| unify | I tipi possono essere identici? | Simmetrica; lega variabili; nominalità invariante |
| accept / acceptNumericShape | Il valore soddisfa il tipo richiesto? | Direzionale; input di funzione contravarianti |
| joinResults | Qual è il tipo comune di alternative immutabili? | Simmetrico sui concreti; non rebrandizza valori |
| NumericRange | Quali proprietà del valore sono dimostrate? | Prova di range e integrità; conservativa |

Questa separazione va mantenuta. NumericRange è già riutilizzato per
refinement e inferenza; gli emitter non devono apprendere una seconda
semantica numerica. Le prove degli estremi portabili, della divisione
esatta e della nominalità sono state ricontrollate anche invocando
il compiler.js del candidato. N3 resta conservativo per incrementi di
Integer non limitati, che possono uscire dal dominio portabile.

Limite riprodotto nella revisione: i vincoli covarianti su una variabile
generica fresca risolvono il dominio numerico comune dei primitivi, ma non
sempre quello delle forme anonime. Con il compiler.js N3f:

```mira
pick (T): a (T), or: b (T) -> T = a;
result = pick: {x: 1}, or: {x: 2.5};
```

Si ottiene un errore expected Integer, got Number. Invertendo gli
argomenti il risultato è {x: Number}. Lo stesso succede con [1] e
[2.5]. È una limitazione d'inferenza, non un aggiramento dimostrato
della sicurezza nominale. Va risolta prima di considerare consolidata
la compatibilità strutturale e generica. La distinzione tra costruzione
contestuale di Some: 2 come Option(Number) e un valore già costruito
Option(Integer) rimane verificata.

Proposta per il prossimo incremento, senza introdurre nuovo runtime:

1. Separare la ricerca del candidato comune, senza mutazioni del
   risolutore, dall'applicazione dei vincoli. Riutilizzarla in joinResults
   e nei vincoli covarianti concordi su variabili fresche; vincoli di
   uguaglianza, contravarianza, rigidi e nominalità restano prioritari.
   Non rendere joinResults un'unificazione permissiva e non chiamare
   speculativamente una funzione che può legare variabili.
2. Unificare il percorso contestuale dei selettori ordinari e di inferCall
   preservando il controllo GUI; lasciare separati i nuclei collection
   già specializzati. Oggi la logica di seedNumericContext e di inferenza
   degli argomenti è duplicata.
3. Profilare e poi ridurre le traversate/allocazioni evitabili:
   constrainNumericArguments raccoglie vincoli anche nelle chiamate senza
   variabili risolvibili; joinResults ricostruisce mappe e liste per le
   forme; la produzione delle prove numeriche può calcolare separatamente
   range portabile e osservazione larga. Una sola classificazione
   del fatto numerico potrebbe evitare ricalcoli senza esporre fatti
   fuori dominio come prove.
4. Test di simmetria delle forme, nominalità, refinement, funzioni
   contravarianti, callback, record aperti e tipi irrisolti. Ripetere
   benchmark A/B e verificare codice generato e sentinelle applicative.

TypeChecker.hx è passato da 1708 a 1946 righe fisiche (esclusa riga
vuota terminale). La crescita non è, da sola, un motivo di riscrittura:
misurare i vantaggi del riuso e conservare diagnostica e correttezza.
Il benchmark è un piccolo harness Node nativo (94 righe) perché misura
due bundle effettivi in contesti VM, senza duplicare alcun algoritmo
Mira. La correzione N3f è soltanto nel fixture/test RPC, nessun nuovo
codice target applicativo.

**Stato:** candidato N3f con CI verde ma review non chiusa, con un limite
riproducibile d'inferenza. Nessun merge. N2 invariato; verificare anche
l'anteprima di un candidato con review chiusa prima dell'integrazione.

## N3g/N3h — join strutturale condiviso e verifica incrementale

N3g 721660c4838b58ae0d21fed0b804b15588307120 ha introdotto la ricerca
del tipo comune nelle chiamate generiche con almeno due vincoli
covarianti. La CI completa ha superato 391 test compiler e le sentinelle,
ma la review ha trovato una regressione: anticipare tutti gli obblighi
di uguaglianza di un join ordinario a prima della loro risoluzione
perdeva l'informazione progressiva su variabili condivise, ad esempio:

```mira
shared narrow: x =
  if (true) then {a: x, b: x} else {a: 1, b: 2.5};
shared wide: x =
  if (true) then {a: x, b: x} else {a: 2.5, b: 1};
```

N3h c8f8bed257aa12280a6971a4c194de46e2f0f333 conserva il comportamento
N3f: rispettivamente (Integer) -> {a: Integer, b: Number} e
(Number) -> {a: Number, b: Number}. I due casi diventano regressioni
esplicite nella suite.

Un solo percorso di visita, joinShape, tratta numeri primitivi,
liste immutabili e record anonimi chiusi con gli stessi campi.
La strategia delle foglie è passata come funzione:

- joinResults: verifica ordinaria, già impegnata, unifica le foglie
  in ordine; può risolvere variabili condivise prima di classificare
  la foglia successiva. Non è un tentativo speculativo.
- covariantJoinCandidate: usa peek e row in sola lettura (nemmeno
  compressione dei binding), controlla uguaglianze già dimostrate con
  sameConcrete e segnala un effettivo ampliamento Integer -> Number.
  Soltanto se il candidato è dimostrato e tutti i vincoli del gruppo
  sono covarianti, lo si applica al binding fresco una volta.
  La verifica ordinaria di ogni argomento resta obbligatoria.

Non si aggiungono conversioni runtime, rebranding, campi opzionali,
record width subtyping o unioni. Le priorità degli ancoraggi invarianti
e il solver primitivo a varianza mista restano invariati. SameConcrete
è una verifica conservativa, non un nuovo risolutore: non apre
rappresentazioni nominali, non unifica tipi parametrici, non inventa
refinement comuni, non sceglie una firma di funzione meno precisa.
Quando non stabilisce un'uguaglianza si rinuncia al candidato e si
mantiene la verifica ordinaria.

### Esempio verificato

```mira
pick (T): a (T), or: b (T) -> T = a;

left  = pick: {x: 1}, or: {x: 2.5};
right = pick: {x: 2.5}, or: {x: 1};
```

Entrambi hanno tipo {x: Number}. La suite verifica anche liste, tre
argomenti, record annidati con foglie Text, nominali, Option(Integer)
e Positive, il tipo originale del valore narrow, confronto con il join
di una lista di alternative, ed esecuzione JS/PHP checked con e senza
tree shaking. Test negativi in entrambi gli ordini: campi diversi,
fratelli nominali, perdita di raffinamento, parametri nominali diversi,
liste eterogenee e firma di funzione incompatibile. Un callback che
richiede Integer non accetta un record con Number.

### Limite esplicito, non ancora risolto

La ricerca del candidato copre forme concrete, non l'intero problema
di inferenza con variabili libere nelle foglie. È ancora riproducibile
un caso asimmetrico con una lista vuota non annotata:

```mira
pick (T): a (T), or: b (T) -> T = a;
r = pick: {x: 1, data: []}, or: {x: 2.5, data: [1]};
```

L'ordine mostrato non viene accettato da N3h; l'ordine inverso inferisce
{data: [Integer], x: Number}. Non è una regressione rispetto a N3f.
Non mascherare questo limite con un legame speculativo o la cancellazione
di vincoli. Un'eventuale estensione dovrà pianificare uguaglianze
irrisolte senza alterare la semantica dei rigidi e dei record aperti.

### Evidenza CI N3h

- [Compilatore e 391/391 test](https://github.com/Spyryto/Mira/actions/runs/50356395371).
- [Studio, browser, documentazione e Windows](https://github.com/Spyryto/Mira/actions/runs/50356395178).
- [Full-stack, 15/15 test](https://github.com/Spyryto/Mira/actions/runs/50356402581).
- [Profiling](https://github.com/Spyryto/Mira/actions/runs/50356395159).

Quattro workflow verdi. [Anteprima Studio scaricabile](https://github.com/Spyryto/Mira/actions/runs/50356395178/artifacts/17254420183).
Pages non verificato. Il ramo N2 rimane immutato e la PR 391 in draft.

### Benchmark A/B N3f → N3h

Stesso harness Node v24.24.0, due contesti VM, warm-up, 12 batch
alternati AB/BA; 1200 invocazioni per small e 360 per gli altri carichi
in ciascuna modalità/build. Estensione del benchmark con 40 chiamate
al generico pick su record annidati in 44 righe (wide-first, accettato
da entrambi i compilatori). L'ordine inverso resta un test di
correttezza, non un confronto prestazionale impossibile con N3f.

Artifact CI N3f 17229971774, N3h 17252478622; compiler.js 609966 →
617048 byte (+1,16%). Hash SHA-256 rispettivamente:

```text
7b9d5fc04663c3f0ef87a1b9877e2ea93b56f7c8cff89ee4eef123b4c620f290
a26143b23246edae10b7948d48509dc591609ec3b750916d90b31d9d0e49a089
```

| Carico | Modalità | N3f ms | N3h ms | Delta |
| --- | --- | ---: | ---: | ---: |
| 7 righe | check | 1,600 | 1,543 | -3,6% |
| 7 righe | js | 1,634 | 1,584 | -3,1% |
| 7 righe | php | 1,683 | 1,611 | -4,3% |
| 103 righe | check | 8,136 | 8,103 | -0,4% |
| 103 righe | js | 10,082 | 10,264 | +1,8% |
| 103 righe | php | 9,076 | 9,061 | -0,2% |
| 57 righe | check | 5,434 | 5,315 | -2,2% |
| 57 righe | js | 5,918 | 6,113 | +3,3% |
| 57 righe | php | 5,793 | 5,714 | -1,4% |
| 44 righe / 40 chiamate | check | 4,699 | 5,496 | +17,0% |
| 44 righe / 40 chiamate | js | 5,314 | 6,279 | +18,2% |
| 44 righe / 40 chiamate | php | 5,378 | 6,141 | +14,2% |

Output identico byte per byte in tutti i carichi, anche nei report
dei tipi: JS 234/4124/2938/2063 byte e PHP 206/4835/4764/2444 byte.
I tre carichi precedenti non mostrano un peggioramento sistematico;
il carico mirato segnala invece un overhead di circa 17% nel check,
18% in compile JS e 14% in compile PHP. Una sessione, mediane dei
batch, non un profilo isolato di CPU o allocazioni; nessuna soglia
automatica. L'aumento è nel compilatore, non nel codice emesso da
questi programmi.

La prossima ottimizzazione deve misurare la visita e la prova
sameConcrete, evitando ricalcoli e mappe quando possibile senza perdere
la verifica. La verifica di identità conservativa condivide oggi
parte della casistica di unify: mantenere l'uguaglianza canonica coerente,
senza confondere prova read-only e azione di risoluzione.

Scope: TypeChecker.hx 1946 → 2029 righe fisiche (esclusa riga terminale);
nessuna modifica a sorgenti Mira applicativi, emitter o runtime JS/PHP.
Il test aggiunge casi Mira in un harness esistente; lo script di misura
Node passa da 94 a 105 righe. Non riscrivere il runtime per ottimizzare
un lavoro interamente statico.

**Stato:** CI N3h verde, correzione concreta verificata e regressioni
N3g ripristinate. Review non chiusa sul caso con foglie irrisolte e
sul costo della nuova ricerca; nessun merge.


## N3i — evidenza locale per foglie flessibili e profilo del join

Commit verificato de506c39fba6c1f7aa051c2355e30eeb78ead60a.
Risolto il limite riprodotto nella sezione N3h per forme chiuse
con foglie flessibili. Con il selettore già esistente:

```mira
pick (T): a (T), or: b (T) -> T = a;

left = pick: {x: 1, data: []}, or: {x: 2.5, data: [1]};
right = pick: {x: 2.5, data: [1]}, or: {x: 1, data: []};
```

Entrambi i risultati hanno tipo {data: [Integer], x: Number}.
Non si convertono i dati: la lista vuota rimane vuota. Due liste
vuote senza altre evidenze mantengono un elemento generico.
Sono verificati anche liste annidate, variabili condivise fra
campi, alias fra parametri e ancoraggi coerenti nei due ordini.

### Evidenza prima dell'impegno

- joinShape rimane la visita condivisa: numeri primitivi, liste
  immutabili e record anonimi chiusi con gli stessi campi.
- La strategia covariantJoinCandidate raccoglie in una mappa
  locale, creata solo se necessaria, alias e ancoraggi delle
  variabili flessibili. Gli alias fra variabili usano un rappresentante
  deterministico (ID minore); gli ancoraggi devono essere concreti e
  identici secondo sameConcrete. La mappa non è la sostituzione del
  solver e non modifica binding, row restrictions o fatti di prova.
- Soltanto in presenza di un ampliamento numerico effettivo e di
  evidenze coerenti viene materializzato il candidato delle forme
  chiuse; la normale applicazione del vincolo alla variabile radice
  e la verifica di tutti gli argomenti rimangono obbligatorie.
- Non sono flessibili la radice stessa, i rigidi e le variabili
  con restrizioni di riga, scalarEq o guiState. Non si apre una
  rappresentazione nominale, non si modifica un argomento
  invariante, non si sintetizzano un refinement o una firma
  contravariante. Ancoraggi incompatibili fanno rinunciare al
  candidato. Le altre forme e i gruppi di varianza mista restano
  affidati al solver ordinario.

Questo non è un risolutore generale dei vincoli strutturali:
ad esempio due ancoraggi distinti della medesima variabile,
anche se Integer e Number sono compatibili direzionalmente,
non costituiscono una prova di uguaglianza. Non sono garantiti
join di record aperti o foglie parzialmente risolte all'interno di
argomenti nominali invarianti. La rinuncia è conservativa;
non promettere completezza o simmetria globale dell'inferenza.
La policy di joinResults ordinario, incluso l'ordine delle
risoluzioni condivise preservato da N3h, non cambia.

### Ottimizzazione guidata dal profilo

La prima misura CPU di N3h ha mostrato attività significativa
nella costruzione delle mappe di riga. N3i usa le mappe di record
direttamente chiusi in sola lettura dove il chiamante non le edita;
la variante di row che serve ai chiamanti mutanti continua a
copiare. joinShape evita due classificazioni/allocazioni
intermedie, scegliendo la forma dal primo elemento e verificando
poi tutte le alternative; numericCommon segnala l'ampliamento
nel passaggio già necessario.

Profilazione Node --cpu-prof, stesso sorgente di 44 righe e
40 chiamate, 100 invocazioni di warm-up e 500 di check misurate.
Replica N3h e N3i in processi distinti sullo stesso ambiente;
hitCount aggregato per nome di funzione (campioni, non tempi esclusivi
perfetti né conteggi di allocazioni):

| Funzione | N3h | N3i |
| --- | ---: | ---: |
| row | 334 | 171 |
| haxe_ds_StringMap | 162 | 118 |
| unifyRecords | 171 | 162 |
| joinShape | 80 | 67 |
| Campioni totali | 3195 | 3074 |

La riduzione della quota di campioni di row (10,5% -> 5,6%)
è coerente con la rimozione delle copie; non è una dimostrazione
della causalità di ogni cambiamento temporale. Non è stato misurato
l'heap. Lo script riproducibile è scripts/profile-checked-shared.cjs.

```sh
node --cpu-prof scripts/profile-checked-shared.cjs baseline/compiler.js
node --cpu-prof scripts/profile-checked-shared.cjs candidate/compiler.js
```

### Benchmark A/B N3h -> N3i

Medesimo ambiente Node v24.24.0, due contesti VM e ordine alternato
AB/BA. Warm-up e 12 batch per ogni build/modalità (1200 invocazioni
small, 360 altre). Mediane delle medie dei batch, millisecondi.
Bundle effettivi Studio CI: N3h artifact 17252478622 e N3i artifact
17263254444; 617048 -> 621260 byte (+0,68%). SHA-256:

```text
a26143b23246edae10b7948d48509dc591609ec3b750916d90b31d9d0e49a089
7d99d4cd2774c14a81e9c63238726d65257465743209e767b221820b722dd7c3
```

Lo script scripts/benchmark-checked-ab.mjs aggiunge il carico
wide-first con 40 record contenenti liste vuote anonime: così
il sorgente è accettato anche da N3h. L'ordine precedentemente
rifiutato si verifica nei test, non nel confronto temporale.

| Carico | Modalità | N3h ms | N3i ms | Delta |
| --- | --- | ---: | ---: | ---: |
| 7 righe | check | 1,550 | 1,506 | -2,8% |
| 7 righe | js | 1,660 | 1,626 | -2,1% |
| 7 righe | php | 1,633 | 1,664 | +1,9% |
| 103 righe | check | 7,054 | 6,947 | -1,5% |
| 103 righe | js | 8,286 | 8,452 | +2,0% |
| 103 righe | php | 8,319 | 8,211 | -1,3% |
| 57 righe | check | 4,662 | 4,620 | -0,9% |
| 57 righe | js | 5,427 | 5,479 | +1,0% |
| 57 righe | php | 5,591 | 5,963 | +6,6% |
| 44 righe / 40 chiamate | check | 5,735 | 5,200 | -9,3% |
| 44 righe / 40 chiamate | js | 6,027 | 5,807 | -3,7% |
| 44 righe / 40 chiamate | php | 5,628 | 5,417 | -3,7% |
| 43 righe / 40 chiamate, foglie libere | check | 3,960 | 4,190 | +5,8% |
| 43 righe / 40 chiamate, foglie libere | js | 4,404 | 4,332 | -1,6% |
| 43 righe / 40 chiamate, foglie libere | php | 4,522 | 4,349 | -3,8% |

Il carico shared recupera una parte del costo della precedente
estensione (check -9,3%, JS -3,7%, PHP -3,7% rispetto a N3h);
il carico flexible ha check +5,8%, ma emissione checked JS/PHP
-1,6% e -3,8%. Gli altri casi variano tra -2,8% e +6,6%.
Sessione singola: non confrontare direttamente i millisecondi con
i runner delle fasi precedenti, non attribuire le variazioni minori
al solo join e non proclamare recuperato tutto l'overhead N3f.
Non si introduce una soglia di CI.

Tutti e 15 gli output (check, JS, PHP per cinque carichi) sono
identici byte per byte. Dimensioni JS 234/4124/2938/2063/2597
e PHP 206/4835/4764/2444/3082 byte. Nessun costo runtime aggiunto
nei programmi misurati; tempi di esecuzione dei programmi
e allocazioni non misurati. Il benchmark misura il compilatore
Studio JS che controlla ed emette per entrambi i target, non
l'esecuzione di PHP: la parità di esecuzione è verificata dai test CI.

### Verifiche e decisione

- [Compilatore, 392/392 test](https://github.com/Spyryto/Mira/actions/runs/50381598230).
- [Full-stack, 15/15 test JS/PHP/SQLite](https://github.com/Spyryto/Mira/actions/runs/50381598220).
- [Studio, browser, documentazione e Windows](https://github.com/Spyryto/Mira/actions/runs/50381598241).
- [Profiling CI](https://github.com/Spyryto/Mira/actions/runs/50381598248).

Quattro workflow verdi per il commit di codice N3i. La nuova regressione
controlla esecuzione JS/PHP checked con e senza tree shaking
(output [1,2.5,0,1,0,4]), alias e ancoraggi in entrambi gli ordini,
rigidi, ancoraggi incompatibili e campi diversi. I precedenti test
di nominalità, refinement e contravarianza rimangono presenti.
[Anteprima scaricabile](https://github.com/Spyryto/Mira/actions/runs/50381598241/artifacts/17263949287);
deployment Pages non verificato (job deploy saltato).
Scope: TypeChecker.hx 2029 -> 2092 righe fisiche, nessun cambiamento
in sorgenti Mira applicativi, emitter o runtime JS/PHP. Harness Node
per misurare i bundle reali; nessun algoritmo Mira portato in JavaScript.

**Stato:** candidato N3i verificato; PR 391 ancora in draft.
Il limite riprodotto N3h è risolto, il costo del join concreto ridotto.
Non estendere automaticamente questa ricerca a un solver completo:
chiudere la review del perimetro attuale, con i limiti sopra documentati,
prima di decidere eventuali ulteriori incrementi. Nessun merge.


## Review N3 — confronto N2 e compatibilità applicativa (21 dicembre 2026)

Revisione del ramo candidato PR 391, base N2 01c51572cbf96762c6872e33e302f3bda1fb0858
(PR 389, ancora aperta e non integrata). Head verificato
ed56e36026253a531472d8e5b04d71688a6941a2; 14 commit sopra N2, nessun
commit mancante dalla base nel confronto. Non è una verifica su main.

### Gate applicativo della revisione ed56e36

- [Compilatore, 392/392](https://github.com/Spyryto/Mira/actions/runs/50896651440):
  inclusi limiti numerici portabili, negative test per nominalità,
  refinement e contravarianza, esecuzione JS/PHP checked con tree shaking.
- [Full-stack, 15/15](https://github.com/Spyryto/Mira/actions/runs/50896651481):
  Ledger reale con Chromium, JS/PHP e SQLite; app relazionale con
  join, aggregazioni, persistenza fra processi e RPC su HTTP;
  generazione contratti e registry; rifiuto dei tipi wire non supportati.
- [Studio, verify-static 324/324, browser, docs e Windows](https://github.com/Spyryto/Mira/actions/runs/50896651439):
  Ledger locale con reload, JSON corrotto ed errori di scrittura,
  provider Storage Browser/Files, Lesson Import, HTTP Lab con esiti
  tipizzati e cancellazione, effect scheduler e renderer, artefatti
  Studio e documentazione. Valgono gli scenari effettivamente esercitati;
  non si afferma copertura generale di ogni app o ciclo di vita.
- [Profiling](https://github.com/Spyryto/Mira/actions/runs/50896651465):
  workflow completata con successo.

Quattro workflow verdi. [Studio PWA scaricabile della revisione](https://github.com/Spyryto/Mira/actions/runs/50896651439/artifacts/17480260032);
pubblicazione artifact riuscita, deploy Pages saltato. La prova
riguarda ed56e36, non un commit di documentazione successivo.

### Confronto diretto N2 -> N3, senza concatenare benchmark diversi

Bundle effettivi della CI: N2 artifact 17171357950, N3 ed56e36
artifact 17479931259. SHA-256 rispettivamente:

```text
bd2c30e2c089b7c8c0e19450343152c31dd31ab2bffffda8c2880e1aae52c8ca
7d99d4cd2774c14a81e9c63238726d65257465743209e767b221820b722dd7c3
```

Il secondo hash coincide con N3i de506c3. Stesso processo Node
v24.24.0, due contesti VM, 12 batch alternati, warm-up; 1200
invocazioni per il carico piccolo e 360 per ciascuno degli altri,
per build/modalità. Mediane dei tempi medi dei batch (ms).

| Carico | Modalità | N2 ms | N3 ms | Delta |
| --- | --- | ---: | ---: | ---: |
| 7 righe | check | 1,479 | 1,517 | +2,6% |
| 7 righe | js | 1,617 | 1,580 | -2,3% |
| 7 righe | php | 1,611 | 1,679 | +4,3% |
| 103 righe | check | 7,778 | 7,363 | -5,3% |
| 103 righe | js | 8,293 | 8,462 | +2,0% |
| 103 righe | php | 8,011 | 8,145 | +1,7% |
| 57 righe | check | 4,229 | 4,491 | +6,2% |
| 57 righe | js | 4,967 | 5,029 | +1,2% |
| 57 righe | php | 4,886 | 5,092 | +4,2% |
| 44 righe / 40 join | check | 4,327 | 4,986 | +15,2% |
| 44 righe / 40 join | js | 4,961 | 5,350 | +7,8% |
| 44 righe / 40 join | php | 5,309 | 5,653 | +6,5% |
| 43 righe / 40 join flessibili | check | 3,633 | 4,140 | +13,9% |
| 43 righe / 40 join flessibili | js | 4,261 | 4,634 | +8,7% |
| 43 righe / 40 join flessibili | php | 4,066 | 4,638 | +14,1% |

Check diverso byte per byte per tutti e cinque i carichi, come
previsto dalla nuova inferenza delle firme. Tutti i dieci output
checked JS/PHP identici, stesse dimensioni; bundle compiler.js
585825 -> 621260 byte (+6,05%). Sul calcolo del tipo comune il costo
residuo è misurabile (+13,9–15,2% check nei due carichi mirati).
Gli altri check vanno da -5,3% a +6,2%. Una sessione, senza soglia
CI; non è un benchmark del runtime dell'applicazione né una misura
di memoria. Non dichiarare overhead statico zero.

### Architettura e migrazione

N3 mantiene distinti uguaglianza (unify), compatibilità
(accept / acceptNumericShape), tipo comune (joinShape e strategie
di foglia) e prova (NumericRange). Le rappresentazioni nominali,
la contravarianza dei callback e la verifica dei refinement non
sono allargate per ottenere CI verde. La ricerca di evidenza resta
in sola lettura rispetto al solver; la normale applicazione dei
vincoli è successiva. Nessun emitter o runtime modificato.

Rispetto a N2 il diff registra +441/-57 righe TypeChecker.hx,
+25/-1 NumericRange.hx. Sorgente applicativo Mira nel diff:
Ledger server +5/-1, annotando il dominio del modello persistente;
documentazione Mira, harness Node e test sono categorie separate.
Non ci sono nuove dipendenze né un duplicato del checker.
Il fixture RPC con discount usa 0.0, non 0: il sottoinsieme wire
attuale ammette Number ma non Integer e la CI verifica espressamente
il rifiuto. Non si amplia il protocollo in questa PR.

Il cambiamento è intenzionalmente incompatibile per firme inferite.
Per esempio N2 accetta un valore prodotto da Some: 2 come
Option(Number); N3 inferisce Option(Integer), dunque l'annotazione
deve appartenere al momento della produzione:

```mira
Option (T) :: Some (T) | None;
consume: o (Option (Number)) = match: o {some: {x | x}, none: {| 0.0}};
value (Option (Number)) = Some: 2;
result = consume: value;
```

Verificato direttamente sui due bundle: senza annotazione su value,
N3 rifiuta il passaggio a consume; l'annotazione compila in entrambi.
Anche la costruzione diretta consume: (Some: 2) è accettata da N3
per istanziazione contestuale. Non si modifica un valore già costruito.

### Limite residuo riprodotto nella review, decisione richiesta

Nonostante la regressione N3h con liste vuote sia risolta, il
fallback per due ancoraggi diversi della stessa variabile è ancora
sensibile all'ordine. Verificato con il bridge effettivo ed56e36:

```mira
pick (T): a (T), or: b (T) -> T = a;

from: x = pick: {a: x, b: x, n: 1}, or: {a: 1, b: 2.5, n: 2.5};
```

N2 accetta (Number) -> {a: Number, b: Number, n: Number}.
N3 rifiuta questo ordine (expected Integer, got Number); quello
inverso inferisce (Integer) -> {a: Integer, b: Number, n: Number}.
È la conseguenza concreta del rifiuto conservativo di ancoraggi
distinti, non un ampliamento nominale o un caso di sicurezza
compromessa dimostrato. Annotare x (Number) compila in entrambi gli
ordini, con tutti i campi Number. Non promettere simmetria globale:
per risolvere anche il caso non annotato serve distinguere uguaglianze
e limiti covarianti, con applicazione coerente delle evidenze,
non modificare il solver durante la ricerca.

Review: CI e sentinelle applicative verdi, costo statico quantificato,
migrazione delle firme e limiti espliciti. N3i è migliorato rispetto
a N3h ma non soddisfa una promessa di simmetria per tutti i vincoli
strutturali con foglie condivise. Raccomandazione: chiudere questo
caso mirato prima dell'integrazione se tale simmetria è il requisito;
in alternativa accettare esplicitamente il limite e la migrazione.
N2 resta immutato. Nessun merge prima di review e approvazione.


## N3j — limiti covarianti delle foglie condivise

Il gate precedente 058ffaf è verde su tutte le cinque workflow:
[compiler](https://github.com/Spyryto/Mira/actions/runs/50898681254),
[full-stack](https://github.com/Spyryto/Mira/actions/runs/50898681316),
[Studio](https://github.com/Spyryto/Mira/actions/runs/50898681240),
[profiling](https://github.com/Spyryto/Mira/actions/runs/50898681283),
[Soil e documentazione misurata](https://github.com/Spyryto/Mira/actions/runs/50898681232).
Il test della pagina Soil statica è conservato; preview
[scaricabile](https://github.com/Spyryto/Mira/actions/runs/50898681240/artifacts/17478359826),
deploy Pages saltato.

N3j affronta il controesempio della review ed56e36 senza ampliare
il solver ordinario. La mappa locale di evidenze di N3i distingue
ora il rappresentante di uguaglianza fra foglie flessibili dal
limite superiore imposto da una foglia concreta del candidato.
Se lo stesso input deve soddisfare Integer e Number, il limite
comune è Integer (meet), mentre ciascuna foglia del risultato
mantiene il proprio tipo comune (join). Per gli altri tipi
l'ancoraggio rimane una prova conservativa di identità; niente
widening di nominali, refinement o firme di funzione. Il candidato
viene scartato su incompatibilità, senza modificare il solver.

```mira
pick (T): a (T), or: b (T) -> T = a;

left: x = pick: {a: x, b: x, n: 1}, or: {a: 1, b: 2.5, n: 2.5};
right: x = pick: {a: 1, b: 2.5, n: 2.5}, or: {a: x, b: x, n: 1};
```

Tipi attesi entrambi (Integer) -> {a: Integer, b: Number,
n: Number}. Anche scambiando i campi, senza il campo numerico
aggiuntivo, con alias prima/dopo gli ancoraggi, con liste annidate
o tre alternative, il piano non dipende dall'ordine testato.

Solo dopo la selezione del candidato completo, il solver ordinario
impegna il vincolo Integer per le componenti con limiti numerici
misti; questo evita che una verifica del campo Number anticipi
quella del campo Integer. Le altre evidenze vengono ancora
realizzate dall'accettazione ordinaria. Non si riscrive un binding
già risolto, non si rilassano i vincoli rigidi, nominali, di riga,
scalarEq o guiState. Tutti gli argomenti devono comunque superare
la normale accettazione. La scelta non costituisce un risolutore
generale di vincoli globali; i gruppi di varianza mista e le forme
aperte o invarianti restano fuori dal nuovo percorso.

Aggiunto test con tipi attesi, rifiuto di input decimale,
ancoraggi incompatibili, nominalità e rigidi; esecuzione prevista
JS/PHP checked con e senza tree shaking. I test precedenti per
refinement e contravarianza restano intatti. Una traduzione
temporanea del piano nel bundle JS N3i ha superato la matrice di
prova; non è il compilatore CI N3j e non costituisce attestazione
del build Haxe o della parità PHP. Il benchmark riproducibile
aggiunge 40 chiamate con ancoraggi condivisi nell'ordine accettato
anche da N3i; le misure si raccolgono sui bundle CI, non sul prototipo.
Nessuna nuova dipendenza, sintassi, emitter o runtime.
CI e preview del candidato da verificare prima della review.


### N3j — evidenza della revisione e3f1807

Il [compilatore CI](https://github.com/Spyryto/Mira/actions/runs/50901490551)
ha superato 393/393 test, inclusa la nuova regressione N3j;
[full-stack](https://github.com/Spyryto/Mira/actions/runs/50901490535)
15/15 e [Studio](https://github.com/Spyryto/Mira/actions/runs/50901490539)
verde (verify-static 324/324, build, browser, documentazione e Windows).
Completate con successo anche [profiling](https://github.com/Spyryto/Mira/actions/runs/50901490594)
e [Soil e documentazione misurata](https://github.com/Spyryto/Mira/actions/runs/50901490497).
Tutte le cinque workflow verdi per questo esatto commit di codice.
La regressione esegue davvero i programmi JS/PHP checked con e
senza tree shaking e verifica [4,4,2.5,5,7,2.5,10,2.5].
I test negativi precedenti rimangono in suite. Sul bundle effettivo
N3j, ulteriore probe diretto: 216 permutazioni di tre scenari
(variabile condivisa, alias prima degli ancoraggi, alias dopo gli
ancoraggi), tutte con la firma attesa. Per ogni scenario sono
permutati entrambi gli insiemi di tre campi (6 x 6) e l'ordine
dei due argomenti (2). Non è una prova di completezza generale.

[Anteprima Studio scaricabile della revisione](https://github.com/Spyryto/Mira/actions/runs/50901490539/artifacts/17482000578).
Il deploy Pages non è stato verificato. Il confronto usa il
bundle CI N3i 058ffaf artifact 17480531035, identico all'originale
de506c3, e il bundle N3j e3f180747811829feca505571a77f0940b121d70 artifact 17479929641.
Scope compiler TypeChecker.hx 2092 -> 2149 righe fisiche;
nessun codice applicativo, emitter o runtime JS/PHP modificato.
Aggiunti test e un carico al harness Node di benchmark, oltre a
documentazione Mira statica. Nessun merge.

### Benchmark diretto N3i -> N3j

Node v24.24.0, due contesti VM, 12 batch alternati, warm-up;
1200 invocazioni small e 360 per gli altri casi per modalità/build.
Mediane delle medie dei batch, millisecondi. Bundle
621260 -> 623048 byte (+0,29%). SHA-256 rispettivamente:

```text
7d99d4cd2774c14a81e9c63238726d65257465743209e767b221820b722dd7c3
bf54ed793109800f757a1638dca0c29d90cc571c6a80528f3365cba6f86857a4
```

```sh
node scripts/benchmark-checked-ab.mjs n3i/compiler.js n3j/compiler.js > report.json
```

| Carico | Modalità | N3i ms | N3j ms | Delta |
| --- | --- | ---: | ---: | ---: |
| 7 righe | check | 1,514 | 1,519 | +0,3% |
| 7 righe | js | 1,594 | 1,523 | -4,4% |
| 7 righe | php | 1,714 | 1,729 | +0,9% |
| 103 righe | check | 7,368 | 7,261 | -1,5% |
| 103 righe | js | 9,107 | 8,985 | -1,3% |
| 103 righe | php | 8,990 | 8,601 | -4,3% |
| 57 righe | check | 4,823 | 4,612 | -4,4% |
| 57 righe | js | 5,458 | 5,365 | -1,7% |
| 57 righe | php | 5,482 | 5,405 | -1,4% |
| 44 righe / 40 join | check | 5,334 | 5,255 | -1,5% |
| 44 righe / 40 join | js | 5,470 | 5,620 | +2,8% |
| 44 righe / 40 join | php | 5,731 | 5,631 | -1,7% |
| 43 righe / 40 join flessibili | check | 4,143 | 4,361 | +5,3% |
| 43 righe / 40 join flessibili | js | 4,527 | 4,445 | -1,8% |
| 43 righe / 40 join flessibili | php | 4,612 | 4,920 | +6,7% |
| 42 righe / 40 limiti condivisi | check | 5,135 | 5,473 | +6,6% |
| 42 righe / 40 limiti condivisi | js | 5,899 | 6,365 | +7,9% |
| 42 righe / 40 limiti condivisi | php | 6,103 | 6,093 | -0,2% |

Il sesto carico usa 40 dichiarazioni contenenti il join di
due record con una foglia condivisa, nell'ordine già accettato
da N3i. N3j verifica entrambi gli ordini nei test, ma non si
confronta temporalmente un sorgente rifiutato dalla base.
Check del sesto carico +6,6%, emissione checked JS +7,9%, PHP
-0,2%. Il carico flexible precedente ha check +5,3%; il carico
shared concreto -1,5%. Le altre variazioni vanno da -4,4% a
+6,7%; una sessione, senza soglie temporali di CI e senza
misure di heap o tempi di esecuzione dei programmi.
Tutti i 18 output (sei report di tipi e dodici output JS/PHP)
identici byte per byte; per il nuovo carico JS 4480, PHP 5848
byte. La correzione risiede interamente a compile time.
Non dedurre prestazioni runtime generali da questi risultati.

Review del perimetro: il controesempio N3i con limiti numerici
condivisi è coperto, inclusi campi scambiati e alias. Le prove
per nominalità invariante, refinement e contravarianza restano
obbligatorie. I vincoli misti fra gruppi, le forme aperte e gli
ancoraggi non numerici distinti non costituiscono un problema
risolto in generale. Il piano locale sceglie un candidato
conservativo, non simula un risolutore globale. Non introdurre
ulteriori raffinamenti senza un caso concreto. Nessun merge
prima della review e dell'approvazione.
