# Mira Theme — Cozy Balanced

La fonte canonica del design è `studio/theme-lab.html` insieme al CSS originale estratto in `studio/mira-theme.css` e alle formule in `studio/cozy-palette.js`: il codice della demo Mira Soft Touch — Cozy Edition approvato nella conversazione, non una ricostruzione dalle fotografie. Le sole modifiche estetiche deliberate sono i default tipografici (16 px, 0.05em; slider e ripristino coerenti). La pagina principale Theme Lab è pubblicata e precacheata da Studio. Le dodici palette (Prisma, Acqua, Cristallo, Ambra, Salvia, Corallo, Avorio, Laguna, Orchidea, Notturno, Grafite, Bosco), i cinque colori modificabili, le modalità font, le formule cromatiche e il contrasto indicativo restano quelli della demo. Il materiale Balanced resta 74/0/29/64/0. Nessun font esterno, texture raster o dipendenza aggiunta.

La demo usa direttamente il DOM e JavaScript; non è una view compilata da Mira. Il salvataggio resta in memoria. Non è una certificazione WCAG, né una garanzia di identità fra browser con font locali diversi.

## CSS e palette condivisi con i widget nativi

La pagina canonica carica ora `studio/mira-theme.css`, estratto senza riscrivere alcuna dichiarazione CSS della Cozy Edition. `studio/cozy-palette.js` espone le formule originali di palette, contrasto e tipografia, usate sia dalla demo sia dalla view compilata. Il build genera `mira-native-theme.css` con alias espliciti verso le classi DOM di Mira, copiando le dichiarazioni del riferimento (senza !important per preservare la precedenza degli stili inline). I pulsanti interni riusano l'ombra dello stepper, con geometria del pulsante ordinario. La struttura del laboratorio nativo è distinta dalla demo, ma i controlli disponibili condividono gli stessi stili. Il selettore nativo offre tutte le 12 palette, 5 colori editabili e le regolazioni tipografiche; i vecchi assi Flat, geometria e densità sperimentali sono rimossi da questo laboratorio per rispettare Balanced.

Nessuna modifica all'ABI, al compilatore o al renderer; cambiare tema aggiorna proprietà CSS sul contenitore e non rimonta la view. Il costo di layout/paint resta quello del browser. Slider, toggle, selettore a tab, LED e stepper sono ora descrittori nativi, con gli stessi stili derivati dalla Cozy Edition. Il tema resta opt-in nelle view; le altre anteprime non cambiano automaticamente.

Per usare il tema da un host web: caricare `mira-native-theme.css` (generato) e `cozy-palette.js`, assegnare `.mira-theme` al contenitore e chiamare `MiraCozyTheme.apply(root, MiraCozyTheme.presets[0].slice(1), 0)` e `MiraCozyTheme.typography(root, 'cozy', 16, 5)`. Per il rilievo contestuale usare un contenitore `.panel` dentro la superficie `.shell`. Il renderer resta libero di usare gli stili espliciti della view.

## Nuovi widget nativi

`slider: value: update:` (percentuale intera 0–100), `toggle: checked: update:` (Boolean), `tabs: value: options: update:` (Text, lista di opzioni distinte), `stepper: value: update:` (intero sicuro, passo 1) e `led:` (testo di stato con indicatore decorativo). Sono funzioni ordinarie in `lib/gui.mira`, con firme GUI checked e nessuna dipendenza dal tema. I limiti numerici e l'appartenenza alle opzioni sono verificati dall'host prima del commit. Il selettore a tab usa pulsanti con aria-pressed; è una selezione controllata, non gestisce automaticamente i pannelli: la view decide cosa mostrare. Il LED non è cliccabile.

Il renderer specializzato compila gli slot di valore e le transizioni chiuse usando il compilatore Mira già esistente. Il renderer generico e quello ibrido condividono gli stessi controlli. L'adattatore CSS riutilizza le dichiarazioni originali (compresi gli pseudo-elementi), mentre il layout della view nativa può differire dalla demo. Il LED usa uno pseudo-elemento per consentire l'aggiornamento statico del testo senza ricostruire l'indicatore. Il laboratorio nativo richiede un piano completamente specializzato e mostra i cinque nuovi widget. L'anteprima standard non Cozy ha uno stile di base; la pagina canonica resta invariata.

