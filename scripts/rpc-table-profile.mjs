import {readLiteralDeclaration} from './rpc-contract.mjs';

const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&
  Object.keys(v).sort().join(',')===keys;
const ident=v=>typeof v==='string'&&/^[a-z][a-z0-9_-]{0,63}$/.test(v);
const fail=msg=>{throw Error('RPC table profile: '+msg);};

// Declarative transport profile, not an inferred wire contract.
export function readTableProtocol(compiler,source,bindings){
  const p=readLiteralDeclaration(compiler,source,'protocol');
  if(!exact(p,'capability,errors,initial,maxRows,reads,title,writes')||
    typeof p.title!=='string'||!p.title.trim()||p.title.length>120||
    !ident(p.capability)||!Object.hasOwn(bindings,p.capability)||
    !Array.isArray(p.reads)||!p.reads.length||p.reads.length>64||
    !Array.isArray(p.writes)||p.writes.length>64||
    !Array.isArray(p.errors)||!p.errors.length||p.errors.length>64||
    !Number.isSafeInteger(p.maxRows)||p.maxRows<1||p.maxRows>100)
    fail('invalid protocol fields');
  const actions=new Set();
  for(const entry of p.reads){
    if(!exact(entry,'action,columns')||!ident(entry.action)||actions.has(entry.action)||
      !Number.isSafeInteger(entry.columns)||entry.columns<1||entry.columns>6)
      fail('invalid read action');
    actions.add(entry.action);
  }
  if(!p.reads.some(r=>r.action===p.initial))fail('initial action must be a read');
  for(const action of p.writes){
    if(!ident(action)||actions.has(action))fail('invalid write action');
    actions.add(action);
  }
  if(!p.errors.every(ident)||new Set(p.errors).size!==p.errors.length)fail('invalid error codes');
  return p;
}

const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;");
export function tablePage(title){
  const safe=escape(title);
  return '<!doctype html>\n<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">\n'+
    '<title>Mira · '+safe+'</title><link rel="stylesheet" href="styles.css"><link rel="stylesheet" href="persistent-ledger.css">\n'+
    '</head><body><main class="app ledger-page"><h1>'+safe+' · Mira</h1><p>Demo locale. Usa dati di prova; non pubblicare senza autenticazione.</p><p id="error" role="alert"></p><div id="mount"></div></main>\n'+
    ['ui-host.js','typed-data.js','effects.js','rpc-bindings.js','client-program.js','rpc-table-config.js','rpc-table-bootstrap.js'].map(name=>'<script src="'+name+'"></script>').join('\n')+'\n</body></html>\n';
}
