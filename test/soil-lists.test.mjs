import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {loadProject,buildProject} from '../scripts/project.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

test('Soil Lists: generic search and count, stable order, no host and JS/PHP parity',()=>{
  const ctx={};runInNewContext(read('dist/studio/compiler.js'),ctx);
  const project=loadProject(fileURLToPath(new URL('../examples/soil-lists/mira.project.json',import.meta.url)));
  const d=buildProject(ctx.MiraStudioCompiler,project);
  assert.equal(project.allowExterns,false);
  assert.ok(!d.js.includes('__miraHost')&&!d.php.includes('__miraHost'));
  const name='__miraModule_v_417070202F20726573756C74';
  const some=value=>({tag:'Some',value}),none={tag:'None'};
  const expected={firstLesson:some({name:'Ada',hours:2}),countLessons:2,firstNumber:some(2),firstText:some('b'),absent:none,empty:true,nonempty:false,countEmpty:0,concatNumbers:[1,2,2,0,-3],concatText:['a','','a','é'],concatRecords:[{name:'Ada',hours:2},{name:'Mira',hours:1},{name:'Ada',hours:3},{name:'Ada',hours:2}],concatNested:[[1,2],[],[3],[1,2]],flattenNumbers:[1,2,2,0,-3],flattenText:['a','','é'],flattenNested:[[1],[],[2,3]],concatEmpty:[1],flattenEmpty:[]};
  const p=new Function(d.js+'\nreturn '+name+';')();
  const {find,count,...values}=p;
  assert.deepEqual(values,expected);
  const trace=[],items=[1,2,3,2];
  const found=find(items,x=>{trace.push(x);return x===2;});
  assert.deepEqual(found,some(2));assert.deepEqual(trace,[1,2]);
  trace.length=0;
  assert.equal(count(items,x=>{trace.push(x);return x===2;}),2);
  assert.deepEqual(trace,items);assert.deepEqual(items,[1,2,3,2]);
  assert.deepEqual(find([],()=>{throw Error('empty predicate called')}),none);
  const tail='\n$p=$'+name+';$find=$p["find"];$count=$p["count"];unset($p["find"],$p["count"]);$items=[1,2,3,2];$trace=[];'
    +'$found=$find($items,function($x)use(&$trace){$trace[]=$x;return $x===2;});$first=$trace;$trace=[];'
    +'$total=$count($items,function($x)use(&$trace){$trace[]=$x;return $x===2;});'
    +'$empty=$find([],function(){throw new RuntimeException("empty predicate called");});'
    +'echo json_encode([$p,$found,$first,$total,$trace,$items,$empty],JSON_THROW_ON_ERROR);';
  const php=spawnSync('php',['-r',d.php.replace(/^<\?php/,'')+tail],{encoding:'utf8'});
  assert.equal(php.status,0,php.stderr);
  assert.deepEqual(JSON.parse(php.stdout),[expected,some(2),[1,2],2,items,items,none]);
  for(const invalid of [
    'bad = find first: [1,2], satisfying: {x | x+1};',
    'bad (Option (Text)) = find first: [1,2], satisfying: (_ > 0);',
    'bad = concat: [1], with: ["a"];',
    'bad = flatten: [1,2];',
    'bad ([Text]) = concat: [1], with: [2];',
    'bad ([Number]) = flatten: [[[1]]];'
  ]){
    const source=project.source.replace('implementation','import Data / Outcome { Option; };\nimplementation')+'\n'+invalid;
    for(const target of ['js','php'])assert.equal(ctx.MiraStudioCompiler.compile(source,target,d.host,false,d.modules,true,true,target==='js'?d.jsBindings:d.phpBindings).ok,false,invalid+' '+target);
  }
  assert.match(read('dist/studio/docs/soil/index.html'),/Soil Collections/);
});

