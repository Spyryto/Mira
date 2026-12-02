import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';

// Native equivalent of SourceEmitter.collectionCall("append:to:").
// This is an isolated representation benchmark, NOT a compiled Mira benchmark.
const sizes=[100,1000,10000,100000], samples=7, repetitions=30, cap=10000;
const append=(item,items)=>{if(!Array.isArray(items))throw Error('Expected list');return [...items,item];};
function copied(n){let out=[];for(let i=0;i<n;i++)out=append(i,out);return out;}
function builder(n){const out=[];for(let i=0;i<n;i++)out.push(i);return out;}
function measure(fn,validate,iterations=1){
 const times=[];
 for(let s=0;s<samples;s++){
  const start=performance.now();let result;
  for(let i=0;i<iterations;i++)result=fn();
  times.push((performance.now()-start)/iterations);
  validate(result);
 }
 return times.sort((a,b)=>a-b)[Math.floor(samples/2)];
}
function check(out,n){assert.equal(out.length,n);for(let i=0;i<n;i++)assert.equal(out[i],i);}
const old=[0,1];assert.deepEqual(append(2,old),[0,1,2]);assert.deepEqual(old,[0,1]);
for(let i=0;i<2;i++){copied(1000);builder(1000);}
const js=sizes.map(n=>{
 const input=builder(n);
 const single=measure(()=>append(n,input),out=>{check(out,n+1);check(input,n);},repetitions);
 const build=measure(()=>builder(n),out=>check(out,n),repetitions);
 const copy=n<=cap?measure(()=>copied(n),out=>check(out,n)):null;
 return {n,singleAppendMs:single,builderMs:build,repeatedAppendMs:copy};
});
const php=String.raw`
function app($item,$items){if(!is_array($items)||!array_is_list($items))throw new RuntimeException('Expected list');$items[]=$item;return $items;}
function copied($n){$out=[];for($i=0;$i<$n;$i++)$out=app($i,$out);return $out;}
function builder($n){$out=[];for($i=0;$i<$n;$i++)$out[]=$i;return $out;}
function checkList($out,$n){if(count($out)!==$n)throw new RuntimeException('Length');for($i=0;$i<$n;$i++)if($out[$i]!==$i)throw new RuntimeException('Value');}
function measure($fn,$validate,$samples,$iterations=1){$times=[];for($s=0;$s<$samples;$s++){$start=hrtime(true);for($i=0;$i<$iterations;$i++)$result=$fn();$times[]=(hrtime(true)-$start)/1000000/$iterations;$validate($result);}sort($times,SORT_NUMERIC);return $times[intdiv($samples,2)];}
[$sizes,$samples,$repetitions,$cap]=json_decode($argv[1],true,512,JSON_THROW_ON_ERROR);
$old=[0,1];checkList(app(2,$old),3);checkList($old,2);
for($i=0;$i<2;$i++){copied(1000);builder(1000);}
$rows=[];foreach($sizes as $n){$input=builder($n);$single=measure(fn()=>app($n,$input),function($out)use($input,$n){checkList($out,$n+1);checkList($input,$n);},$samples,$repetitions);$build=measure(fn()=>builder($n),fn($out)=>checkList($out,$n),$samples,$repetitions);$copy=$n<=$cap?measure(fn()=>copied($n),fn($out)=>checkList($out,$n),$samples):null;$rows[]=['n'=>$n,'singleAppendMs'=>$single,'builderMs'=>$build,'repeatedAppendMs'=>$copy];}
echo json_encode(['version'=>PHP_VERSION,'rows'=>$rows],JSON_THROW_ON_ERROR);`;
const p=spawnSync('php',['-r',php,JSON.stringify([sizes,samples,repetitions,cap])],{encoding:'utf8',timeout:120000});
if(p.error||p.status!==0)throw Error(p.error?.message||p.stderr);
const result=JSON.parse(p.stdout);
console.log(JSON.stringify({method:{samples,repetitions,cap,unit:'ms',scope:'native equivalent; median, excludes validation; no retained intermediate snapshots'},js:{version:process.version,rows:js},php:result},null,2));
