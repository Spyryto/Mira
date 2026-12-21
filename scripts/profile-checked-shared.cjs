const fs=require('node:fs'),vm=require('node:vm'),{performance}=require('node:perf_hooks');
const c={};vm.runInNewContext(fs.readFileSync(process.argv[2],'utf8'),c);const compiler=c.MiraStudioCompiler;
const source=['pick (T): a (T), or: b (T) -> T = a;','wide = {x: 2.5, data: [{amount: 3.5, label: "wide"}]};','narrow = {x: 1, data: [{amount: 2, label: "narrow"}]};',...Array.from({length:40},(_,i)=>'value_'+i+' = pick: wide, or: narrow;'),'result = value_39 ~ x;'].join('\n');
for(let i=0;i<100;i++){const r=compiler.check(source);if(!r.ok)throw Error(r.message);}
const start=performance.now();let bytes=0;for(let i=0;i<500;i++){const r=compiler.check(source);if(!r.ok)throw Error(r.message);bytes+=r.output.length;}
console.log(JSON.stringify({version:process.argv[2],ms:(performance.now()-start)/500,bytes}));
