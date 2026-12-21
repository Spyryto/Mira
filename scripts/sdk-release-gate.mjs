import {readFileSync} from 'node:fs';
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
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  verifyReleaseCI(JSON.parse(readFileSync(0,'utf8')),process.argv[2]);
  console.log('Exact main revision passed the SDK release gate.');
}
