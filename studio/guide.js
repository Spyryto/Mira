import {mountReference} from './reference-ui.js';
import {catalogExamplesFrom,guideExampleAction} from './examples.js';
import {createBrowserProjectCopy,projectSelectionKey} from './project-storage.js';

const root=document.getElementById('reference'),status=document.getElementById('guide-status');
async function initialize(){
 try{
  const response=await fetch('./reference.json');
  if(!response.ok)throw Error('HTTP '+response.status);
  const dataset=await response.json();
  if(!dataset.features?.length||!dataset.examples?.length||!dataset.api?.length)throw Error('Catalogo incompleto.');
  const items=new Map(catalogExamplesFrom(dataset).map(item=>[item.id,item]));
  const actionFor=example=>guideExampleAction(items.get(example.id)??{id:example.id});
  function openCopy(example){
   const item=items.get(example.id);
   if(!item||actionFor(item).href){status.textContent='Esempio non verificato per l’IDE.';return;}
   try{
    const name=createBrowserProjectCopy(localStorage,item.name,item.source,{target:'js',gui:item.expect?.kind==='ui'});
    try{sessionStorage.setItem(projectSelectionKey,name);}
    catch{status.textContent='Copia salvata: '+name+'. Apri Sviluppa e seleziona il progetto manualmente.';return;}
    location.assign('./ide.html');
   }catch(error){status.textContent='Impossibile creare la copia: '+String(error.message??error);}
  }
  const viewer=mountReference(root,dataset,openCopy,undefined,{actionFor});
  const render=()=>{status.textContent='';viewer.render();};
  window.addEventListener('hashchange',render);
  if(!location.hash)location.replace('#/guide/quickstart');
  render();
 }catch(error){root.textContent='Documentazione non disponibile: '+String(error.message??error);}
}
initialize();
// Register the shared Studio PWA. No editor, compiler, or workspace is
// initialized by merely consulting documentation.
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js',{scope:'./'}).catch(()=>{});
