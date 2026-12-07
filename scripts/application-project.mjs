import {readFileSync} from 'node:fs';
import {join,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readLiteralDeclaration} from './rpc-contract.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const fail=msg=>{throw Error('Mira application project: '+msg);};
const keys='application,client,endpoint,format,profile,protocol,schema,server,services';

// This profile is a build recipe, not a new language feature or package manager.
// It expands into the existing checked project and RPC assembler descriptors.
export function readApplicationProject(compiler,filename){
  const source=readFileSync(filename,'utf8');
  if(extname(filename)!=='.mira')return JSON.parse(source);
  const p=readLiteralDeclaration(compiler,source,'project');
  if(!p||Array.isArray(p)||typeof p!=='object'||Object.keys(p).sort().join(',')!==keys||
     p.format!==1||p.profile!=='sqlite-rpc-table')fail('expected format 1 sqlite-rpc-table descriptor');
  for(const [name,extension] of Object.entries({client:'.mira',server:'.mira',protocol:'.mira',services:'.mira',schema:'.sql',application:'.php',endpoint:'.php'})){
    if(typeof p[name]!=='string'||!p[name].trim()||p[name].includes('\0')||extname(p[name])!==extension)
      fail('invalid '+name+' path');
  }
  const database=join(root,'lib/database');
  return {
    project:{format:1,entry:p.server,moduleRoots:[
      {root:join(root,'lib/common'),include:['Data/Outcome.mira']},
      {root:database,include:['Data','Services','Providers']}
    ],hosts:[join(database,'host.json')],targets:{php:{bindings:[join(database,'bindings-sqlite.json')]}},treeShake:true},
    services:p.services,endpoint:p.endpoint,
    privateFiles:{'application.php':p.application,'schema.sql':p.schema,'database-host.php':join(database,'database-host.php')},
    client:{project:{format:1,entry:p.client,hosts:[join(root,'sdk/rpc-table-host.json')],targets:{js:{}},treeShake:true},
      profile:'rpc-table',protocol:p.protocol}
  };
}
