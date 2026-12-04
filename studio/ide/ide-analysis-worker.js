importScripts('./compiler.js');
self.onmessage=({data:{revision,source,kind,request,line,column,modules,host,target,run}})=>{
 const start=performance.now();
 const compiler=self.MiraStudioCompiler;
 if(kind==='tokens'){self.postMessage({kind,revision,tokens:compiler.tokens(source),elapsed:performance.now()-start});return;}
 if(kind==='semantic'){
  const semantic=compiler.semanticTokens(source,host,modules);
  // Only ask the checked API for a diagnostic if the semantic report
  // did not already finish checked typing; never compute another parser.
  let checked=null;
  try{if(!semantic.ok||JSON.parse(semantic.output).typing!=='checked')checked=compiler.check(source,host,modules);}
  catch{checked=compiler.check(source,host,modules);}
  self.postMessage({kind,revision,semantic,checked,elapsed:performance.now()-start});return;
 }
 if(kind==='build'){const built=compiler.compile(source,target,host,true,modules,true);self.postMessage({kind,request,revision,target,run,built,elapsed:performance.now()-start});return;}
 if(kind==='scope'){self.postMessage({kind,request,checked:compiler.scopeAt(source,line,column,host,modules),elapsed:performance.now()-start});return;}
 const checked=compiler.check(source,host,modules);
 if(kind==='fields'){self.postMessage({kind,request,checked,elapsed:performance.now()-start});return;}
 const ast=compiler.ast(source,host,modules);
 const interfaces=checked.ok&&modules?compiler.interfaces(source,host,modules):null;
 self.postMessage({revision,checked,ast,interfaces,elapsed:performance.now()-start,version:compiler.version});
};
