# Mira SDK e applicazioni desktop

Decisioni condivise del 3 dicembre 2026. Baseline pubblicata: SDK 0.108 (28 novembre); consolidamento candidato 0.108.1, PR #262. Questa pagina distingue il contratto della candidata, i requisiti concordati e le proposte non implementate. Non è una promessa di release né una nuova specifica del linguaggio.

## 1. Obiettivi e criteri non negoziabili

Mira deve essere un linguaggio ricco con un runtime povero, e anche un ambiente pratico per costruire programmi reali. Lo sviluppatore non deve occuparsi della posizione del compilatore, copiare librerie standard, configurare JSON a mano o scrivere boilerplate JS/PHP per usare servizi ordinari. Deve poter partire con un solo runtime già installato, senza privilegi amministrativi, npm, Composer, Haxe o framework desktop obbligatori.

- Un comando stabile, utilizzabile da ogni progetto dopo l'eventuale aggiunta del launcher al PATH dell'utente; modalità portabile senza installazione di sistema.
- Dipendenze ricavate dagli import e dai contratti quando possibile. Configurazioni residue prodotte dagli strumenti, preferibilmente un configuratore scritto in Mira. JSON rimane un formato macchina.
- File, directory, database, rete e GUI devono essere immediati da usare. Non obbligare alla portabilità preventiva: iniziare da API native e astrarre solo esigenze comuni reali.
- Compile time first: risolvere provider, tipi, dipendenze e codice da includere staticamente; mantenere a runtime soltanto effetti e controlli realmente necessari.
- Distribuzione di applicazioni senza compilatore, quando il target e le capability lo consentono. Misurare separatamente dimensioni e costi, non promettere zero overhead.

Fonti: discussioni del progetto sull'SDK e MiraHost, principi architetturali e riutilizzo pragmatico, [quaderno di progettazione](design-notes.md), [PR #262](https://github.com/Spyryto/Mira/pull/262).

## 2. Baseline e consolidamento 0.108.1

La release 0.108 pubblicava un archivio JSON non compresso di 2.071.490 byte, bootstrap Node da 6.437 byte e PHP da 6.115 byte, oltre al checksum. Questi sono dati storici della 0.108, non misure della nuova candidata. I compilatori Haxe sono già distribuiti come JS e PHP eseguibili; entrambi emettono entrambi i target. Il browser esegue la GUI JS anche quando PHP ospita compilazione e server.

| Capacità | 0.108 | Candidata 0.108.1 |
| --- | --- | --- |
| Installazione versionata e offline | Sì | Sì |
| Compilazione/esecuzione console di base | Sì | Sì |
| GUI statica e server locale | Sì | Sì |
| Launcher unico Windows/POSIX | No | Implementato |
| Cache accanto all'SDK portabile | No | Implementato |
| doctor, template new | No | Implementato |
| Import fisici lib/ senza copia nel progetto | No | Implementato |
| Provider automatici per librerie logiche | No | Pianificato |
| Filesystem arbitrario per app GUI, SQLite e bridge desktop | No | Pianificato |
| WebView nativa e packaging dell'app | No | Pianificato |

Le feature SDK non vanno confuse con quelle del compilatore o degli esperimenti già presenti: ad esempio storage chiave-valore, contratti host tipizzati, build multifile e registro full stack sono già esplorati nel repository, ma non costituiscono ancora un SDK generico chiavi in mano.

## 3. Distribuzione, launcher e cache

La candidata produce i launcher mira.cmd e mira, i bootstrap mira.js e mira.php, l'archivio mira-sdk.json e mira-sdk.json.sha256. La workflow di pubblicazione su main predispone inoltre mira-sdk-portable.zip: una volta estratto, non richiede un secondo download per la versione inclusa. La release non va considerata esistente prima dell'effettiva pubblicazione degli asset.

```text
Mira SDK/
  mira.cmd
  mira
  mira.js
  mira.php
  mira-sdk.json
  mira-sdk.json.sha256
  .mira/versions/0.108.1/   # cache creata al primo uso
```

La cartella SDK può stare ovunque sia scrivibile. Il launcher risolve il bootstrap relativamente a se stesso, senza cambiare la directory corrente del chiamante. Il PATH è una scelta dell'utente, non viene modificato automaticamente; senza PATH si usa il launcher nella cartella estratta (PowerShell: ./mira.cmd; POSIX: ./mira, eventualmente chmod +x mira). Il progetto non deve contenere il compilatore.

