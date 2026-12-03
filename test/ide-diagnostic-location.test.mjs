import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {diagnosticPath,diagnosticRange,optionalAccessEdit} from '../studio/ide/diagnostic-location.js';
const files=['App.mira','Music/Intervals.mira','Other/Intervals.mira'].map(path=>({path}));
const logical=path=>path.slice(0,-5).split('/').join(' / ');
test('diagnostic provenance resolves only exact workspace paths and logical keys',()=>{
 assert.equal(diagnosticPath({line:1},'App.mira',files,logical),'App.mira');
 assert.equal(diagnosticPath({file:'Music / Intervals'},'App.mira',files,logical),'Music/Intervals.mira');
 assert.equal(diagnosticPath({file:'Other/Intervals.mira'},'App.mira',files,logical),'Other/Intervals.mira');
 assert.equal(diagnosticPath({file:'Intervals.mira'},'App.mira',files,logical),null);
 assert.equal(diagnosticPath(null,'App.mira',files,logical),null);
});
const rows=[{from:0,length:3},{from:4,length:5}];
const doc={lines:2,line:n=>rows[n-1]};
test('diagnostic ranges preserve real anchors and reject impossible positions',()=>{
 assert.deepEqual(diagnosticRange(doc,{line:2,column:2,endLine:2,endColumn:4}),{from:5,to:7});
 assert.deepEqual(diagnosticRange(doc,{line:1,column:4}),{from:3,to:3});
 assert.equal(diagnosticRange(doc,{line:2,column:7}),null);
 assert.equal(diagnosticRange(doc,{line:0,column:1}),null);
 assert.equal(diagnosticRange(doc,{line:1,column:0}),null);
 assert.deepEqual(diagnosticRange(doc,{line:2,column:2,endLine:1,endColumn:1}),{from:5,to:5});
});

test('optional access fix uses exact token and anchor',()=>{
 const doc={lines:1,line:()=>({from:0,length:13}),sliceString:(a,b)=>'a ~ padding;'.slice(a,b)};
 const tokens=[{kind:'Word',value:'a',line:1,column:1},{kind:'Symbol',value:'~',line:1,column:3},{kind:'Word',value:'padding',line:1,column:5}];
 const d={kind:'optional_field_access',line:1,column:5};
 assert.deepEqual(optionalAccessEdit(doc,d,tokens),{from:2,to:3,insert:'~?'});
 assert.equal(optionalAccessEdit(doc,{...d,column:6},tokens),null);
 assert.equal(optionalAccessEdit(doc,{...d,kind:'type_mismatch'},tokens),null);
 assert.equal(optionalAccessEdit(doc,d,[tokens[0],{...tokens[1],kind:'Text'},tokens[2]]),null);
});

test('Quick Fix requires both live check and checked emitter without execution',()=>{
 const script=readFileSync(new URL('../studio/ide/ide-analysis-worker.js',import.meta.url),'utf8');
 for(const [checkOk,compileOk] of [[false,true],[true,false],[true,true]]){
  const calls=[],messages=[];
  const compiler={
   check:(...args)=>{calls.push(['check',...args]);return {ok:checkOk};},
   compile:(...args)=>{calls.push(['compile',...args]);return {ok:compileOk};}
  };
  const self={MiraStudioCompiler:compiler,postMessage:message=>messages.push(message)};
  runInNewContext(script,{self,importScripts:()=>{},performance:{now:()=>0}});
  self.onmessage({data:{kind:'fix-check',revision:4,request:7,source:'candidate',host:'host',modules:'modules',target:'php'}});
  assert.deepEqual(calls,checkOk?[
   ['check','candidate','host','modules'],
   ['compile','candidate','php','host',false,'modules',true]
  ]:[['check','candidate','host','modules']]);
  assert.deepEqual(JSON.parse(JSON.stringify(messages)),[{kind:'fix-check',revision:4,request:7,ok:checkOk&&compileOk}]);
 }
});
