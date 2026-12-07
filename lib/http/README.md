# HTTP text (Mira 0.88)

Services / Http è un modulo Mira puro: get text: costruisce il descrittore
dell'effetto, successful: classifica status 2xx. App.mira esporta due
funzioni. L'host associa "http text" a un endpoint assoluto scelto
dall'applicazione host, non dal sorgente Mira. Il payload è true (nessun
parametro in questa iterazione). La risposta è {status: Number, body: Text};
4xx/5xx sono risposte normali, non errori di trasporto. Redirect rifiutati.

JS: MiraHttpHost.textService(url, {maxBytes, timeoutMs}) produce un
handler per MiraEffects.createApp; fetch nativa, credenziali omesse,
streaming UTF-8 rigoroso e limite prima di accumulare oltre maxBytes,
deadline con AbortController, cancellazione alla chiusura dell'app.
PHP: require http-host.php, Mira\Http\textService(url, maxBytes, timeoutMs)
produce un callable sincrono basato sullo stream HTTP nativo
(allow_url_fopen deve essere attivo). Timeout PHP di inattività, non
deadline assoluta; fallimento di apertura è http_transport. Non è un
scheduler PHP asincrono. Limite default 65536 byte (max 262144),
timeout default 10000 ms (max 60000). Errori: http_transport,
http_redirect, http_timeout, http_too_large, http_invalid_text,
invalid_http_payload e, su JS, http_cancelled.

Solo GET testuale, UTF-8, nessuna autenticazione, header arbitrario,
retry, download binario, POST o URL dinamico. Il browser deve poter
leggere la risposta (same-origin/CORS). PHP chiede identity encoding;
non si promette equivalenza con risposte compresse o server difettosi.
Il binding host è fidato: non passare URL provenienti da utenti.
Non è una difesa SSRF per URL arbitrari. Il laboratorio Studio usa
un file same-origin versionato e disponibile offline.

0.89.1: PHP verifica il Content-Length dichiarato per risposte senza Transfer-Encoding (eccetto 204), e rifiuta EOF prematuro come http_transport. Non garantisce rilevazione di ogni framing malformato.


## Soil HTTP — policy degli esiti e primo consumer

Il modulo concreto Services / Http Outcome non richiede un provider,
adapter, extern o nuova primitiva. body from response: riusa successful:
del modulo Http e restituisce Result (Text, Http Failure): Ok del body
per status 2xx (anche vuoto), Err HttpStatus con lo status originale
negli altri casi. Il record è quello già validato dal trasporto fidato;
questa funzione non è un validatore wire di record arbitrari.
http failure from: converte i codici di errore del trasporto in varianti
nominali (HttpTransport, HttpRedirect, HttpTimeout, HttpTooLarge,
HttpInvalidText, HttpCancelled, InvalidHttpPayload); codice sconosciuto
diventa UnknownHttpFailure. http failure code: proietta i codici stabili;
HttpStatus conserva il numero nella variante ma viene proiettato a
http_status; UnknownHttpFailure diventa http_unknown. Non viene
catturato alcun errore del runtime né introdotto un nuovo scheduler.
Lesson Import usa body from response: e http failure code: per decidere
se decodificare la lezione; risultato pubblico invariato. Lesson Import converte anche i codici di trasporto con rejectHttp nel
programma Mira: i codici noti restano stabili, quelli sconosciuti diventano
http_unknown. Studio conserva la bozza, ignora risposte obsolete e separa
le eccezioni del trasporto dagli errori di esecuzione del programma.
Il dispatcher generico MiraEffects non cambia. Il test esegue il modulo puro
su JS/PHP, verifica status, body vuoto, Unicode, varianti, codici,
rifiuti statici e usa la pipeline di build/dogfood del consumer esistente.
Nessuna nuova chiamata di rete nei test del modulo e nessuna modifica
a URL fidati, redirect, streaming, budget, UTF-8 o cancellazione negli
adapter esistenti. Nessuna misura temporale dichiarata. CI da verificare.

## Contratto unificato opt-in

`http outcome from:` riceve `Result ({status: Number, body: Text}, Text)`
e restituisce `Result (Text, Http Failure)`. `textOutcomeService` in JS/PHP
riusa `textService` e adatta il solo ABI Ok/Err; la policy rimane Mira.
La registrazione del servizio è esplicita: con MiraEffects un errore
HTTP previsto è un valore del reply (`ok: true, value: Err ...`), non
un errore dello scheduler. Le capability, la fiducia nell'URL, i limiti e
la cancellazione non cambiano. PHP resta sincrono. Le API storiche e i
consumer esistenti non vengono migrati automaticamente. Test di composizione
con il vero scheduler, fetch simulata, parità della policy JS/PHP e payload
invalido PHP senza rete. Nessuna garanzia di overhead zero.

## Soil HTTP Lab (GUI)

Studio espone una pagina dedicata: GET same-origin, 404, timeout e
risposta lenta simulati tramite fetch iniettata nel vero adapter.
I descrittori GUI, il modello immutabile e il filtro per ID sono Mira;
la policy checked del progetto soil-http produce una proiezione per la
GUI. Anche modello iniziale, transizioni e descrittori effetti sono ora
checked in Mira (Lab Model, Lab Message, Lab Effect, Lab Change). I messaggi
nominali distinguono quattro richieste, cancellazione, risposta, errore
scheduler e ack ignorato. Il bridge JS valida e adatta i messaggi del
protocollo preesistente; non decide transizioni o servizi da lanciare.
Il bootstrap e la view GUI restano legacy: non ancora checked end-to-end.
Il reducer emette ora Lab Command (FetchLab con Lab Source, oppure AbortLab);
Lab Change specializza Change con questi comandi nominali. Il lowering puro
Mira associa ogni comando al descrittore Effect (Boolean) e al reply fisso
previsto dallo scheduler. Nessuna stringa service/reply nel reducer. La
validazione in ingresso al confine host resta necessaria: non è una prova
generica che un servizio nativo restituisca il tipo dichiarato. Il lowering
introduce valori intermedi; nessuna affermazione di costo zero per esso. Test del reducer su JS/PHP e rifiuti statici su entrambi. JavaScript collega renderer e scheduler,
conserva il controller attivo e propaga la cancellazione nativa; un nuovo
GET annulla quello precedente. Nessuna modifica allo scheduler generico.
La cancellazione è best effort: una risposta già completata può prevalere.
Il test monta il renderer effettivo con DOM di prova. I controlli Chromium
verificano inoltre GET reale, 404, timeout, cancellazione e sostituzione di
richiesta senza service worker, e GET dalla cache PWA offline. PHP compila
la policy, non esegue la GUI browser.

## Checked HTTP commands

Services / Http Command describes a fixed host GET capability http_text as Reply Command (Boolean, Http Reply, Message). The host supplies the endpoint and existing textService. HTTP status remains data; transport errors are Text. The generic build-time command packer combines it with typed RPC commands in the mixed integration fixture. No new transport or runtime endpoint; production HTTP Lab remains unchanged.
