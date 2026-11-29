// Pure, deterministic projection of the canonical historical atlas.
export function evolutionTree(data) {
  const trunk=data.ere.flatMap(e=>e.versioni.map(v=>({id:'v-'+v.versione,tipo:'versione',versione:v.versione,titolo:v.innovazione,era:e.id,stato:'integrato'})));
  const byId=new Set(trunk.map(v=>v.id));
  const targets=new Set([...data.roadmap.map(r=>r.id),...data.alternative.map(a=>'pr-'+a.pr),...data.ere.map(e=>'era-'+e.id)]);
  const branches=data.albero.rami;
  const ids=new Set(byId);
  for(const b of branches){
    if(ids.has(b.id)||!byId.has('v-'+b.origine)||!targets.has(b.destinazione))throw Error('Ramo evolutivo non valido: '+b.id);
    if(!Object.hasOwn(b,'versioneIpotizzata'))throw Error('Numerazione non dichiarata: '+b.id);
    ids.add(b.id);
  }
  const nodes=[...trunk,...branches.map(b=>({...b,tipoNodo:'diramazione'}))];
  const edges=[...trunk.slice(1).map((n,i)=>({da:trunk[i].id,a:n.id,tipo:'successione'})),...branches.map(b=>({da:'v-'+b.origine,a:b.id,tipo:'diramazione'}))];
  return {schemaVersion:1,lingua:'it',fotografia:data.fotografia,radice:data.albero.radice,descrizione:data.albero.descrizione,nodi:nodes,archi:edges};
}
export function renderEvolutionTree(data,graph,esc){
  const statuses={parziale:'Parziale',rinviata:'Rinviata',pianificata:'Pianificata','non-integrato':'Non integrata',superato:'Alternativa superata',riprogrammata:'Riprogrammata'};
  const nodeByVersion=new Map(graph.nodi.filter(n=>n.tipo==='versione').map(n=>[n.versione,n]));
  const branches=data.albero.rami;
  const row=v=>{
    const n=nodeByVersion.get(v.versione);
    const attached=branches.filter(b=>b.origine===v.versione);
    return '<li class="tree-row" data-tree-version="'+esc(v.versione)+'" data-tree-branchpoint="'+String(attached.length>0)+'"><div class="tree-trunk"><a class="tree-version" href="#'+esc(n.id)+'"><strong>'+esc(v.versione)+'</strong><span>'+esc(v.innovazione)+'</span></a></div><div class="tree-lateral">'+attached.map(b=>'<article class="tree-branch '+esc(b.stato)+'" id="'+esc(b.id)+'" data-tree-status="'+esc(b.stato)+'"><a href="#'+esc(b.destinazione)+'">'+(b.versioneIpotizzata?'<strong>'+esc(b.versioneIpotizzata)+'</strong> · ':'')+esc(b.titolo)+'</a><small>'+esc(statuses[b.stato])+(b.ancoraggio==='indicativo'?' · origine indicativa':'')+'</small>'+(b.nota?'<small>'+esc(b.nota)+'</small>':'')+'<small><a href="'+esc(b.fonte)+'">Fonte</a></small></article>').join('')+'</div></li>';
  };
  const groups=data.ere.filter(e=>e.versioni.length).map(e=>'<div class="tree-era"><h3>Era '+esc(e.id)+' · '+esc(e.intervallo)+' — '+esc(e.titolo)+'</h3><ol class="tree-rows">'+e.versioni.map(row).join('')+'</ol></div>').join('');
  return '<section id="albero"><h2>Albero delle versioni e delle deviazioni</h2><p>'+esc(data.albero.descrizione)+'</p><p>Il ramo principale è continuo: dalla 0.1 alla 0.108, incluse le patch. Le diramazioni si arrestano al punto in cui il percorso resta incompleto oppure è stato sostituito. I numeri delle proposte compaiono soltanto quando sono documentati; le altre hanno un nome, non una versione inventata. Gli agganci alle versioni sono ricostruzioni editoriali, non parentela Git.</p><div class="panel tree-panel"><div class="stats"><div><strong>'+nodeByVersion.size+'</strong>Versioni implementate</div><div><strong>'+branches.length+'</strong>Diramazioni storiche</div></div><p class="tree-legend"><span class="integrato">━ Tronco implementato</span> <span class="parziale">┄ Incompleto o rinviato</span> <span class="superato">┄ Alternativa superata</span> <span class="riprogrammata">┄ Riprogrammata</span></p><div class="controls" aria-label="Vista dell’albero"><button data-tree-mode="tutte" aria-pressed="true">Tutte le versioni</button><button data-tree-mode="bivi" aria-pressed="false">Solo punti di diramazione</button></div><p class="controls"><label for="tree-status">Rami periferici</label><select id="tree-status"><option value="tutti">Tutti</option><option value="incompleti">Incompleti e rinviati</option><option value="alternative">Alternative superate o riprogrammate</option></select><output id="tree-count" aria-live="polite"></output></p><p><a href="tree.json">Grafo JSON: nodi e archi</a></p><div class="tree-graph">'+groups+'</div></div><p class="meta">Le attività successive alla 0.108 senza nuova versione sono descritte nell’<a href="#era-IX">era IX</a>. Le alternative PR sono distinte dalle feature mancanti: una funzionalità già presente nel tronco può avere una variante non integrata.</p></section>';
}
