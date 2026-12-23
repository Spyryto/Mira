import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
const root=resolve(import.meta.dirname,'../..');
const sdk=process.env.MIRA_SDK||'/home/agent/.mira/versions/0.110';
function check(file,host){const p=spawnSync(process.execPath,[`${sdk}/compiler/mira.cjs`,file,'--check-json','--host',host,'--module-root',resolve(root,'tools/mtr-mira'),'--module-root',resolve(root,'lib/common')],{encoding:'utf8'});if(p.status!==0)throw Error(`${file}: process failed\n${p.stderr}`);const report=JSON.parse(p.stdout);if(!report.ok)throw Error(`${file}: ${JSON.stringify(report.diagnostics)}`);return report}
const task=check(resolve(root,'tools/mtr-mira/TaskRunner.mira'),resolve(root,'tools/mtr-mira/extern-host.json'));
const probes=check(resolve(root,'tools/mtr-mira/extern-probes.mira'),resolve(root,'tools/mtr-mira/probes-host.json'));
const processProbe=check(resolve(root,'tools/mtr-mira/ProcessProbe.mira'),resolve(root,'tools/mtr-mira/process-host.json'));
if(!task.types.some(x=>x.name.includes('observe:event:')))throw Error('TaskRunner observe reducer was not checked');
if(!probes.types.filter(x=>x.extern).every(x=>x.type==='(Text) -> Text'))throw Error('extern probe contract changed');
if(!processProbe.types.some(x=>x.extern&&x.name.includes('native process start')))throw Error('process extern was not checked');
console.log(JSON.stringify({sdk,task:'checked',externs:3,processContract:'checked'},null,2));