Requisiti: Node 22+ oppure PHP CLI 8.3+ con proc_open. Il launcher preferisce Node quando entrambi sono adeguati. MIRA_RUNTIME=auto|node|php forza o ripristina la selezione. Per il download PHP online occorrono allow_url_fopen, HTTPS streams e OpenSSL; l'installazione offline non li richiede. Per GUI occorre un browser.

| Variabile | Contratto |
| --- | --- |
| MIRA_RUNTIME | Scelta del launcher, non del target |
| MIRA_HOME | Cache esplicita, prevale sulle modalità automatiche |
| MIRA_VERSION | Versione SDK esatta, senza aggiornamenti silenziosi |

Se esiste un archivio adiacente, la cache predefinita è .mira/versions/ accanto ai bootstrap; l'archivio adiacente viene scelto automaticamente per la versione predefinita. Altrimenti la cache è ~/.mira/versions/ e il download avviene dalla release selezionata. I bootstrap standalone restano supportati; non richiedono il launcher. Installazione locale esplicita con install FILE.json e checksum adiacente. Il checksum rileva corruzione, non autenticità dell'editore. Usare release fidate. L'installazione valida i nomi dei file e prepara una directory temporanea prima del rename finale.

Modalità futura opzionale: SDK con runtime già incluso, per chi non ha né Node né PHP. Non va confusa con la modalità portabile corrente, che richiede uno dei runtime.

## 4. CLI e primo programma

Comandi della candidata (assumendo il launcher sul PATH):

```sh
mira doctor
mira new hello hello.mira
mira run hello.mira
mira new gui App.mira
mira serve App.mira
```

hello stampa 150. La GUI mostra il contatore, accessibile a http://127.0.0.1:8765/; Ctrl+C ferma il server. new non sovrascrive i sorgenti. Non occorre JSON o una directory lib locale.

| Comando | Comportamento |
| --- | --- |
| doctor | Diagnostica read-only di runtime, cache, installazione, modalità e sorgente archive; non installa né scarica |
| install [bundle.json] | Installazione esplicita |
| info | Versione e percorso cache |
| new hello / new gui FILE.mira | Genera un singolo sorgente da un template reale |
| run FILE.mira [js o php] | Compila in temporaneo, esegue e pulisce; target predefinito del bootstrap |
| build FILE.mira [js o php] [output] | Emette il programma console (mjs o php) |
| web FILE.mira DIRECTORY | Produce index.html, app.js, ui-host.js |
| serve FILE.mira [port] | Serve la GUI su loopback |

```sh
mira build hello.mira php
php hello.php
mira build hello.mira js
node hello.mjs
mira web App.mira site
```

Si può generare il target opposto senza installarne il runtime; per eseguirlo in console serve il relativo interprete. I tre file web possono essere pubblicati su hosting statico. Il compilatore non viene consegnato al browser. Gli output web esistenti non vengono sovrascritti. Le notifiche di installazione implicita non devono contaminare stdout del programma. Comandi check, project, desktop e pack sono proposte, non comandi disponibili.

doctor non certifica ancora driver SQLite, accesso alle directory, browser, WebView o ogni dipendenza di progetto; in futuro dovrà verificare i requisiti effettivi prima di eseguire un'app.

## 5. Librerie e risoluzione

```mira
import "lib/gui.mira";

counter: n = column: [
  title: "Mira counter",
  text: n,
  button: "+1", update: {old | old + 1}
];
render (state: 0, view: (counter: _));
```

Il template reale è sdk/quickstart/counter.mira. L'SDK passa al compilatore --sdk-root quando l'archivio dichiara il marker sdk-library-root.txt. Gli import fisici lib/ cercano prima nella directory del sorgente di ingresso, poi nell'archivio SDK estratto. Non si introduce sintassi, non si modifica il comportamento della CLI raw senza flag, non si cercano esempi o provider arbitrari implicitamente. Gli SDK più vecchi senza marker continuano con gli import locali; new gui richiede il nuovo supporto. Il test di compatibilità senza marker è una simulazione del percorso di fallback, non una nuova prova completa di ogni vecchia release.

