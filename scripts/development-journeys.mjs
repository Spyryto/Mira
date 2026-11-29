// A narrative projection, not a second Git history or a live roadmap.
export function buildJourneys(config,evidence){
  const prMap=new Map(evidence.pullRequest.map(p=>[p.numero,p]));
  const qMap=new Map(evidence.questioni.map(q=>[q.id,q]));
  const assigned=new Set(), covered=new Set(), ids=new Set(), episodes=new Map();
  const check=(ok,msg)=>{if(!ok)throw Error(msg)};
  const refs=qs=>qs.map(id=>{check(qMap.has(id),'Unknown question '+id);covered.add(id);return qMap.get(id)});
  const prStep=(p,path=null)=>({id:'pr-'+p.numero,tipo:'pr',stato:p.stato==='integrata'?'realizzato':'tentativo',data:p.stato==='integrata'?p.integrata:p.creata,tipoData:p.stato==='integrata'?'merge PR':'apertura PR',percorso:path,pr:p});
  const push=(after,p)=>{const a=episodes.get(after)??[];a.push(p);episodes.set(after,a)};
  for(const path of config.percorsi){
    check(!ids.has(path.id),'Duplicate path '+path.id);ids.add(path.id);
    check(prMap.has(path.dopo),'Unknown anchor '+path.dopo);
    for(const n of path.pr){check(prMap.has(n)&&!assigned.has(n),'Invalid or duplicate PR '+n);assigned.add(n)}
    check(path.pr.every((n,i)=>n===path.dopo+i+1),'Non-contiguous PR interval '+path.id);
    for(const s of path.passi){check(!ids.has(s.id),'Duplicate step '+s.id);ids.add(s.id);refs(s.questioni);for(const n of s.realizzatoPiuTardi)check(prMap.get(n)?.stato==='integrata','Later implementation must be merged '+n)}
    push(path.dopo,path);
  }
  // A registry item alone does not establish its order in the chat. Put the
  // remaining entries in a separately labelled archival view, not an invented
  // narrative branch. Resolved summaries remain historical references.
  const archive=evidence.questioni.filter(q=>!covered.has(q.id));
  const rows=[];
  const append=(after)=>{
    for(const path of episodes.get(after)??[]){
      rows.push({id:'start-'+path.id,tipo:'apertura',percorso:path.id,titolo:path.titolo,ordine:path.ordine,fonte:path.fonte,data:null});
      for(const n of path.pr)rows.push(prStep(prMap.get(n),path.id));
      for(const s of path.passi)rows.push({id:'idea-'+s.id,tipo:'proposta',stato:s.realizzatoPiuTardi.length?'ripresa-successiva':'ipotizzato',data:null,percorso:path.id,titolo:s.titolo,questioni:refs(s.questioni),realizzatoPiuTardi:s.realizzatoPiuTardi.map(n=>prMap.get(n)),ordineDettaglio:'I residui del registro sono in ordine editoriale; non implicano cronologia di chat verificata.'});
      rows.push({id:'end-'+path.id,tipo:'ritorno',percorso:path.id,esito:path.esito,data:null,titolo:'Ritorno al flusso principale'});
      // The final PR of an episode may anchor the next episode.
      if(path.pr.length)append(path.pr.at(-1));
    }
  };
  for(const p of evidence.pullRequest){
    if(assigned.has(p.numero))continue;
    rows.push(prStep(p));append(p.numero);
  }
  const real=rows.filter(r=>r.tipo==='pr');
  check(real.length===evidence.pullRequest.length&&new Set(real.map(r=>r.id)).size===real.length,'Missing or duplicate PR in narrative');
  check(real.every((r,i)=>r.pr.numero===evidence.pullRequest[i].numero),'PR order changed');
  check(rows.filter(r=>r.tipo==='proposta').every(r=>r.data===null),'Hypothetical date');
  return {...config,percorsi:config.percorsi.map(({passi,pr,...p})=>p),righe:rows.map((r,i)=>({ordineNarrativo:i+1,...r})),registroNonCollocato:archive};
}
export function renderJourneys(data,esc){
  const results={'rinviato':'Percorso rinviato','sospeso':'Percorso incompleto o sospeso','ripreso-altrove':'Percorso ripreso altrove','concluso-nel-perimetro':'Perimetro realizzato'};
  const orderLabels={chat:'Discussione recuperata', 'chat-documentata':'Discussione e roadmap documentata',registro:'Ricostruzione editoriale dal registro',pr:'Sequenza delle PR'};
  const link=(url,t)=>'<a href="'+esc(url)+'">'+esc(t)+'</a>';
  const question=q=>'<details class="journey-question"><summary>'+esc(q.id)+' · '+esc(q.testo.split(/[:;.] /)[0])+'</summary><p class="meta">Stato storico: '+esc(q.statoStorico)+' · Origine: '+esc(q.origine)+'</p><p>'+esc(q.testo)+'</p>'+link(q.fonte,'Fonte nel registro')+'</details>';
  const details=(id,title,meta,body)=>'<details class="journey-node" id="'+esc(id)+'" data-journey-node><summary><span>'+title+'</span><small>'+meta+'</small></summary><div class="journey-body">'+body+'</div></details>';
  const rows=data.righe.map(r=>{
    const kind=r.tipo==='pr'?r.stato:r.tipo;
    let content='';
    if(r.tipo==='pr'){
      const p=r.pr;const label=p.stato==='integrata'?'Realizzato e integrato':p.stato==='aperta'?'PR aperta, non integrata':'PR chiusa, non integrata';
      content=details(r.id,'<strong>#'+p.numero+'</strong> '+esc(p.titolo),esc(label)+' · '+esc(r.data?.slice(0,10)??'')+' ('+esc(r.tipoData)+')', '<p>'+link(p.url,'Apri la pull request')+'</p><p class="meta">Versione associata: '+esc(p.versione)+' · '+esc(p.collocazione)+'</p>');
    }else if(r.tipo==='proposta'){
      const resumed=r.realizzatoPiuTardi.length;
      content=details(r.id,esc(r.titolo),resumed?'Proposta originaria · ripresa successiva · senza data propria':'Ipotizzato / residuo storico · senza data', '<p class="meta">'+esc(r.ordineDettaglio)+'</p>'+r.questioni.map(question).join('')+(resumed?'<p>Ripreso successivamente: '+r.realizzatoPiuTardi.map(p=>link('#pr-'+p.numero,'#'+p.numero)).join(', ')+'</p>':''));
    }else if(r.tipo==='apertura'){
      content=details(r.id,esc(r.titolo),esc(orderLabels[r.ordine])+' · deviazione', '<p>'+esc(r.fonte)+'</p>');
    }else{
      content='<p class="journey-return" id="'+esc(r.id)+'"><strong>'+esc(results[r.esito])+'</strong> · ritorno narrativo al tronco</p>';
    }
    return '<li class="journey-row '+esc(kind)+(r.percorso?' journey-side':' journey-main')+'" data-journey-kind="'+esc(kind)+'"'+(r.percorso?' data-path="'+esc(r.percorso)+'"':'')+'><span class="journey-rail" aria-hidden="true"><i></i></span><div class="journey-text">'+content+'</div></li>';
  }).join('');
  return '<p class="eyebrow">MIRA / DOCUMENTAZIONE / PERCORSI DI SVILUPPO</p><h1>'+esc(data.titolo)+'</h1><p>'+esc(data.nota)+'</p><p class="meta">Fotografia '+esc(data.fotografia)+' · '+data.righe.filter(r=>r.tipo==='pr').length+' PR · '+data.percorsi.length+' percorsi · '+data.righe.filter(r=>r.tipo==='proposta').length+' passi progettuali senza data propria.</p><p><span class="journey-key main-key">━ Principale</span> <span class="journey-key side-key">━ Deviazione realizzata</span> <span class="journey-key idea-key">┄ Ipotizzato</span> <span class="journey-key attempt-key">◇ Tentativo non integrato</span></p><nav aria-label="Indice"><a href="#sequenza">Sequenza</a><a href="#registro">Registro non collocato</a><a href="data.json">Dati JSON</a></nav><h2 id="sequenza">Sequenza progettuale</h2><p>Ogni passo occupa una riga. Espandi il testo senza lasciare la pagina. I passi ipotizzati seguono gli incrementi effettivi dello stesso percorso, prima della prosecuzione principale; l’ordine dei residui non attestati è editoriale.</p><div class="controls"><button id="journey-expand">Espandi tutti</button><button id="journey-collapse">Comprimi tutti</button></div><ol class="journey-list">'+rows+'</ol><section id="registro"><h2>Registro storico non collocato nella sequenza</h2><p>Queste voci non hanno una posizione narrativa sufficientemente documentata in questa ricostruzione. Sono consultabili senza attribuire loro una falsa sequenza o una data.</p>'+data.registroNonCollocato.map(question).join('')+'</section>';
}
