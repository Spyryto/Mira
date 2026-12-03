# Mira SDK — consolidamento 1 (sperimentale)

Candidata 0.108.1 (PR #262); il pacchetto è disponibile solo dopo pubblicazione della release. [Architettura, decisioni, interoperabilità e roadmap](https://github.com/Spyryto/Mira/blob/main/docs/sdk-desktop.md) nel repository; [Mira Studio](https://spyryto.github.io/Mira/guide.html#/guide/quickstart) per la guida interattiva.

## Avvio in un minuto

Scarica `mira-sdk-portable.zip` dalla [release SDK 0.108.1](https://github.com/Spyryto/Mira/releases/tag/sdk-v0.108.1) ed estrailo in una cartella scrivibile.
Non occorre installare Haxe, npm, Composer o entrambi i runtime: Node 22+ **oppure** PHP CLI 8.3+ con proc_open.
Il launcher preferisce Node, poi PHP. Il browser è necessario per la GUI.

Aggiungi, se desideri, la cartella estratta al PATH **del tuo utente** (nessuna modifica automatica). Su Linux/macOS, se necessario, esegui `chmod +x mira`. Senza PATH, usa `mira.cmd` su Windows dalla cartella SDK (PowerShell: `./mira.cmd`), o `./mira` su Linux/macOS. Con PATH, da qualsiasi progetto:

    mira doctor
    mira new hello hello.mira
    mira run hello.mira
    mira new gui App.mira
    mira serve App.mira

Apri http://127.0.0.1:8765/ e premi +1. Ctrl+C termina il server.
`new` non sovrascrive i sorgenti. Non occorre copiare la libreria GUI, né scrivere JSON.
Gli import fisici `lib/...` cercano prima nella directory del sorgente e poi nella libreria della versione SDK. Non si caricano provider arbitrari implicitamente. I moduli logici e i manifest applicativi generali restano un incremento successivo.

## Comandi

| Comando | Scopo |
| --- | --- |
| doctor | Mostra runtime, cache, stato installazione e sorgente del bundle senza installare nulla |
| install [bundle.json] | Installazione esplicita, anche offline con file .sha256 adiacente |
| info | Versione e directory della cache |
| new hello\|gui FILE.mira | Crea un esempio senza sovrascrivere |
| run FILE.mira [js\|php] | Compila ed esegue un programma console |
| build FILE.mira [js\|php] [output] | Genera codice console |
| web FILE.mira DIRECTORY | Genera tre file statici |
| serve FILE.mira [port] | Serve la GUI in loopback |

`MIRA_RUNTIME=auto|node|php` controlla il launcher. Il target console predefinito segue il runtime scelto; per eseguire un target diverso serve anche il relativo runtime. Entrambi i compilatori possono generare JS e PHP.

    mira build hello.mira php
    php hello.php
    mira build hello.mira js
    node hello.mjs
    mira web App.mira site

## Installazione e portabilità

Gli script standalone `mira.js` e `mira.php` restano utilizzabili direttamente, senza launcher.
Un archivio adiacente viene usato automaticamente per la versione predefinita e la cache resta in `.mira/versions/` accanto agli script. Senza archivio adiacente si usa la cache utente `~/.mira/versions/` e si scarica la release. `MIRA_HOME` sostituisce la cache; `MIRA_VERSION` seleziona la versione. Nessun aggiornamento silenzioso. Le release precedenti senza supporto per le librerie SDK continuano a usare i propri import locali; `new gui` richiede il nuovo supporto.
Per download PHP online servono allow_url_fopen, HTTPS streams e OpenSSL. L'archivio offline non ne ha bisogno.
Il checksum SHA-256 rileva corruzione, non autenticità del publisher: usa release fidate. L'archivio JSON evita dipendenze di estrazione specifiche in fase di installazione.

## Politica SDK

Il compilatore distribuito può essere compatto o minificato; le librerie, gli adapter, i launcher e il codice generato devono rimanere ispezionabili e commentati. Preferire Mira per logica portabile, primitive native per I/O. JSON è un formato interno, non una configurazione manuale obbligatoria.
Roadmap: resolver di moduli e provider, Files/Paths, errori tipizzati ed effetti asincroni, bridge locale, SQLite, configuratore scritto in Mira e packaging desktop. Nessun framework desktop obbligatorio.

## Limiti

Log e GUI di base; filesystem, HTTP, packaging dei provider, progetti checked e GUI desktop generiche non sono ancora integrati nel bootstrap. Il server ascolta in loopback; non è una sandbox. La CI include Windows e Linux, non ancora macOS.
`log` dichiara la firma universale `(a) -> a`: stampa e restituisce il valore, senza runtime di tipizzazione.
