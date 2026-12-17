import {readFileSync} from 'node:fs';

// Internal bridge for trusted checked build-time emitters using Soil Text.
// No user source, filesystem capability or host registry is passed to the emitter.
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
export function textEmitter({path,module,label}){
  const resultName='__miraModule_v_'+Buffer.from(module+' / result').toString('hex').toUpperCase();
  const cache=new WeakMap();
  function compile(compiler,target='js'){
    const modules=JSON.stringify({
      'Services / Text':read('lib/text/Services/Text.mira'),
      'Providers / Text Extern':read('lib/text/Providers/Text Extern.mira')
    });
    const result=compiler.compile(read(path),target,JSON.stringify({allowExterns:true}),false,modules,true,true,
      JSON.stringify({'Services / Text':{provider:'Providers / Text Extern'}}));
    if(!result.ok)throw Error(label+': '+result.message);
    return result.output;
  }
  function render(compiler,input){
    let emit=cache.get(compiler);
    if(!emit){
      emit=new Function(compile(compiler)+'\nreturn '+resultName+'.render;')();
      cache.set(compiler,emit);
    }
    return emit(input);
  }
  return {resultName,compile,render};
}