I moduli logici esistono già, così come radici esplicite, contratti, binding e provider statici. La prossima fase deve riutilizzarli, risolvendo dipendenze transitivamente, associando capability ai target, segnalando collisioni o implementazioni mancanti e includendo soltanto le risorse necessarie. Non introdurre automaticamente una keyword use o un package manager. La sintassi definitiva della libreria standard è da valutare con casi reali.

Configurazione a tre livelli: automatica tramite import; dichiarativa in Mira quando serve; visuale per le scelte residue. Un singolo file deve essere sufficiente per un'app semplice. Manifest e binding JSON possono restare artefatti interni generati e ispezionabili; non devono essere compilati o modificati manualmente dall'utente.

## 6. Politica dei sorgenti e delle dimensioni

| Componente | Politica concordata |
| --- | --- |
| Compilatore distribuito | Può essere denso/minificato se conveniente |
| Sorgente del compilatore | Leggibile, testabile e documentato |
| Launcher, adapter nativi, runtime GUI | Leggibili, commenti su contratti/invarianti |
| Librerie | Preferibilmente Mira, primitive native quando più adatte |
| Esempi | Mira, riproducibili e testati |
| Codice applicativo generato | Leggibile per default; ottimizzazione/minificazione opzionale |

Non è richiesto riscrivere librerie native in Mira per principio. Nessuna minificazione del compilatore è stata aggiunta in questo incremento. Misurare byte del pacchetto compresso, archivio, installazione, compilatori e librerie, output per app e runtime effettivo, tempi di compilazione/esecuzione, memoria, overhead del bridge e latenza GUI.

## 7. Desktop: architettura proposta

```text
App.mira / moduli
      |
Compilatore + SDK (contratti e scelta provider)
      |                         |
Frontend JS + renderer GUI  Backend Node oppure PHP
      |                         |
Browser / WebView opzionale  API native OS e database
      +--- bridge locale tipizzato ---+
```

Prima browser e server locale, poi WebView solo se utile: niente Electron o nuovo backend obbligatorio. Separare le transizioni pure dagli effetti; la GUI non deve bloccare durante I/O, deve poter rappresentare operazione in corso, successo e fallimento. Generare contratti di chiamata/risposta e adapter quando possibile, riutilizzare codec e Result/Option esistenti. Non promettere ancora una sintassi, un protocollo o un modello di concorrenza definitivo.

Lo Studio Desktop Node già contiene un host loopback con token di sessione, scope di workspace, verifica Host/Origin, scrittura tramite temporaneo e controllo delle modifiche concorrenti. È un precedente da cui riusare idee e codice, non un bridge generico già pronto. Anche gli esempi full-stack e i servizi Storage Safe/HTTP/Text/JSON/Date sono precedenti riutilizzabili. Storage chiave-valore non equivale a accesso arbitrario ai file scelti dall'utente.

Sicurezza proposta per le app: binding a loopback, porta dinamica quando possibile, token imprevedibile, controlli Host/Origin, niente CORS generico o RPC per invocare qualsiasi API, whitelist di capability, confini di directory/file esplicitamente autorizzati, limiti di payload, gestione dei symlink e delle race, errori tipizzati senza perdita di dati. I/O prevedibile con Result, file assente distinto da errore quando il contratto lo richiede. Non chiamare il sistema una sandbox per codice ostile. Scrittura atomica dove supportata; non promettere durabilità senza test/fsync. Evitare accesso ai processi o rete come effetto implicito dell'import GUI.

## 8. Librerie applicative e dogfooding

| Area | Direzione (non API definitiva) |
| --- | --- |
| Files / Paths / Directories | Leggere/scrivere testo, percorsi, elenco, creazione, copia/spostamento; errori e permessi; binario in seguito |
| Dialogs | Aprire/salvare file scelti dall'utente, annullamento distinto dall'errore |
| SQLite | SQL parametrizzato, query e risultati tipizzati, transazioni; driver e versione verificati, niente ORM obbligatorio |
| GUI / Effects | Input multilinea, stato, feedback, I/O asincrono, lifecycle |
| System / Process / Clipboard | Informazioni ambiente, argomenti, processi, clipboard con capability esplicite |
| HTTP / JSON | Integrare contratti e implementazioni esistenti anziché duplicarli |

Node e PHP possono offrire provider nativi diversi. Non assumere che SQLite sia sempre abilitato in ogni runtime. doctor e build devono diagnosticare requisiti mancanti; nessun filesystem virtuale obbligatorio.

