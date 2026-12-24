# Mira — riferimento generato

**Indice dei riferimenti**

- [Guida alle feature](language.md): feature implementate, spiegazione e collegamenti agli esempi, alle API e alle guide tematiche (incluse quelle senza esempi interattivi).
- [Esempi](examples.md): programmi completi con risultati verificati su JS e PHP.
- [API Haxe](api.md): tutti i simboli pubblici estratti dalle sorgenti, firma e collegamento alla riga di codice.
- [Mira Studio](https://spyryto.github.io/Mira/#/guide): lettura e prova degli esempi anche offline.

I tre file Markdown sopra sono **generati**: non vanno modificati direttamente.
La sorgente canonica è `catalog/manifest.json`, con i programmi
`catalog/examples/*.mira` e le note API in `catalog/api-notes.json`.
Le firme e le posizioni dei simboli sono lette automaticamente da `src/**/*.hx`.

Per ricostruire i riferimenti: `npm run docs`.

Dopo il merge su `main`, la workflow `reference.yml` aggiorna i Markdown
quando i cataloghi o il sorgente Haxe cambiano. Se la scrittura tramite
GitHub Actions è bloccata dalle impostazioni del repository, i documenti
restano comunque generati e scaricabili come artefatto della CI.

## Manuali offline nell'SDK

La versione 0.109.1 prepara il riferimento, le guide Markdown e il quickstart checked per gli extern tipizzati. La versione pubblicata 0.110 include questi file e il quickstart numerico con la migrazione N2/N3: una modifica intenzionale all'inferenza, non una patch compatibile con tutte le firme precedenti. Vedi il [manuale operativo SDK](../../sdk/README.md).

Il bundle SDK rigenera questi riferimenti dalla revisione in uso e include le guide Markdown. Nell'archivio installato apri `README.md` nella radice per le istruzioni CLI. Mira Studio interattivo, gli artefatti di benchmark e i link esterni non fanno parte del pacchetto SDK.
