/* Mira Feedback — shared local-only annotation tool; legacy Atelier pages retain their contract. */
(() => {
  'use strict';
  const documentId=document.querySelector('meta[name="mira-feedback-document"]')?.content||null;
  const docMode=Boolean(documentId);
  // Preview packaging already namespaces localStorage per PR, independently of
  // revision paths. A logical document ID must never include a deploy path.
  const key=docMode?'mira-feedback:v1:documents':'atelier-feedback:v1:'+location.pathname;
  const build=document.querySelector('meta[name="mira-doc-build"]')?.content||null;
  const previewScript=document.querySelector('script[src*="preview-context.js"]');
  const commit=previewScript?new URL(previewScript.src).searchParams.get('v'):null;
  const preview=location.pathname.match(/\/(?:revisions\/)?pr-(\d+)(?:\/[a-f0-9]{40}-(\d+))?\//);
  const revision={build,commit,pr:preview?Number(preview[1]):null,run:preview?.[2]||null};
  const host = document.createElement('atelier-feedback');
  host.style.cssText = 'all:initial;font:14px/1.45 system-ui,sans-serif;color:#233344;position:fixed;inset:0;pointer-events:none;z-index:2147483647';
  const root = host.attachShadow({mode:'open'});
  root.innerHTML = '<style>' +
    ':host{font:14px/1.45 system-ui,sans-serif;color:#233344}' +
    '*,*::before,*::after{box-sizing:border-box}button,textarea{font:inherit}' +
    'button,select{min-height:44px;padding:8px 13px;border:1px solid #b8c8d8;border-radius:8px;background:#fff;color:#233344;cursor:pointer}' +
    'button:focus-visible,textarea:focus-visible{outline:2px solid #215e9b;outline-offset:2px}' +
    'button.primary{background:#215e9b;color:#fff;border-color:#215e9b}button:disabled{opacity:.5;cursor:default}' +
    '.dock{position:fixed;right:max(12px,env(safe-area-inset-right));bottom:max(12px,env(safe-area-inset-bottom));display:flex;gap:6px;pointer-events:auto;align-items:center}' +
    '.dock button{box-shadow:0 2px 9px #10243b35}.dock button[aria-pressed=true]{background:#ad3443;border-color:#ad3443;color:#fff}' +
    '.hint{position:fixed;left:50%;top:max(10px,env(safe-area-inset-top));transform:translateX(-50%);background:#173c60;color:white;padding:8px 12px;border-radius:8px;max-width:90vw;text-align:center;pointer-events:none}' +
    '.outline{position:fixed;border:2px solid #ff8a00;background:#ffb44318;pointer-events:none}' +
    '[hidden]{display:none!important}dialog{pointer-events:auto;color:#233344;background:white;border:1px solid #b8c8d8;border-radius:12px;width:min(560px,calc(100vw - 24px));max-height:calc(100% - 24px);max-height:calc(100dvh - 24px);overflow:auto;padding:16px;margin:auto;box-shadow:0 10px 40px #10243b55}' +
    'dialog::backdrop{background:#10243b77}h2{font-size:18px;margin:0 0 8px}p{margin:0 0 10px}label{display:block;font-weight:600;margin:8px 0 4px}' +
    'textarea{width:100%;border:1px solid #aebed0;border-radius:6px;padding:8px;resize:vertical;min-height:100px;font-size:16px;color:#233344;background:#fff}' +
    '.actions{display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end;margin-top:10px}.meta{color:#52677b;font-size:12px;overflow-wrap:anywhere;white-space:pre-wrap}' +
    '.entry{border-top:1px solid #d6e0e9;padding:10px 0;overflow-wrap:anywhere;white-space:pre-wrap}.entry p{margin:3px 0}.entry button{font-size:12px}.status{font-size:12px;color:#52677b;min-height:18px}' +
    '</style>' +
    '<div class="outline" hidden></div><div class="hint" hidden>Tocca o clicca un elemento da commentare. Esc per annullare.</div>' +
    '<div class="dock"><button id="pick" class="primary" type="button" aria-pressed="false">✎ Feedback</button><button id="text-pick" type="button" hidden disabled>Testo</button><button id="archive" type="button" aria-label="Archivio commenti">0 commenti</button></div>' +
    '<dialog id="note" aria-labelledby="note-title"><form id="note-form"><h2 id="note-title">Commenta questo elemento</h2><p id="target" class="meta"></p><div id="category-field" hidden><label for="category">Categoria</label><select id="category"><option value="didattica">Didattica</option><option value="correttezza">Correttezza</option><option value="ui">Interfaccia</option><option value="bug">Bug</option><option value="altro">Altro</option></select></div><label for="comment">Commento</label><textarea id="comment" rows="5" required placeholder="Cosa sistemeresti?"></textarea><div class="actions"><button id="cancel" type="button">Annulla</button><button class="primary" type="submit">Salva commento</button></div></form></dialog>' +
    '<dialog id="list" aria-labelledby="list-title"><h2 id="list-title">Feedback locale</h2><p class="meta">I commenti restano in questo browser. Esporta il JSON e incollalo in chat. Nessun dato viene inviato automaticamente.</p><button id="page-pick" type="button" hidden>Commenta questa pagina</button><div id="entries"></div><label for="export">JSON da condividere</label><textarea id="export" readonly rows="6" spellcheck="false"></textarea><p id="status" class="status" role="status"></p><div class="actions"><button id="copy" type="button" class="primary">Copia JSON</button><button id="download" type="button">Scarica JSON</button><button id="clear" type="button">Cancella tutti</button><button id="close" type="button">Chiudi</button></div></dialog>';
  document.body.append(host);
  const $ = id => root.getElementById(id);
  const pick = $('pick'), outline = root.querySelector('.outline'), hint = root.querySelector('.hint');
  const note = $('note'), list = $('list'), comment = $('comment');
  let records=[], storageOK=true, selecting=false, pending=null, hovered=null, selectedText=null;
  const textPick=$('text-pick');
  textPick.hidden=!docMode;
  $('page-pick').hidden=!docMode;
  $('category-field').hidden=!docMode;
  if(docMode){
    $('list-title').textContent='Mira Feedback';
    textPick.setAttribute('aria-label','Commenta il testo selezionato');
    textPick.title='Seleziona un passaggio del documento, poi premi Testo';
    host.setAttribute('data-mira-feedback','');
  }
  function refreshRecords(){
    // In-memory comments survive a storage failure. Never replace them with
    // stale disk data until persistence is available again.
    if(!storageOK)return;
    try{
      const saved=JSON.parse(localStorage.getItem(key)||'[]');
      if(!Array.isArray(saved))throw Error('Invalid feedback archive');
      records=saved.filter(r=>r&&typeof r.comment==='string'&&r.element&&typeof r.id==='string');
    }catch{storageOK=false;}
  }
  refreshRecords();
  function updateCount(){
    $('archive').textContent=records.length+(records.length===1?' commento':' commenti')+(storageOK?'':' ⚠');
    $('archive').title=storageOK?'Commenti salvati in questo browser':'Salvataggio locale non disponibile: esporta prima di uscire';
  }
  function persist() {
    try { localStorage.setItem(key,JSON.stringify(records)); storageOK = true; }
    catch { storageOK = false; }
    updateCount();
  }
  updateCount();
  window.addEventListener('focus',()=>{refreshRecords();updateCount();});
  window.addEventListener('pageshow',()=>{refreshRecords();updateCount();});
  window.addEventListener('storage',()=>{refreshRecords();updateCount();});
  const cursorStyle = document.createElement('style');
  cursorStyle.textContent = 'html[data-atelier-picking],html[data-atelier-picking] *{cursor:crosshair!important}';
  document.head.append(cursorStyle);
  function mode(on) {
    selecting = on;
    document.documentElement.toggleAttribute('data-atelier-picking',on);
    pick.setAttribute('aria-pressed',String(on));
    pick.textContent = on ? '✕ Annulla' : '✎ Feedback';
    hint.hidden = !on;
    outline.hidden = true;
    hovered = null;
  }
  function isOwn(e) { return e.composedPath().includes(host); }
  function targetOf(e) {
    let el = e.target;
    if (!(el instanceof Element)) return null;
    return el.closest('button,input,select,textarea,summary,a,label,[role=tab],[role=button]') || el;
  }
  function highlight(el) {
    if (!el || !el.isConnected) { outline.hidden=true;return; }
    const b = el.getBoundingClientRect();
    Object.assign(outline.style,{left:b.left+'px',top:b.top+'px',width:b.width+'px',height:b.height+'px'});
    outline.hidden = false;
  }
  function selector(el) {
    const parts = [];
    for (let n=el; n && n.nodeType===1; n=n.parentElement) {
      if(n.id && document.querySelectorAll('#'+CSS.escape(n.id)).length===1) { parts.unshift('#'+CSS.escape(n.id)); break; }
      let part = n.localName;
      const cls = Array.from(n.classList).slice(0,3);
      if(cls.length) part += cls.map(c=>'.'+CSS.escape(c)).join('');
      if(n.parentElement) {
        const siblings=Array.from(n.parentElement.children).filter(s=>s.localName===n.localName);
        if(siblings.length>1) part += ':nth-of-type('+(siblings.indexOf(n)+1)+')';
      }
      parts.unshift(part);
    }
    return parts.join(' > ');
  }
  const short = s => String(s || '').replace(/\s+/g,' ').trim().slice(0,160);
  const round = n => Math.round(n*10)/10;
  function snapshot(el,e) {
    const b=el.getBoundingClientRect(), computed=getComputedStyle(el);
    const section=el.closest('[role=tabpanel].view,section[id]');
    const example=el.closest('[data-doc-example]');
    const exampleCaption=example?.querySelector('h3,h4,h5,h6')?.textContent;
    const panel=el.closest('.panel');
    const activeTab=document.querySelector('[data-tabs] > [role=tab][aria-selected=true]');
    const vv=window.visualViewport;
    // Do not export form values, full HTML, browser storage or unrelated page content.
    const semantic = el.matches('button,summary,a,label,h1,h2,h3,[role=tab],[role=button]') ? short(el.textContent) : '';
    const labelled = el.id ? document.querySelector('label[for="'+CSS.escape(el.id)+'"]') : null;
    return {
      id:globalThis.crypto?.randomUUID?.() || Date.now().toString(36)+'-'+Math.random().toString(36).slice(2),
      timestamp:new Date().toISOString(),
      page:location.origin+location.pathname,
      ...(docMode?{document:documentId,revision,section:section?.id||null,example:short(exampleCaption)||null,kind:'element'}:{}),
      lab:section?.id || activeTab?.getAttribute('aria-controls') || null,
      panel:short(panel?.querySelector(':scope > .panel-head')?.textContent),
      theme:document.body.dataset.theme || 'light',
      density:document.body.dataset.density || 'normal',
      viewport:{width:innerWidth,height:innerHeight,devicePixelRatio:devicePixelRatio,visualWidth:vv?round(vv.width):innerWidth,visualHeight:vv?round(vv.height):innerHeight,scale:vv?.scale||1},
      screen:{width:screen.width,height:screen.height},
      scroll:{x:round(scrollX),y:round(scrollY)},
      point:{x:round(e.clientX),y:round(e.clientY),pointerType:e.pointerType || 'unknown'},
      element:{selector:selector(el),clickedSelector:e.target instanceof Element?selector(e.target):null,tag:el.localName,id:el.id||null,classes:Array.from(el.classList),role:el.getAttribute('role'),type:el.getAttribute('type'),label:short(el.getAttribute('aria-label')||labelled?.textContent||semantic),rect:{x:round(b.x),y:round(b.y),width:round(b.width),height:round(b.height)},css:{fontSize:computed.fontSize,lineHeight:computed.lineHeight,padding:computed.padding,border:computed.borderWidth,display:computed.display}}
    };
  }
  function openNote(target){
    pending=target;mode(false);
    $('target').textContent=[pending.document,pending.lab,pending.panel,pending.example,pending.quote||pending.element.label||pending.element.selector].filter(Boolean).join(' · ')+'\n'+pending.viewport.width+' × '+pending.viewport.height+' CSS px · '+pending.theme+' / '+pending.density;
    comment.value='';$('category').value='didattica';note.showModal();comment.focus();
  }
  function captureSelection(){
    if(!docMode||selecting)return;
    const selection=window.getSelection();
    if(!selection||selection.isCollapsed||selection.rangeCount!==1)return;
    const range=selection.getRangeAt(0);
    const start=range.startContainer.parentElement,end=range.endContainer.parentElement;
    const main=document.querySelector('main');
    // Explicit selections of published content only, never editor drafts,
    // input values, live GUI data or the feedback overlay itself.
    const privateTarget='textarea,input,select,[contenteditable],[data-doc-example],[data-doc-program]';
    if(!start||!end||!main?.contains(start)||!main.contains(end)||start.closest(privateTarget)||end.closest(privateTarget)){
      selectedText=null;textPick.disabled=true;return;
    }
    const block=start.closest('p,li,td,th,h1,h2,h3,h4,h5,h6,pre')||start;
    if(!block.contains(end)||block.querySelector(privateTarget)){
      selectedText=null;textPick.disabled=true;return;
    }
    const quote=selection.toString().trim().slice(0,600);
    if(!quote){selectedText=null;textPick.disabled=true;return;}
    const rect=range.getBoundingClientRect();
    selectedText={...snapshot(block,{target:block,clientX:rect.x,clientY:rect.y,pointerType:'selection'}),kind:'text',quote};
    textPick.disabled=false;
  }
  function clearSelection(){selectedText=null;textPick.disabled=true;}
  if(docMode){
    document.addEventListener('selectionchange',captureSelection);
    document.addEventListener('pointerdown',e=>{if(!isOwn(e))clearSelection();},true);
    // Keep the captured range when tapping the dock collapses native selection.
    textPick.addEventListener('pointerdown',captureSelection);
    textPick.onclick=()=>{
      captureSelection();
      if(!selectedText)return;
      const target=selectedText;clearSelection();window.getSelection()?.removeAllRanges();openNote(target);
    };
    $('page-pick').onclick=()=>{
      const main=document.querySelector('main')||document.body;
      const target=snapshot(main,{target:main,clientX:0,clientY:0,pointerType:'page'});
      list.close();openNote({...target,kind:'page',lab:null,section:null,example:null});
    };
  }
  pick.addEventListener('click',()=>{clearSelection();mode(!selecting);});
  document.addEventListener('pointermove',e=>{
    if(!selecting||isOwn(e))return;
    hovered=targetOf(e);highlight(hovered);
  },true);
  window.addEventListener('scroll',()=>{if(selecting)highlight(hovered);},true);
  window.addEventListener('resize',()=>{if(selecting)highlight(hovered);});
  // Suppress native actions (e.g. select opening or drag) while annotating.
  // Pointerdown cancellation does not cancel the subsequent click event.
  for(const name of ['pointerdown','pointerup','mousedown','mouseup']) {
    document.addEventListener(name,e=>{
      if(!selecting||isOwn(e))return;
      e.stopImmediatePropagation();
      if(e.type==='pointerdown'||e.type==='mousedown')e.preventDefault();
    },true);
  }
  document.addEventListener('click',e=>{
    if(!selecting||isOwn(e))return;
    e.preventDefault();e.stopImmediatePropagation();
    const el=targetOf(e);if(!el)return;
    openNote(snapshot(el,e));
  },true);
  document.addEventListener('keydown',e=>{
    if(selecting&&e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();mode(false);pick.focus();}
  },true);
  $('cancel').onclick=()=>note.close();
  note.addEventListener('close',()=>{pending=null;pick.focus();});
  $('note-form').onsubmit=e=>{
    e.preventDefault();
    if(!pending||!comment.value.trim()){comment.focus();return;}
    refreshRecords();
    records.push({...pending,...(docMode?{category:$('category').value}:{}),comment:comment.value.trim()});persist();note.close();
  };
  function exportText(){return JSON.stringify({schema:docMode?'mira-feedback/1':'atelier-feedback/1',exportedAt:new Date().toISOString(),comments:records},null,2);}
  function renderArchive(){
    const entries=$('entries');entries.replaceChildren();
    if(!records.length){const p=document.createElement('p');p.textContent='Nessun commento salvato.';entries.append(p);}
    for(const r of records){
      const entry=document.createElement('div');entry.className='entry';
      const meta=document.createElement('p');meta.className='meta';meta.textContent=[r.document,r.revision?.build,r.category,r.lab,r.panel,r.example,r.quote||r.element.label||r.element.selector].filter(Boolean).join(' · ');
      const text=document.createElement('p');text.textContent=r.comment;
      const del=document.createElement('button');del.type='button';del.textContent='Elimina';del.onclick=()=>{refreshRecords();records=records.filter(x=>x.id!==r.id);persist();renderArchive();};
      entry.append(meta,text,del);entries.append(entry);
    }
    $('export').value=exportText();$('clear').disabled=!records.length;
    $('status').textContent=storageOK?'Salvato su questo dispositivo.':'Memoria locale non disponibile: esporta prima di chiudere.';
  }
  $('archive').onclick=()=>{mode(false);refreshRecords();updateCount();renderArchive();list.showModal();};
  $('close').onclick=()=>list.close();
  $('clear').onclick=()=>{if(confirm('Eliminare tutti i commenti locali?')){records=[];persist();renderArchive();}};
  $('copy').onclick=async()=>{
    const field=$('export');field.focus();field.select();
    try {await navigator.clipboard.writeText(field.value);$('status').textContent='JSON copiato.';}
    catch {try{if(document.execCommand('copy')){$('status').textContent='JSON copiato.';return;}}catch{}
      $('status').textContent='Testo selezionato: usa il comando Copia del dispositivo.';}
  };
  $('download').onclick=()=>{
    const url=URL.createObjectURL(new Blob([$('export').value],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download=docMode?'mira-feedback.json':'atelier-feedback.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
})();
