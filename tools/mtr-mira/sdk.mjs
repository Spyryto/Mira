import {version,revision} from './release-sdk.mjs';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';

export const sdk = resolve(process.env.MIRA_SDK || resolve(import.meta.dirname,'../../mtr-sdk'));
const meta = JSON.parse(readFileSync(resolve(sdk,'sdk-version.json'),'utf8'));
if (meta.version !== version || meta.revision !== revision)
  throw Error('Expected the verified sdk-v0.110.1 release. Check MIRA_SDK.');
const run = command => execFileSync(process.execPath,[resolve(sdk,'mira.js'),command],{encoding:'utf8'}).trim();
if (run('version') !== meta.version) throw Error('SDK version mismatch');
console.log(run('doctor'));
export const compiler = resolve(sdk,'compiler/mira.cjs');
export const common = resolve(sdk,'lib/common');
