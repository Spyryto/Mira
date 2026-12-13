// Conservative PR-only exclusions; unknown paths and events run everything.
import {execFileSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const all=()=>({sdk:true,ui_comparison:true,screenshots:true});
const studioOnlyScripts=new Set(['scripts/studio-ide-check.mjs','scripts/test-ide-workspace.mjs']);
const sdkIndependent=p=>p.startsWith('docs/')||
  (p.startsWith('studio/')&&p!=='studio/ui-host.js')||
  studioOnlyScripts.has(p);
const comparisonIndependent=p=>p.startsWith('docs/')||p.startsWith('lib/compiler/')||
  p.startsWith('examples/compiler-')||p.startsWith('lib/collections/')||p.startsWith('examples/soil-lists/')||
  (p.startsWith('test/')&&!p.startsWith('test/fixtures/'))||
  (p.startsWith('studio/ide/')&&p!=='studio/ide/kitchen-view.mira')||
  p==='studio/app.js'||p==='studio/examples.js'||studioOnlyScripts.has(p);
const nonVisual=p=>p.startsWith('src/')||p==='build.hxml'||p==='build-php.hxml'||
  p.startsWith('lib/graph/')||p.startsWith('docs/knowledge/')||
  p.startsWith('scripts/profile-knowledge')||p==='scripts/benchmark-knowledge.mjs';

export function classify(paths,event='pull_request'){
  if(event!=='pull_request'||!Array.isArray(paths)||!paths.length)return all();
  return {
    sdk:!paths.every(sdkIndependent),
    ui_comparison:!paths.every(comparisonIndependent),
    screenshots:!paths.every(nonVisual)
  };
}

export function needsKnowledgeProfiling(paths,event='pull_request'){
  if(event!=='pull_request'||!Array.isArray(paths)||!paths.length)return true;
  return !paths.every(p=>p.startsWith('src/')||p==='build.hxml'||p==='build-php.hxml'||
    p.startsWith('studio/')||p.startsWith('lib/compiler/')||p.startsWith('examples/compiler-')||
    p.startsWith('lib/collections/')||p.startsWith('examples/soil-lists/')||
    p.startsWith('test/')&&!p.startsWith('test/fixtures/')||
    (p.startsWith('docs/')&&!p.startsWith('docs/knowledge/'))||p==='scripts/benchmark.mjs');
}

// A Windows package is a distribution check, not a compiler semantic test.
// Unknown paths and shared/native changes retain the package verification.
export function needsWindowsPackage(paths,event='pull_request'){
  if(event!=='pull_request'||!Array.isArray(paths)||!paths.length)return true;
  return !paths.every(p=>p.startsWith('lib/compiler/')||p.startsWith('examples/compiler-')||
    p.startsWith('lib/collections/')||p.startsWith('examples/soil-lists/')||
    (p.startsWith('test/')&&!p.startsWith('test/fixtures/'))||p.startsWith('docs/')||p.startsWith('src/')||p==='build.hxml'||p==='build-php.hxml');
}
export function changedPaths(){
  // Actions checks out the synthetic PR merge, with base as its first parent.
  // --no-renames includes both old and new names, including deleted inputs.
  try{
    const git=args=>execFileSync('git',args,{encoding:'utf8',maxBuffer:16*1024*1024});
    if(git(['rev-list','--parents','-n','1','HEAD']).trim().split(/\s+/).length!==3)return null;
    return git(['diff','--name-only','--no-renames','-z','HEAD^1','HEAD']).split('\0').filter(Boolean);
  }catch{return null;}
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const event=process.env.GITHUB_EVENT_NAME;
  const paths=event==='pull_request'?changedPaths():null;
  const result={...classify(paths,event),knowledge:needsKnowledgeProfiling(paths,event),windows:needsWindowsPackage(paths,event)};
  console.log(JSON.stringify({event,paths,...result},null,2));
  if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,
    Object.entries(result).map(([k,v])=>k+'='+v+'\n').join(''));
}
