import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
const compiler=resolve('dist/mira.cjs');
function inspect(source,modules={},host=null){
 const dir=mkdtempSync(join(tmpdir(),'mira-usages-'));
 try{
  for(const [path,body] of Object.entries(modules)){const f=join(dir,path);mkdirSync(join(f,'..'),{recursive:true});writeFileSync(f,body)}
  const file=join(dir,'App.mira');writeFileSync(file,source);
  const args=[compiler,file,'--usages'];
  if(host){const f=join(dir,'host.json');writeFileSync(f,JSON.stringify(host));args.push('--host',f)}
  const r=spawnSync('node',args,{encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout).occurrences;
 }finally{rmSync(dir,{recursive:true,force:true})}
}
test('usage report: resolved abbreviated calls, sections, exact anchors and no comment/string false positives',()=>{
 const rows=inspect('add: x, and: y = x + y;\n# add: 1, and: 2\nmessage = "add: 1, and: 2";\nanswer = add 1 and 2;\npartial = (add: _, and: 2);\nresult = add: (add 3 and 4), and: 5;');
 assert.deepEqual(rows.map(x=>[x.symbol,x.kind,x.caller,x.line,x.column]),[['add:and:','call','answer',4,10],['add:and:','section','partial',5,12],['add:and:','call','result',6,10],['add:and:','call','result',6,16]]);
 assert.ok(rows.every(x=>x.category==='declared'&&x.declaration.line===1&&x.file===null));
});
test('usage report: canonical identities through imports and aliases',()=>{
 const mod='module Math / A;\ninterface\nadd: and: ;\nimplementation\nadd: x, and: y = x + y;';
 const other=mod.replaceAll('Math / A','Math / B');
 const rows=inspect('module App;\ninterface\nresult;\nimport Math / A { add: and: => sum: with: ; };\nimport Math / B { add: and: ; };\nimplementation\nresult = sum: (add 1 and 2), with: 3;',{'Math/A.mira':mod,'Math/B.mira':other});
 assert.deepEqual(rows.map(x=>x.symbol),['Math / A / add:and:','Math / B / add:and:']);
 assert.ok(rows.every(x=>x.caller==='App / result'&&x.category==='declared'));
 assert.deepEqual(rows.map(x=>x.declaration.file),['Math / A','Math / B']);
});
test('usage report: host override is not a native call; native section remains distinct',()=>{
 const rows=inspect('f = (length of: _);\nresult = fold: [1], with: {a,b | a+b}, from: 0;',{}, {selectors:['fold:with:from:']});
 assert.deepEqual(rows.map(x=>[x.symbol,x.category,x.kind]),[['length of:','native','section'],['fold:with:from:','host','call']]);
});
