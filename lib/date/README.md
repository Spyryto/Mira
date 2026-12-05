# Date civili (Mira 0.86)

Servizio Services / Date con tipo opaco Date; il provider nativo usa
una rappresentazione privata {iso: Text}. La stringa è sempre YYYY-MM-DD,
calendario gregoriano prolettico, anni 0001–9999. UTC è un dettaglio
dell'aritmetica nativa, non parte della data. Niente tempo locale.

| Selettore | Significato |
| --- | --- |
| valid date: | Validazione senza eccezione |
| date from: | Costruzione controllata |
| iso of: | Stringa ISO canonica |
| add days:to: | Somma giorni interi, anche negativi |
| days between:and: | Seconda data meno prima |
| weekday of: | Lunedì 1, domenica 7 |

Errori di costruzione o aritmetica: invalid_date, invalid_day_count,
date_out_of_range. Non si accettano normalizzazioni automatiche,
orari, fusi o anni fuori intervallo. Il conteggio dei giorni è Number
con verifica di integrità al confine host; non è ancora Result.

Dal root, dopo npm run build:

```sh
node dist/mira.cjs lib/date/App.mira js --checked --tree-shake --host lib/date/host.json --bindings lib/date/bindings.json
node dist/mira.cjs lib/date/App.mira php --checked --tree-shake --host lib/date/host.json --bindings lib/date/bindings.json
```

JS: caricare date-host.js e passare MiraDateHost come __miraHost.
PHP: assegnare a $GLOBALS["__miraHost"] la mappa di require date-host.php
prima di eseguire il programma generato. Il servizio non accede
all'orologio né ha dipendenze esterne.

## 0.89.6: Date Safe

Contratto indipendente in lib/common/Services/Date Safe.mira, provider in lib/date/Providers/Date Safe Native.mira, Date Error in lib/common/Data/Date Outcome.mira. try date from: e try add days:to: restituiscono Result (Date, Date Error). Errori InvalidDate, InvalidDayCount (conteggio non intero/finito o oltre 3652058), DateOutOfRange (risultato fuori 0001–9999). Number resta la firma per poter riportare esplicitamente conteggi invalidi. Nessun cambio a date from:, add days:to: o al tipo opaco originale. Adapter nativi catturano solo DateFault previsto; ricostruzione pubblica valida di nuovo la stringa ISO di successo. Il pilota usa la composizione Studio e i binding statici, non è ancora disponibile un comando multifile autonomo per Date Safe. Costi non misurati.


## Soil Date Safe — primo consumer sperimentale di Number

Il provider alternativo Providers / Soil Date Safe usa safe integer e absolute value del contratto Number per verificare in Mira il conteggio civile (±3652058 giorni). Il percorso invalido ritorna Err prima di invocare l'aritmetica; verifica comunque la data per preservare InvalidDate prima di InvalidDayCount, anche su valori opachi malformati forniti dall'host. La costruzione fallibile usa valid date e date from del servizio già esistente. Per un conteggio valido si riusa la capability nativa try add days, compresi i controlli difensivi di data e conteggio, gli esiti di overflow e il calendario gregoriano. Nessun algoritmo calendario duplicato o cambiamento del tipo Date. L'adapter e i binding dei consumer esistenti restano identici; una sola scope host è estesa al nuovo provider. La piccola conversione di envelope è duplicata temporaneamente rispetto a Date Safe Native per mantenere il baseline indipendente; condividere tale codice solo se si adotta il provider. Il progetto examples/soil-date abilita extern esplicitamente, confronta entrambi i provider su JS/PHP, inclusi date bisestili, estremi 0001–9999, valori non numerici e precedenza errori. Nessun vantaggio temporale presunto: il percorso valido ripete il controllo numerico al confine, quello invalido evita l'aritmetica. CI da verificare. Nessun consumer migrato.
