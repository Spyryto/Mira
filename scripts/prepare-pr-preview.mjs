// Trusted packaging step. Never execute JavaScript from the PR artifact.
import {readdir,readFile,writeFile,lstat} from 'node:fs/promises';
import {resolve,relative,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

export function previewContext(pr,sha){
  if(!/^[1-9]\d*$/.test(String(pr))||!/^[a-f0-9]{40}$/.test(sha))throw Error('Invalid PR metadata');
  const namespace='mira-preview-pr-'+pr+':';
  // Cooperative namespace, not a browser-origin security boundary.
  return '('+function(prefix,number,commit){
    'use strict';
    for(const name of ['localStorage','sessionStorage']){
      try{
        const native=window[name];
        const keys=()=>Array.from({length:native.length},(_,i)=>native.key(i)).filter(k=>k!==null&&k.startsWith(prefix));
        const api=Object.assign(Object.create(null),{
          getItem:k=>native.getItem(prefix+String(k)),
          setItem:(k,v)=>native.setItem(prefix+String(k),String(v)),
          removeItem:k=>native.removeItem(prefix+String(k)),
          clear:()=>keys().forEach(k=>native.removeItem(k)),
          key:i=>keys()[Number(i)]?.slice(prefix.length)??null
        });
        const proxy=new Proxy(Object.create(null),{
          get:(_,k)=>k==='length'?keys().length:k in api?api[k]:typeof k==='string'?api.getItem(k):undefined,
          set:(_,k,v)=>{api.setItem(k,v);return true;},
          deleteProperty:(_,k)=>{api.removeItem(k);return true;},
          ownKeys:()=>keys().map(k=>k.slice(prefix.length)),
          getOwnPropertyDescriptor:(_,k)=>typeof k==='string'&&api.getItem(k)!==null?{enumerable:true,configurable:true}:undefined
        });
        Object.defineProperty(window,name,{configurable:true,get:()=>proxy});
      }catch(error){console.warn('Preview storage namespace unavailable',name,error);}
    }
    const add=()=>{
      if(document.getElementById('mira-pr-preview-banner'))return;
      const host=document.createElement('div');host.id='mira-pr-preview-banner';
      host.style.cssText='all:initial;position:fixed;top:0;left:50%;transform:translateX(-50%);z-index:2147483646;max-width:95vw';
      const root=host.attachShadow({mode:'open'});
      const bar=document.createElement('div');
      bar.style.cssText='font:12px system-ui,sans-serif;color:#fff;background:#794800;border-radius:0 0 8px 8px;padding:4px 8px;display:flex;align-items:center;gap:8px;white-space:nowrap;box-shadow:0 1px 5px #0004';
      const a=document.createElement('a');a.textContent='Anteprima PR #'+number+' · '+commit.slice(0,7);a.href='https://github.com/Spyryto/Mira/pull/'+number;a.style.color='inherit';
      const close=document.createElement('button');close.type='button';close.textContent='×';close.setAttribute('aria-label','Nascondi banner anteprima');close.style.cssText='font:inherit;color:inherit;background:transparent;border:0;cursor:pointer;padding:4px 6px';close.onclick=()=>host.remove();
      bar.append(a,close);root.append(bar);document.body.append(host);
    };
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',add,{once:true});else add();
  }.toString()+')('+JSON.stringify(namespace)+','+JSON.stringify(String(pr))+','+JSON.stringify(sha)+');\n';
}
// The same head can be rebuilt against another base. Scope by run as well
// as head SHA; stable aliases retain their independent legacy namespace.
export function previewRevisionKey(sha,run){
  if(!/^[a-f0-9]{40}$/.test(sha)||!(/^[1-9]\d*$/.test(String(run))))throw Error('Invalid preview revision');
  return sha+'-'+run;
}
export function previewCacheSource(source,pr,sha,run=null){
  if(run===null)return source.replaceAll('mira-studio-','mira-preview-pr-'+pr+'-');
  const key=previewRevisionKey(sha,run);
  const prefix='mira-preview-revision-pr-'+pr+'-'+key+'-';
  // Keep the worker's preview metadata check and cache cleanup local to this
  // revision. Stable workers must never erase caches of versioned previews.
  return source.replaceAll('mira-studio-',prefix)
    .replace("CACHE.startsWith('mira-preview-pr-')","CACHE.startsWith('mira-preview-revision-pr-')")
    .replace("CACHE.startsWith('mira-preview-pr-'+metadata.pr+'-')",
      "CACHE.startsWith('mira-preview-revision-pr-'+metadata.pr+'-'+metadata.sha+'-"+run+"-')");
}
export async function preparePreview(root,pr,sha,run=null){
  const script=previewContext(pr,sha);
  if(run!==null)previewRevisionKey(sha,run);
  root=resolve(root);
  const index=await lstat(join(root,'index.html'));
  if(!index.isFile()||index.isSymbolicLink())throw Error('Missing Studio entry point');
  const entries=[];
  async function walk(dir){
    for(const name of await readdir(dir)){
      const path=join(dir,name),info=await lstat(path);
      if(name==='.git'||info.isSymbolicLink()||(!info.isFile()&&!info.isDirectory()))throw Error('Unexpected artifact entry '+relative(root,path));
      if(info.isDirectory())await walk(path);else entries.push(path);
    }
  }
  await walk(root);
  if(entries.some(p=>p===join(root,'preview-context.js')))throw Error('Reserved preview-context.js already exists');
  await writeFile(join(root,'preview-context.js'),script);
  for(const path of entries){
    if(path.endsWith('.html')){
      const html=await readFile(path,'utf8');
      if(!/<head\b[^>]*>/i.test(html))continue;
      const src=relative(dirname(path),join(root,'preview-context.js')).split('\\').join('/');
      const tag='<script src="'+(src.startsWith('.')?src:'./'+src)+'?v='+sha+'"></script>';
      await writeFile(path,html.replace(/<head\b[^>]*>/i,m=>m+tag));
    }else if(path.endsWith('/sw.js')){
      const sw=await readFile(path,'utf8');
      await writeFile(path,previewCacheSource(sw,pr,sha,run));
    }
  }
  await writeFile(join(root,'preview.json'),JSON.stringify({pr:Number(pr),sha},null,2)+'\n');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  await preparePreview(process.argv[2],process.argv[3],process.argv[4],process.argv[5]??null);
}
