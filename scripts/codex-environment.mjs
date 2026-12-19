// Bootstrap guard: source the runtime versions from the actual correctness
// workflows rather than maintaining another Codex-specific version manifest.
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

const workflows = ['ci.yml', 'fullstack.yml', 'studio-pages.yml'];
const readWorkflow = name => readFileSync(new URL('../.github/workflows/'+name, import.meta.url), 'utf8');

export function pinnedToolchain(read = readWorkflow) {
  const sources = workflows.map(name => ({name, content: read(name)}));
  const pin = key => {
    const values = sources.flatMap(({name, content}) => {
      const field = new RegExp('^[ \t]*'+key+':[ \t]*(.*?)[ \t]*$', 'gm');
      const matches = [...content.matchAll(field)];
      if (!matches.length) throw Error('Missing CI pin for '+key+' in '+name);
      return matches.map(match=>{
        const literal = /^(['"]?)([0-9]+(?:\.[0-9]+)*)\1$/.exec(match[1]);
        if (!literal) throw Error('Non-literal CI pin for '+key+' in '+name+': '+match[1]);
        return {name,value:literal[2]};
      });
    });
    const unique = [...new Set(values.map(({value})=>value))];
    if (unique.length !== 1) throw Error('Missing or inconsistent CI pin for '+key+': '+JSON.stringify(values));
    return unique[0];
  };
  return {node:pin('node-version'), haxe:pin('haxe-version'), php:pin('php-version')};
}

export function runtimeErrors(expected, actual) {
  const errors = [];
  if (!(actual.node === expected.node || actual.node?.startsWith(expected.node+'.')))
    errors.push('Node.js '+expected.node+' required; found '+(actual.node || 'missing'));
  if (actual.haxe !== expected.haxe)
    errors.push('Haxe '+expected.haxe+' required; found '+(actual.haxe || 'missing'));
  if (!(actual.php === expected.php || actual.php?.startsWith(expected.php+'.')))
    errors.push('PHP '+expected.php+' required; found '+(actual.php || 'missing'));
  if (actual.sqlite !== true)
    errors.push('PHP PDO SQLite driver required (pdo_sqlite)');
  return errors;
}

function output(command,args) {
  const result = spawnSync(command,args,{encoding:'utf8'});
  if (result.error || result.status !== 0) return null;
  return (result.stdout || result.stderr || '').trim();
}

function installedToolchain() {
  const raw = output('php',['-r','echo json_encode(["version"=>PHP_VERSION,"sqlite"=>class_exists("PDO") && in_array("sqlite",PDO::getAvailableDrivers(),true)]);']);
  let php = {};
  if (raw) {
    try { php = JSON.parse(raw); } catch { /* an invalid response fails the checks below */ }
  }
  return {node:process.versions.node, haxe:output('haxe',['--version']), php:php.version, sqlite:php.sqlite};
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const expected = pinnedToolchain();
  if (process.argv.includes('--pins')) {
    console.log(JSON.stringify(expected,null,2));
  } else {
    const actual = installedToolchain();
    const errors = runtimeErrors(expected,actual);
    if (errors.length) {
      console.error(errors.join('\n')+'\nProvision the versions declared in CI before running codex:setup.');
      process.exitCode = 1;
    } else {
      console.log('Mira toolchain matches CI: '+JSON.stringify(actual));
    }
  }
}
