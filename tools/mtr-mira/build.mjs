import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {compiler,common} from './sdk.mjs';

const root = import.meta.dirname;
const out = resolve(root, 'mtr.mjs');
const build = spawnSync(process.execPath, [
  compiler, resolve(root, 'Cli.mira'), 'js', out,
  '--checked', '--host', resolve(root, 'extern-host.json'), '--module-root', root, '--module-root', common
], {stdio:'inherit', timeout:60000});
if (build.error) throw build.error;
process.exitCode = build.status ?? 1;
