(function(){
  'use strict';
  const by=id=>document.getElementById('storage-'+id),data=MiraStorageModuleData;
  by('source').textContent=data.source;
  by('library').textContent=Object.entries(JSON.parse(data.modules)).map(([path,source])=>path+'\n'+source).join('\n\n')+'\n\nManifest\n'+data.host+'\n\nBinding browser\n'+data.jsBindings+'\n\nBinding files\n'+data.phpBindings;
  by('js-code').textContent=data.js;by('php-code').textContent=data.php;
  function act(op){
    try{
      const program=MiraStorageProgram({...MiraTextHost,...MiraSoilStorageHost.browser(window.localStorage,'studio-lab-v1')});
      const key=by('key').value;
      const result=op==='read'?program.read(key):op==='save'?program.save(by('value').value,key):program.remove(key);
      if(result.tag==='Err')throw Error(program.errorCode(result.value));
      if(result.tag!=='Ok')throw Error('invalid_storage_outcome');
      if(op==='read'){
        const found=result.value;
        if(found.tag!=='Some'&&found.tag!=='None')throw Error('invalid_storage_outcome');
        by('value').value=found.tag==='Some'?found.value:'';
        by('status').textContent=found.tag==='Some'?'Valore recuperato (anche se vuoto).':'Chiave assente.';
      }else{
        if(result.value!==true)throw Error('invalid_storage_outcome');
        if(op==='save')by('status').textContent='Salvato su questo browser.';
        else {by('value').value='';by('status').textContent='Chiave rimossa (anche se già assente).';}
      }
      by('status').className='';
    }catch(error){by('status').textContent='Errore: '+String(error?.message??error);by('status').className='error';}
  }
  for(const op of ['read','save','remove'])by(op).addEventListener('click',()=>act(op));
})();
