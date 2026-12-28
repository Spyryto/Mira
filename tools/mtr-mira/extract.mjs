import {sha256} from './release-sdk.mjs';
// Developer/CI only. The destination must be new.
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
const zip=resolve(process.argv[2]);
const dest=resolve(process.argv[3]);
const hash=createHash('sha256').update(readFileSync(zip)).digest('hex');
if(hash!==sha256 ||
   hash!==readFileSync(zip+'.sha256','utf8').trim()) throw Error('SDK SHA-256 mismatch');
mkdirSync(dest);
console.log('Verified sdk-v0.110.1',hash);
if(process.platform==='win32')execFileSync('7z',['x',zip,'-o'+dest]);
else execFileSync('unzip',['-q',zip,'-d',dest]);