## Cozy Balanced nell'IDE principale

L'IDE usa il provider canonico `cozy-palette.js` e tutte le 12 palette originali; `ideCozyCss` proietta le dichiarazioni dei materiali direttamente da `mira-theme.css`, senza ricostruire palette o gradienti. Geometria, densità e font monospace del codice restano indipendenti. La tipografia della shell riprende Cozy 16 px / 0.05em, con dimensioni più compatte per i comandi e senza spaziatura aggiunta nel sorgente. Nuovi adattamenti in `studio/ide/ide-cozy.css`: superficie editor, gutter, tooltip e diagnostica, selezione nell'albero e disclosure, stato del salvataggio, primario contestuale. Le quattro tinte sintattiche light/dark sono dati checked in `ide-chrome.mira`, non una seconda palette della shell. Il tema selezionato conserva la chiave locale esistente. Nessun remount, dipendenza o texture esterna. Test di tutte le palette reali, identità dell'editor e contrasto delle tinte del codice sul fondo base; screenshot di alcune palette a entrambe le larghezze. Non è una certificazione di accessibilità, né una verifica Safari/iOS fisica. Per ora il tema riguarda l'IDE, non gli iframe delle applicazioni utente o ogni laboratorio di Studio.

### Theme Lab — campionario IDE

`ide-theme-lab.html` è un campionario separato con gli stessi token, proiezione e CSS dell'IDE, senza accesso ai progetti o al compilatore. Consente di confrontare le 12 palette e le tre densità, stati del salvataggio, primario contestuale, controlli, selezione file, disclosure, codice e suggerimenti. I controlli sono reali; il sorgente e i suggerimenti sono campioni statici, non un'istanza CodeMirror. La proiezione `applyIdeTheme` è condivisa dall'IDE e dal campionario; il codice Mira checked delle tinte sintattiche e della densità viene compilato nella build. Il campionario è collegato al Theme Lab e all'IDE ed è precacheato. Nessuna preferenza o sorgente utente viene modificata. Il test browser verifica cambi di tema/stato, selezione del file di esempio e assenza di modifiche allo storage. Gli screenshot sono artefatti CI; non costituiscono approvazione estetica.

## Kitchen sink e Lichene

Il campionario affianca ai pannelli IDE una view Mira compilata durante la build (JS/PHP), con titolo, testo, pulsanti normali e disabilitati, campo testo, select, checkbox, slider, toggle, tabs, stepper, LED, riga, colonna, griglia, disclosure e dialogo del renderer. I controlli modificano uno stato dimostrativo; il cambio tema non rimonta la view e non salva preferenze o progetti. I pannelli IDE restano campioni statici. Lichene è una proposta autonoma rispetto a Cozy: carta calda, verde bosco, superfici opache, contorni discreti, gerarchia primaria netta, spaziatura tipografica naturale e raggi moderati. Usa i medesimi token semantici e una piccola proiezione CSS dedicata, senza nuovi widget o dipendenze. È selezionabile nell'IDE e nel kitchen sink; non sostituisce le dodici palette originali. Verifica JS/PHP di compilazione e browser di persistenza dello stato, dialogo e cambio materiale. Il collaudo estetico e l'accessibilità completa sono ancora da effettuare.

### Lichene — affinamento dei widget

Distinzione fra bordo decorativo e bordo funzionale dei controlli, con un token dedicato per Lichene. Verifica numerica del contrasto del contorno del campo rispetto al suo fondo (almeno 3:1), non certificazione WCAG generale. Primario distinguibile anche in hover, focus visibile, target touch da 44 px nel campionario per i comandi e i campi principali. Le tre densità agiscono ora anche sulla geometria del campionario. La view Mira mostra un esempio di validazione del nome vuoto: Applica si abilita/disabilita e conserva l'ultimo nome applicato; non è una validazione generale di moduli né un nuovo widget. Dialogo con nome accessibile, rimozione anche dopo Escape e restituzione del focus al controllo che lo ha aperto. Test reali del ciclo di vita, dello stato e delle dimensioni. Nessun cambiamento alle dodici palette Cozy.


