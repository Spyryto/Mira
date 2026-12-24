import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {readFileSync,readdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

// Validate GitHub Actions evidence at the distribution trust boundary.
// Core push workflows always run on main. The other two are path-filtered.
const required=['ci.yml','fullstack.yml','studio-pages.yml'];
const optional=['reference.yml','performance.yml'];
export function verifyReleaseCI(pages,sha){
  if (!/^[a-f0-9]{40}$/.test(sha)||!Array.isArray(pages)||!pages.length||
      pages.some(p=>!Array.isArray(p.workflow_runs))) throw Error('Invalid release CI evidence');
  const runs=pages.flatMap(p=>p.workflow_runs).filter(r=>r.head_sha===sha&&r.head_branch==='main'&&r.event==='push');
  for(const name of [...required,...optional]){
    const matching=runs.filter(r=>r.path==='.github/workflows/'+name);
    if(!matching.length){
      if(required.includes(name))throw Error('Missing main push CI: '+name);
      continue;
    }
    const latest=matching.reduce((a,b)=>a.id>b.id?a:b);
    if(latest.status!=='completed'||latest.conclusion!=='success')throw Error('Main push CI not green: '+name);
  }
  return true;
}
// Pin the actual checkout (the tested merge commit for pull_request).
export function sdkRevision(){
  const revision=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
  if(!/^[a-f0-9]{40}$/.test(revision)||(process.env.GITHUB_SHA && revision!==process.env.GITHUB_SHA))
    throw Error('Unexpected SDK source revision');
  return revision;
}

export function verifyPortable(dir,version,revision,expectedHash){
  if(!/^\d+\.\d+(?:\.\d+)?$/.test(version))throw Error('Invalid SDK version');
  const name='mira-sdk-'+version+'.zip';
  const files=readdirSync(dir).sort();
  if(files.length!==2||files[0]!==name||files[1]!==name+'.sha256')
    throw Error('Expected only '+name+' and its checksum');
  const zip=resolve(dir,name);
  const sha=createHash('sha256').update(readFileSync(zip)).digest('hex');
  if(sha!==readFileSync(zip+'.sha256','utf8').trim()||
      (expectedHash!==undefined && sha!==expectedHash))throw Error('Portable SDK checksum mismatch');
  const metadata=process.platform==='win32'
    ?execFileSync('7z',['e','-so',zip,'sdk-version.json'])
    :execFileSync('unzip',['-p',zip,'sdk-version.json']);
  const source=JSON.parse(metadata);
  if(source.version!==version||source.revision!==revision)throw Error('Portable SDK provenance mismatch');
  return {zip,sha};
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  if(process.argv[2]==='--portable'){
    const {version}=JSON.parse(readFileSync('package.json'));
    verifyPortable('dist/sdk/portable',version,sdkRevision(),process.argv[3]??'');
    console.log(version);
  }else{
    verifyReleaseCI(JSON.parse(readFileSync(0,'utf8')),process.argv[2]);
    console.log('Exact main revision passed the SDK release gate.');
  }
}
