// Explicit measurement command. No ordinary build imports these workloads.
import {mkdirSync,readFileSync,writeFileSync,rmSync,renameSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';
import {storageCompilerBaselines} from './storage-compiler-baselines.mjs';
import {benchmarkSoilStorage} from './benchmark-soil-storage.mjs';
import {benchmarkSoilJson} from './benchmark-soil-json.mjs';
import {compareSoilText} from './benchmark-soil-text.mjs';
import {measurementIdentity,measurementsPath,validateMeasurementIdentity} from './doc-measurements.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
// A failed new measurement must not leave the previous report as current.
rmSync(measurementsPath,{force:true});
mkdirSync(resolve(root,'dist/studio'),{recursive:true});
execFileSync('haxe',['studio.hxml'],{cwd:root,stdio:'inherit'});
const context={};
runInNewContext(readFileSync(resolve(root,'dist/studio/compiler.js'),'utf8'),context);
const compiler=context.MiraStudioCompiler;
const identity=measurementIdentity();
if(process.env.GITHUB_SHA && process.env.GITHUB_SHA!==identity.revision)
  throw Error('GITHUB_SHA does not match the measured checkout');
const baselines=storageCompilerBaselines();
const storage=benchmarkSoilStorage(compiler,baselines);
const {report:json}=benchmarkSoilJson(compiler);
const text=compareSoilText(compiler,baselines.textCompiler,baselines.textRef,baselines.nativeCompiler,baselines.nativeRef,baselines.builtinCompiler,baselines.builtinRef);
const bundle={schemaVersion:1,...identity,storage,json:{...json,revision:identity.revision},text:{...text,status:'measured',revision:identity.revision}};
validateMeasurementIdentity(bundle,measurementIdentity());
const temp=measurementsPath+'.tmp';
writeFileSync(temp,JSON.stringify(bundle,null,2)+'\n');
renameSync(temp,measurementsPath);
console.log('Measured documentation bundle: '+measurementsPath+' @ '+identity.revision);
