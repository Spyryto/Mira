import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const {version}=JSON.parse(fs.readFileSync('package.json','utf8'));
// Regenerate from this exact checkout; the main bot commit can lag the release.
execFileSync(process.execPath,['scripts/generate-reference.mjs'],{stdio:'inherit'});
execFileSync(process.execPath,['scripts/generate-documentation-origin.mjs'],{stdio:'inherit'});
const files={};
function file(source,target){files[target]=fs.readFileSync(source,'utf8');}
function directory(source,target){for(const entry of fs.readdirSync(source,{withFileTypes:true})){const s=path.join(source,entry.name),t=target+'/'+entry.name;if(entry.isDirectory())directory(s,t);else if(entry.isFile())file(s,t);}}
file('dist/mira.cjs','compiler/mira.cjs');
directory('dist/compiler-php','compiler/php');
directory('lib','lib');
directory('runtime','runtime');
for(const name of ['console-host.json','gui-host.json','gui.html','gui-entry.js'])file('sdk/'+name,name);
file('studio/ui-host.js','ui-host.js');
directory('sdk/quickstart','quickstart');
// GuiTypes pins the exact LF descriptor bytes. Undo checkout CRLF only
// for this shipped library, never for project imports or checker inputs.
files['lib/gui.mira']=files['lib/gui.mira'].replaceAll('\r\n','\n');
files['quickstart/lib/gui.mira']=files['lib/gui.mira'];
files['README.md']=fs.readFileSync('sdk/README.md','utf8').replaceAll('](../docs/','](docs/');
// Text-only offline documentation, no interactive Studio or generated benchmark assets.
function markdown(source,target){for(const entry of fs.readdirSync(source,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){const s=path.join(source,entry.name),t=target+'/'+entry.name;if(entry.isDirectory())markdown(s,t);else if(entry.isFile()&&entry.name.endsWith('.md'))file(s,t);}}
markdown('docs','docs');
// Keep relative links to the SDK manual valid in both repo and installed bundle.
file('sdk/README.md','sdk/README.md');
fs.mkdirSync('dist/sdk',{recursive:true});
const data=JSON.stringify({version,files});
fs.writeFileSync('dist/sdk/mira-sdk.json',data);
fs.writeFileSync('dist/sdk/mira-sdk.json.sha256',createHash('sha256').update(data).digest('hex')+'\n');
// The downloadable bootstrap must default to the exact version it ships with.
// Source bootstraps keep their independently pinned, previously released fallback.
for (const [name, pattern] of [
  ['mira.js', /(?<=process\.env\.MIRA_VERSION \|\| ')\d+\.\d+(?:\.\d+)?(?=')/g],
  ['mira.php', /(?<=getenv\('MIRA_VERSION'\) \?: ')\d+\.\d+(?:\.\d+)?(?=')/g]
]) {
  const source=fs.readFileSync('sdk/'+name,'utf8');
  if ([...source.matchAll(pattern)].length!==1) throw Error('Missing or ambiguous SDK version fallback: '+name);
  if (!/^\d+\.\d+(?:\.\d+)?$/.test(version)) throw Error('Invalid SDK bundle version');
  fs.writeFileSync('dist/sdk/'+name,source.replace(pattern,version));
}

// Materialize the same payload without the bootstrap cache or installer.
const stage=fs.mkdtempSync(path.resolve('dist/portable-'));
const zip=path.resolve('dist/sdk/mira-sdk-'+version+'.zip');
try {
  for(const name of ['mira','mira.cmd','help.txt'])file('sdk/'+name,name);
  // One signature list drives help and argument bounds on both hosts.
  const commands={};
  for(const line of files['help.txt'].split(/\r?\n/)){
    if(!line.startsWith('mira '))continue;
    const [,name,...args]=line.split(' ');
    commands[name]=[args.filter(arg=>!arg.startsWith('[')).length,args.length];
  }
  files['commands.json']=JSON.stringify(commands);
  for(const [name,marker] of [['mira.js','const portable'],['mira.php','$portable']]){
    const source=fs.readFileSync('sdk/'+name,'utf8');
    files[name]=source.replace(marker+' = false;',marker+" = '"+version+"';");
    if(files[name]===source)throw Error('Missing portable version marker: '+name);
  }
  delete files['quickstart/lib/gui.mira'];
  for(const [name,content] of Object.entries(files)){
    const dest=path.join(stage,name);
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.writeFileSync(dest,content,{mode:name==='mira'?0o755:0o644});
  }
  fs.rmSync(zip,{force:true});
  if(process.platform==='win32')execFileSync('7z',['a','-tzip',zip,'.'],{cwd:stage});
  else execFileSync('zip',['-qr',zip,'.'],{cwd:stage});
  fs.writeFileSync(zip+'.sha256',createHash('sha256').update(fs.readFileSync(zip)).digest('hex')+'\n');
} finally { fs.rmSync(stage,{recursive:true,force:true}); }
