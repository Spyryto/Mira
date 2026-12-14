# Mira Meta M1–M2f: audit e piano di migrazione
14 dicembre 2026 — revisione osservata `9646f3dcbf13a54546ba94a5b4f2f7db1dee70fa`; base `3158fbe1c8492ce7664534bf174e4f21cbe5717c`; PR #386, draft, non integrata.

## Evidenze
- CI: tutti e quattro i workflow della revisione completati con successo (49353066123, 49353066234, 49353066053, 49353066150). Studio verify-static 151879329594: 326/326 test, dogfood 22/22. Publish riuscito; deploy skipped. Non dedurre pubblicazione della preview dal solo publish.
- M1: oracolo di sorgente separato; M2a: corpi checked; M2b: dichiarazioni; M2c/d: composizione e pipeline; M2e: edit di isole chiuse su sorgente; M2f: registri reali, derivazione Type/Expression, visibilità nominale e opacità. 60+87 casi sui due target. Non sono un compilatore self-hosted né macro utente.
- M2f build del trasformatore 3941,796 ms; percorso live Type 465,377 ms ed Expression 961,566 ms. Quest'ultimo include invocazioni PHP e controlli differenziali, dunque non confrontabile direttamente con M2a/d. Dimensioni complete M2f Type JS/PHP 41217/47664 B ed Expression 61923/70462 B; delta +7/-7 B rispetto M2a. M2e 7 riusi, 7 antenati ricostruiti, 2 sostituzioni; 1 annotazione, 2 siti binding, 6 origini, 1 metadato selettore preservati per identità; fixture JS 628→607 B, PHP 616→595 B. Misure singole.
- Diff rispetto alla base: 19 commit, 17 file. Righe del diff, non LOC logiche:

| Scope | Aggiunte | Rimosse |
|---|---:|---:|
| Implementazioni Mira (lib + consumer, escluso Docs) | 486 | 0 |
| Haxe | 701 | 21 |
| Harness test JS | 470 | 0 |
| Manifest JSON | 82 | 0 |
| Docs Mira e istruzioni | 32 | 0 |

Il totale Haxe netto è +680. I tre adapter aggiunti MetaBodyImport, MetaDeclarationImport e MetaExistingRewrite contano rispettivamente 212, 37 e 150 righe lorde; Bridge +248/-12. Non confondere generazione sperimentale con migrazione produttiva. I 96 LOC storici manuali derivabili (Expression 69, Type 27; map Type non preesistente) sono ancora presenti. Meta Derive conta 223 righe non vuote/non commento su 251 lorde. Il catalogo corrente ha 99 file Mira sotto lib/compiler (inclusi i tre provider Haxe), 713255 byte di sorgente. Nessun nuovo benchmark necessario sul confine transitorio.

## Decisioni proposte per il consolidamento
| Evidenza nel codice | Azione e condizione |
|---|---|
| Meta Fragment contiene code, expression e annotations; meta spell genera grafia anche sul percorso live | AST come unica fonte del percorso produttivo; isolare M1 in fixture/oracolo dopo equivalenza indipendente. Non sostituire golden con output del medesimo generatore. |
| Meta Nominal Name replica i due campi di Type Identity Entry | Riutilizzare Type Identity Entry. Preservare distinzione fra spelling locale e canonical identity; non alterare regole di import. |
| Meta Header, Meta Shape e Meta Signature Type sono proiezioni ridotte | Convergere su Signature Implementation, Type Name Entry, Type Alias Entry e Unit Definition/UnitSynthesized; evitare un altro type checker. Mantenere adapter stretti e guardie fino al passaggio di autorità. |
| Expression children/map, Type children e walk Haxe ripetono gli stessi costruttori; Boolean Folding ha due match esaustivi di 29 casi | Primo consumer derivato reale: traversal. Le proprietà sintattiche dei costruttori possono guidare la generazione; condizioni di scope, short circuit, tipi, opacità e validazione restano esplicite. Un map generico non può sostituire Type Templates/Type Visibility senza eccezioni semanticamente motivate. |
| MetaExistingRewrite controlla closed subset e poi richiama ExpressionImport e MetaBodyImport, ricostruendo solo antenati | Consolidare controllo di ammissibilità/import nel confine condiviso quando si migra il consumer; non rimuovere i controlli sull'AST nativo, non fare affidamento su proiezioni mutabili. Conservare il test di identità e i rifiuti. |
| run meta stages è generico in T ma errore Text; Module Frontend ha propagazione Result con Parser Diagnostic | Generalizzare anche E soltanto nel primo consumer reale; estrarre in Soil quando riuso concreto e inferenza del bootstrap lo consentono. Non introdurre sintassi per la propagazione errori. |
| TypeProjection chiavi per identità fisica e vista opaca; sourceOrder disabilita sort dei campi | Distinguere identità nominale, chiave della vista/template, argomenti e owner effettivo. Non deduplicare automaticamente per nome; definire ordine semantico e deterministico dei campi. Verificare ricorsioni, alias e viste opache prima di ogni caching/consolidamento. |

