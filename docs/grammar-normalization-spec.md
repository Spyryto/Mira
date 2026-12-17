# Mira — Specifica normativa della normalizzazione grammaticale

**Stato:** consolidamento delle decisioni P01–P15, R01–R06 e R07.a–R07.k approvate in conversazione; integrato con le decisioni architetturali G01–G08. Non è una descrizione del compilatore già distribuito.  
**Data:** 17 dicembre 2026.  
**Ambito:** sintassi, semantica applicativa, tipi, normalizzazione, migrazione, diagnostica e test JS/PHP.  
**Non autorizza nuove sintassi o cambiamenti semantici non concordati.** Il piano tecnico di N0/N0.G è sottoposto a review prima degli interventi.

Le revisioni successive prevalgono sulle proposte anteriori. Gli esempi sono programmi o frammenti della grammatica di destinazione, non risultati di test eseguiti. Le firme di esempio usano `Number`, `Text`, `Integer`, `T` e una notazione schematica per le collezioni ove non è necessario fissarne la sintassi concreta.

## 0. Principi e criteri normativi

- La sintassi è un'interfaccia verso la semantica, non la semantica stessa.
- Il parsing non può dipendere dall'inferenza dei tipi per riconoscere confini di identificatori, gruppi o applicazioni.
- Risoluzione dei nomi e binding statico dei parametri sono fasi distinte dal riconoscimento delle strutture sintattiche.
- Più notazioni sono ammissibili se condividono la semantica e non impongono duplicazioni sproporzionate.
- Preferire normalizzazioni locali, primitive esistenti e rappresentazioni canoniche. Non introdurre dispatch dinamico o wrapper evitabili.
- Preservare identità nominali, scoping, tipi, ordine di valutazione e informazioni documentali.
- Non promettere proprietà di sicurezza o prestazioni prima che siano dimostrate o misurate.
- Riutilizzare le implementazioni native dei target quando opportuno, con portabilità progressiva e senza indirezioni superflue.

Riferimenti progettuali: «Mira — Principi architetturali e linee guida di sviluppo» e «Riutilizzo pragmatico e portabilità progressiva».

## 1. R01 — Identificatori e delimitazione

Un identificatore comprende l'intera sequenza di parole non separata da un delimitatore grammaticale. Lo spazio, l'indentazione e il ritorno a capo non costituiscono da soli una separazione fra identificatori. Il resolver non spezza una sequenza in base ai nomi noti, ai tipi o alla strategia longest-match.

```mira
first name = "Ada";
last name = "Lovelace";
full name = "Ada Lovelace";
full = {text | text};
result value = full name;
```

```mira
format name current person; # un identificatore, non una chiamata
format name (current person);
current person >> format name;
format name: current person;
format name "Ada";
```

La prima espressione è valida soltanto se esiste un binding con quel nome. Le altre sono strutturalmente delimitate. I nomi di campo dopo `~` o `~?` seguono la stessa regola. Gli operatori e le parole grammaticali già riservate mantengono il proprio ruolo nei contesti previsti; non introdurre nuove parole riservate senza approvazione.

Nei selettori discorsivi un argomento e l'etichetta successiva devono essere delimitati da sintassi, non dall'esistenza del selettore. Esempi:

```mira
calculate fee 5 at rate 30;
calculate fee (total hours) at rate (hourly rate);
calculate fee: total hours, at rate: hourly rate;
```

## 2. P01/P06/P07/R03 — Dichiarazioni, selettori e firme

Un selettore mixfix ha un'identità comprendente tutte le etichette, in ordine. I nomi dei parametri sono binding lessicali, non parti dell'identità e non named arguments. Un valore funzionale posizionale e un selettore con parole iniziali uguali sono entità distinte; non esiste un alias implicito.

```mira
calculate fee = {total hours, hourly rate |
  total hours * hourly rate
};
```

```mira
calculate fee: total hours, at rate: hourly rate =
  total hours * hourly rate;
```

Firme senza corpo, con nomi dei parametri facoltativi e indipendenti:

```mira
calculate fee: total hours (Number), at rate: hourly rate (Number) -> Number;
calculate fee: (Number), at rate: (Number) -> Number;
calculate fee: (Number), at rate: hourly rate (Number) -> Number;
```

Per un valore funzionale:

```mira
calculate fee ((Number, Number) -> Number);
```

La virgola nei tipi funzionali separa parametri formali; non introduce un gruppo applicativo. Un tipo funzionale non contiene i nomi dei parametri come parte della sua identità. Il binding dell'implementazione può avere nomi diversi da quelli documentati nella firma.

`::` è riservato alle dichiarazioni nominali, `:=` agli alias trasparenti, `=` ai binding e alle implementazioni. Non usare più `::` come separatore speciale delle firme dei selettori. Conservare il sistema di tipi, le regole dei generici e dei moduli già approvate, salvo gli adeguamenti espliciti di questa specifica.

## 3. R07 — Applicazione posizionale

Un callable può essere seguito da una sequenza di argomenti autodelimitanti: letterali numerici e testuali, espressioni racchiuse fra parentesi, record, blocchi, liste, gruppi e spread nei contesti ammessi. La sequenza forma **una sola applicazione**; non implica currying o applicazioni unarie successive.

```mira
calculate fee 5 30;
calculate fee (total hours) (hourly rate);
build person "Ada" "Lovelace" 30;
configure panel (main panel) {background color: "red"};
merge lists [10, 20] [30, 40];
```

Per esprimere due applicazioni successive, delimitare quella interna:

```mira
(get current handler 10) 20;
(get current handler (input value)) {message text | log (message text)};
```

Nessuna applicazione parziale implicita. Il controllo statico deve rifiutare l'arità incompatibile, non scegliere retroattivamente un parsing differente.

### 3.1 R07.a — Invocazione nullaria

`!` e `()` sono due rappresentazioni equivalenti dell'operatore unario postfisso di invocazione con zero argomenti. L'operando è il callable, non un valore `Unit`, `Null` o una tupla vuota.

```mira
read clock;
read clock!;
read clock ();
get current handler! 10;
get current handler () 10;
get current handler!!;
```

Le due forme di invocazione hanno la stessa precedenza e la stessa semantica. `()` non è mai un segmento vuoto da concatenare a una lista di argomenti. La precedente forma `() >> read clock` è da migrare. `() -> Number` continua a essere la notazione di un tipo funzionale ad arità zero.

`!` è disponibile anche come sezione `(!)` e blocco implicito `(_!)`. Per esempio:

```mira
invoke action = (!);
read clock >> invoke action;
read clock >> (!);
```

L'applicazione con zero argomenti è ammessa anche per un tipo variadico che la consente (es. un solo rest finale senza parametri obbligatori).

## 4. R07.d — Parentesi e gruppi

La presenza di una virgola al livello più esterno delle parentesi distingue un gruppo da una singola espressione. Le virgole nelle strutture annidate non contano.

| Forma | Categoria |
|---|---|
| `()` | Operatore postfisso nullario |
| `(current value)` | Raggruppamento di un'espressione o blocco implicito |
| `(,)` | Gruppo esplicito vuoto |
| `(current value,)` | Gruppo esplicito di un elemento |
| `(first value, second value)` | Gruppo esplicito di due elementi |
| `[first value, second value]` | Valore lista, un argomento |
| `...(first value, second value)` | Espansione esplicita di un gruppo |

Un gruppo è un'entità sintattica, non una tupla o un valore di prima classe. Non introdurre allocazioni runtime per i gruppi in quanto tali. Un gruppo non può essere assegnato o restituito come valore autonomo. Può partecipare all'applicazione diretta o inversa e allo spread nei contesti consentiti.

```mira
process values (10, 20) (30, 40); # due gruppi, non quattro argomenti
process values (10) (20);       # due argomenti ordinari
process values (10,);           # un gruppo di un elemento
process values (,);             # un gruppo vuoto
```

**Revisione esplicita di P02 e delle prime proposte R07:** `calculate fee (5, 30)` non è una chiamata binaria ordinaria. Usare `calculate fee 5 30`, `calculate fee (5) (30)` o `calculate fee ...(5, 30)`.

## 5. R07.b/R07.e — Rest posizionali e binding

Il marcatore `...` nella dichiarazione di un parametro indica rest. Nel corpo il parametro è una lista ordinaria di elementi omogenei, anche genericamente tipizzati. Un rest ammette zero o più elementi; nessun dispatch dinamico è richiesto per decidere il binding.

```mira
calculate sum = {...input amounts | # corpo
  0
};
write message = {message title, ...message lines | # corpo
  message title
};
process matrix = {matrix name, ...first row, ...second row | # corpo
  matrix name
};
```

I corpi illustrativi sopra non implementano il calcolo suggerito dai nomi: servono soltanto a mostrare le dichiarazioni.

### 5.1 Unico rest finale

Dopo il binding dei parametri obbligatori, il rest può ricevere una sequenza di argomenti individuali oppure un unico gruppo esplicito. Non è ammessa una mescolanza di gruppi e argomenti individuali per alimentare lo stesso rest.

| Applicazione | Binding del rest |
|---|---|
| `calculate sum!` | `[]` |
| `calculate sum ()` | `[]` |
| `calculate sum (,)` | `[]` |
| `calculate sum 10` | `[10]` |
| `calculate sum (10,)` | `[10]` |
| `calculate sum 10 20 30` | `[10, 20, 30]` |
| `calculate sum (10, 20, 30)` | `[10, 20, 30]` |
| `calculate sum 10 (20, 30)` | errore |
| `calculate sum (10, 20) (30, 40)` | errore |

`write message "Warning"` produce un rest vuoto, mentre `write message!` manca di un parametro obbligatorio. Un argomento lista non è espanso implicitamente.

### 5.2 Rest multipli o intermedi

In un'applicazione posizionale con più rest o con un rest non finale, ogni rest deve ricevere un gruppo esplicito. I parametri ordinari ricevono argomenti individuali. L'associazione è strutturale, in ordine, senza ricerca di suddivisioni basata sui tipi.

```mira
process matrix "Example" (10, 20, 30) (15, 16, 17);
process matrix "Example" (,) (15,);
process matrix "Example" (,) (,);
```

