import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
const {version}=JSON.parse(fs.readFileSync('package.json','utf8'));
// Feature marker: newer launchers can still invoke older SDK compilers.
const files={'sdk-library-root.txt':'Supports --sdk-root for bundled legacy library imports.\n'};
function file(source,target){files[target]=fs.readFileSync(source,'utf8');}
function directory(source,target){for(const entry of fs.readdirSync(source,{withFileTypes:true})){const s=path.join(source,entry.name),t=target+'/'+entry.name;if(entry.isDirectory())directory(s,t);else if(entry.isFile())file(s,t);}}
file('dist/mira.cjs','compiler/mira.cjs');
directory('dist/compiler-php','compiler/php');
directory('lib','lib');
directory('runtime','runtime');
for(const name of ['console-host.json','gui-host.json','gui.html','gui-entry.js'])file('sdk/'+name,name);
file('studio/ui-host.js','ui-host.js');
directory('sdk/quickstart','quickstart');
file('sdk/README.md','README.md');
fs.mkdirSync('dist/sdk',{recursive:true});
const data=JSON.stringify({version,files});
fs.writeFileSync('dist/sdk/mira-sdk.json',data);
fs.writeFileSync('dist/sdk/mira-sdk.json.sha256',createHash('sha256').update(data).digest('hex')+'\n');
fs.copyFileSync('sdk/mira.js','dist/sdk/mira.js');
fs.copyFileSync('sdk/mira.php','dist/sdk/mira.php');
for(const name of ['mira','mira.cmd'])fs.copyFileSync('sdk/'+name,'dist/sdk/'+name);
fs.chmodSync('dist/sdk/mira',0o755);
