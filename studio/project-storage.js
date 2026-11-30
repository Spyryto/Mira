export const key='mira-ide:workspace:v1';
export const projectSelectionKey='mira-ide:selected-project:v1';
// One independent snapshot per named browser project. The legacy workspace
// remains at its original key and is never migrated destructively.
export const projectPrefix='mira-ide:project:v1:';
export function projectStorageKey(name){return name===''?key:projectPrefix+encodeURIComponent(name);}
export function browserProjects(storage){
 const names=[];
 for(let i=0;i<storage.length;i++){
  const k=storage.key(i);if(!k?.startsWith(projectPrefix))continue;
  try{const name=decodeURIComponent(k.slice(projectPrefix.length));if(name&&projectStorageKey(name)===k)names.push(name);}catch{}
 }
 return ['',...names.sort((a,b)=>a.localeCompare(b,'it'))];
}
// The only persisted build options are target and the existing GUI flag.
export function buildOptions(value){
 if(value===undefined)return {target:'js',gui:false};
 if(!value||!['js','php'].includes(value.target)||typeof value.gui!=='boolean')throw Error('Configurazione di compilazione non valida.');
 return {target:value.target,gui:value.gui};
}
// Defaults are omitted, so ordinary format-1 snapshots retain their old bytes.
export function withBuildOptions(workspace,value){
 const options=buildOptions(value),{options:previous,...rest}=workspace;
 return options.target==='js'&&!options.gui?rest:{...rest,options};
}
export function createBrowserProject(storage,input,source='result = 42;',options){
 const name=typeof input==='string'?input.trim():'';
 if(!name||name.length>80||/[\u0000-\u001f\u007f]/.test(name))throw Error('Usa un nome di progetto da 1 a 80 caratteri.');
 if(name.toLocaleLowerCase('it')==='workspace iniziale'||browserProjects(storage).some(n=>n.toLocaleLowerCase('it')===name.toLocaleLowerCase('it')))throw Error('Il progetto esiste già.');
 const k=projectStorageKey(name);
 if(storage.getItem(k)!==null)throw Error('Il progetto esiste già.');
 if(typeof source!=='string'||source.length>1000000)throw Error('Sorgente non valido o troppo grande.');
 storage.setItem(k,JSON.stringify(withBuildOptions({format:1,active:'App.mira',files:[{path:'App.mira',source}]},options)));
 return name;
}

// A copy never replaces an existing workspace or another copy.
export function createBrowserProjectCopy(storage,title,source,options){
 const label=typeof title==='string'?title.replace(/[\u0000-\u001f\u007f]/g,' ').trim():'';
 const base=('Copia · '+(label||'Workbench')).slice(0,65).replace(/[\uD800-\uDBFF]$/,'');
 const used=new Set(browserProjects(storage).map(name=>name.toLocaleLowerCase('it')));
 let name=base,n=2;
 while(used.has(name.toLocaleLowerCase('it')))name=base+' ('+(n++)+')';
 return createBrowserProject(storage,name,source,options);
}
