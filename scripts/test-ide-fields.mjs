import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';
import {fieldContext,dotFieldContext,fieldRows} from '../studio/ide/field-context.js';
import {editor_fields__prefix__from as fields,editor_field_lookup__name__from as lookup,editor_field_tooltip as tooltip,editor_signature__returning as namedSignature} from '../dist/ide/editor-services.js';
const ctx={};runInNewContext(readFileSync('dist/studio/compiler.js','utf8'),ctx);
const base='Invoice :: {hours: Number, note?: Text, client: {name: Text}};\ninvoice (Invoice) = {hours: 2, client: {name: "A"}};';
const report=ctx.MiraStudioCompiler.check(base);assert.equal(report.ok,true,report.message);
const rows=fieldRows(JSON.parse(report.output));
assert.deepEqual(fields('invoice','',rows).map(x=>x.field),['client','hours']);
assert.equal(fields('invoice','ho',rows)[0].signature,'Number');
assert.equal(fields('invoice~client','',rows)[0].signature,'Text');
assert.equal(tooltip(lookup('invoice','note',rows)[0]).summary,'Campo opzionale: può essere assente.');
assert.deepEqual(fields('unknown','',rows),[]);
const code=base+'\nresult = invoice ~ client ~ na';
assert.deepEqual(fieldContext(code,code.length),{base,receiver:'invoice~client',prefix:'na',from:code.length-2});
for(const suffix of ['\nresult = {invoice | invoice ~ ', '\nresult = "invoice ~ ', '\n# result = invoice ~ ', '\nresult = other: invoice ~ ']){
 const s=base+suffix;assert.equal(fieldContext(s,s.length),null);
}
const php=readFileSync('dist/ide/editor-services.php','utf8').replace(/^<\?php\s*/,'');
const payload=Buffer.from(JSON.stringify(rows)).toString('base64');
const run=spawnSync('php',['-r',php+'\n$GLOBALS["__miraHost"]=["starts with:in:"=>fn($a,$b)=>str_starts_with($b,$a)];$rows=json_decode(base64_decode("'+payload+'"),true);echo json_encode(editor_fields__prefix__from("invoice","ho",$rows));'],{encoding:'utf8'});
assert.equal(run.status,0,run.stderr);assert.deepEqual(JSON.parse(run.stdout),fields('invoice','ho',rows));
console.log('Verified real compiler schemas, nested fields, optional fields, context limits and JS/PHP parity.');

const named=namedSignature([{selector:'add',name:'a number',type:'Number'},{selector:'and',name:'b',type:'Number'}],'Number');
assert.deepEqual(named.parameters[0],[{text:'add',role:'selector'},{text:': ',role:'selector'},{text:'a number',role:'parameter'},{text:' (',role:'type'},{text:'Number',role:'type'},{text:')',role:'type'}]);
assert.equal(named.result,'Number');

const lexical=(source,needle,occurrence=0)=>{
 let at=-1;for(let i=0;i<=occurrence;i++)at=source.indexOf(needle,at+1);
 const lines=source.slice(0,at).split('\n');
 const response=ctx.MiraStudioCompiler.scopeAt(source,lines.length,lines.at(-1).length+1);
 assert.equal(response.ok,true,response.message);
 const scope=JSON.parse(response.output);assert.equal(scope.found,true);return Object.fromEntries(scope.bindings.map(x=>[x.name,x.type]));
};
const lexicalSource='x = 9;\nf: outer (Number) = outer >> {x (Number) | local = x + 1; "a" >> {x (Text) | x}};';
assert.deepEqual(lexical(lexicalSource,'x}}'),{local:'Number',outer:'Number',x:'Text'});
const prior='f: x (Number) = x >> {y (Number) | z = y + 1; z + x};';
assert.deepEqual(lexical(prior,'y +'),{x:'Number',y:'Number'});
assert.deepEqual(lexical(prior,'z +'),{x:'Number',y:'Number',z:'Number'});
const probeSource='double: amount (Number) -> Number = 0 + 1;';
assert.deepEqual(lexical(probeSource,'0 +'),{amount:'Number'});
console.log('Verified compiler lexical environments: parameter binding, nested shadowing, sequential locals and completion probe.');

// A dot is a shortcut for a verified field site, not a decimal rewrite.
for(const suffix of ['result = invoice.','result = invoice~client.na'.replace('.na','.na')]){
 const s=base+suffix,site=dotFieldContext(s,s.length);
 assert.ok(site,s);assert.equal(s[site.from],'.');
 assert.ok(fields(site.receiver,site.prefix,rows).length>0);
}
for(const suffix of ['result = 3.','result = "invoice.','result = invoice; # invoice.','result = invoice~3.']){
 const s=base+suffix;assert.equal(dotFieldContext(s,s.length),null,s);
}