## Atelier — materiale nativo e provenienza della UI

`atelier-tokens.css` è la palette canonica; `mira-atelier.css` è la proiezione esplicita sul contratto DOM del renderer (classi `.mira-ui-*`). Nessuna modifica al compilatore, ABI, riconciliazione o specializzazione. L'IDE e il campionario selezionano lo stesso materiale; il kitchen sink rimane una view realmente compilata, e l'anteprima standard monta il materiale Atelier invece di Cozy. Le view non ricevono un nuovo tipo per ragioni estetiche. I temi Cozy/Lichene e i loro laboratori rimangono esperimenti espliciti.

### Provenienza: non confondere materiale e componente

| Area | Stato | Implementazione |
|---|---|---|
| Button, input, select, checkbox, slider, toggle, tabs, stepper, LED, disclosure, dialog, layout | Contratto esistente | `lib/gui.mira`, `studio/ui-host.js`, `mira-atelier.css` |
| Toolbar IDE e layout Workspace/Inspector | Composizione Mira | `lib/gui-components.mira`, `studio/ide/ide-layout.mira` |
| CodeMirror | Integrazione nativa intenzionale | `editor-host.js`, non un widget Mira |
| Workspace tree, ricerca API, selettori nativi, output/status, involucro IDE | Adattatori / provvisori | DOM esistente, bordi/superfici neutri; non rinominare classi in `mira-ui-*` |
| Workbench e shell dei laboratori legacy | Provvisori | `data-ui-status=provisional`, `studio-ui-status.css` |
| Widget del laboratorio Atelier HTML | Prototipi | `atelier-lab.html`, non automaticamente parte di `lib/gui.mira` |

Regola vincolante per i successivi incrementi: riusare prima le funzioni GUI formalizzate; se mancano, dichiarare il confine e usare una superficie/bordo grigio, non inventare un componente o un materiale locale per mascherarlo. L'ammissione di un nuovo widget richiede contratto, renderer e test; un colore non equivale a consolidamento. CodeMirror non va riscritto per purezza. La marcatura dei laboratori è conservativa a livello di pagina, non un audit di ogni nodo: stili locali residui e migrazione delle singole view restano da verificare. Nessun aggiornamento automatico delle applicazioni storiche archiviate.

Il campionario usa ora i costruttori di `lib/gui.mira` invece di replicare i record per ogni widget; l'unico record esplicito è il pulsante Applica con `enabled` e `update`, combinazione già supportata dal descrittore ma priva di funzione di convenienza. Le toolbar IDE sono già composte in Mira; in Atelier non usano più selettori posizionali per fingere un primario formalizzato. La cornice Workbench resta Atelier, le sue superfici native sono grigie; i laboratori legacy ricevono lo scope del materiale solo per le classi effettivamente prodotte dal renderer.


### Guida autonoma di Studio

`guide.html` riusa le classi e il visualizzatore documentale del Workbench, con `data-ui-status="provisional"` e gli stessi fogli Atelier/neutralizzazione già condivisi. Non contiene nuovi widget standard né classi `mira-ui-*` applicate manualmente. La separazione di Impara dall'editor è funzionale, non una nuova proposta estetica. La vista potrà essere migrata a composizioni Mira in seguito senza duplicare il catalogo o il router.


### Indice Laboratori autonomo

`labs.html` usa lo stesso frammento documentale e le classi esistenti del Workbench, dichiarati `data-ui-status="provisional"`. Nessun nuovo materiale o componente standard. I singoli laboratori conservano la provenienza e lo stile già dichiarati.


## Mira Doc — esempio editabile (editor nativo leggero)

ExampleBlock produce sorgente HTML escapato. La shell con due tab, textarea nativa e dialog a viewport intero riusa i worker checked/console e l'iframe GUI generico di Studio; controlli nativi esplicitamente provvisori, bordo neutro, nessuna classe di widget Mira assegnata artificialmente. La textarea è subito visibile, con due tab segmentate e selezione JS/PHP a pulsanti nella seconda. Il compilatore e l'esecuzione sono attivati su richiesta; il renderer inspector non occupa la preview; la chiusura dell'anteprima smonta l'iframe e conserva il sorgente in memoria nella pagina. PHP è solo compilazione. Il worker console non è un sandbox per codice ostile, e la preview iframe può bloccare il thread con codice non terminante. Uso limitato a esempi fidati e modifiche locali. La textarea nativa è una scelta architetturale, non una transizione a CodeMirror. Il consolidamento riguarda highlighting e diagnostica del compilatore, accessibilità e revisione del contratto di isolamento; nessuna nuova dipendenza o estetica. La verifica browser e offline è affidata alla CI, non è una validazione su iPhone fisico.


