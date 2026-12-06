import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {loadProject,buildProject} from '../scripts/project.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

test('Soil HTTP: typed response policy, transport failures and JS/PHP parity without network',()=>{
  const ctx={};runInNewContext(read('dist/studio/compiler.js'),ctx);
  const project=loadProject(fileURLToPath(new URL('../examples/soil-http/mira.project.json',import.meta.url)));
  const d=buildProject(ctx.MiraStudioCompiler,project);
  assert.equal(project.allowExterns,false);
  assert.ok(!d.js.includes('__miraHost')&&!d.php.includes('__miraHost'));
  const name='__miraModule_v_417070202F20726573756C74';
  const p=new Function(d.js+'\nreturn '+name+';')();
  const statuses=[200,204,299,404,500,503];
  const codes=['http_transport','http_redirect','http_timeout','http_too_large','http_invalid_text','http_cancelled','invalid_http_payload','unexpected'];
  const tags=['HttpTransport','HttpRedirect','HttpTimeout','HttpTooLarge','HttpInvalidText','HttpCancelled','InvalidHttpPayload','UnknownHttpFailure'];
  const responses=statuses.map(status=>({status,body:status===204?'':'Caffè 🎸'}));
  const ok=value=>({tag:'Ok',value}),err=value=>({tag:'Err',value});
  const statusError=value=>({tag:'HttpStatus',value});
  const expected=[responses.map(r=>r.status<300?ok(r.body):err(statusError(r.status))),tags.map(tag=>({tag})),[...codes.slice(0,-1),'http_unknown'],'http_status'];
  const actual=[responses.map(p.body),codes.map(p.failure),codes.map(c=>p.code(p.failure(c))),p.code(statusError(404))];
  assert.deepEqual(actual,expected);
  const tail='\n$p=$'+name+';$input=json_decode($argv[1],true,512,JSON_THROW_ON_ERROR);$failures=array_map($p["failure"],$input["codes"]);echo json_encode([array_map($p["body"],$input["responses"]),$failures,array_map($p["code"],$failures),$p["code"](["tag"=>"HttpStatus","value"=>404])],JSON_THROW_ON_ERROR);';
  const php=spawnSync('php',['-r',d.php.replace(/^<\?php/,'')+tail,JSON.stringify({responses,codes})],{encoding:'utf8'});
  assert.equal(php.status,0,php.stderr);assert.deepEqual(JSON.parse(php.stdout),expected);
  for(const invalid of ['bad = body from response: {status: "200", body: ""};','bad = http failure code: "http_timeout";','bad = body from response: {status: 200};']){
    const source=project.source+'\n'+invalid;
    assert.equal(ctx.MiraStudioCompiler.compile(source,'js',d.host,false,d.modules,true,true,d.jsBindings).ok,false,invalid);
  }
  assert.match(read('dist/studio/docs/soil/index.html'),/Soil HTTP/);
});

test('Lesson Import uses the Soil HTTP response policy without changing its public error code',()=>{
  const source=read('examples/lesson-import/App.mira');
  assert.match(source,/match: \(body from response: response\)/);
  assert.match(source,/failure: \(http failure code: error\)/);
});