`process matrix "Example" 10 20 30 15 16 17` è un errore: i due rest non sono delimitati. Un gruppo non si divide fra più parametri ordinari e non si concatena implicitamente con altri gruppi.

## 6. R07.c/R07.h — Rest e selettori mixfix

Ogni etichetta individua un parametro. Le etichette delimitano i rest anche intermedi; sono ammessi più rest. Le etichette non possono essere omesse neppure quando il relativo rest è vuoto. Il gruppo vuoto è `(,)`, non `()` e non un'etichetta priva di argomenti.

```mira
build document with headings: ...heading texts,
  with paragraphs: ...paragraph texts =
  {headings: heading texts, paragraphs: paragraph texts};
```

```mira
build document with headings: heading texts (...Text),
  with paragraphs: paragraph texts (...Text) -> Document;
```

La firma precedente è illustrativa e presuppone che `Document` sia un tipo dichiarato e compatibile con il corpo. I nomi dei parametri sono facoltativi, come nelle firme non variadiche.

```mira
build document with headings
  "Introduction" "Overview"
with paragraphs
  "First paragraph" "Second paragraph";
```

```mira
build document with headings: ("Introduction", "Overview"),
  with paragraphs: ("First paragraph", "Second paragraph");
```

```mira
build document with headings (,)
  with paragraphs "Introduction";
```

Per ogni etichetta rest: sequenza di argomenti individuali oppure un unico gruppo esplicito; mai concatenazione implicita fra gruppi. Le etichette delimitano solo sequenze già sintatticamente riconoscibili. In particolare:

```mira
stored headings = ["Introduction", "Overview"];
build document with headings
  ...stored headings,
with paragraphs
  "First paragraph" "Second paragraph";
```

Alternative corrette: `...(stored headings)` e `(...stored headings,)` prima dell'etichetta successiva. Senza virgola o parentesi, `...stored headings with paragraphs` contiene un solo identificatore multiword come operando dello spread: non va reinterpretato usando le etichette note.

La forma esplicita con `:` conserva la possibilità di passare una singola espressione non parentetizzata, per esempio `calculate fee: total hours + extra hours, at rate: hourly rate`. I gruppi sono riconosciuti sintatticamente anche in questa forma. La combinazione di delimitazione discorsiva e punteggiatura non deve cambiare il selettore risolto.

## 7. R07.f/R07.g — Spread

`...` in un contesto applicativo o di costruzione di liste espande una sequenza di valori oppure un gruppo sintattico nel contesto contenitore. Non è un'espressione ordinaria che produce un valore autonomo. In dichiarazione, lo stesso simbolo marca il rest.

```mira
previous amounts = [20, 30];
calculate sum 10 ...previous amounts 40;
calculate sum (10, ...previous amounts, 40);
all amounts = [10, ...previous amounts, 40];
```

Lo spread di elementi all'interno di un gruppo non ne dissolve il confine. Lo spread **del gruppo stesso** ne rimuove invece esplicitamente il confine:

```mira
calculate fee ...(total hours, hourly rate);
```

Sono ammessi spread multipli e spread vuoti. Uno spread di una lista valuta l'operando una sola volta. Il forwarding può riutilizzare la lista originale quando preserva semantica e immutabilità.

```mira
calculate total = {...input amounts |
  calculate sum ...input amounts
};
process stored matrix = {...first row, ...second row |
  calculate matrix sum (...first row,) (...second row,)
};
```

La virgola nel gruppo di forwarding è significativa anche quando lo spread produce zero o un elemento.

### 7.1 Sicurezza statica della cardinalità

Una lista di lunghezza arbitraria può alimentare un rest. Può alimentare parametri ordinari soltanto se la cardinalità richiesta è dimostrabile staticamente e i tipi degli elementi sono compatibili. Il compilatore non cerca ripartizioni per tipo né introduce controlli dinamici d'arità per supplire alla mancanza di prova.

```mira
calculate fee ...(5, 30); # cardinalità nota
calculate fee ...[5, 30]; # cardinalità dimostrabile dal letterale
calculate fee ...input amounts; # errore se la cardinalità 2 non è dimostrabile
```

Non richiedere nuove famiglie di tipi a cardinalità vincolata per completare questa normalizzazione; riutilizzare le prove disponibili, rifiutare i casi non dimostrabili. Lo spread di record è rimandato.

### 7.2 Precedenza e operando

Lo spread consuma l'espressione delimitata secondo le regole ordinarie; gli accessi e gli operatori postfissi legano più strettamente. Per espandere il risultato di una chiamata ordinaria, raggrupparla.

```mira
calculate sum ...current matrix ~ first row;
calculate sum ...(get stored amounts 10);
```

## 8. R07.g — Pipeline

`>>` applica la funzione a destra al valore, al gruppo o alla sequenza espansa a sinistra. Un gruppo conserva la propria identità, salvo spread esplicito. Il risultato di una pipeline è un valore ordinario: non si introducono tuple implicite o gruppi runtime.

| Diretta | Inversa |
|---|---|
| `format name (current person)` | `current person >> format name` |
| `calculate sum (10, 20)` | `(10, 20) >> calculate sum` |
| `calculate sum (,)` | `(,) >> calculate sum` |
| `calculate fee ...(10, 20)` | `...(10, 20) >> calculate fee` |
| `calculate sum ...input amounts` | `...input amounts >> calculate sum` |
| `read clock!` | `read clock >> (!)` |

La simmetria riguarda il binding e il risultato, non l'ordine degli effetti (R06). Una forma inversa che trasferisca più gruppi indipendenti insieme non è stata approvata; usare l'applicazione diretta o una sezione.

## 9. P03–P05/R02/R07.j — Blocchi, sezioni e placeholder

I blocchi sono callable di prima classe con parametri ordinari o rest, binding locali immutabili, scoping lessicale e closure. Il corpo di un blocco viene valutato all'invocazione, non alla creazione. Le sezioni sono normalizzate in blocchi, preservando la valutazione differita delle espressioni fisse.

Ogni `_` libero introduce un parametro ordinario distinto, in ordine di apparizione nel sorgente, nel più vicino raggruppamento di singola espressione. Un `_` esplicitamente dichiarato come parametro è invece un riferimento a quel binding. I gruppi con virgola non introducono uno scope implicito.

```mira
add rate = (_ + hourly rate);
get first name = (_ ~ first name);
calculate pair = (calculate sum _ _);
calculate triple = (calculate sum _ _ _);
```

```mira
calculate partial sum = (calculate matrix sum (10, _) (_, 40));
```

Equivalente a:

```mira
calculate partial sum = {first value, second value |
  calculate matrix sum (10, first value) (second value, 40)
};
```

`process values (_)` passa una funzione identità. `(process values (_,))` è invece una sezione il cui corpo passa un gruppo di un elemento. Un raggruppamento interno con placeholder forma un blocco indipendente: `(_ * (_ + hourly rate))` non crea una funzione binaria piatta; può risultare un errore di tipo.

```mira
calculate total = (calculate sum ..._);
process rows = (calculate matrix sum (..._,) (..._,));
```

Il primo ha un parametro ordinario di tipo lista; il secondo ne ha due. Lo spread di `_` non dichiara un parametro rest. Per creare una nuova funzione variadica usare un blocco esplicito con rest.

Le sezioni degli operatori e dei selettori conservano la natura del costrutto. `(!)` equivale a `(_!)`. Una sezione ordinaria di un operatore logico riceve argomenti già valutati, anche se il corrispondente operatore sintattico ha short-circuit. La forma `(-_)` indica la negazione unaria. Per `(-)` preservare il significato della sezione binaria esistente; nessun nuovo shorthand ambiguo viene introdotto.

## 10. P08–P10/R04/R07.k — Precedenze e confronti

Dalla precedenza maggiore alla minore:

| Livello | Operazioni | Regola |
|---|---|---|
| 1 | Raggruppamenti e letterali | delimitazione |
| 2 | `~`, `~?`, `!`, `()` | composizione da sinistra a destra |
| 3 | `...` | prefisso contestuale, non valore autonomo |
| 4 | Applicazione posizionale | sequenza in una chiamata |
| 5 | `-` unario | negazione aritmetica |
| 6 | `+ - * / % >>` | stessa famiglia, sinistra associativa |
| 7 | `== != < <= > >=` | singolo confronto o catena ammessa |
| 8 | `NOT` | prefisso logico |
| 9 | `AND` | short-circuit |
| 10 | `OR` | short-circuit |

Il meno è un token operatore separato, non parte del token numerico. La distinzione unario/binario dipende dalla posizione grammaticale, non dagli spazi o dai tipi. Conservare la semantica numerica, inclusa la rappresentazione dei valori negativi; non assumere che `0 - x` sia sempre equivalente alla negazione.

```mira
format amount -5;        # sottrazione
format amount (-5);      # applicazione
format amount: -5;       # argomento del selettore esplicito
-current person ~ current age;
current balance - -5;
```

```mira
base price + shipping cost * tax factor; # (base price + shipping cost) * tax factor
base price + shipping cost >> round amount;
current balance >> absolute value + service fee;
NOT current age >= minimum age;
```

La precedenza degli operatori postfissi non cambia quando l'operando è un argomento:

```mira
format result (get current handler)!; # format result ((get current handler)!)
(format result (get current handler))!; # invocazione del risultato
current device ~ read temperature!;
read current user! ~ first name;
```

### 10.1 Confronti concatenati

Sono ammesse catene interamente crescenti (`<`, `<=`), interamente decrescenti (`>`, `>=`) o di sole uguaglianze (`==`). Le altre combinazioni non parentetizzate sono rifiutate. Un singolo `!=` rimane valido.

```mira
minimum age <= current age < maximum age;
maximum temperature >= current temperature >= minimum temperature;
first amount == second amount == third amount;
```

La catena rappresenta una congiunzione di confronti adiacenti con short-circuit, valutazione da sinistra a destra e ogni operando condiviso valutato una volta. Non inferire proprietà di transitività che non valgono per il dominio effettivo.

```mira
minimum temperature <= read temperature! <= maximum temperature;
```

Il valore letto non viene acquisito due volte. Sono rifiutati `first amount < second amount > third amount`, `first amount != second amount != third amount` e `first amount < second amount == third amount`. Parentesi esplicite permettono confronti annidati se ben tipizzati.