Mira Doc examples now use the compiled `example-chrome.mira` functions, `tabs:` and `gui toolbar:` with the ordinary MiraUiHost and canonical Atelier CSS. Four always-visible views: Mira, JavaScript, PHP, Output. Workbench's existing lightweight scanner and native textarea are shared, with line numbers, two-space Tab and Ctrl/Cmd+Enter; no CodeMirror. Run uses the explicit document GUI capability, never guesses from source text. GUI log/error events are retained in Output even after closing the dialog. Reset never focuses the textarea. PHP compilation only; not a new process stream API. Browser tests cover focus, GUI logs, output and offline update. Physical mobile keyboard verification remains manual.


Mira Doc example panes share a bounded viewport derived from initial source lines, capped at 45dvh. Generated JS/PHP and Output scroll internally as selectable read-only text. The native expand/restore dialog moves the existing example DOM (no duplicate editor, recompilation, or new widget); preserves draft, tab and scroll, leaves toolbar accessible and restores focus to the icon. Its icon is a native host adapter, not a standardized GUI icon button. The compile indicator is independent of runtime output: green success, red failure with one diagnostic below the pane; editing/reset clears the indication. Compile failure returns to Mira on Run; generated panes never display diagnostic text. Tests cover dimensions, scrolling, expansion, restoration and output separation.

The pending/success compiler announcements remain in the accessible live region but outside visual layout; only an actual error occupies diagnostic space. Inline panes use the stable small viewport height (`svh`) to avoid shifts when mobile browser chrome moves. Full-screen continues to use `dvh`. Regression tests delay real compilation and compare card, pane and toolbar geometry at pending and success in both modes.


### Mira Editor — prima proposta sobria

La shell resta una composizione Mira GUI di slot nativi (CodeMirror, workspace, inspector). Inspector chiuso inizialmente anche su desktop; build sopra il codice, output sotto; geometria più piatta e compatta con i token Atelier esistenti, senza nuovo materiale o widget standard. Le alternative Cozy/Lichene e i comandi esistenti rimangono accessibili. La geometria sobria è una proposta CSS circoscritta all'IDE, da valutare in preview; non cambia il contratto GUI. Touch target minimi 44 px. Nessun cambio alla persistenza o al formato dei sorgenti.

Editing: il punto dopo una catena record supportata dal riconoscitore attuale attiva il completamento dei campi verificati; accettare un campo sostituisce il punto e il prefisso con ` ~ campo`. Il punto rimane testo ordinario finché non viene accettato il suggerimento, inclusi numeri, commenti, stringhe e contesti non verificati. Il riconoscitore resta limitato alle espressioni semplici di dichiarazioni top-level precedute da una dichiarazione completa; scope locali e catene arbitrarie richiedono un servizio semantico più generale. Non è una nuova sintassi Mira. Hint inline e snippet match semantici sono passi successivi.


### New Mira Editor shell (review proposal)

`editor.html` is a separate entry point; `ide.html` remains available. The new shell is a compiled Mira column/row composition with real Mira navigation and primary action buttons. Native slots keep CodeMirror, workspace, inspector, output and settings mounted. Code is the initial view. Mobile shows one content view at a time; desktop can put Browse, Inspect or Output alongside code. Settings and secondary commands are behind Altro; main action reflects the existing checked JS/PHP/GUI session. The status area remains accessible. CSS controls layout only, using existing material tokens; no new standard widgets. Native integrations remain marked mixed. No file format or data migration. Browser regression checks the code viewport ratio at 390×600 and 1440×900, pane switching, execution, document identity and absence of page errors. Physical iPhone keyboard/viewport still needs review. The previous shell remains for comparison and fallback. The copied native slot templates are a temporary integration boundary, to be factored after review.