test('Soil Lists providers: generic contract, static selection and native list boundary on JS/PHP',()=>{
  const ctx={};runInNewContext(read('dist/studio/compiler.js'),ctx);
  const bridge=ctx.MiraStudioCompiler;
  const source=read('examples/soil-lists/Provider.mira');
  const modules=JSON.stringify(Object.fromEntries([
    ['Data / Outcome','lib/common/Data/Outcome.mira'],
    ['Data / Lists','lib/collections/Data/Lists.mira'],
    ['Services / Lists','lib/collections/Services/Lists.mira'],
    ['Providers / Lists Reference','lib/collections/Providers/Lists Reference.mira'],
    ['Providers / Lists Extern','lib/collections/Providers/Lists Extern.mira']
  ].map(([name,path])=>[name,read(path)])));
  const expected={numbers:[1,2,2,0,-3],text:['a','','a','é'],records:[{name:'Ada'},{name:'Mira'},{name:'Ada'}],nested:[[1],[],[2]],emptyConcat:[1],flatNumbers:[1,2,2,0,-3],flatText:['a','','é'],flatRecords:[{name:'Ada'},{name:'Mira'}],flatNested:[[1],[],[2]],flatEmpty:[]};
  const name='__miraModule_v_417070202F20726573756C74';
  const permission=JSON.stringify({allowExterns:true});
  for(const provider of ['Providers / Lists Reference','Providers / Lists Extern']){
    const native=provider.endsWith('Extern');
    const bindings=JSON.stringify({'Services / Lists':{provider}});
    const host=native?permission:null;
    for(const target of ['js','php']){
      for(const shake of [true,false]){
        const compiled=bridge.compile(source,target,host,false,modules,true,shake,bindings);
        assert.equal(compiled.ok,true,provider+' '+target+' '+compiled.message);
        assert.ok(!compiled.output.includes('__miraHost'));
        if(target==='js'){
          const app=new Function(compiled.output+'\nreturn '+name+';')();
          assert.deepEqual(app.cases,expected);
          const shared=[1,2,2], before=shared.slice();
          assert.deepEqual(app.joinNumbers(shared,shared),[1,2,2,1,2,2]);
          assert.deepEqual(app.flattenNumbers([shared,[],shared]),[1,2,2,1,2,2]);
          assert.deepEqual(app.flattenNumbers([]),[]);
          assert.deepEqual(app.joinNumbers([],[]),[]);
          assert.deepEqual(shared,before);
          if(native){
            const sparse=Array(1), accessor=[1];
            let reads=0;
            Object.defineProperty(accessor,0,{get(){reads++;return 1;}});
            const spread=[1];spread[Symbol.isConcatSpreadable]=false;
            const own=[1];own.constructor=Array;
            for(const bad of [sparse,accessor,spread,own,runInNewContext('[1]'),{}]){
              assert.throws(()=>app.joinNumbers(bad,[]),/Expected dense list/);
              assert.throws(()=>app.flattenNumbers([bad]),/Expected dense list/);
            }
            assert.throws(()=>app.flattenNumbers(sparse),/Expected dense list/);
            assert.equal(reads,0);
          }
        }else{
          const tail='\n$p=$'+name+';$join=$p["joinNumbers"];$flat=$p["flattenNumbers"];$shared=[1,2,2];'
            +'$rejected=[];'+(native?'foreach ([[1=>1], ["x"=>1], 7] as $bad) {foreach ([fn()=>$join($bad,[]),fn()=>$flat([$bad])] as $call) {try {$call();$rejected[]=false;} catch (\\InvalidArgumentException $e) {$rejected[]=$e->getMessage()==="Expected dense list";}}} try {$flat([1=>[1]]);$rejected[]=false;} catch (\\InvalidArgumentException $e) {$rejected[]=$e->getMessage()==="Expected dense list";}':'')
            +'echo json_encode([$p["cases"],$join($shared,$shared),$flat([$shared,[],$shared]),$flat([]),$join([],[]),$shared,$rejected],JSON_THROW_ON_ERROR);';
          const php=spawnSync('php',['-r',compiled.output.replace(/^<\?php/,'')+tail],{encoding:'utf8'});
          assert.ifError(php.error);assert.equal(php.status,0,php.stderr);
          assert.deepEqual(JSON.parse(php.stdout),[expected,[1,2,2,1,2,2],[1,2,2,1,2,2],[],[],[1,2,2],native?Array(7).fill(true):[]]);
        }
      }
      for(const invalid of ['bad = concat: [1], with: ["a"];','bad = flatten: [1,2];','bad ([Number]) = flatten: [[[1]]];'])
        assert.equal(bridge.compile(source+'\n'+invalid,target,host,false,modules,true,true,bindings).ok,false,invalid);
      if(native)assert.equal(bridge.compile(source,target,null,false,modules,true,true,bindings).ok,false);
    }
  }
});