## 11. P11–P15 — Costruzioni nominali, match e if

### 11.1 Tipi nominali e costruttori

Le costruzioni nominali e dei tipi somma utilizzano il modello applicativo generale, senza cast impliciti o wrapper necessari per principio. Conservare identità nominale, opacità, invarianti e regole di specializzazione. Gli alias trasparenti non introducono una nuova identità nominale.

```mira
home address = Some Place {street name: "Via Roma", house number: 12};
current temperature = Temperature (-5);
optional address = Some (home address);
optional address = home address >> Some;
```

Per un costruttore nullario di tipo somma, conservare la natura già approvata del valore (es. `None`): non convertirlo in una funzione nullaria soltanto per uniformità sintattica. Niente alias impliciti fra forme posizionali e selettori.

I vincoli dimostrati staticamente non richiedono guardie runtime. Quelli certamente violati causano errore. Quando la proprietà non è dimostrabile, usare soltanto meccanismi di costruzione verificata o validazione fallibile già garantiti dal compilatore; non dichiarare sicura una costruzione non verificata. La futura generalizzazione del `where` a predicati arbitrari non è resa automaticamente implementata da questa specifica.

### 11.2 Match

La forma applicativa posizionale e le forme mixfix condividono la semantica del pattern matching:

```mira
match (connection status) {
  Connected: "Online",
  Disconnected: "Offline"
}
```

```mira
match: connection status, with: {
  Connected: "Online",
  Disconnected: "Offline"
}
```

```mira
match ...(connection status, {
  Connected: "Online",
  Disconnected: "Offline"
})
```

`match (connection status, {...})` è invece un unico gruppo, non l'applicazione binaria desiderata. La forma legacy `match: connection status {...}` è da migrare.

Il modello grammaticale dell'applicazione non impone che la struttura dei casi venga valutata come un normale record eager. I pattern conservano il nome esatto dei costruttori, supportano le categorie di alternative approvate (tipi somma, booleani, numeri, testo) e binding del payload nel ramo pertinente. Verificare duplicati, tipi dei payload, esaustività oppure default esplicito. Il valore esaminato è valutato una volta, solo il ramo selezionato viene eseguito. `match:with:default:` conserva il default lazy. La precisa sintassi dei binder già in uso va preservata o migrata coerentemente; non si introduce una nuova sintassi di pattern qui.

### 11.3 If

```mira
if (current temperature < minimum temperature) then "Too cold" else "Normal"
```

```mira
if: current temperature < minimum temperature, then: "Too cold", else: "Normal"
```

La condizione è valutata una sola volta; soltanto il ramo selezionato viene valutato. `if` e `match` possono avere una semantica intrinseca/lazy pur condividendo il riconoscimento delle forme applicative. La futura metaprogrammazione dovrà consentire di esprimere tali trasformazioni senza richiedere un'ulteriore grammatica di invocazione; nessuna nuova sintassi di dichiarazione macro è qui approvata.

## 12. R07.i — Tipi funzionali e compatibilità

| Firma | Contratto |
|---|---|
| `() -> Number` | Zero parametri ordinari |
| `(Number) -> Number` | Un parametro ordinario |
| `(Number, Number) -> Number` | Due parametri ordinari |
| `(...Number) -> Number` | Un rest finale |
| `(Text, ...Number) -> Number` | Uno ordinario, un rest finale |
| `(...Number, ...Number) -> Number` | Due rest distinti |
| `(...Number, Text) -> Number` | Rest intermedio, poi uno ordinario |

La struttura dei parametri, inclusa la distinzione fixed/rest, appartiene al contratto funzionale. I nomi dei parametri non ne fanno parte. Conservare le regole di compatibilità dei tipi ordinari esistenti; non introdurre conversioni implicite fra firme con strutture differenti, anche se accettano alcune chiamate comuni o hanno la stessa rappresentazione runtime.

```mira
calculate sum ((...Number) -> Number);
calculate pair ((Number, Number) -> Number);
calculate pair = (calculate sum _ _);
```

`calculate pair = calculate sum` senza adattatore non è compatibile con la firma binaria. Anche una funzione con un parametro lista non equivale a una funzione con un rest del tipo elemento.

Le interfacce dei moduli, le firme importate/esportate, la serializzazione dei tipi, l'inferenza e la rappresentazione dei callable di prima classe devono conservare la struttura fixed/rest e le identità nominali. Il lowering a una lista avviene soltanto dopo le verifiche di contratto e binding.

## 13. R06 — Ordine di valutazione

Ordine di sorgente, da sinistra a destra; ogni espressione ordinaria viene valutata una sola volta, salvo che il costrutto ne preveda esplicitamente la valutazione differita o condizionale.

- Diretta: valutare il callable, poi gli argomenti in ordine, quindi invocare.
- Mixfix: risolvere staticamente l'entità, valutare gli argomenti in ordine di sorgente.
- Inversa: valutare gli elementi a sinistra, poi il callable a destra, quindi invocare.
- Liste, record, gruppi e spread: rispettare l'ordine di sorgente; uno spread valuta una volta la propria sorgente.
- Blocchi e sezioni: corpo ed espressioni fisse differiti all'invocazione; un binding esterno può fissare preventivamente un valore.
- `AND`, `OR`, `if`, `match`, confronti concatenati: preservare short-circuit e rami lazy.

```mira
read input! >> (get current handler!);
(get current handler!) (read input!);
```

Le due forme possono produrre tracce di effetti differenti, pur effettuando lo stesso tipo di applicazione. Usare binding temporanei igienici quando necessario per rispettare l'ordine sui due backend. Non introdurre closure runtime solo per rappresentare tali binding se una normalizzazione equivalente è possibile. Le ottimizzazioni devono preservare il comportamento osservabile, comprese eccezioni ed effetti.

## 14. R07.k — Disambiguazione posizionale/mixfix

Se coesistono un binding posizionale `format name` e un selettore `format name:`, la notazione abbreviata `format name "Ada"` è ambigua. Rifiutarla con diagnostica che suggerisca entrambe le forme esplicite. Non scegliere secondo tipi, ordine delle dichiarazioni o una priorità nascosta.

```mira
(format name) "Ada";        # posizionale
format name: "Ada";          # selettore
"Ada" >> format name;         # posizionale
"Ada" >> (format name: _);    # selettore tramite sezione
```

Il parsing riconosce le strutture e conserva l'informazione del raggruppamento disambiguante. La risoluzione dei candidati avviene senza spezzare nomi multiword; i tipi non devono essere usati per risolvere la collisione. Il Pretty Printer non elimina parentesi semanticamente necessarie alla disambiguazione.

## 15. Rappresentazioni interne e normalizzazione

La seguente è una proposta di **schema logico**, non un impegno a nuovi nomi di classi o a uno specifico numero di nodi del Core. Riutilizzare le rappresentazioni del compilatore quando equivalenti. Distinguere il livello sintattico/binding da quello canonico abbassato.

```text
FormalParameter = Fixed(name, type) | Rest(name, elementType)
ArgumentSegment = Value(expr) | Group(items) | Spread(source)
SequenceItem    = Value(expr) | Spread(source)
SpreadSource    = ValueExpr(expr) | SyntacticGroup(items)
Application     = Direct(callee, segments)
                | Selector(selectorId, labeledSegments)
                | Inverse(leftSegment, callee)
```

Uno zero-argomento esplicito è un'applicazione, non un riferimento privo di segmenti. Conservare tale distinzione anche dopo lo spread vuoto. Le forme speciali lazy possono richiedere rappresentazioni semantiche proprie. Gli operatori postfissi e i gruppi non devono essere confusi prima del binding.

```text
Source → Lexer → Parser / syntax tree
       → risoluzione dei nomi e scope dei placeholder
       → analisi dei tipi e binding strutturale
       → normalizzazione / lowering canonico
       → emitter JS o PHP
```

Le fasi possono collaborare o essere organizzate diversamente nell'implementazione reale, ma le dipendenze semantiche devono rispettare le separazioni indicate. In particolare, i gruppi non si appiattiscono prima del binding, e il lowering rest non precede il controllo delle firme. Le sezioni vengono tradotte in blocchi con parametri igienici; la risoluzione dei tipi ne inferisce il contratto. In un Core abbassato, una funzione con rest può ricevere un parametro lista per ogni rest. Una chiamata con spread dinamico destinato a rest può costruire o riutilizzare tali liste senza dispatcher di arità.

Esempio schematico:

```text
process matrix "Example" (10, 20) (30, 40)
 → Application(process matrix, [Value("Example"), Group(10,20), Group(30,40)])
 → BoundApplication(process matrix, [Fixed("Example"), Rest(10,20), Rest(30,40)])
 → Apply(process matrix, ["Example", List(10,20), List(30,40)])
```

Non confondere il Core illustrato con lo schema effettivo del repository. La normalizzazione deve preservare le eventuali convenzioni native e i contratti host, senza rendere automaticamente variadica un'API host non dichiarata come tale.

## 16. R03.f — Metadati e editor mobile-first

Preservare, in una rappresentazione comune riutilizzabile dal tooling, il selettore, la firma strutturale, i tipi dichiarati/inferiti, il tipo restituito, i nomi effettivi dei parametri dell'implementazione quando disponibili, i nomi documentali e i source span. I nomi sintetici non devono sostituire i nomi originali visibili all'utente. Se l'implementazione non è disponibile, usare i metadati dichiarati se presenti, senza inventare nomi.

Il servizio di signature help deve distinguere posizione del parametro formale e posizione dell'elemento dentro un rest. La modalità di presentazione (tooltip, inline, barra contestuale/status bar) appartiene all'editor, non al compilatore. Priorità: prevedere questa funzionalità nell'editor mobile-first; rinviare la correzione non urgente dell'IDE attuale. Riutilizzare la stessa fonte di informazioni in Mira Docs e Studio, quando pertinente.

## 17. R05 — Migrazione strutturale

Strategia: migrazione coordinata, senza modalità permanenti di compatibilità grammaticale. Conservare il significato dei programmi precedenti.

```text
Source(A) → Parser(A) → AST(A) → Transform(A,B) → AST(B) → PrettyPrinter(B) → Source(B)
                                                                  ↓
                                                        Parse(B) → AST(B')
```

