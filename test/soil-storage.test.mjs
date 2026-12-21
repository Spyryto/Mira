import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync,writeFileSync,symlinkSync} from 'node:fs';
import {resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';
import {loadProject,buildProject} from '../scripts/project.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const read=path=>readFileSync(resolve(root,path),'utf8');

test('Soil Storage: checked browser and filesystem adapters share policy',()=>{
  const ctx={TextEncoder};
  for(const path of ['dist/studio/compiler.js','lib/text/text-host.js','lib/storage/soil-storage-host.js','lib/storage/storage-host.js'])
    runInNewContext(read(path),ctx);
  const project=loadProject(resolve(root,'examples/soil-storage/mira.project.json'));
  const d=buildProject(ctx.MiraStudioCompiler,project);
  const name='__miraModule_v_417070202F20726573756C74';
  const ok=value=>({tag:'Ok',value}),err=tag=>({tag:'Err',value:{tag}});
  const some=value=>({tag:'Some',value}),none={tag:'None'};
  const expected=[ok(none),ok(true),ok(some('')),ok(true),ok(some('Caffè 🎸')),err('InvalidKey'),err('ValueTooLarge'),err('InvalidText'),err('StorageFailure'),ok(true),ok(none)];
  const plain=x=>JSON.parse(JSON.stringify(x));
  const map=new Map();let writes=0,reads=0;
  const storage={
    getItem:k=>{reads++;if(k.endsWith(':broken'))throw Error('denied');return map.get(k)??null;},
    setItem:(k,v)=>{writes++;map.set(k,v);},removeItem:k=>map.delete(k)
  };
  const host={...ctx.MiraTextHost,...ctx.MiraSoilStorageHost.browser(storage,'test')};
  const p=new Function('__miraHost',d.js+'\nreturn '+name+';')(host);
  assert.deepEqual(plain([p.read('note'),p.save('','note'),p.read('note'),p.save('Caffè 🎸','note'),p.read('note'),p.read('../x'),p.save('x'.repeat(65537),'note'),p.save('\uD800','note'),p.read('broken'),p.remove('note'),p.read('note')]),expected);
  assert.equal(writes,2);assert.equal(reads,5);
  for(const [key,valid] of [['a',true],['a_9-',true],['a'.repeat(64),true],['a'.repeat(65),false],['',false],['9x',false],['A',false],['é',false],['a\n',false],['../x',false],['a\0',false],['a'.repeat(63)+'!',false],['a'.repeat(63)+'é',false],['a-'.repeat(32),true],['a\uD800',false]])
    assert.equal(p.keyValid(key),valid,key);
  assert.deepEqual(plain(p.textIssue('')),none);
  assert.deepEqual(plain(p.textIssue('\uD800')),some({tag:'InvalidText'}));
  assert.deepEqual(plain(p.textIssue('é'.repeat(32768))),none);
  assert.deepEqual(plain(p.textIssue('é'.repeat(32769))),some({tag:'ValueTooLarge'}));
  map.set('mira:kv:test:outside','\uD800');assert.deepEqual(plain(p.read('outside')),err('InvalidText'));
  map.set('mira:kv:test:outside','x'.repeat(65537));assert.deepEqual(plain(p.read('outside')),err('ValueTooLarge'));
  map.set('mira:kv:test:outside','');assert.deepEqual(plain(p.read('outside')),ok(some('')));
  assert.deepEqual(plain(host['soil raw read']('../x')),{values:[],error:'invalid_key'});
  const legacy=ctx.MiraStorageHost.browser(storage,'test');
  p.save('same data','note');assert.deepEqual(plain(legacy['browser read text']('note')),['same data']);
  legacy['browser save text:for:']('from legacy','note');assert.deepEqual(plain(p.read('note')),ok(some('from legacy')));
  assert.equal(ctx.MiraStudioCompiler.check(project.source+'\nleak = soil raw read "note";',d.host,d.modules,d.jsBindings).ok,false);
  const leak=project.source.replace('storage text issue: ;','storage text issue: ; check storage text: ;');
  assert.equal(ctx.MiraStudioCompiler.check(leak,d.host,d.modules,d.jsBindings).ok,false);
  assert.doesNotMatch(d.js,/__miraMatchValue === 0/);
  assert.doesNotMatch(d.php,/\$__miraMatchValue === 0/);
  const dir=mkdtempSync(resolve(tmpdir(),'mira-soil-storage-')),outside=dir+'-outside';
  try{
    writeFileSync(outside,'untouched');symlinkSync(outside,resolve(dir,'broken.txt'));
    writeFileSync(resolve(dir,'invalid.txt'),Buffer.from([0xff]));
    writeFileSync(resolve(dir,'oversized.txt'),'x'.repeat(65537));
    writeFileSync(resolve(dir,'existing.txt'),'legacy');
    const code=d.php.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);require $argv[1];$GLOBALS["__miraHost"]=(require $argv[2])+\\Mira\\Storage\\soilFiles($argv[3]);')+
      '\n$p=$'+name+';$r=[$p["read"]("note"),$p["save"]("","note"),$p["read"]("note"),$p["save"]("Caffè 🎸","note"),$p["read"]("note"),$p["read"]("../x"),$p["save"](str_repeat("x",65537),"note"),$p["save"]("\\xFF","note"),$p["read"]("broken"),$p["remove"]("note"),$p["read"]("note")];$r[]=$p["read"]("invalid");$r[]=$p["read"]("oversized");$r[]=$p["read"]("existing");$r[]=$p["save"]("updated","existing");$r[]=$p["keyValid"]("a_9-");$r[]=$p["keyValid"]("a\\n");$r[]=$p["textIssue"](str_repeat("é",32768));$r[]=$p["textIssue"](str_repeat("é",32769));$r[]=$p["textIssue"]("");$r[]=$p["textIssue"]("\\xFF");echo json_encode($r,JSON_THROW_ON_ERROR);';
    const result=spawnSync('php',['-r',code,resolve(root,'lib/storage/storage-host.php'),resolve(root,'lib/text/text-host.php'),dir],{encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);assert.deepEqual(JSON.parse(result.stdout),[...expected,err('InvalidText'),err('ValueTooLarge'),ok(some('legacy')),ok(true),true,false,none,some({tag:'ValueTooLarge'}),none,some({tag:'InvalidText'})]);
    assert.equal(readFileSync(outside,'utf8'),'untouched');
    assert.equal(readFileSync(resolve(dir,'existing.txt'),'utf8'),'updated');
  }finally{rmSync(dir,{recursive:true,force:true});rmSync(outside,{force:true});}
});

test('Mira Docs Soil is indexed and available offline',()=>{
  const index=JSON.parse(read('dist/studio/docs/index.json'));
  assert.ok(index.sezioni.some(s=>s.id==='soil'&&s.url==='soil/'));
  const page=read('dist/studio/docs/soil/index.html');
  assert.match(page,/Mira Soil/);assert.match(page,/Storage Safe/);assert.match(page,/43/);
  assert.match(page,/mira-doc-numeric-review-n3/);
  assert.match(page,/40 join flessibili/);
  assert.match(page,/Non promettere simmetria globale/);
  assert.doesNotMatch(page,/compiler\.js/);
  const data=JSON.parse(read('dist/studio/docs/soil/data.json'));
  assert.equal(data.performance,process.env.MIRA_MEASURE_DOCS==='true'?'measured':'not-measured');
  for(const entry of data.files)assert.equal(entry.lines,read(entry.path).trimEnd().split('\n').length);
  for(const path of ['soil/index.html','soil/data.json','soil/soil.mira','soil/storage-benchmark.json'])assert.ok(read('dist/studio/sw.js').includes('./docs/'+path));
});

test('Soil Storage benchmark publishes real samples and medians without timing gates',()=>{
  const report=JSON.parse(read('dist/studio/docs/soil/storage-benchmark.json'));
  assert.equal(report.schemaVersion,2);
  if(process.env.MIRA_MEASURE_DOCS!=='true'){
    assert.equal(report.status,'not-measured');
    assert.equal(report.targets,undefined);
    assert.match(read('dist/studio/docs/soil/index.html'),/Non misurato/);
  }else{
  assert.equal(report.status,'measured');
  assert.equal(report.workload.repetitions,7);
  const c=report.compilerComparison;
  assert.ok(report.workload.scenarios.some(s=>s.id==='invalidText'));
  assert.equal(report.textProviderComparison.status,'measured');
  assert.ok(c.variants.includes('soilExtern'));
  assert.ok(['measured','unavailable'].includes(report.representationComparison.status));
  if(process.env.MIRA_REQUIRE_STORAGE_BASELINES==='true')assert.equal(report.representationComparison.status,'measured');
  assert.ok(['measured','unavailable'].includes(c.status));
  if(process.env.MIRA_REQUIRE_STORAGE_BASELINES==='true')assert.equal(c.status,'measured',c.reason);
  if(c.status==='measured')assert.ok(c.variants.includes('soilBeforeFields')&&c.variants.includes('soilBeforeMatch')&&c.variants.includes('soilBeforeBlocks')&&c.variants.includes('soilBeforeForwarding'));
  else assert.match(c.reason,/Git history/);
  for(const target of ['js','php'])for(const kind of c.variants){
    const m=c.emitted[target][kind];assert.ok(m.bytes>0&&m.handlerReferences>=0&&m.fieldGuardSites>=0);assert.match(m.sha256,/^[a-f0-9]{64}$/);
  }
  assert.equal(report.workload.warmups,2);
  assert.equal(report.targets.js.status,'measured');
  for(const target of Object.values(report.targets)){
    // A normal local Studio build without PHP remains usable.
    if(target.status==='unavailable'){assert.equal(target.reason,'PHP executable not found');continue;}
    assert.equal(target.status,'measured');
    for(const scenario of report.workload.scenarios){
      for(const kind of c.variants){
        const row=target.scenarios[scenario.id][kind];
        assert.equal(row.samples.length,7);
        assert.ok(row.samples.every(n=>Number.isFinite(n)&&n>=0));
        assert.equal(row.medianNs,Math.round([...row.samples].sort((a,b)=>a-b)[3]));
      }
    }
  }
  if(c.status==='measured')for(const target of ['js','php']){
    const rows=c.emitted[target],baseline=rows.soil;
    assert.ok(baseline);
    assert.notEqual(rows.soilScalarExperimental.sha256,baseline.sha256);
    assert.equal(rows.soilScalarExperimental.fieldGuardSites,baseline.fieldGuardSites);
    // Real dogfood: the captured-handler optimization must reach Storage.
    assert.ok(baseline.handlerReferences<rows.soilBeforeMatch.handlerReferences,JSON.stringify(rows));
    assert.notEqual(baseline.sha256,rows.soilBeforeMatch.sha256);
    assert.equal(baseline.fieldGuardSites,rows.soilBeforeMatch.fieldGuardSites);
    assert.equal(baseline.handlerReferences,rows.soilBeforeBlocks.handlerReferences);
    assert.notEqual(baseline.sha256,rows.soilBeforeBlocks.sha256,'Tail-block lowering must reach the actual Storage '+target+' workload');
    assert.equal(baseline.fieldGuardSites,rows.soilBeforeBlocks.fieldGuardSites);
    assert.notEqual(baseline.sha256,rows.soilBeforeForwarding.sha256,'Forwarder specialization must reach Storage '+target);
  }
  }
  const page=read('dist/studio/docs/soil/index.html');
  assert.match(page,/Benchmark Storage Safe/);
  assert.match(page,/confronto controllato delle ottimizzazioni compiler/);
  assert.match(page,/storage-benchmark.json/);
  assert.match(page,/Policy scalare privata/);
  assert.match(page,/Text Extern in Storage/);
});


test('Storage with Text Extern needs only Storage capabilities and retains public outcomes',()=>{
  const ctx={TextEncoder};
  for(const path of ['dist/studio/compiler.js','lib/storage/soil-storage-host.js'])
    runInNewContext(read(path),ctx);
  const project=loadProject(resolve(root,'examples/soil-storage/mira.project.json'));
  const d=buildProject(ctx.MiraStudioCompiler,{...project,allowExterns:true,shared:[{'Services / Text':{provider:'Providers / Text Extern'}}]});
  const name='__miraModule_v_417070202F20726573756C74';
  const map=new Map();let writes=0,reads=0;
  const storage={getItem:k=>{reads++;return map.get(k)??null;},setItem:(k,v)=>{writes++;map.set(k,v);},removeItem:k=>map.delete(k)};
  const p=new Function('__miraHost',d.js+'\nreturn '+name+';')(ctx.MiraSoilStorageHost.browser(storage,'extern'));
  const ok=value=>({tag:'Ok',value}),err=tag=>({tag:'Err',value:{tag}}),some=value=>({tag:'Some',value}),none={tag:'None'};
  const expected=[ok(none),ok(true),ok(some('')),err('InvalidKey'),err('InvalidText'),err('ValueTooLarge'),ok(true),ok(some('é🎸')),ok(true),ok(none)];
  assert.deepEqual(JSON.parse(JSON.stringify([p.read('a'),p.save('','a'),p.read('a'),p.save('\uD800','../x'),p.save('\uD800','a'),p.save('x'.repeat(65537),'a'),p.save('é🎸','a'),p.read('a'),p.remove('a'),p.read('a')])),expected);
  assert.equal(writes,2);assert.equal(reads,4);
  const dir=mkdtempSync(resolve(tmpdir(),'soil-storage-extern-'));
  try{
    const code=d.php.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);require $argv[1];$GLOBALS["__miraHost"]=\\Mira\\Storage\\soilFiles($argv[2]);')+
      '\n$p=$'+name+';echo json_encode([$p["read"]("a"),$p["save"]("","a"),$p["read"]("a"),$p["save"]("\\xFF","../x"),$p["save"]("\\xFF","a"),$p["save"](str_repeat("x",65537),"a"),$p["save"]("é🎸","a"),$p["read"]("a"),$p["remove"]("a"),$p["read"]("a")],JSON_THROW_ON_ERROR);';
    const r=spawnSync('php',['-r',code,resolve(root,'lib/storage/storage-host.php'),dir],{encoding:'utf8'});
    assert.equal(r.status,0,r.stderr);assert.deepEqual(JSON.parse(r.stdout),expected);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