test('Soil Lists provider pilot: real generic primitives and migrated catalog selection on JS/PHP',t=>{
  const ctx={};runInNewContext(read('dist/studio/compiler.js'),ctx);
  const bridge=ctx.MiraStudioCompiler;
  const project=loadProject(fileURLToPath(new URL('../examples/compiler-module-path/mira.project.json',import.meta.url)));
  const source=read('examples/compiler-module-path/List Pilot.mira');
  const modules=JSON.stringify(project.modules);
  const name='__miraModule_v_417070202F20726573756C74';
  const origin={kind:'Word',value:'import',line:1,column:1,endLine:1,endColumn:7};
  const entry=(name,alias=name)=>({name,alias,origin});
  const sorted=items=>({tag:'Ok',value:[...items].sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)});
  const cases=[];
  const add=(member,args,expected,meta,repeats)=>cases.push({member,args,expected,meta,repeats});
  for(const size of [16,256,4096]){
    const numbers=Array.from({length:size},(_,i)=>i);
    const names=numbers.map(i=>entry('Entry '+String(i).padStart(4,'0')));
    for(const [kind,items] of [['Numbers',numbers],['Names',names]]){
      const repeats=size===4096?5:20;
      add('join'+kind,[items.slice(0,size/2),items.slice(size/2)],items,{size,chunks:2},repeats);
      for(const chunks of [2,Math.min(size,64)]){
        const groups=Array.from({length:chunks},(_,i)=>items.slice(i*size/chunks,(i+1)*size/chunks));
        add('flatten'+kind,[groups],items,{size,chunks},repeats);
      }
    }
  }
  for(const size of [16,64,256]){
    const items=Array.from({length:size},(_,i)=>entry('Entry '+String(size-i).padStart(4,'0')));
    add('wildcardOrder',[items,origin],sorted(items),{size,corpus:'shared prefix'},3);
  }
  const duplicates=[entry('A:'),entry('A'),entry('a'),entry('A B'),entry('a:','first'),entry('a:','second'),entry(''),entry('B')];
  for(const items of [[],[entry('Z')],duplicates,[...duplicates].reverse()]){
    add('wildcardOrder',[items,origin],sorted(items),{size:items.length,corpus:'correctness only'},1);
  }
  const dir=mkdtempSync(join(tmpdir(),'soil-lists-pilot-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const plain=value=>JSON.parse(JSON.stringify(value));
  const measure=process.env.MIRA_MEASURE_FRONTEND==='true';
  const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
  for(const variant of ['Reference','Extern']){
    const provider='Providers / Lists '+variant;
    const compile=target=>{
      const bindings=Object.assign({},...project.targets[target],{'Services / Lists':{provider}});
      const out=bridge.compile(source,target,JSON.stringify({allowExterns:true}),false,modules,true,true,JSON.stringify(bindings));
      assert.equal(out.ok,true,variant+' '+target+' '+out.message);
      assert.ok(!out.output.includes('__miraHost'));
      return out.output;
    };
    const js=compile('js'),php=compile('php');
    // Call in the same realm: the native list ABI explicitly requires ordinary
    // dense arrays, not foreign VM arrays. No weakening of the guard.
    const app=new Function(js+'\nreturn '+name+';')();
    const jsTimes=cases.map(({member,args,expected,repeats})=>{
      const before=JSON.stringify(args),fn=app[member];
      assert.deepEqual(plain(fn(...args)),expected);
      const samples=[];
      let result;
      for(let sample=0;sample<(measure?3:1);sample++){
        const start=performance.now();
        for(let i=0;i<(measure?repeats:1);i++)result=fn(...args);
        samples.push((performance.now()-start)/(measure?repeats:1));
      }
      assert.deepEqual(plain(result),expected);
      assert.equal(JSON.stringify(args),before);
      return median(samples);
    });
    for(const invalid of ['é','A/','A-']){
      const result=app.wildcardOrder([entry(invalid)],origin);
      assert.equal(result.tag,'Err');
      assert.equal(result.value.message,'Invalid wildcard catalog name');
    }
    const phpFile=join(dir,variant+'.php');
    writeFileSync(phpFile,php+'\n$input=json_decode(stream_get_contents(STDIN),true,512,JSON_THROW_ON_ERROR); $app=$'+name+'; $out=[];'
      +'foreach ($input["cases"] as $case) {$fn=$app[$case["member"]]; $args=$case["args"]; $before=json_encode($args,JSON_THROW_ON_ERROR); $warm=$fn(...$args); $samples=[]; for ($sample=0;$sample<$input["samples"];$sample++) {$start=hrtime(true); for ($i=0;$i<$case["repeats"];$i++) $result=$fn(...$args); $samples[]=(hrtime(true)-$start)/1000000/$case["repeats"];} sort($samples,SORT_NUMERIC); $out[]=["ms"=>$samples[(int)floor(count($samples)/2)],"result"=>$result,"warm"=>$warm,"unchanged"=>$before===json_encode($args,JSON_THROW_ON_ERROR)];}'
      +'$invalid=[];foreach ($input["invalid"] as $args) $invalid[]=$app["wildcardOrder"](...$args); echo json_encode(["cases"=>$out,"invalid"=>$invalid],JSON_THROW_ON_ERROR);');
    const invalid=['é','A/','A-'].map(value=>[[entry(value)],origin]);
    const native=spawnSync('php',[phpFile],{encoding:'utf8',input:JSON.stringify({cases:cases.map(({member,args,repeats})=>({member,args,repeats:measure?repeats:1})),samples:measure?3:1,invalid}),maxBuffer:32*1024*1024});
    assert.ifError(native.error);assert.equal(native.status,0,native.stderr);
    const measured=JSON.parse(native.stdout);
    assert.deepEqual(measured.invalid,invalid.map(args=>plain(app.wildcardOrder(...args))));
    assert.equal(measured.cases.length,cases.length);
    for(const [i,{member,expected,meta,repeats}] of cases.entries()){
      const result=measured.cases[i];
      assert.deepEqual(result.warm,expected);
      assert.deepEqual(result.result,expected);
      assert.equal(result.unchanged,true);
      if(measure&&meta.corpus!=='correctness only')t.diagnostic(JSON.stringify({scope:'g6e.3l real provider pilot, median ms/call',variant,member,...meta,repeats,samples:3,jsMs:jsTimes[i],phpMs:result.ms}));
    }
    t.diagnostic(JSON.stringify({scope:'g6e.3l emitted bytes, pilot only',variant,jsBytes:Buffer.byteLength(js),phpBytes:Buffer.byteLength(php)}));
  }
});