La trasformazione può richiedere anche informazioni di risoluzione e typing della versione A: un AST puramente sintattico non basta sempre a preservare l'identità di un riferimento. Conservare commenti, source tracking, nomi, stili compatibili e scelte di notazione mediante metadati o struttura complementare, nei limiti del supporto disponibile. Non costruire automaticamente un CST completo se non necessario.

| Forma A (se presente) | Migrazione B |
|---|---|
| `() >> read clock` | `read clock!` o `read clock ()` |
| `get first name = field "first name";` | `get first name = (_ ~ first name);` |
| `calculate fee: at rate: :: (Number, Number) -> Number;` | `calculate fee: (Number), at rate: (Number) -> Number;` |
| `match: connection status {...}` | `match (connection status) {...}` oppure selettore completo |
| Applicazioni unarie successive già presenti in A | Parentesi attorno all'applicazione interna |
| Precedenze precedenti | Parentesi necessarie a conservare l'AST originale |
| Segmentazione di parole risolta in A | Identificatori e argomenti esplicitamente delimitati in B |

La tabella è una guida, non una serie di sostituzioni testuali. Usare un trasformatore strutturale che conosce la versione di origine. Le modifiche incompatibili vanno documentate. I trasformatori possono essere versionati per cambiamenti di schema o semantica, senza moltiplicarli per ogni release.

Requisito di round-trip: `parseB(printB(astB)) ≡ astB`, a livello strutturale appropriato, ignorando solo informazioni accidentali (es. posizioni e alfa-rinominazioni sintetiche). Verificare separatamente il preservarsi di riferimenti, tipi, metadati e stili richiesti. Il round-trip non dimostra l'equivalenza A/B: usare anche test differenziali di comportamento su JS/PHP, incluse tracce di effetti, errori e output.

## 18. Matrice minima dei test di accettazione

I test seguenti sono specifiche, non risultati. Ogni frammento presuppone binding e tipi appropriati, salvo che il caso verifichi proprio un errore di binding/tipo. Tutti gli esempi includono un identificatore multiword. Distinguere diagnostiche lessicali/sintattiche, risoluzione, binding, tipi e verifica a runtime. Dove opportuno, eseguire sia test AST sia test di compilazione/esecuzione.

| ID | Frammento / scenario | Atteso |
|---|---|---|
| N01 | `result value = full name;` | unico riferimento `full name` |
| N02 | `format name current person;` | unico identificatore, non applicazione |
| N03 | `format name (current person);` | un argomento |
| N04 | `current person ~ first name;` | nome campo completo |
| A01 | `calculate fee 5 30;` | due argomenti ordinari |
| A02 | `calculate fee (total hours) (hourly rate);` | due argomenti ordinari |
| A03 | `calculate fee (5, 30);` | gruppo; errore con firma binaria fissa |
| A04 | `calculate fee ...(5, 30);` | due argomenti ordinari |
| A05 | `(get current handler 10) 20;` | due applicazioni |
| A06 | `get current handler 10 20;` | una applicazione binaria |
| A07 | `read clock;` | riferimento, nessun effetto di invocazione |
| A08 | `read clock!;` / `read clock ();` | stesso AST semantico, una invocazione |
| A09 | `get current handler! 10;` | nullaria seguita da unaria |
| A10 | `get current handler () 10;` | equivalente ad A09 |
| A11 | `get current handler!!;` | due invocazioni nullarie |
| A12 | `format result (get current handler)!;` | invoca l'argomento, poi formatta |
| A13 | `(format result (get current handler))!;` | formatta, poi invoca il risultato |
| A14 | `format amount -5;` / `format amount (-5);` | sottrazione / applicazione |
| G01 | `process values (,);` | un gruppo vuoto |
| G02 | `process values (10,);` | un gruppo unitario |
| G03 | `process values (10,20) (30,40);` | due gruppi |
| G04 | `process values [10,20];` | un argomento lista |
| G05 | `stored values = (10,20);` | errore: gruppo non valore |
| R01 | `calculate sum!;` | rest vuoto, se unico senza fissi |
| R02 | `calculate sum (,) ;` | rest vuoto |
| R03 | `calculate sum 10 20 30;` | rest di tre elementi |
| R04 | `calculate sum (10,20,30);` | stesso binding di R03 |
| R05 | `calculate sum 10 (20,30);` | errore di binding |
| R06 | `calculate sum (10,20) (30,40);` | errore di binding con un rest |
| R07 | `process matrix (,) (15,);` | due rest, uno vuoto |
| R08 | `process matrix 10 20 30;` | errore: rest multipli non delimitati |
| R09 | `write message "Warning";` | titolo fisso, rest vuoto |
| R10 | `write message!;` | manca parametro fisso |
| R11 | `calculate sum [10,20];` | errore con rest Number |
| S01 | `calculate sum 10 ...previous amounts 40;` | concatenazione esplicita |
| S02 | `calculate sum (10,...previous amounts,40);` | gruppo preservato |
| S03 | `process matrix (...first row,) (...second row,);` | forwarding con gruppi distinti |
| S04 | `calculate fee ...input amounts;` | errore se cardinalità non dimostrata |
| S05 | `calculate fee ...[5,30];` | arità dimostrabile |
| S06 | `all amounts = [10,...previous amounts,40];` | espansione nella lista |
| S07 | `calculate sum ...current matrix ~ first row;` | spread della proiezione |
| S08 | `calculate sum ...(get stored amounts 10);` | spread del risultato applicativo |
| S09 | `calculate sum ...empty amounts;` | invocazione, anche se lista vuota |
| P01 | `(10,20) >> calculate sum;` | un gruppo |
| P02 | `...(10,20) >> calculate fee;` | due argomenti fissi |
| P03 | `...input amounts >> calculate sum;` | rest con cardinalità dinamica |
| P04 | `read clock >> (!);` | invocazione via sezione |
| B01 | `add rate = (_ + hourly rate);` | un parametro ordinario |
| B02 | `calculate pair = (calculate sum _ _);` | due parametri ordinari |
| B03 | `calculate partial sum = (calculate matrix sum (10,_) (_,40));` | due placeholder, gruppi preservati |
| B04 | `process values (_);` | passa blocco identità |
| B05 | `(process values (_,));` | sezione esterna con gruppo |
| B06 | `calculate total = (calculate sum ..._);` | un parametro lista, non rest |
| B07 | `process rows = (calculate matrix sum (..._,) (..._,));` | due parametri lista |
| B08 | `(_ * (_ + hourly rate));` | blocchi annidati, errore se numerico |
| B09 | `{_ \| transform values (_ + hourly rate)};` | `_` esplicito, non nuova sezione |
| M01 | `build document with headings "A" "B" with paragraphs "C";` | due rest distinti |
| M02 | `build document with headings (,) with paragraphs "C";` | primo rest vuoto |
| M03 | `build document with headings ...stored headings, with paragraphs "C";` | delimitazione esplicita |
| M04 | `build document with headings ...(stored headings) with paragraphs "C";` | delimitazione tramite parentesi |
| M05 | `build document with headings ...stored headings with paragraphs "C";` | nessuna separazione fra operando ed etichetta; non risolvere per guessing |
| M06 | `build document with headings: ("A",), with paragraphs: ("B",);` | forma esplicita, due gruppi |
| M07 | `build document with headings "A" ("B",) with paragraphs "C";` | errore: mescolanza sullo stesso rest |
| M08 | `format name "Ada";` con posizionale e selettore omonimi | errore di ambiguità |
| M09 | `(format name) "Ada";` | posizionale anche in presenza del selettore |
| M10 | `format name: "Ada";` | selettore anche in presenza del posizionale |
| T01 | `calculate pair = calculate sum;` con firme fissa/variadica incompatibili | errore, nessun wrapper implicito |
| T02 | `calculate pair = (calculate sum _ _);` | adattamento esplicito valido |
| T03 | `calculate sum 10 "Ada";` con rest Number | errore di tipo |
| T04 | `calculate matrix sum ((...Number, ...Number) -> Number);` | conserva due rest nel tipo e nelle interfacce |
| O01 | `base price + shipping cost * tax factor;` | associatività aritmetica a sinistra |
| O02 | `base price + shipping cost >> round amount;` | somma poi pipeline |
| O03 | `current balance >> absolute value + service fee;` | pipeline poi somma |
| O04 | `NOT current age >= minimum age;` | NOT del confronto |
| O05 | `minimum age <= current age < maximum age;` | catena crescente |
| O06 | `maximum age > current age >= minimum age;` | catena decrescente |
| O07 | `first amount == second amount == third amount;` | catena di uguaglianze |
| O08 | `first amount < second amount > third amount;` | errore: non monotona |
| O09 | `first amount != second amount != third amount;` | errore |
| O10 | `first amount < second amount == third amount;` | errore |
| E01 | `read input! >> (get current handler!);` | traccia input, callable, invocazione |
| E02 | `(get current handler!) (read input!);` | traccia callable, input, invocazione |
| E03 | `minimum temperature <= read temperature! <= maximum temperature;` | lettura una volta, short-circuit |
| E04 | `user is active AND check user permission!;` | secondo operando saltato se falso |
| E05 | `add sample = (_ + read current sample!);` | lettura differita a ogni invocazione |
| E06 | `all samples = [read first sample!, read second sample!];` | ordine di sorgente |
| E07 | `calculate sum 10 ...(read stored amounts!) 40;` | spread valutato una volta |
| C01 | `current temperature = Temperature (-5);` | costruzione nominale negativa |
| C02 | `optional address = Some (home address);` | costruttore di somma |
| C03 | `match (connection status) {Connected: "Online", Disconnected: "Offline"};` | match esaustivo, ramo lazy |
| C04 | `match ...(connection status,{Connected: "Online", Disconnected: "Offline"});` | match via spread sintattico |
| C05 | `match (connection status,{Connected: "Online", Disconnected: "Offline"});` | gruppo, non due argomenti ordinari |
| C06 | match su `connection status` con pattern mancante o duplicato | diagnostica |
| C07 | `if (current temperature < minimum temperature) then "Too cold" else "Normal";` | ramo selezionato soltanto |
| D01 | firma anonima di `calculate fee:at rate:` e implementazione nominata | signature help con nomi reali |
| D02 | `process matrix (10,20) (30,40);` con cursore nel secondo gruppo | indice parametro/elemento corretto |
| X01 | round-trip di `format result (get current handler)!;` | stessa struttura, ordine e precedenze |
| X02 | round-trip di `(format name) "Ada";` con collisione | parentesi disambiguanti conservate |
| X03 | migrazione di `() >> read clock;` dalla versione A | comportamento identico in B |
| X04 | migrazione di confronto binario annidato su `comparison result` | parentesi preservano AST di A |
| X05 | migrazione di sezione `get first name` con commento | comportamento e commento preservati |

