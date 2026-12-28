import {execFileSync} from 'node:child_process';
import {appendFileSync,copyFileSync,mkdirSync,readFileSync,writeFileSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import * as sdk from './release-sdk.mjs';

const root=import.meta.dirname;
const out=resolve(process.argv[2]);
const revision=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
const head=process.env.MTR_PR_HEAD || revision;
if(!/^[0-9a-f]{40}$/.test(head))throw Error('Invalid PR revision');
execFileSync(process.execPath,[join(root,'build.mjs')],{stdio:'inherit'});
mkdirSync(out);
const run=process.env.MTR_STUDIO_RUN;
if(process.env.MTR_PR_HEAD && !/^[1-9][0-9]*$/.test(run||''))throw Error('Missing matching Studio run');
const guide=run?'https://spyryto.github.io/Mira-Preview/revisions/pr-'+process.env.MTR_PR_NUMBER+'/'+head+'-'+run+'/docs/mtr/':
  'https://github.com/Spyryto/Mira/blob/'+head+'/docs/mira-doc/mtr.mira';
writeFileSync(join(out,'build.json'),JSON.stringify({candidate:'0.1',head,revision,sdk,guide},null,2)+'\n');
const sums=[];
for(const name of ["mtr.mjs","mtr","mtr.cmd","install.sh","install.bat","QUICKSTART.txt","build.json"]){
  const file=join(out,name);
  if(name==='QUICKSTART.txt')writeFileSync(file,readFileSync(join(root,name),'utf8').replace('@GUIDE@',guide));
  else if(name!=='build.json')copyFileSync(join(root,name),file);
  const digest=createHash('sha256').update(readFileSync(file)).digest('hex');
  sums.push(digest+'  '+name);
  console.log(name,statSync(file).size,digest);
}
writeFileSync(join(out,'SHA256SUMS'),sums.join('\n')+'\n');
console.log('SHA256SUMS',statSync(join(out,'SHA256SUMS')).size,head,revision);
const manifestHash=createHash('sha256').update(readFileSync(join(out,'SHA256SUMS'))).digest('hex');
console.log('Trusted SHA256SUMS digest',manifestHash);
if(process.env.GITHUB_OUTPUT && process.platform==='linux')appendFileSync(process.env.GITHUB_OUTPUT,'manifest='+manifestHash+'\n');
