import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';

// Native representation experiment: only checkpoint snapshots are observable.
// This is not a benchmark of compiled Mira or a persistent-vector implementation.
const cases=[[1000,1],[2000,1],[10000,100],[10000,1000],[10000,10000]];
const samples=5;
const append=(item,items)=>{if(!Array.isArray(items))throw Error('Expected list');return [...items,item];};
function history(n,stride,privateBuilder){
 let out=[];const versions=[];
 for(let i=0;i<n;i++){
  if(privateBuilder)out.push(i);else out=append(i,out);
  if((i+1)%stride===0||i+1===n)versions.push(privateBuilder?out.slice():out);
 }
 return versions;
}
function verify(versions,n,stride){
 assert.equal(versions.length,Math.ceil(n/stride));
 let slots=0;
 for(let k=0;k<versions.length;k++){
  const version=versions[k],size=Math.min((k+1)*stride,n);
  assert.equal(version.length,size);
  for(let i=0;i<size;i++)assert.equal(version[i],i);
  slots+=size;
 }
 return slots;
}
function median(times){return times.sort((a,b)=>a-b)[Math.floor(times.length/2)];}
for(let i=0;i<2;i++)for(const mode of [false,true])verify(history(100,10,mode),100,10);
const js=cases.map(([n,stride])=>{
 const times=[[],[]];let slots;
 for(let s=0;s<samples;s++)for(const mode of s%2?[1,0]:[0,1]){
  const start=performance.now(),versions=history(n,stride,Boolean(mode));
  times[mode].push(performance.now()-start);
  slots=verify(versions,n,stride);
 }
 return {n,stride,versions:Math.ceil(n/stride),retainedSlots:slots,immutableMs:median(times[0]),builderMs:median(times[1])};
});
const php=String.raw`
function app($item,$items){if(!is_array($items)||!array_is_list($items))throw new RuntimeException('Expected list');$items[]=$item;return $items;}
function history($n,$stride,$privateBuilder){$out=[];$versions=[];for($i=0;$i<$n;$i++){if($privateBuilder)$out[]=$i;else $out=app($i,$out);if(($i+1)%$stride===0||$i+1===$n)$versions[]=$out;}return $versions;}
function verify($versions,$n,$stride){if(count($versions)!==(int)ceil($n/$stride))throw new RuntimeException('Version count');$slots=0;foreach($versions as $k=>$version){$size=min(($k+1)*$stride,$n);if(count($version)!==$size)throw new RuntimeException('Length');for($i=0;$i<$size;$i++)if($version[$i]!==$i)throw new RuntimeException('Value');$slots+=$size;}return $slots;}
function median($times){sort($times,SORT_NUMERIC);return $times[intdiv(count($times),2)];}
[$cases,$samples]=json_decode($argv[1],true,512,JSON_THROW_ON_ERROR);
for($i=0;$i<2;$i++)foreach([false,true] as $mode)verify(history(100,10,$mode),100,10);
$rows=[];foreach($cases as [$n,$stride]){$times=[[],[]];for($s=0;$s<$samples;$s++)foreach($s%2?[1,0]:[0,1] as $mode){$start=hrtime(true);$versions=history($n,$stride,(bool)$mode);$times[$mode][]=(hrtime(true)-$start)/1000000;$slots=verify($versions,$n,$stride);unset($versions);}$rows[]=['n'=>$n,'stride'=>$stride,'versions'=>(int)ceil($n/$stride),'retainedSlots'=>$slots,'immutableMs'=>median($times[0]),'builderMs'=>median($times[1])];}
echo json_encode(['version'=>PHP_VERSION,'rows'=>$rows],JSON_THROW_ON_ERROR);`;
const p=spawnSync('php',['-r',php,JSON.stringify([cases,samples])],{encoding:'utf8',timeout:120000});
if(p.error||p.status!==0)throw Error(p.error?.message||p.stderr);
const result=JSON.parse(p.stdout);
for(let i=0;i<js.length;i++)for(const key of ['n','stride','versions','retainedSlots'])assert.equal(js[i][key],result.rows[i][key]);
console.log(JSON.stringify({method:{samples,unit:'ms',scope:'native equivalents; alternating order; median; every retained version checked outside timer; retainedSlots is logical count, not memory bytes'},js:{version:process.version,rows:js},php:result},null,2));