La matrice è un minimo, non un conteggio esaustivo. Integrare test di proprietà (round-trip su AST validi), casi di errori con source span, suite di regressione esistenti, test di moduli/generici, ABI host, self-hosting e benchmark. I test negativi devono verificare la fase e il motivo dell'errore, non soltanto un fallimento generico.

## 19. Piano di implementazione e migrazione proposto

La numerazione indica dipendenze tecniche, non autorizzazione a eseguire gli interventi. Seguire incrementi piccoli e verificabili. La roadmap operativa integrata N0 → N0.G → N1–N9 è specificata nell’allegato architetturale Mira Grammar, che introduce un esperimento di generazione del parser prima della migrazione progressiva.

1. **Baseline.** Identificare commit di riferimento, verificare CI, censire sorgenti Mira, fixture, esempi, documentazione e pipeline self-hosted. Registrare misure JS/PHP e dimensioni del codice. Conservare il parser/risolutore A necessario alla migrazione.
2. **Contratti sintattici.** Formalizzare la grammatica completa e i test di riconoscimento. Preservare source span e gruppi. Separare delimitazione, risoluzione e binding; rendere riproducibili le diagnostiche.
3. **Normalizzazioni fondamentali.** Identificatori, applicazioni, parentesi, sezioni, invocazione nullaria, operatori e precedenze. Migrare rappresentazioni e prove di equivalenza in piccoli incrementi.
4. **Binding e tipi.** Rest, gruppi, mixfix, spread, cardinalità, firme funzionali e interfacce di modulo. Riutilizzare primitive e strutture già disponibili, mantenendo invarianti e contratti host.
5. **Lowering ed emitter.** Garantire ordine di valutazione, short-circuit, normalizzazione dei confronti e rappresentazioni native JS/PHP. Misurare il costo delle astrazioni e delle liste, ottimizzare solo con prove di correttezza.
6. **Pretty Printer e migratore.** Migrazione strutturale A→B, round-trip e test differenziali. Il printer può essere costruito incrementalmente durante i passaggi 2–5; deve essere pronto prima della migrazione di massa.
7. **Self-hosting e integrazione.** Migrare libreria, compilatore in Mira, fixture, esempi, Studio e Mira Docs. Adeguare il frontend dei moduli e la suite differenziale rispetto al bootstrap. Prevedere i metadati per l'editor mobile-first, senza rendere obbligatorio il fix dell'IDE corrente.
8. **Review e rilascio.** Documentare incompatibilità, misure e limiti. Nessun merge prima di CI verde e review. Non dichiarare implementato un costrutto soltanto perché specificato.

## 20. Confini della specifica e punti da non inventare

Le decisioni grammaticali trattate in conversazione sono consolidate. La presente redazione non dimostra formalmente la non ambiguità della grammatica completa né verifica il comportamento del repository attuale. In particolare:

- La formalizzazione concreta del lexer/parser deve preservare il confine multiword anche con keyword contestuali, `!=`/`!`, `...` e operatori personalizzati. Non introdurre un nuovo trattamento delle keyword senza approvazione.
- La punteggiatura esatta delle forme mixfix miste non illustrate, lo spread con cardinalità dinamica attraverso la frontiera fra parametri obbligatori e rest e i casi non coperti dalle prove disponibili devono rispettare le regole di binding già approvate. Se si rendesse necessaria una nuova scelta semantica, sottoporla all'utente anziché farla dipendere da un tentativo euristico del compilatore.
- Lo schema interno, la sequenza delle fasi e il piano di lavoro sono proposte tecniche, non nuove sintassi approvate.
- Restano fuori ambito: spread dei record, placeholder variadici speciali, tuple runtime introdotte per rappresentare i gruppi, currying implicito, adattatori funzionali impliciti, nuovi operatori di pipeline, nuove sintassi per dichiarare macro e per le unità di misura. La rappresentazione completa dei refinement arbitrari non è definita qui.
- La preferenza di stampa fra `!` e `()` e fra notazioni equivalenti deve essere conservabile; la politica di default del formatter resta un dettaglio di tooling.

**Gate di implementazione:** mantenere le decisioni P/R approvate. Ogni nuova sintassi o cambiamento semantico emerso durante l'implementazione richiederà approvazione separata. Il nuovo piano tecnico N0.G è riportato nell’allegato seguente. Nessun cambiamento è stato effettuato nel repository per redigere questo documento, e nessun nuovo test o benchmark è stato eseguito.

---

# Mira Grammar — Specifica architetturale e piano N0.G

**Data:** 17 dicembre 2026  
**Stato:** consolidamento delle decisioni G01, G01.b, G02–G08 approvate in conversazione; dettagli implementativi e ordine dei sottoincrementi proposti per review.  
**Ambito:** libreria grammaticale, generazione del parser di Mira, introspezione, normalizzazione A→B e verifica incrementale.  
**Non è una dichiarazione di funzionalità già implementate.** Nessuna nuova sintassi è autorizzata da questo documento. Gli esempi Mira B sono fixture normative o illustrative, non risultati di esecuzione.

## G0 — Contratti, principi e fonti

I requisiti normativi sono le decisioni G approvate e le regole P/R della specifica di normalizzazione. I nomi delle API, degli schemi interni, dei moduli e dei sottoincrementi qui descritti sono tecnici e provvisori. Una scelta tecnica non può cambiare implicitamente la sintassi o la semantica approvata. Se ciò fosse necessario, presentare una proposta specifica prima di implementarla.

Fonti di riferimento:

