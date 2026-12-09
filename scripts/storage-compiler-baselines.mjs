// Build historical variants of the optimization files against the SAME
// current compiler tree, resources, Haxe and project inputs. Never check out
// over the working tree; no network fetch is performed by this benchmark.
import {cpSync,readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {runInNewContext} from 'node:vm';
const root=fileURLToPath(new URL('../',import.meta.url));
const beforeFields='02ec676400a5f6d8185475d4721f7b0357682008';
const beforeMatch='8d4b228a2f0c761dc9e7436a1def924139130db3';
const beforeBlocks='fb762e01962136206f7367107919195b1835e230';
const beforeForwarding='731228b7ce2a6fe4c51c304167f52436f6fbfb08';
const beforeComposition='89b654b8c3ac4ac5b009a8f797a757dbfad4acd3';
const beforeNative='6b10a575a7c9375f58e2038cb5823464818242d9';
const beforeTextBuiltins='461b160a0646e8a40930a277c281a64da71c3945';
const files=['src/mira/Compiler.hx','src/mira/types/TypeChecker.hx','src/mira/emit/SourceEmitter.hx','src/mira/emit/JsEmitter.hx','src/mira/emit/PhpEmitter.hx'];
const git=(...args)=>spawnSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:8*1024*1024});
export function storageCompilerBaselines(){
  // Shallow/local source archives may not contain the pinned objects.
  const refs=[beforeFields,beforeMatch,beforeBlocks,beforeForwarding,beforeComposition,beforeNative,beforeTextBuiltins];
  if(refs.some(ref=>git('cat-file','-e',ref+'^{commit}').status!==0))
    return {status:'unavailable',reason:'Pinned compiler revisions not present in local Git history',refs,compilers:{},textCompiler:null,nativeCompiler:null,builtinCompiler:null};
  const temp=mkdtempSync(resolve(tmpdir(),'soil-storage-compilers-'));
  try{
    cpSync(resolve(root,'src'),resolve(temp,'src'),{recursive:true});
    const output=resolve(temp,'compiler.js');
    const config=readFileSync(resolve(root,'studio.hxml'),'utf8').split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&!x.startsWith('#'));
    const args=config.flatMap(line=>{
      if(line==='-cp src')return ['-cp',resolve(temp,'src')];
      if(line==='-js dist/studio/compiler.js')return ['-js',output];
      const i=line.indexOf(' ');return i<0?[line]:[line.slice(0,i),line.slice(i+1).trim()];
    });
    if(!args.includes(output)||!args.includes(resolve(temp,'src')))throw Error('Studio compiler configuration changed');
    const compilers={};let textCompiler=null,nativeCompiler=null,builtinCompiler=null;
    for(const [kind,ref] of [['soilBeforeFields',beforeFields],['soilBeforeMatch',beforeMatch],['soilBeforeBlocks',beforeBlocks],['soilBeforeForwarding',beforeForwarding],['textBeforeComposition',beforeComposition],['textBeforeNative',beforeNative],['textBeforeBuiltins',beforeTextBuiltins]]){
      for(const path of kind.startsWith('text')?[...files,'src/mira/optimize/Forwarders.hx']:files){
        const src=git('show',ref+':'+path);
        if(src.status!==0)throw Error('Cannot read '+ref+':'+path+' '+src.stderr);
        writeFileSync(resolve(temp,path),src.stdout);
      }
      // The pinned Compiler.hx predates the checked-AST entry. Omit only
      // that modern bridge capability; never patch the measured compiler files.
      const built=spawnSync('haxe',[...args,'-D','mira_historical_baseline'],{cwd:root,encoding:'utf8',timeout:60000});
      if(built.status!==0)throw Error('Historical compiler '+kind+': '+(built.stderr||built.error));
      const ctx={};runInNewContext(readFileSync(output,'utf8'),ctx);
      if(typeof ctx.MiraStudioCompiler.compile!=='function'||'compileClosedExpression' in ctx.MiraStudioCompiler||'compileWithClosedPass' in ctx.MiraStudioCompiler)
        throw Error('Unexpected historical bridge capabilities: '+kind);
      if(kind==='textBeforeComposition')textCompiler=ctx.MiraStudioCompiler;
      else if(kind==='textBeforeNative')nativeCompiler=ctx.MiraStudioCompiler;
      else if(kind==='textBeforeBuiltins')builtinCompiler=ctx.MiraStudioCompiler;
      else compilers[kind]=ctx.MiraStudioCompiler;
    }
    return {status:'measured',refs,compilers,textCompiler,textRef:beforeComposition,nativeCompiler,nativeRef:beforeNative,builtinCompiler,builtinRef:beforeTextBuiltins};
  }finally{rmSync(temp,{recursive:true,force:true});}
}
