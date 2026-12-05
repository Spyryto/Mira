# Native extern — primo incremento sperimentale

La dichiarazione resta una normale funzione Mira: `= extern { ... }` è una forma speciale del corpo, non un modificatore della firma né un'espressione generale. Una firma, una o più implementazioni target. La sintassi iniziale delimita il codice con Text (anche raw multilinea con tre doppi apici), anziché tentare di analizzare delimitatori di JavaScript e PHP con il lexer Mira.

```mira
double: x (Number) -> Number = extern {
  JS expression: """x * 2""",
  PHP expression: """$x * 2"""
};

sum below: n (Integer) -> Number = extern {
  JS body: """
    let total = 0;
    for (let i = 0; i < n; i++) total += i;
    return total;
  """,
  PHP body: """
    $total = 0;
    for ($i = 0; $i < $n; $i++) $total += $i;
    return $total;
  """
};
```

Solo compilazione checked e autorizzazione esplicita del chiamante con host JSON `{"allowExterns":true}`. Non impostare questa autorizzazione per sorgenti non fidati: il corpo nativo può eseguire qualsiasi operazione disponibile al target. Il compilatore non esegue né interpreta il corpo, non dimostra che soddisfi il contratto, non lo rende sandboxed. I parametri sono identificatori semplici non rimappati; PHP usa il prefisso $. Una sola definizione per selector, niente generici espliciti in questo incremento. Un target mancante è un errore in emissione se il selector rimane nel programma. Il codice raw non può contenere il delimitatore di tre doppi apici; usare Text JSON escapato se necessario.

Si riusano firme, risoluzione dei selettori, moduli, provider e tree shaking. Ogni extern rimasto dopo pruning emette una funzione del target, con return per expression e corpo verbatim per body. Non usa __miraHost. Non viene ancora effettuato inlining delle espressioni: valutazione degli argomenti ed effetti restano quelli di una normale chiamata. Il corpo non può riferire simboli Mira impliciti; solo i parametri e le API del target sono il contratto supportato. Le capability dinamiche restano disponibili. Il bridge di Studio permette compilazione/check soltanto quando il chiamante fornisce il permesso; non abilitiamo gli extern nelle UI non fidate.

Da verificare in CI. Prossimi incrementi: ergonomia dei delimitatori, integrazione con manifest di progetto e provider reali, misura su Soil Text/Storage, eventuale emissione diretta per espressioni con ordine/numero di valutazioni preservati. La forma prefissa `extern nome: ...` del primo prototipo è sostituita, senza alias di compatibilità.

La pagina Mira Docs → Native extern usa il renderer statico; nessun esempio di codice nativo è eseguibile nel browser da quella pagina.

## Primo provider reale: Soil Text

Il progetto examples/soil-text-extern usa `allowExterns: true` nel proprio manifest fidato (non nella lista dei manifest capability). Providers / Text Extern implementa il contratto Text con chiamate native e composizione Mira; il provider host precedente resta per confronto e applicazioni non fidate. La build pubblica text-comparison.json, con byte di codice emesso e mediane su un carico misto. I due programmi usano la stessa entry e tree shaking. Nessuna promessa di speedup prima della CI. Non viene abilitato il codice nativo negli editor.
