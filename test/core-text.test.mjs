import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';

const root=fileURLToPath(new URL('../',import.meta.url));
const read=path=>readFileSync(resolve(root,path),'utf8');

test('Mira Core Text: checked JS/PHP parity, UTF-8 budgets and native join',()=>{
  const ctx={TextEncoder};
  runInNewContext(read('dist/studio/compiler.js'),ctx);
  runInNewContext(read('lib/text/text-host.js'),ctx);
  const bridge=ctx.MiraStudioCompiler;
  const modules=JSON.stringify({
    'Services / Text':read('lib/text/Services/Text.mira'),
    'Providers / Text Native':read('lib/text/Providers/Text Native.mira')
  });
  const manifest=read('lib/text/host.json'),bindings=read('lib/text/bindings.json');
  const source=`module App;
interface
result;
import Services / Text { valid scalar text: ; utf8 bytes: ; join text: with: ; fits utf8: within: ; ascii span: in: ; };
implementation
result = {
  valid: (valid scalar text: "🎸"),
  bytes: (utf8 bytes: "Caffè 🎸"),
  empty: (join text: [], with: "-"),
  joined: (join text: ["a", "🎸", "è"], with: "-"),
  fits: (fits utf8: "🎸", within: 4),
  exceeds: (fits utf8: "🎸", within: 3),
  span: (ascii span: "abé", in: "ab"),
  complete: (ascii span: "aba", in: "ab"),
  noMatch: (ascii span: "🎸a", in: "ab"),
  emptyMask: (ascii span: "ab", in: ""),
  emptyText: (ascii span: "", in: "ab")
};`;
  const expected={valid:true,bytes:11,empty:'',joined:'a-🎸-è',fits:true,exceeds:false,span:2,complete:3,noMatch:0,emptyMask:0,emptyText:0};
  for(const target of ['js','php']){
    const out=bridge.compile(source,target,manifest,false,modules,true,true,bindings);
    assert.equal(out.ok,true,out.message);
    // Real provider callable forwarding: the two primitive wrappers are
    // unused after specialization, including calls inside fits utf8.
    const providerSymbol=selector=>'__miraModule_s_'+Buffer.from('Providers / Text Native / '+selector).toString('hex').toUpperCase();
    for(const selector of ['valid scalar text','utf8 bytes'])
      assert.ok(!out.output.includes(providerSymbol(selector)),selector+' must not retain an unused forwarding function');
    assert.match(out.output,/native valid scalar text/);
    assert.match(out.output,/native utf8 bytes/);
    const name='__miraModule_v_417070202F20726573756C74';
    if(target==='js'){
      const value=new Function('__miraHost',out.output+'\nreturn '+name+';')(ctx.MiraTextHost);
      assert.deepEqual(JSON.parse(JSON.stringify(value)),expected);
    }else{
      const code=out.output.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);$GLOBALS["__miraHost"]=require $argv[1];')+'\necho json_encode($'+name+',JSON_THROW_ON_ERROR);';
      const run=spawnSync('php',['-r',code,resolve(root,'lib/text/text-host.php')],{encoding:'utf8'});
      assert.equal(run.status,0,run.stderr);assert.deepEqual(JSON.parse(run.stdout),expected);
    }
  }
  for(const bad of [
    source.replace('utf8 bytes: "Caffè 🎸"','utf8 bytes: 42'),
    source.replace('["a", "🎸", "è"]','[42]'),
    source.replace('valid scalar text: "🎸"','native valid scalar text "🎸"')
  ]) assert.equal(bridge.check(bad,manifest,modules,bindings).ok,false);
  const h=ctx.MiraTextHost;
  for(const bad of ['\uD800','\uDC00',42,null]){
    assert.equal(h['native valid scalar text'](bad),false);
    assert.throws(()=>h['native utf8 bytes'](bad),/valid Unicode Text/);
  }
  assert.throws(()=>h['native join text:with:'](['\uD800'],''),/valid Unicode Text/);
  assert.throws(()=>h['native join text:with:'](Array(1),''),/valid Unicode Text/);
  assert.throws(()=>h['native join text:with:']([],42),/valid Unicode Text/);
  assert.equal(h['native utf8 bytes']('é'.repeat(32768)),65536);
  assert.equal(h['native utf8 bytes']('é'.repeat(32769)),65538);
  const php=spawnSync('php',['-r',`$h=require $argv[1];$bad=hex2bin('eda080');if($h['native valid scalar text']($bad))exit(1);try{$h['native utf8 bytes']($bad);exit(2);}catch(InvalidArgumentException $e){}try{$h['native join text:with:']([$bad],'');exit(3);}catch(InvalidArgumentException $e){}echo $h['native utf8 bytes'](str_repeat('é',32768));`,resolve(root,'lib/text/text-host.php')],{encoding:'utf8'});
  assert.equal(php.status,0,php.stderr);assert.equal(php.stdout,'65536');
});

test('ASCII span checks identical masks in JS and PHP, including punctuation and NUL',()=>{
  const ctx={};runInNewContext(read('lib/text/text-host.js'),ctx);
  const span=ctx.MiraTextHost['native ascii span:in:'];
  const cases=[['a-z','a-z'],['abc','a-z'],['a\0b','a\0b'],['éa','a'],['ab🎸','ab'],['',''],['abc',''],['aaa','a']];
  const expected=[3,1,3,0,2,0,0,3];
  assert.deepEqual(cases.map(([s,m])=>span(s,m)),expected);
  assert.throws(()=>span('abc','é'),/ASCII character set/);
  assert.throws(()=>span('\uD800','a'),/valid Unicode Text/);
  const code="$h=require $argv[1];$span=$h['native ascii span:in:'];$cases=json_decode($argv[2],true,512,JSON_THROW_ON_ERROR);try{$span('abc','é');exit(2);}catch(InvalidArgumentException $e){}try{$span(hex2bin('ff'),'a');exit(3);}catch(InvalidArgumentException $e){}echo json_encode(array_map(static fn($v)=>$span($v[0],$v[1]),$cases),JSON_THROW_ON_ERROR);";
  const run=spawnSync('php',['-r',code,resolve(root,'lib/text/text-host.php'),JSON.stringify(cases)],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);
  assert.deepEqual(JSON.parse(run.stdout),expected);
});