- *Mira — Principi architetturali e linee guida di sviluppo*: compile-time first, runtime povero, semplicità, rappresentazioni canoniche, prove e misure, Studio come laboratorio effettivo.
- *Riutilizzo pragmatico e portabilità progressiva*: riusare implementazioni e capacità native; generalizzare quando motivato da casi reali.
- *Mira — Specifica normativa della normalizzazione grammaticale*, sezioni 0–20: P01–P15, R01–R06, R07.a–k. Nel documento integrato, queste sezioni precedono il presente allegato.
- Decisioni G01–G08 della conversazione di progetto.
- Repository `Spyryto/Mira`, baseline candidata storica `3158fbe1c8492ce7664534bf174e4f21cbe5717c` (PR #384). I riferimenti ai sorgenti seguenti si intendono a tale revisione, non al HEAD corrente.

**Separazione di responsabilità:** Mira Syntax stabilisce il linguaggio riconosciuto e la sua semantica; Mira Grammar costituisce l'infrastruttura per descriverlo e implementarlo. Il limite di un algoritmo non è una ragione sufficiente per cambiare il linguaggio.

Tutta la logica di progetto deve essere in Mira o generata da Mira: grammatica, analisi, rete, interprete, generatori, fixture, test, misure e componenti documentali. Riusare il bootstrap e i confini esistenti senza estendere codice host scritto a mano, salvo blocco concreto documentato, perimetro minimo, test e milestone di rimozione. API native e dipendenze indipendenti sono legittime. Preservare i percorsi applicativi e i gate di review del repository.

## G01 — Algebra grammaticale e contratti distinti

Una grammatica è un valore immutabile e ispezionabile. La composizione avviene mediante costruttori dichiarativi; l'esecuzione di una closure opaca non è la rappresentazione primaria. Conservare il contratto della grammatica regolare utilizzato dai refinement testuali, senza renderlo implicitamente ricorsivo o indebolirne le garanzie.

L'algebra concettuale per grammatiche sintattiche comprende:

```text
Pattern(T,C) = Terminal(T)
             | Sequence([Pattern(T,C)])
             | Choice([Pattern(T,C)])
             | Repeat(pattern, lower, upper)
             | Reference(C)
```

`T` descrive un terminale; `C` è l'identità di un contesto. Limiti di ripetizione validati; illimitato distinto da un limite numerico. Facoltatività come caso di ripetizione nella grammatica, con proiezione `Option` quando richiesto dai risultati. La sequenza vuota rappresenta epsilon; un'alternativa senza percorsi non riconosce nulla. Verificare che queste convenzioni siano compatibili con le operazioni esistenti prima di esporle nelle API. Non imporre una rappresentazione unica generica alla libreria regolare se non porta riuso misurabile.

I contratti devono distinguere almeno `Regular Grammar` (compilabile in macchina finita nel dominio supportato) e `Syntax Grammar` (insieme di produzioni con riferimenti). Nomi illustrativi. La futura estrazione di un nucleo comune non è prerequisito per il primo caso reale. Nessuna riscrittura preventiva del percorso NFA/DFA.

## G01.b — Recursive Transition Network (RTN)

La rete è generata dalla grammatica e non scritta manualmente per ogni produzione. Una definizione di contesto è condivisa e immutabile; uno stato è una posizione nella rete; un frame rappresenta una specifica invocazione e la sua continuazione. La ricorsione fra contesti non richiede valori ciclici.

Schema logico, indipendente da nomi e layout concreti:

```text
Network = { entryContext, contexts, states, transitions, provenance }
Context = { identity, entryState, exitState(s), resultContract }
Transition = Consume(terminal, next)
           | Epsilon(next)
           | Call(context, continuation)
           | Return
Frame = { callerContext, continuation, captures, origin, ... }
Configuration = { context, state, cursor, stack, partialResults, ... }
```

`Consume` verifica un simbolo e avanza di una posizione; `Epsilon` non consuma; `Call` salva la continuazione e attiva il contesto chiamato; `Return` consegna il risultato al chiamante, oppure conclude il riconoscimento dalla radice. Il completamento di una produzione non equivale al riconoscimento dell'intero input: il chiamante decide se richiede EOF o restituisce un cursore parziale.

Costruzione composizionale: terminale → arco; sequenza → collegamento; scelta → diramazione; ripetizione → ciclo/uscita secondo i limiti; riferimento → chiamata con stato di ritorno. Conservare l'identità delle alternative, le acquisizioni e le origini anche quando si condividono prefissi. Non sostituire le chiamate con epsilon: uno stesso stato raggiunto con continuazioni diverse non è la stessa configurazione.

Interpretazione di riferimento mediante stack esplicito, con limiti di risorse e diagnostiche. Successiva generazione di un parser specializzato. La macchina iniziale esegue soltanto reti per cui la predizione è stata validata; non è un riconoscitore generalizzato di qualunque CFG. L'eventuale interprete di grammatiche arbitrarie è fuori ambito.

Lexer e parser rimangono separati: il primo può avere modalità lessicali come stringa e commento; il secondo opera su token. Possono condividere principi e strumenti di visualizzazione. Non introdurre automaticamente uno scannerless parser. Uno stack sintattico non sostituisce le regole degli escape lessicali.

## G02 — Alfabeto e terminali

L'algoritmo generale non deve dipendere dal significato applicativo dei simboli. Distinguere il simbolo d'ingresso, il descrittore del terminale, il valore acquisito e la provenienza. Inizialmente usare i token reali del compilatore; mantenere il dominio di caratteri supportato dal riconoscitore regolare. Eventi e altri domini sono possibilità, non deliverable iniziali.

Preferire terminali descritti come dati: categoria di token, simbolo esatto, parola esatta, insieme di caratteri nel dominio supportato. Non richiedere predicati arbitrari opachi. Per l'analisi dei conflitti prevedere appartenenza, intersezione, unione, differenza e test di vuotezza per il dominio effettivamente supportato. Le operazioni devono essere esatte nel dominio dichiarato; un'operazione non decidibile o non supportata restituisce un limite esplicito, non una falsa prova di disgiunzione.

Una partizione finita delle classi rilevanti consente di analizzare alfabeti con valori illimitati (numeri, parole, stringhe) senza enumerare i valori. Ad esempio `Word("match")` è compatibile con `Word` generico, se il lexer lo rappresenta così. La partizione non riserva automaticamente parole e non spezza gli identificatori. Il valore originale e le coordinate restano disponibili per AST e documentazione.

**R01 è invariato.** `current match result` è una sequenza multiword da trattare secondo la grammatica approvata; non si può usare l'esistenza di un selettore o un tipo per spezzarla. Le regole esatte delle keyword contestuali restano un punto di formalizzazione della grammatica B, non una scelta implicita dell'alfabeto.

## G03 — Produzioni, riferimenti e ricorsione

Identità tipizzate dei contesti, inizialmente un sum type per la grammatica concreta. Riferimenti simbolici, non nomi testuali fragili o valori ciclici. La validità del tipo di un riferimento non prova l'esistenza della relativa definizione nella grammatica assemblata: occorre validare la tabella delle produzioni, la radice e l'unicità delle definizioni.

Risoluzione e indicizzazione a build-time; identità dichiarative conservate nei metadati. Indici interni deterministici per lo stesso input; non promettere stabilità numerica fra versioni. Modularità mediante insiemi di produzioni composti e validati congiuntamente; estensioni aperte dei sum type e conflitti fra plugin sono fuori ambito iniziale.

Verificare riferimenti mancanti, duplicati, raggiungibilità, produttività, nullable, avanzamento e ricorsione diretta/indiretta senza consumo. Le ricorsioni sinistre produttive sono distinguibili dai cicli improduttivi: la prima categoria può essere lecita in altri backend, ma non deve entrare nell'esecutore predittivo iniziale senza trasformazione verificata.

La rappresentazione parametrica ricorsiva va compilata e testata nel bootstrap A prima di adottarla. Se il checker non la supporta, isolare il blocker e proporre la minima soluzione coerente (eventualmente un tipo concreto tipizzato per il primo consumer); niente `Any`, coercizioni non verificate o duplicazione permanente.

## G04 — Risultati tipizzati, acquisizioni e azioni

Ogni contesto dichiara il tipo di risultato. Un terminale può conservare il valore originale; una sequenza compone prodotti, una scelta può proiettare un tipo comune o una somma, una ripetizione una lista, un facoltativo `Option`, un riferimento il tipo della produzione invocata. Le forme di prodotto e somma possono essere derivate o dichiarate esplicitamente; non si presume l'esistenza di tuple eterogenee o GADT nuove.

Capture nomina/conserva un valore, Discard lo esclude dalla proiezione semantica, non dalla provenienza o dal CST se richiesto. Aggregare acquisizioni in strutture tipizzate, rispettando ordine, arità, opzionalità e confini. Le azioni semantiche sono funzioni Mira, non stringhe JS/PHP. Verificare parametri e risultati mediante il type checker ordinario; nessun cast dinamico per nascondere una mancata compatibilità.

Due percorsi: l'interprete RTN di riferimento produce struttura sintattica ispezionabile (CST o proiezione equivalente, con origini), poi una trasformazione tipizzata; il parser specializzato può produrre direttamente il risultato richiesto. Condividere descrizioni delle acquisizioni e costruttori semantici per quanto possibile. Nessun CST obbligatorio per l'esecuzione specializzata.

Predizione separata dalle azioni: niente esecuzione durante lookahead, niente effetti speculativi, niente fallback ad altre alternative dopo un errore semantico. Azioni pure per il prototipo; il checker non garantisce ancora in generale tale purezza, quindi verificare i consumer fidati. Errori prevedibili mediante `Result`; le azioni fallibili producono una diagnostica della fase corretta. Non confondere errore grammaticale, di riconoscimento, di risoluzione e di tipo.

## G05 — Semantica delle scelte

`Choice` ha semantica non ordinata: invertire le alternative non cambia il linguaggio ammesso. Se più derivazioni comportano risultati diversi, il generatore non ne seleziona arbitrariamente una. Il conflitto di predizione non prova l'ambiguità della grammatica; l'assenza di conflitto per una strategia validata è una garanzia relativa alla classe supportata, non un algoritmo universale di decisione dell'ambiguità.

Progressione: predizione diretta; condivisione di prefissi; lookahead limitato; eventuale lookahead più esteso dopo evidenze concrete. Il primo esecutore può rifiutare i conflitti non gestiti, con produzione, alternative e prefisso discriminante o insieme in conflitto. Non introdurre backtracking generalizzato, priorità implicite, greedy implicito per risolvere conflitti o semantica PEG. Una eventuale scelta ordinata è un costruttore distinto da sottoporre a review quando emerga un caso d'uso.

Anche il proseguimento o l'uscita da una ripetizione è un punto decisionale. Un ciclo illimitato nullable deve essere rifiutato o trasformato con prova di equivalenza, non lasciato all'esecuzione. Nessuna trasformazione deve cancellare effetti semantici o molteplicità di acquisizione.

Applicazioni discorsive: riconoscere prima segmenti sintatticamente delimitati. Eventuali interpretazioni posizionali o mixfix sono risolte tramite identità dichiarate, mai attraverso l'inferenza dei tipi o il longest-match di parole. Se coesistono due identità compatibili, la diagnostica è esplicita. Per le forme non ancora normate (vedi normalizzazione §20), conservare l'incertezza e richiedere decisione, non inventare una regola di priorità.

## G06 — Analisi e specializzazione

Pipeline logica: validazione strutturale → analisi delle produzioni → costruzione RTN → specializzazione predittiva → esecuzione o generazione. Le rappresentazioni possono essere condivise; non imporre un nuovo tipo per ogni passaggio. Le analisi sono dati interrogabili da Docs, Studio e test, non informazioni ricostruite separatamente dai consumer.

Analisi iniziali:

| Proprietà | Strategia / invariante |
|---|---|
| Raggiungibilità | Traversata del grafo dei riferimenti a partire dalla radice |
| Produttività | Punto fisso: esistenza di una derivazione finita |
| Nullable | Punto fisso a partire da false; sequenze, scelte, riferimenti e minimi di ripetizione |
| FIRST | Propagazione di insiemi finiti di classi di simboli; attraversare prefissi nullable |
| FOLLOW | Propagare FIRST dei suffissi e FOLLOW dei chiamanti se il suffisso è nullable; EOF alla radice |
| Consumo minimo | Minimo delle alternative, somma delle sequenze, moltiplicazione per il limite inferiore; infinito per impossibilità, con aritmetica sicura |
| Ricorsione senza consumo | Grafo delle chiamate raggiungibili prima di consumare input, incluse produzioni nullable; analisi dei cicli |
| Decisione predittiva | Insiemi PREDICT con FIRST e continuazioni/FOLLOW per alternative nullable; verificare anche la scelta entra/esci dei cicli |

Le definizioni devono rispettare l'alfabeto concreto, distinguendo EOF da un token consumabile. Usare worklist o punto fisso semplice secondo le esigenze, con terminazione dimostrabile per il dominio finito; eventuale budget esaurito significa analisi incompleta, non grammatica valida. I simboli attesi in un dato frame possono essere più precisi del FOLLOW globale grazie alla continuazione concreta.

Fattorizzazione: condividere prefissi comuni senza cancellare identità di produzione, capture, ordine e azioni. Prima implementare casi strutturalmente equivalenti; non unificare due chiamate con contratti semantici differenti solo perché riconoscono lo stesso linguaggio. Emettere mappe di provenienza dalla rete specializzata alle produzioni originali.

Riutilizzare Thompson, chiusura epsilon, move e insiemi canonici nei sottoproblemi realmente regolari. Non applicare la determinizzazione NFA→DFA a una RTN intera ignorando lo stack, e non fondere percorsi con capture non equivalenti. Riutilizzare codice solo dopo verifica degli invarianti; i moduli esistenti sono specifici per ASCII e per DFA limitati. Un confronto di LOC o una somiglianza algoritmica non dimostra il riuso.

La prima strategia è LL(1), eventualmente dopo fattorizzazione. Lookahead limitato superiore a uno soltanto per un conflitto concreto; LR, GLR, PEG e predizione adattiva rimangono valutazioni future. Le catene di operatori potranno essere specializzate in cicli/fold o tramite primitive di precedenza esistenti: la tabella normativa B resta l'unica fonte della precedenza.

## G07 — Generazione strutturale del parser

La RTN validata può essere interpretata o trasformata in funzioni Mira specializzate. `Consume` diventa controllo e avanzamento; `Call` invocazione; `Return` restituzione; decisioni predittive diventano condizionali; ripetizioni diventano cicli o ricorsione verificata; capture diventano binding; azioni semantiche invocazioni tipizzate. Stack nativo o esplicito in base alle capacità e ai limiti del target, da misurare. Nessun requisito di dispatch dinamico o di conservare la grammatica nel parser Fast se non necessario.

Fonte della generazione: AST Mira strutturale, non concatenazione manuale di frammenti di codice. Nomi sintetici igienici, identità distinte dalle etichette di stampa. Il type checker deve controllare il programma generato; non saltare risoluzione o controlli. Riutilizzare `Result`, le primitive di composizione, il Compiler API e gli emitter canonici.

**Blocker noto alla baseline:** `Compiler / Expression` espone l'algebra strutturale di espressioni; il confine inverso e l'emissione C2.5a/b supportano soltanto il sottoinsieme chiuso ammesso, non interi programmi con dichiarazioni, binding e funzioni ricorsive. Verificare lo stato reale prima di generare. Estendere incrementalmente il confine nel percorso di self-hosting; se necessario, usare un printer strutturale Mira come adattatore temporaneo di build. Il printer emette la grammatica A quando il compilatore è ancora A; il sorgente generato è un artefatto, non una seconda implementazione manuale. Nessun round-trip testuale obbligatorio tra passaggi interni. Rimuovere l'adattatore quando il programma AST completo è accettato dalla pipeline. Non attendere Mira Meta completo per il primo esperimento.

I due backend devono preservare esito, cursore finale, struttura semantica, ordine delle acquisizioni, diagnostica e origini secondo contratti espliciti. La verifica differenziale non sostituisce fixture indipendenti: un errore comune di grammatica o rete può essere replicato da entrambi. Misurare separatamente generazione, compilazione ed esecuzione, non presumere speedup o zero cost.

## G08 — Diagnostica, provenienza e introspezione

Modalità concettuali Fast, Diagnostic, Interactive e Trace, ottenute dalla stessa infrastruttura. Prima definire un unico contratto rigoroso e un'esecuzione tracciabile; derivare le specializzazioni quando utili. Fast conserva la diagnostica essenziale; non eliminare le informazioni obbligatorie del compilatore. L'editor non introduce una seconda grammatica.

La diagnostica strutturata comprende fase, codice/motivo, simbolo effettivo o EOF, insieme dei terminali attesi, span, contesto e continuazione pertinente; quando noto, origine dell'apertura di un delimitatore e correzione candidata. Le correzioni sono suggerimenti, non interpretazioni normative. La CLI e Studio proiettano lo stesso contratto con presentazioni differenti.

Un snapshot informativo contiene posizione, contesti attivi, simboli attesi e delimitatori aperti. Uno stato riavviabile richiede anche cursor/source revision, continuazioni, acquisizioni parziali e invarianti di validità. Non promettere ripresa del parsing da snapshot incompleti. Traccia opzionale di Consume, Call, Return, Epsilon e decisioni; evitare di materializzarla nel parser ordinario se non richiesta.

Parsing incompleto: distinguere successo, errore e prefisso incompleto in modalità Interactive. Un EOF inatteso non equivale a successo; la compilazione rigorosa deve rifiutare strutture mancanti. Recupero futuro mediante inserimento, cancellazione, sostituzione e sincronizzazione, con budget, avanzamento, provenienza dei token sintetici e diagnostica persistente. Un risultato recuperato non è emettibile come programma valido. Se il recupero non è ancora implementato, dichiararlo; il primo slice richiede diagnostica del prefisso, non un IDE incrementale completo.

Provenienza lessicale (lexeme, span), sintattica (produzioni e token), semantica (nodi e binding), trasformazionale (origini di nodi generati/migrati). Riutilizzare `Source Anchor`, origini per occorrenza e identità del Compiler API; evitare una seconda convenzione di coordinate. Verificare equivalenza JS/PHP per newline, Unicode, EOF e intervalli vuoti, sulla base del contratto lexer reale. Nessuna perdita di commenti o parentesi disambiguanti nel migratore: conservare CST o metadati sufficienti.

L'autocompletamento sintattico deriva dai terminali ammissibili; quello semantico deriva dai nomi, scope, tipi e firme. Le informazioni semantiche migliorano i suggerimenti, non la segmentazione multiword. Parsing incrementale e editing strutturale sono evoluzioni successive: richiedono invalidazione, identità delle regioni e verifica di equivalenza con full parse. Nessuna garanzia dedotta dal solo stack dei contesti.

## Integrazione con la normalizzazione A→B

La specifica P/R resta normativa per il linguaggio. La nuova algebra grammaticale deve rappresentarne le strutture prima del lowering, senza modificare l'AST canonico più del necessario.

| Decisione syntax | Responsabilità della grammatica e del frontend |
|---|---|
| R01 | Riconoscere sequenze di parole intere e delimitatori; separare risoluzione |
| R02/P03–05 | Conservare parentesi, placeholder e confine dello scope; desugar dopo riconoscimento |
| R03/P06–07 | Distinguere firme, dichiarazioni, identità del selettore e parametri |
| R04/R06 | Riconoscere catene e preservare ordine; verificare monotonia e lowering lazy |
| R07.a/d | Distinguere nullary postfix, raggruppamento/sezione, gruppi vuoti/unitari/multipli |
| R07.b/c/e/h/i | Preservare segmenti e label; binding statico dei rest e tipi funzionali |
| R07.f/g/j | Spread e pipeline contestuali, gruppo vs valore, cardinalità dimostrata |
| R07.k | Preservare delimitatori disambiguanti, segnalare conflitti fra identità |
| P11–15 | Costruttori, match e if; laziness e tipizzazione in fasi proprie |
| R05 | AST(A)→AST(B)→printer(B), round-trip e convergenza del bootstrap |

La grammatica A è un riferimento congelato: conservare il compilatore/lexer/parser e gli artefatti necessari, senza mantenere due implementazioni in evoluzione. La nuova infrastruttura viene scritta inizialmente in Mira A. Il parser B può riconoscere sorgenti B prima che il compilatore sia in grado di compilare se stesso in B; non confondere queste milestone. Migrare solo dopo aver verificato una capacità sufficiente del printer, del checker e degli emitter. Confrontare semantica e trace di effetti su JS/PHP; non imporre uguaglianza degli AST fra forme deliberatamente cambiate. Verificare poi convergenza B→B secondo artefatti e invarianti deterministici espliciti.

La normalizzazione non autorizza modifiche arbitrarie a keyword contestuali, forme mixfix non coperte, frontiera fixed/rest con spread dinamico, pattern match o altre questioni aperte. Le API illustrative G non costituiscono nuove sintassi.

## N0.G — Esperimento verticale e piano incrementale proposto

### Gate N0: baseline e specifica

Prima di N0.G: verificare HEAD e stato delle PR, congelare un commit effettivamente verde, registrare i workflow e gli artefatti reali; predisporre branch dedicato con base dichiarata, fixture indipendenti, harness differenziale riusabile e documentazione. La candidata storica è `3158fbe` (PR #384, Mira 0.108). Nell'audit precedente risultavano cinque workflow riusciti, 326 test statici e 19 dogfood; preview pubblicata non verificata (deploy skipped). Queste sono evidenze storiche, non una verifica di questa redazione. Il branch Meta #386 era separato e presentava un errore successivo; non renderlo prerequisito né integrarlo silenziosamente.

### N0.G1 — Primo consumer e algebra

Formalizzare soltanto il sottoinsieme parentetico: riconoscere espressioni atomiche e annidate nel dominio dei token reali, separando la forma parentetica dal contesto applicativo. Definire riferimenti tipizzati e capture minime. Verificare bootstrap A, contratto regolare invariato, riferimenti mancanti/duplicati e dominio dei terminali. Documentare eventuali blocchi del type checker prima di ampliare il progetto. Mira Docs: vista reale della grammatica e delle identità delle produzioni.

### N0.G2 — Analisi, fattorizzazione e RTN

Implementare in Mira le analisi G06 strettamente necessarie, generazione RTN, invariante di stack e decisioni LL(1). Testare terminali sovrapposti, prefissi comuni, nullable, ripetizioni e cicli ricorsivi senza consumo. Verificare che le reti generate non confondano alternative semantiche. Costruire un interprete con budget e diagnosi; confrontarlo con fixture normative indipendenti. Mira Docs: rete originale/specializzata e risultati reali dell'analizzatore.

### N0.G3 — Forme parentetiche e risultati

Collegare la rete ai lettori di espressioni/token esistenti dove il contratto è compatibile, preservando il confine di versione. Il sottoinsieme deve distinguere parentesi di una sola espressione, gruppi espliciti vuoti/unitari/multipli, parentesi annidate e postfix nullario `()` nel contesto corretto. La virgola interna a lista/record/parentesi annidate non modifica la categoria esterna. Gestire la struttura dei placeholder in questo slice senza anticipare l'intero desugaring; il supporto completo alle sezioni e allo spread verrà nei rispettivi incrementi se non già disponibile. Nessun nuovo parser manuale delle forme scelte. Mira Docs: Context Stack / Result Inspector con dati reali.

### N0.G4 — Generazione tipizzata

Generare strutturalmente un parser equivalente, inizialmente per il sottoinsieme G3. Riutilizzare i costruttori AST e verificare la compilazione JS/PHP. Se l'API di programmi completi non è disponibile, esplicitare il blocker e dimostrare la più piccola generazione possibile; l'adattatore printer temporaneo è ammesso secondo G07. L'esperimento non si dichiara completato se manca il percorso specializzato: riportare successo parziale del riferimento e gate ancora aperto. Mira Docs: codice effettivamente generato e risultati verificati; nessun output simulato.

### N0.G5 — Diagnostica, prove e decisione go/no-go

Verificare errori e prefissi, equivalenza della rete e del parser generato, benchmark separati e sentinelle applicative. Documentare difetti e alternative. Esito: proseguire con il backend predittivo per N1–N9 se il costo/beneficio è adeguato; oppure circoscrivere il backend e proporre rimedi ai conflitti dimostrati. Non bloccare indefinitamente self-hosting o percorsi applicativi per inseguire la generalizzazione. Qualsiasi fallback manuale va dichiarato come limite temporaneo, non come successo del generatore.

### Matrice minima del prototipo

I frammenti sotto sono fixture per il riconoscimento nel contesto indicato, non necessariamente programmi completi ben tipizzati. Ogni test eseguibile costruito a partire da queste fixture includerà almeno un identificatore multiword. I test delle sole forme interne sono distinti dai test di binding e compilazione.

| ID | Input / scenario | Risultato atteso |
|---|---|---|
| G-P01 | `format name (current person);` | argomento singolo delimitato, non gruppo |
| G-P02 | `process values (,);` | gruppo vuoto, non nullary |
| G-P03 | `process values (total hours,);` | gruppo unitario |
| G-P04 | `process matrix (total hours, hourly rate);` | gruppo multiplo, non due argomenti fissi |
| G-P05 | `format name ((current person));` | annidamento, un argomento |
| G-P06 | `process values ([total hours, hourly rate]);` | virgola interna alla lista, non gruppo esterno |
| G-P07 | `format name ("hello, world");` | virgola interna al token Text, non gruppo |
| G-P08 | `get current handler () 10;` | invocazione nullaria postfissa seguita da argomento, non gruppo |
| G-P09 | `get current handler! 10;` | stessa struttura semantica di G-P08, origine distinta |
| G-P10 | `transform values (_ + hourly rate);` | confine del blocco implicito conservato; lowering completo in N3 se differito |
| G-P11 | `calculate fee (total hours,` | prefisso incompleto, continuazioni contestuali; rifiuto in modalità rigorosa |
| G-P12 | `calculate fee (total hours];` | chiusura incompatibile e span corretto |
| G-P13 | `calculate fee (total hours,, hourly rate);` | virgola inattesa |
| G-P14 | `calculate fee (total hours;` | chiusura mancante, nessun AST emettibile |
| G-P15 | `format name (current person) trailing words;` | conservare il confine della produzione e segmenti residui; nessuna decisione per tipi |
| G-A01 | produzione referenziata non definita | errore di validazione prima dell'esecuzione |
| G-A02 | due definizioni della stessa identità | errore esplicito |
| G-A03 | due terminali sovrapposti | conflitto o decisione validata da continuazione, mai priorità implicita |
| G-A04 | ricorsione senza consumo | diagnostica del ciclo, non hang |
| G-A05 | repeat illimitato nullable | diagnostica di avanzamento |
| G-A06 | permutazione Choice disgiunte | stesso esito e valore semantico, salvo metadati non semantici |
| G-A07 | prefissi comuni con capture distinte | preservazione dei risultati dopo fattorizzazione |
| G-A08 | terminale impossibile | transizione non percorribile / diagnostica secondo contratto |
| G-A09 | EOF residuo dopo successo locale | rifiuto se richiesta accettazione completa |
| G-A10 | budget insufficiente | risultato esplicito di limite, mai successo o ambiguità inventata |
| G-D01 | input con Unicode in stringa e CRLF | coordinate coerenti con il lexer su JS/PHP |
| G-D02 | nested contexts con delimitatori diversi | attese contestuali e ritorni corretti |
| G-D03 | diagnostica e trace attivate/disattivate | stessa accettazione e risultato, diagnostica essenziale invariata |

Estendere con proprietà su input generati con profondità e lunghezza limitate: accettazione, rifiuto, equivalenza dei cursori e delle proiezioni, conservazione delle origini, permutazione delle alternative quando disgiunte; generare anche input malformati. Non generare soltanto casi positivi dalla grammatica stessa. Test di caso particolare con commenti e placeholder/scoping nella fase corrispondente. Non attribuire al prototipo il supporto completo di tutte le fixture P/R.

### Integrazione N1–N9

| Incremento | Focus e isola dinamica Docs |
|---|---|
| N1 | R01, lexer e delimitatori — Name & Token Lab |
| N2 | Precedenza e nullary postfix — Precedence Lab |
| N3 | Blocchi, sezioni, applicazione n-aria — Section Lab |
| N4 | Gruppi e rest — Argument Binding Lab |
| N5 | Spread, pipeline, cardinalità — Spread Lab |
| N6 | Firme, tipi, mixfix — Type System Lab |
| N7 | Confronti concatenati e ordine — Evaluation Lab |
| N8 | Costruttori, match e forme lazy — Pattern Matching Lab |
| N9 | Printer B, migrazione di massa, self-hosting e convergenza — Migration Lab |

Questa sequenza è la roadmap concordata, con N0.G inserito dopo la baseline e prima dell'adozione progressiva. N0.G può anticipare una struttura necessaria al prototipo ma non certifica l'intera feature N2/N3/N4. Il printer si sviluppa incrementalmente, non solo in N9. Ogni incremento deve mantenere i sentinella applicativi e la possibilità di review.

## Riutilizzo concreto da verificare

| Modulo o risorsa alla baseline | Uso candidato e limite |
|---|---|
| `lib/grammar.mira` | API e algebra regolare esistente; preservare contratti |
| `Compiler / Grammar NFA` | Thompson; grafo tipizzato ASCII e limiti espliciti, non RTN completa |
| `Compiler / Grammar Closure` | chiusura e move, solo per sottoproblemi compatibili |
| `Compiler / Grammar Determinization` | subset construction; non generalizzare senza stack |
| `Compiler / Grammar Machine` | DFA, trace, accessi nativi tipizzati |
| `Compiler / Expression`, `Compiler / Type` | algebra AST e tipi, fold/rewrite |
| `Compiler / Primary Expression`, `Field Application`, `Expression Precedence`, `Expression Operators` | lettori correnti e policy da confrontare/riusare senza congelare errori A in B |
| `Compiler / Parsed Bodies`, `Name Resolution` | proiezioni, origine e identità; distinguere annotazioni da tipi inferiti |
| `Compiler / Numeric Interval` | prove di cardinalità per gli incrementi spread/rest |
| `Data / Outcome` | Result, Option e composizione; evitare propagazione duplicata |
| `Compiler / Round Trip` e bridge esistente | confine di espressioni chiuse, da estendere per programmi completi |
| `lib/doc-static.mira`, `lib/doc.mira`, `docs/mira-doc/` | componenti, documenti e isole effettive |
| `scripts/build-docs.mjs`, `scripts/doc-static-host.mjs`, `scripts/doc-measurements.mjs` | pipeline esistente e provenienza misure; logica host transitoria, non duplicare |
| `test/dogfood.test.mjs` e suite esistenti | trasporto e regressioni; nuove fixture e algoritmi di test in Mira |

Questi sono candidati di riuso, non un impegno a estrarre tutti i moduli né una misurazione di riuso già effettuata. Riferimento: `https://github.com/Spyryto/Mira/tree/3158fbe1c8492ce7664534bf174e4f21cbe5717c`.

## Mira Docs, Studio e criteri di verifica

Ogni incremento ha almeno una sezione/isola funzionante, compilata tramite la pipeline reale, con esempi modificabili ove appropriato. Le viste devono leggere Grammar Analysis, RTN, trace, diagnostica e codice dal compilatore effettivo; non ricreare una grammatica in JS per la UI. Distinguere profilo ufficiale A, profilo B sperimentale, fixture normativa e modalità recuperata. Riutilizzare GUI e Doc Component; rispettare le istruzioni UI del repository. Mostrare codice Mira e target JS/PHP, ma distinguere emissione PHP da esecuzione PHP reale. Non affermare che l'isola esegua PHP se il browser mostra solo il sorgente emesso.

Criteri misurabili per N0.G: revisioni, versione, target/runtime, input e quantità di token, modalità, warmup/campioni, ambiente e unità dichiarati. Tempo di analisi/generazione della grammatica, tempo di compilazione del parser, tempo di parsing escluso trasporto, throughput token/s, memoria/allocazioni dove misurabili, dimensione del codice e dei dati inclusi, LOC manuali vs generati per scope omogeneo. Misurare validi, non validi, annidati e prefissi comuni; riportare mediane e dispersione. Non inferire costo runtime PHP da tempi di trasporto o dal solo emitter JS. Nessun nuovo filone di profiling della frontiera Haxe/Mira se non blocca un passo. Definire regressioni significative rispetto ai dati osservati, non una soglia inventata prima delle misure.

Gate per ogni PR: test positivi/negativi indipendenti, equivalenza su JS/PHP dei comportamenti applicabili, origini e diagnostica, suite di regressione esistenti, self-hosting secondo stato reale, sentinella GUI con persistenza, full-stack DB/remoting, lifecycle/failure e Studio/Docs. CI applicabile completamente verde sulla revisione esatta, preview revision-specific verificata secondo workflow quando richiesta, review dell'utente prima del merge. Una CI verde non dimostra copertura di ciò che non viene eseguito. Registrare link ai run, artefatti e limiti. Nessun merge automatico.

## Decisioni aperte e criterio di arresto

Restano da verificare: supporto bootstrap ai sum parametrici ricorsivi; rappresentazione delle azioni eterogenee e generazione delle firme; riuso effettivo NFA/DFA senza perdita delle capture; sufficienza della predizione sulla grammatica B; supporto del Compiler API a programmi interi; coordinate cross-target; costi di stack, memoria e runtime. La prova della piena grammatica B, lexer generato completo, PEG/LR, recovery avanzato, parser incrementale e sistema Meta generalizzato non sono requisiti di N0.G1.

Se il prototipo mostra un limite: riportare fixture minima, classe del problema, componente responsabile, alternative coerenti e costo; non modificare P/R o allargare lo scope automaticamente. Se il costo del percorso generato è sproporzionato, mantenere il risultato di ricerca e chiedere una decisione sulla continuazione. Le specifiche non sono test passati.

**Stato della presente redazione:** nessuna modifica al repository, nessuna nuova CI, nessun nuovo benchmark, nessuna preview verificata. I dettagli dei sottoincrementi N0.G1–G5, dei nomi interni e della matrice supplementare sono proposte tecniche per attuare le decisioni approvate; non costituiscono nuove regole di sintassi. Il prossimo intervento è N0, con verifica della base e commit documentale su branch dedicato prima dell'esperimento.
