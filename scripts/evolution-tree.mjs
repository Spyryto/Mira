// Pure, deterministic projection of the canonical historical atlas.
export function evolutionTree(data,evidence) {
  const trunk=data.ere.flatMap(e=>e.versioni.map(v=>({id:'v-'+v.versione,tipo:'versione',versione:v.versione,titolo:v.innovazione,era:e.id,stato:'integrato'})));
  const byId=new Set(trunk.map(v=>v.id));
  const prByNumber=new Map(evidence.pullRequest.map(p=>[p.numero,p]));
  const qById=new Map(evidence.questioni.map(q=>[q.id,q]));
  const questions=ids=>(ids??[]).map(id=>{if(!qById.has(id))throw Error('Questione sconosciuta '+id);return qById.get(id)});
  for(const n of trunk){
    // A proposed version number can later be used by a different release.
    // Keep an unmerged PR explicitly attached to a hypothetical branch there.
    const hypothetical=new Set(data.albero.rami.filter(b=>b.versioneIpotizzata===n.versione).flatMap(b=>evidence.prPerRamo[b.id]??[]));
    n.pullRequest=evidence.pullRequest.filter(p=>p.versione===n.versione&&(p.stato==='integrata'||!hypothetical.has(p.numero)));
    n.questioni=questions(evidence.questioniPerVersione[n.versione]);
  }
  const targets=new Set([...byId,...data.roadmap.map(r=>r.id),...data.alternative.map(a=>'pr-'+a.pr),...data.ere.map(e=>'era-'+e.id)]);
  const branches=data.albero.rami;
  const ids=new Set(byId);
  for(const b of branches){
    if(ids.has(b.id)||!byId.has('v-'+b.origine)||!targets.has(b.destinazione))throw Error('Ramo evolutivo non valido: '+b.id);
    if(!Object.hasOwn(b,'versioneIpotizzata'))throw Error('Numerazione non dichiarata: '+b.id);
    ids.add(b.id);
  }
  const nodes=[...trunk,...branches.map(b=>({...b,tipoNodo:'diramazione',pullRequest:(evidence.prPerRamo[b.id]??[]).map(n=>{if(!prByNumber.has(n))throw Error('PR sconosciuta '+n);return prByNumber.get(n)}),questioni:questions(evidence.questioniPerRamo[b.id])}))];
  const edges=[...trunk.slice(1).map((n,i)=>({da:trunk[i].id,a:n.id,tipo:'successione'})),...branches.map(b=>({da:'v-'+b.origine,a:b.id,tipo:'diramazione'}))];
  return {schemaVersion:2,lingua:'it',notaEvidenze:evidence.nota,fotografia:data.fotografia,radice:data.albero.radice,descrizione:data.albero.descrizione,nodi:nodes,archi:edges};
}
export function renderEvolutionTree(data,graph,esc){
  const statuses={parziale:'Parziale',rinviata:'Rinviata',pianificata:'Pianificata','non-integrato':'Non integrata',superato:'Alternativa superata',riprogrammata:'Riprogrammata'};
  const nodeByVersion=new Map(graph.nodi.filter(n=>n.tipo==='versione').map(n=>[n.versione,n]));
  const branches=data.albero.rami;
  const branchById=new Map(graph.nodi.filter(n=>n.tipoNodo==='diramazione').map(n=>[n.id,n]));
  const prStatus={integrata:'Integrata',aperta:'Aperta','chiusa-non-integrata':'Chiusa senza merge'};
  const qs=q=>'<details class="tree-question"><summary><strong>'+esc(q.id)+'</strong> · '+esc(q.testo.split(/[:;.] /)[0])+'</summary><p class="meta">Stato nel registro 0.89.3: '+esc(q.statoStorico)+' · Origine: '+esc(q.origine)+'</p><p>'+esc(q.testo)+'</p><a href="'+esc(q.fonte)+'">Registro originale</a></details>';
  const pr=p=>'<li class="tree-pr"><a href="'+esc(p.url)+'">#'+p.numero+' · '+esc(p.titolo)+'</a><small>'+esc(prStatus[p.stato])+(p.collocazione==='ecosistema-post-0.108'?' · Ecosistema successivo (non una nuova versione)':p.collocazione==='associazione-editoriale'?' · Associazione editoriale':'')+'</small></li>';
  const details=n=>'<div class="tree-evidence"><h4>Pull request effettive ('+n.pullRequest.length+')</h4>'+(n.pullRequest.length?'<ul>'+n.pullRequest.map(pr).join('')+'</ul>':'<p class="meta">Nessuna PR specifica associata nella fotografia.</p>')+'<h4>Questioni e proposte storiche ('+n.questioni.length+')</h4>'+(n.questioni.length?n.questioni.map(qs).join(''):'<p class="meta">Nessuna voce specifica associata nel registro.</p>')+'</div>';
  const counter=n=>'<small class="tree-counter">'+n.pullRequest.length+' PR · '+n.questioni.length+' questioni</small>';
  const row=v=>{
    const n=nodeByVersion.get(v.versione);
    const attached=branches.filter(b=>b.origine===v.versione);
    return '<li class="tree-row" data-tree-version="'+esc(v.versione)+'" data-tree-branchpoint="'+String(attached.length>0)+'"><div class="tree-trunk"><details class="tree-version tree-expand" data-tree-expand id="nodo-'+esc(n.id)+'"><summary><strong>'+esc(v.versione)+'</strong><span>'+esc(v.innovazione)+'</span>'+counter(n)+'</summary>'+details(n)+'<a href="#'+esc(n.id)+'">Innovazioni nella cronologia</a></details></div><div class="tree-lateral">'+attached.map(b=>{const bn=branchById.get(b.id);return '<details class="tree-branch tree-expand '+esc(b.stato)+'" id="'+esc(b.id)+'" data-tree-status="'+esc(b.stato)+'" data-tree-expand><summary>'+(b.versioneIpotizzata?'<strong>'+esc(b.versioneIpotizzata)+'</strong> · ':'')+esc(b.titolo)+'<small>'+esc(statuses[b.stato])+(b.ancoraggio==='indicativo'?' · origine indicativa':'')+'</small>'+counter(bn)+'</summary>'+(b.nota?'<p>'+esc(b.nota)+'</p>':'')+details(bn)+'<p><a href="#'+esc(b.destinazione)+'">'+(b.tipo==='registro'?'Versione di riferimento':'Approfondisci il percorso')+'</a> · <a href="'+esc(b.fonte)+'">Fonte</a></p></details>'}).join('')+'</div></li>';
  };
  const groups=data.ere.filter(e=>e.versioni.length).map(e=>'<div class="tree-era"><h3>Era '+esc(e.id)+' · '+esc(e.intervallo)+' — '+esc(e.titolo)+'</h3><ol class="tree-rows">'+e.versioni.map(row).join('')+'</ol></div>').join('');
  return '<section id="albero"><h2>Albero delle versioni e delle deviazioni</h2><p>'+esc(data.albero.descrizione)+'</p><p>Il ramo principale è continuo: dalla 0.1 alla '+esc(data.versioneAttuale)+', incluse le patch. Le diramazioni si arrestano al punto in cui il percorso resta incompleto oppure è stato sostituito. I numeri delle proposte compaiono soltanto quando sono documentati; le altre hanno un nome, non una versione inventata. Gli agganci alle versioni sono ricostruzioni editoriali, non parentela Git. Tutte le descrizioni sono allineate nella stessa colonna: il tronco e le deviazioni occupano soltanto la corsia grafica a sinistra. Più punte laterali dello stesso bivio sono proposte sorelle, non versioni successive.</p><div class="panel tree-panel"><div class="stats"><div><strong>'+nodeByVersion.size+'</strong>Versioni implementate</div><div><strong>'+branches.length+'</strong>Diramazioni storiche</div></div><p class="tree-legend"><span class="integrato">━ Tronco implementato</span> <span class="parziale">┄ Incompleto o rinviato</span> <span class="superato">┄ Alternativa superata</span> <span class="riprogrammata">┄ Riprogrammata</span></p><div class="controls" aria-label="Vista dell’albero"><button data-tree-mode="tutte" aria-pressed="true">Tutte le versioni</button><button data-tree-mode="bivi" aria-pressed="false">Solo punti di diramazione</button></div><p class="controls"><label for="tree-status">Rami periferici</label><select id="tree-status"><option value="tutti">Tutti</option><option value="incompleti">Incompleti e rinviati</option><option value="alternative">Alternative superate o riprogrammate</option></select><output id="tree-count" aria-live="polite"></output></p><p><a href="tree.json">Grafo JSON: nodi, archi e riferimenti</a> · <a href="evidence.json">Catalogo PR e questioni JSON</a></p><p class="meta">Espandi un nodo per consultare PR effettive e identificativi del registro, come SYN-05. Le questioni riportano integralmente il testo e lo stato storico del 27 novembre (0.89.3); non sono PR ipotetiche numerate su GitHub né una verifica dello stato attuale. Le PR senza versione nel titolo sono associate editorialmente.</p><div class="controls"><button id="tree-expand-all">Espandi nodi visibili</button><button id="tree-collapse-all">Comprimi nodi</button></div><div class="tree-graph">'+groups+'</div></div><p class="meta">Le attività successive alla 0.108 senza nuova versione sono descritte nell’<a href="#era-IX">era IX</a>. Le alternative PR sono distinte dalle feature mancanti: una funzionalità già presente nel tronco può avere una variante non integrata.</p></section>';
}
