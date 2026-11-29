const items=[...document.querySelectorAll('[data-roadmap]')];const filters=[...document.querySelectorAll('[data-filtro]')];let stato='tutte';const input=document.querySelector('#cerca-roadmap');function aggiorna(){const q=input?.value.trim().toLocaleLowerCase('it')||'';let count=0;for(const item of items){const show=(stato==='tutte'||item.dataset.roadmap===stato)&&item.textContent.toLocaleLowerCase('it').includes(q);item.hidden=!show;if(show)count++}const out=document.querySelector('#risultati-roadmap');if(out)out.textContent=count+' roadmap visibili';for(const b of filters)b.setAttribute('aria-pressed',String(b.dataset.filtro===stato))}for(const b of filters)b.addEventListener('click',()=>{stato=b.dataset.filtro;aggiorna()});input?.addEventListener('input',aggiorna);document.querySelector('#apri-roadmap')?.addEventListener('click',()=>items.filter(x=>!x.hidden).forEach(x=>x.open=true));document.querySelector('#chiudi-roadmap')?.addEventListener('click',()=>items.forEach(x=>x.open=false));function rivela(){const id=location.hash.slice(1);const el=document.getElementById(id);if(el?.matches('[data-roadmap]')){stato='tutte';input.value='';aggiorna();el.open=true;el.scrollIntoView()}}window.addEventListener('hashchange',rivela);document.addEventListener('click',e=>{if(e.target.closest('a[href^="#r"]')?.hash===location.hash)rivela()});aggiorna();rivela();

// The tree is static HTML; the optional controls only change visibility.
const treeRows=[...document.querySelectorAll('[data-tree-version]')];
const treeMode=[...document.querySelectorAll('[data-tree-mode]')];
const treeStatus=document.querySelector('#tree-status');
let treeView='tutte';
function updateTree(){
  let count=0,visibleBranches=0;
  const allowed=s=>treeStatus.value==='tutti'||(treeStatus.value==='alternative'?['superato','riprogrammata'].includes(s):!['superato','riprogrammata'].includes(s));
  for(const row of treeRows){
    let visible=0;
    for(const b of row.querySelectorAll('[data-tree-status]')){b.hidden=!allowed(b.dataset.treeStatus);if(!b.hidden)visible++}
    row.hidden=treeView==='bivi'&&!visible;
    if(!row.hidden){count++;visibleBranches+=visible}
  }
  for(const era of document.querySelectorAll('.tree-era'))era.hidden=![...era.querySelectorAll('[data-tree-version]')].some(row=>!row.hidden);
  for(const b of treeMode)b.setAttribute('aria-pressed',String(b.dataset.treeMode===treeView));
  const out=document.querySelector('#tree-count');if(out)out.textContent=count+' versioni · '+visibleBranches+' diramazioni';
}
if(treeStatus){for(const b of treeMode)b.addEventListener('click',()=>{treeView=b.dataset.treeMode;updateTree()});treeStatus.addEventListener('change',updateTree);updateTree()}

// Native details also work without JS. Bulk controls affect only tree nodes.
const treeExpand=[...document.querySelectorAll('[data-tree-expand]')];
document.querySelector('#tree-expand-all')?.addEventListener('click',()=>treeExpand.filter(n=>!n.closest('[hidden]')).forEach(n=>n.open=true));
document.querySelector('#tree-collapse-all')?.addEventListener('click',()=>treeExpand.forEach(n=>n.open=false));
function revealTree(){const el=document.getElementById(location.hash.slice(1));if(el?.matches('[data-tree-expand]')){treeView='tutte';treeStatus.value='tutti';updateTree();el.open=true;el.scrollIntoView()}}
window.addEventListener('hashchange',revealTree);revealTree();
