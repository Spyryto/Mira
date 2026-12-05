// Private native capabilities for the checked Soil Storage provider.
(function(global){
  'use strict';
  function browser(storage,namespace){
    if(typeof namespace!=='string'||!namespace.length)throw Error('invalid_namespace');
    const prefix='mira:kv:'+namespace+':';
    function invoke(key,action){
      // Defense at the native namespace boundary; service policy lives in Mira.
      if(typeof key!=='string'||!/^[a-z][a-z0-9_-]{0,63}$/.test(key)||/[\r\n]/.test(key))
        return {values:[],error:'invalid_key'};
      try{return {values:action(prefix+key),error:''};}
      catch{return {values:[],error:'storage_failure'};}
    }
    return Object.freeze({
      'soil raw read':key=>invoke(key,id=>{const value=storage.getItem(id);return value===null?[]:[value];}),
      'soil raw save:for:':(value,key)=>invoke(key,id=>{storage.setItem(id,value);return [true];}),
      'soil raw remove':key=>invoke(key,id=>{storage.removeItem(id);return [true];})
    });
  }
  global.MiraSoilStorageHost=Object.freeze({browser});
})(globalThis);