### Limiti che vanno mantenuti espliciti
I callback sono fidati (niente sandbox o budget di esecuzione per macro utente). M2f anticipato non ha firme pubbliche applicate o inferenza completa. M2e conserva metadati degli antenati e vieta nuove identità lessicali/spostamenti; non dimostra equivalenza semantica di edit arbitrari. Il confronto di schema serializzato in Bridge/MetaExistingRewrite non è un confronto alpha-equivalente generale. Il trasformatore è eseguito dal bootstrap JavaScript; PHP è target emesso e viene verificata l'elaborazione Mira PHP dei dati, non l'esistenza di un bootstrap PHP completo. La generazione delle dichiarazioni è limitata a funzioni monomorfe nel perimetro di M2b. Non estendere il linguaggio o dichiarare garanzie oltre questi test.

## Piano e gate, in ordine di dipendenze
**M3a — prima sostituzione produttiva:** eseguire il generatore già compilato dallo stage precedente, senza importare Meta Derive nel sorgente Expression/Type (dipendenza inversa che creerebbe ciclo); utilizzare API esistente o contratto di build esplicito, non sintassi nuova. Generare le funzioni originali con identici selettori e tipi. Controllare Type children e Expression children/map sui golden indipendenti, ordini di campi, ricorsione e preservation; generare map Type solo se un consumer lo richiede. Provare una build reale del frontend con le funzioni generate e parità JS/PHP. Gate: eliminare o spostare nel solo oracolo le implementazioni manuali sostituite, documentare righe rimosse e nessun nuovo runtime. Se il bootstrap fallisce, mantenere il percorso verde e documentare il blocco concreto.

**S1 — frontend integrato:** Module Graph gestisce la raccolta con Graph Resolver; Module Frontend oggi consuma dipendenze già raccolte. Collegarli attraverso un driver in Mira che elabora il grafo in ordine di dipendenza, riusa Type Registry/Visibility/Identity, Module Links, Compilation Unit e Compilation Bodies e gestisce provider, diagnostica con origini e Grammar Resolver (prefisso checked). Estendere il corpus differenziale di examples/compiler-module-path, senza duplicare lexer o riscrivere il collector da zero. Sostituire il pass di raccolta quando gli esiti sono equivalenti. Prima di introdurre generazione nel collector Mira, usare UnitSynthesized con firma e AST tipizzati già disponibili; evitare un secondo registro parallelo.

**S2 — verticale compilabile:** entrypoint CLI JS/Node in Mira con loader e lexer bootstrap dove indispensabili; frontend Mira autorevole per il sottoinsieme migrato, checker/emitter Haxe di riferimento dietro confine AST+metadati esplicito. Nessun round-trip sorgente/JSON fra passate. Gate: file/app reali, diagnostica e schema checked, emissione e esecuzione JS/PHP confrontate; nessuna conversione che perda evidenza. Implementare le minime capacità Mira Static soltanto davanti a blocchi concreti. Non attendere la copertura di ogni forma Meta.

**S3 — checker ed emitter:** migrare sottoinsiemi verticali secondo corpus del compilatore; riusare Type Templates, Annotation Equality (non assegnabilità), Numeric Interval, Sum Encoding, Variable Spelling. Non dichiarare checker completo finché non implementato. Adapter MetaBodyImport/MetaDeclarationImport rimossi quando ingressi Mira checked sostituiscono il collector Haxe; MetaExistingRewrite, bridge e proiezioni transitorie rimossi quando AST, identità, tipi e origini sono nativi del frontend/checker Mira. Gate: sentinelle applicative e test indipendenti, checker/emit equivalenti e corpus del compilatore compilabile.

**S4 — bootstrap:** stage0 congelabile solo dopo che stage1 compila il sorgente del compilatore in stage2, stage2 ricompila in stage3, con convergenza deterministica (normalizzare solo metadati non semantici espliciti), esiti equivalenti e test indipendenti. PHP resta gate di emissione; ampliare bootstrap PHP per esigenza reale. Misurare throughput, memoria e artefatti soltanto a parità di funzionalità e ambiente, dopo convergenza. Congelare riferimento Haxe; non mantenere due compilatori evolutivi.

Nessuna nuova sintassi senza previa approvazione esplicita, nessun merge prima di CI verde e review. Questa è una proposta di sequenza basata sul codice esaminato, non una migrazione già eseguita o una previsione quantitativa di risparmio.