Prima app obiettivo: Mira Editor / Notes. Apre e salva un file di testo, mostra il contenuto in un controllo multilinea, gestisce annullamento, modifiche non salvate, errori di I/O e aggiornamento dello stato. Non serve scrivere JS/PHP o JSON. L'obiettivo successivo è l'avvio con mira desktop App.mira, comando ancora proposto. Altri strumenti di dogfooding: File Manager (percorsi, liste, ordinamento, selezione), SQLite Explorer (tabelle, query e record), Project Manager (tipo di app, runtime, risorse, capability e packaging). Il configuratore non deve diventare obbligatorio per i progetti semplici; produce configurazioni interne e può essere sviluppato in Mira quando Files e GUI lo permettono. Convertitore CSV e piccolo gestionale sono altri casi di integrazione utili.

## 9. Roadmap incrementale e Definition of Done

| ID | Incremento | Stato / criterio di accettazione |
| --- | --- | --- |
| SDK-01 | Launcher, cache portabile, doctor, new, import fisici, documentazione | Candidata 0.108.1; CI della revisione 92dd6af verde, integrazione da verificare |
| SDK-02 | Resolver di moduli e provider | Pianificato; un import basta, errore statico chiaro se manca provider, nessun JSON manuale |
| SDK-03 | Files e Paths | Pianificato; test positivi/negativi Node/PHP, percorsi Windows/POSIX e Unicode, errori fallibili |
| SDK-04 | Desktop Bridge ed effetti | Pianificato; GUI I/O end-to-end con scope, autenticazione, feedback e errori |
| SDK-05 | Mira Editor | Pianificato; un sorgente o progetto generato, apertura/salvataggio reali, nessun boilerplate |
| SDK-06 | SQLite | Pianificato; verifica driver, query parametrizzate e transazioni, app explorer |
| SDK-07 | Configuratore Mira | Pianificato; progetti creati/modificati senza editing JSON |
| SDK-08 | MiraHost, pack | Successivo; WebView opzionale, lifecycle, runtime richiesto o incluso, app senza compilatore |

Il traguardo: scaricare ed estrarre, usare Node o PHP esistente, avviare con un comando, importare librerie senza copiarle, usare file e database senza configurazioni manuali, compilare/distribuire senza includere il compilatore quando possibile, consultare esempi vivi in Studio. Ogni incremento va verificato sui target, documentato in Studio e integrato solo con CI verde. Le voci rinviate non bloccano un primo editor utile.

## 10. Evidenza, limiti e lavoro residuo

La CI sulla revisione 92dd6af621b1f99d889dd2c806b738dd28815412 della PR #262 ha riportato successi per SDK bootstrap (47127390639), compiler/tests (47127390224), Studio PWA (47127390300), full-stack (47127390833) e performance (47127390374). La precedente revisione aveva due test Studio rossi per disallineamento della versione Bridge/package; corretto allineando Bridge e manifest del catalogo. Non si trasferisce il verde automaticamente a commit successivi o a un main modificato nel frattempo.

scripts/test-sdk.mjs verifica entrambi gli host e target, log polimorfo, template senza sovrascrittura, fallback di lib, launcher via PATH da una directory separata con spazi, cache offline, override locale e simulazione SDK senza marker. scripts/test-sdk-browser.mjs prova il contatore reale in Chromium con entrambi i server e verifica che file fuori dagli asset non siano serviti. CI Ubuntu 24.04 e Windows 2022, Node 22, PHP 8.3. MacOS non verificato; l'archivio ZIP finale viene preparato dal job di release, non equivale a un collaudo di estrazione su ogni OS. Mancano ancora prove esplicite in ambienti con un solo runtime installato, misure delle nuove dimensioni, preflight dei provider, test di interoperabilità desktop e verifica dei nuovi artefatti effettivamente pubblicati.

Riferimenti tecnici: sdk/README.md, sdk/mira.js, sdk/mira.php, sdk/mira, sdk/mira.cmd, scripts/build-sdk.mjs, src/mira/Main.hx, scripts/test-sdk.mjs, scripts/test-sdk-browser.mjs, .github/workflows/sdk.yml, lib/storage/README.md, scripts/studio-desktop.mjs, docs/module-design.md.
