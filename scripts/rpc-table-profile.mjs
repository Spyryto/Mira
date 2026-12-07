import {readLiteralDeclaration} from './rpc-contract.mjs';

const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&
  Object.keys(v).sort().join(',')===keys;
const ident=v=>typeof v==='string'&&/^[a-z][a-z0-9_-]{0,63}$/.test(v);
const fail=msg=>{throw Error('RPC table profile: '+msg);};

// Declarative transport profile, not an inferred wire contract.
export function readTableProtocol(compiler,source,bindings){
  return validateTableProtocol(readLiteralDeclaration(compiler,source,'protocol'),bindings);
}
function validateTableProtocol(p,bindings){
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


// Shared contracts are an opt-in extension of the legacy client-only profile.
// columns=0 describes a mutation returning a count; positive columns describe
// a query returning text rows. This is a declared operation mode, not effect inference.
export function compileTableProtocol(compiler,source,bindings,server){
  const p=readLiteralDeclaration(compiler,source,'protocol');
  if(!Object.hasOwn(p,'commands'))return {client:validateTableProtocol(p,bindings),server:null};
  if(!exact(p,'capability,commands,errors,initial,maxRows,title')||
    !Array.isArray(p.commands)||!p.commands.length||p.commands.length>64)
    fail('invalid shared protocol fields');
  const commands=Object.create(null),reads=[],writes=[],arities=Object.create(null);
  for(const entry of p.commands){
    if(!exact(entry,'action,arity,columns,handler')||!ident(entry.action)||
      Object.hasOwn(commands,entry.action)||
      typeof entry.handler!=='string'||!/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(entry.handler)||
      entry.handler==='errorCode'||
      !Number.isSafeInteger(entry.arity)||entry.arity<0||entry.arity>16||
      !Number.isSafeInteger(entry.columns)||entry.columns<0||entry.columns>6)
      fail('invalid shared command');
    commands[entry.action]={handler:entry.handler,arity:entry.arity,columns:entry.columns};
    arities[entry.action]=entry.arity;
    if(entry.columns)reads.push({action:entry.action,columns:entry.columns});
    else writes.push(entry.action);
  }
  const client=validateTableProtocol({title:p.title,capability:p.capability,initial:p.initial,reads,writes,errors:p.errors,maxRows:p.maxRows},bindings);
  if(arities[p.initial]!==0)fail('initial action must take no arguments');
  verifyTableHandlers(compiler,server,commands);
  return {client:{...client,arities},server:{version:1,commands,errors:p.errors}};
}

// Input is the validated public projection, never untrusted source text.
// Emit ordinary Mira literals and comparisons; no runtime metadata lookup.
export function parameterizedTableReads(protocol){
  // Legacy projections lack arities; preserve that compatibility path.
  return protocol.arities ? protocol.reads.filter(r=>protocol.arities[r.action]!==0).map(r=>r.action) : [];
}

export function tableClientSource(protocol){
  const literal=value=>JSON.stringify(value);
  return 'rpc table capability = '+literal(protocol.capability)+';\n'+
    'rpc table initial = '+literal(protocol.initial)+';\n'+
    'rpc table is read: action = ('+protocol.reads.map(r=>'action == '+literal(r.action)).join(' OR ')+');\n';
}

// The protocol declares positional Text arguments, not semantic parameter names.
// Escape underscores and non-word-separating hyphens injectively. Ordinary
// hyphenated words remain readable Mira selectors, e.g. remove lesson.
export function tableCommandName(action){
  return 'rpc command '+action.replaceAll('_','_u').replace(/-(?=[a-z])/g,' ').replaceAll('-','_h');
}
export function tableCommandLabel(index){
  return index===1?'with':'argument'+(index+1);
}

// Shared contracts only: arities were verified against actual server signatures.
// Ordinary Mira values/functions, checked by the existing compiler.
export function tableCommandSource(protocol){
  if(!protocol.arities)return null;
  const lines=['RPC Table Request := {action: Text, arguments: [Text]};'];
  for(const [action,arity] of Object.entries(protocol.arities)){
    const name=tableCommandName(action),params=Array.from({length:arity},(_,i)=>'p'+(i+1));
    const body='{action: '+JSON.stringify(action)+', arguments: ['+params.join(', ')+']}';
    if(!arity)lines.push(name+' (RPC Table Request) = '+body+';');
    else lines.push(name+': '+params[0]+' (Text)'+params.slice(1).map((p,i)=>', '+tableCommandLabel(i+1)+': '+p+' (Text)').join('')+' -> RPC Table Request = '+body+';');
  }
  return lines.join('\n')+'\n';
}

export function verifyTableHandlers(compiler,server,commands){
  const checked=compiler.check(server.source,server.host,server.modules,server.phpBindings);
  if(!checked.ok)fail('server check: '+checked.message);
  const rows=JSON.parse(checked.output);
  const schema=rows.find(r=>r.name==='App / result'&&r.exported)?.schema;
  if(schema?.kind!=='Record'||schema.tail!==null)fail('expected exported App / result record');
  const fields=new Map(schema.fields.filter(f=>!f.optional).map(f=>[f.name,f.type]));
  const code=fields.get('errorCode');
  const nominal=t=>['Sum','SumReference'].includes(t?.kind)&&typeof t.name==='string'?t.name:null;
  if(code?.kind!=='Function'||code.parameters.length!==1||!nominal(code.parameters[0])||code.result.kind!=='Text')
    fail('expected errorCode: (Error) -> Text in result');
  for(const [action,entry] of Object.entries(commands)){
    const fn=fields.get(entry.handler),result=fn?.result;
    const args=result?.arguments,ok=args?.[0];
    const expected=entry.columns?ok?.kind==='List'&&ok.item?.kind==='List'&&ok.item.item?.kind==='Text':ok?.kind==='Number';
    if(fn?.kind!=='Function'||fn.parameters.length!==entry.arity||
       !fn.parameters.every(t=>t.kind==='Text')||
       nominal(result)!=='Data / Outcome / Result'||args?.length!==2||
       nominal(args[1])!==nominal(code.parameters[0])||!expected)
      fail('handler signature mismatch: '+action+' ('+entry.handler+')');
  }
}

const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;");
export function tablePage(title){
  const safe=escape(title);
  return '<!doctype html>\n<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">\n'+
    '<title>Mira · '+safe+'</title><link rel="stylesheet" href="styles.css"><link rel="stylesheet" href="persistent-ledger.css">\n'+
    '</head><body><main class="app ledger-page"><h1>'+safe+' · Mira</h1><p>Demo locale. Usa dati di prova; non pubblicare senza autenticazione.</p><p id="error" role="alert"></p><div id="mount"></div></main>\n'+
    ['ui-host.js','typed-data.js','effects.js','rpc-bindings.js','client-program.js','rpc-table-config.js','rpc-table-bootstrap.js'].map(name=>'<script src="'+name+'"></script>').join('\n')+'\n</body></html>\n';
}
