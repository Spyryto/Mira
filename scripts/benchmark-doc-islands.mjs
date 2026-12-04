// Real compiled Mira component, ordinary browser host, deterministic workload.
// Run after build:studio and playwright install chromium.
import {chromium} from 'playwright';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {platform,arch,release,cpus} from 'node:os';

const root=resolve('dist/studio');
const out=resolve(root,'docs/mira-doc');
const count=100, suspended=90, warmups=2, repetitions=7;
const browser=await chromium.launch({headless:true});
let samples;
const version=browser.version();
try {
 const page=await browser.newPage({viewport:{width:375,height:812}});
 await page.setContent('<!doctype html><meta charset="utf-8"><main id="bench"></main>');
 for(const path of ['ui-host.js','docs/mira-doc/island-catalog.js','docs/mira-doc/island-checkpoint.js'])
  await page.addScriptTag({path:resolve(root,path)});
 samples=await page.evaluate(({count,suspended,warmups,repetitions})=>{
  const root=document.getElementById('bench');
  const program=globalThis.MiraDocPrograms.checkpoint.factory();
  const config={elements:10000,versions:'10'};
  if(!program.accepts(config))throw Error('Invalid benchmark configuration');
  const measure=fn=>{const start=performance.now();fn();return performance.now()-start;};
  const choices=['1','10','100','10000'];
  const sample=()=>{
   const entries=Array.from({length:count},(_,i)=>{
    const mount=document.createElement('div');root.append(mount);
    const host=globalThis.MiraUiHost.createUiHost(document,mount);
    const view=state=>program.view(config,state);
    return {mount,host,view,expected:choices[i%choices.length],owner:null,snapshot:null};
   });
   const nodes=()=>entries.reduce((sum,e)=>sum+e.mount.querySelectorAll('*').length,0);
   const mountMs=measure(()=>{for(const e of entries)e.owner=e.host.renderState(e.view,e.expected);});
   const mountedNodes=nodes();
   const suspendMs=measure(()=>{
    for(const e of entries.slice(0,suspended)){
     e.snapshot=e.owner.getState();
     if(!e.host.unmount())throw Error('Unmount failed');
     e.owner=null;
    }
   });
   const suspendedNodes=nodes();
   const resumeMs=measure(()=>{
    for(const e of entries.slice(0,suspended)){
     e.owner=e.host.renderState(e.view,e.snapshot);
     e.snapshot=null;
    }
   });
   const resumedNodes=nodes();
   for(const e of entries){
    if(e.owner.getState()!==e.expected||e.mount.querySelector('select').value!==e.expected)
     throw Error('Restored state differs from expected');
   }
   for(const e of entries)e.host.unmount();
   if(nodes()!==0)throw Error('Unmount left DOM nodes');
   root.replaceChildren();
   return {mountedNodes,suspendedNodes,resumedNodes,mountMs,suspendMs,resumeMs};
  };
  for(let i=0;i<warmups;i++)sample();
  return Array.from({length:repetitions},sample);
 },{count,suspended,warmups,repetitions});
}finally{await browser.close();}
for(const s of samples){
 assert.ok(s.mountedNodes>0);
 assert.equal(s.suspendedNodes*count,s.mountedNodes*(count-suspended));
 assert.equal(s.resumedNodes,s.mountedNodes);
 for(const key of ['mountMs','suspendMs','resumeMs'])assert.ok(Number.isFinite(s[key])&&s[key]>=0);
}
const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
const metrics=Object.fromEntries(['mountedNodes','suspendedNodes','resumedNodes','mountMs','suspendMs','resumeMs'].map(k=>[k,median(samples.map(s=>s[k]))]));
const reduction=1-metrics.suspendedNodes/metrics.mountedNodes;
const report={schemaVersion:1,revision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
 runId:process.env.GITHUB_RUN_ID||null,runAttempt:process.env.GITHUB_RUN_ATTEMPT||null,
 environment:{browser:'Chromium '+version,headless:true,viewport:{width:375,height:812},platform:platform(),arch:arch(),osRelease:release(),cpu:cpus()[0]?.model||null},
 workload:{count,suspended,warmups,repetitions,program:'checkpoint',config:{elements:10000,versions:'10'}},
 metrics,reduction,samples,
 limitations:['DOM descendants exclude mount containers and the rest of the page.','Timings cover synchronous host work, not layout, paint, GC, network or scroll policy.','No heap or RAM measurement.','Single fixed component and CI browser; not representative of all Mira views.']};
writeFileSync(resolve(out,'island-benchmark.json'),JSON.stringify(report,null,2)+'\n');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rows=[
 ['Montaggio iniziale',count,metrics.mountedNodes,metrics.mountMs],
 ['Sospensione di '+suspended,count-suspended,metrics.suspendedNodes,metrics.suspendMs],
 ['Rimontaggio di '+suspended,count,metrics.resumedNodes,metrics.resumeMs]
];
const table='<div class="table-wrap"><table><caption>Mediane di '+repetitions+' ripetizioni dopo '+warmups+' warm-up</caption><thead><tr><th scope="col">Fase</th><th scope="col">Isole attive</th><th scope="col">Nodi DOM</th><th scope="col">Tempo (ms)</th></tr></thead><tbody>'+
 rows.map(([label,active,nodes,ms])=>'<tr><th scope="row">'+esc(label)+'</th><td>'+active+'</td><td>'+nodes+'</td><td>'+ms.toFixed(2)+'</td></tr>').join('')+
 '</tbody></table></div><p>Riduzione dei discendenti DOM nella fase sospesa: <strong>'+(reduction*100).toFixed(1)+'%</strong>. Ripristino dello stato verificato per tutte le istanze.</p>'+
 '<p><small>'+esc(report.environment.browser)+' · '+esc(report.environment.platform)+' '+esc(report.environment.arch)+' · revisione <code>'+esc(report.revision)+'</code>'+(report.runId?' · run '+esc(report.runId)+' / tentativo '+esc(report.runAttempt):'')+'.</small></p>'+
 '<p><a href="island-benchmark.json">Dati grezzi, metodo e limiti (JSON)</a></p>';
const pagePath=resolve(out,'index.html');
const page=readFileSync(pagePath,'utf8');
const start='<!-- MIRA_DOC_ISLAND_BENCHMARK_START -->',end='<!-- MIRA_DOC_ISLAND_BENCHMARK_END -->';
assert.equal(page.split(start).length,2);
assert.equal(page.split(end).length,2);
assert.ok(page.indexOf(start)<page.indexOf(end));
writeFileSync(pagePath,page.slice(0,page.indexOf(start)+start.length)+'\n'+table+'\n'+page.slice(page.indexOf(end)));
console.log('Mira Doc island lifecycle: '+JSON.stringify(report));
