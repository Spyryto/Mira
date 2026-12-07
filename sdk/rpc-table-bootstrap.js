(function(){
  'use strict';
  const report=e=>{document.getElementById('error').textContent=String(e?.message??e);};
  const renderer=MiraUiHost.createUiHost(document,document.getElementById('mount'),report);
  const config=MiraRpcTableConfig;
  const remote=MiraEffects.rpcServices('./rpc.php',MiraRpcBindings,10000,MiraRpcTypes)[config.capability];
  const widths=Object.fromEntries(config.reads.map(r=>[r.action,r.columns]));
  const writes=new Set(config.writes);
  const codes=new Set(config.errors);
  async function execute(payload,signal){
    if(!Object.hasOwn(widths,payload.action)&&!writes.has(payload.action))throw Error('Azione RPC non registrata');
    if(config.arities&&(!Array.isArray(payload.arguments)||payload.arguments.length!==config.arities[payload.action]||
       !payload.arguments.every(x=>typeof x==='string')))throw Error('Argomenti RPC non validi');
    const value=await remote(payload,signal);
    if(value?.tag==='Err'&&codes.has(value.code))return {ok:false,rows:[],status:value.code};
    if(value?.tag!=='Ok')throw Error('Risposta RPC non valida');
    if(Object.hasOwn(widths,payload.action)){
      const rows=value.value;
      if(!Array.isArray(rows)||rows.length>config.maxRows)throw Error('Risultati non validi o oltre '+config.maxRows+' righe');
      const keys=new Set();
      const normalized=rows.map(cells=>{
        if(!Array.isArray(cells)||cells.length!==widths[payload.action]||
          !cells.every(cell=>typeof cell==='string')||!cells[0]||keys.has(cells[0]))
          throw Error('Riga RPC non valida');
        keys.add(cells[0]);return {key:payload.action+':'+cells[0],cells};
      });
      return {ok:true,rows:normalized,status:''};
    }
    if(!Number.isSafeInteger(value.value)||value.value<0)throw Error('Conteggio RPC non valido');
    return {ok:true,rows:[],status:value.value===0?'Nessuna riga modificata':'Operazione riuscita'};
  }
  let app;
  const send=command=>app.dispatch({type:'request',...command});
  const message=msg=>msg.type==='reply'?
    {type:'reply',action:'',arguments:[],id:msg.id,ok:msg.ok&&msg.value.ok,transport:!msg.ok,
      rows:msg.ok?msg.value.rows:[],status:msg.ok?msg.value.status:msg.error}:
    {type:'request',action:msg.action,arguments:msg.arguments,id:0,ok:false,transport:false,rows:[],status:''};
  try{
    MiraRpcClientProgram(Object.freeze({
      start(spec){
        app=MiraEffects.createApp(renderer,{...spec,update:(model,msg)=>spec.update(model,message(msg))},{[config.capability]:execute},report);
        return true;
      },
      send
    }));
    send({action:config.initial,arguments:[]});
  }catch(e){report(e);}
  window.addEventListener('pagehide',e=>{if(!e.persisted)app?.stop();});
})();
