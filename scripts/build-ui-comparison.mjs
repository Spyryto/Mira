import {readFileSync,writeFileSync,mkdirSync,copyFileSync,readdirSync,cpSync,existsSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {runInNewContext} from 'node:vm';
import {gzipSync} from 'node:zlib';
import {execFileSync} from 'node:child_process';
const site=resolve('dist/studio'),out=resolve(site,'ui-compare'),deps=resolve('dist/ui-comparison-deps/node_modules');
mkdirSync(out,{recursive:true});
const packages=[
 ['pico','@picocss/pico','2.1.1','css/pico.classless.min.css'],
 ['beer','beercss','5.0.3','dist/cdn/beer.min.css'],
 ['bulma','bulma','1.0.4','css/bulma.min.css'],
 ['daisy','daisyui','5.7.48','daisyui.css'],
 ['tabler','@tabler/core','1.4.0','dist/css/tabler.min.css'],
 ['spectrum','@adobe/spectrum-css','2.15.1','dist/standalone/spectrum-light.css'],
 ['fundamental','fundamental-styles','0.41.4','dist/fundamental-styles.css',['dist/theming/sap_horizon.css']]
];
const assets={},licenses=[];
const size=bytes=>({bytes:bytes.length,gzip:gzipSync(bytes).length});
for(const [id,pkg,version,css,extra=[]] of packages){
 const dir=resolve(deps,pkg),manifest=JSON.parse(readFileSync(join(dir,'package.json'),'utf8'));
 if(manifest.version!==version)throw Error('Unpinned package: '+pkg);
 const styles=[...extra,css];
 const dest=join(out,'vendor',id);
 // Keep original paths for CSS-relative resources. Only publish stylesheet
 // trees and their assets; no npm scripts, JS or whole dependency tree.
 const cssDir=dirname(css),root=css.startsWith('dist/')?'dist':cssDir;
 mkdirSync(dest,{recursive:true});
 if(root==='.') {
  for(const file of styles)copyFileSync(join(dir,file),join(dest,file));
 } else {
  cpSync(join(dir,root),join(dest,root),{recursive:true,filter:src=>!(/\.(?:js|mjs|cjs|ts|map)$/i.test(src))});
 }
 const sizes=styles.map(file=>size(readFileSync(join(dir,file))));
 const files=readdirSync(dir).filter(x=>/^(licen[cs]e|copying|notice|copyright)([.-].*)?$/i.test(x));
 const hasLicense=files.some(x=>/^(licen[cs]e|copying)([.-].*)?$/i.test(x));
 for(const file of files)licenses.push(pkg+' '+version+' '+file+'\n'+readFileSync(join(dir,file),'utf8'));
 if(!hasLicense){
  // Exact upstream releases only. Never replace a missing license with a
  // generic text inferred from the package's SPDX identifier.
  if(pkg==='@tabler/core'&&version==='1.4.0')licenses.push(pkg+' '+version+' (upstream release LICENSE)\n'+readFileSync('studio/ui-compare/licenses/tabler-1.4.0.txt','utf8'));
  else if(pkg==='fundamental-styles'&&version==='0.41.4')licenses.push(pkg+' '+version+' (upstream v0.41.4 LICENSE)\n'+readFileSync('studio/ui-compare/licenses/fundamental-0.41.4.txt','utf8'));
  else if(pkg==='@adobe/spectrum-css'&&version==='2.15.1'){
   // Resolve the immutable source commit from the exact published npm release.
   // No floating branch fallback. The build remains fail-closed.
   const metadata=JSON.parse(execFileSync('npm',['view',pkg+'@'+version,'version','gitHead','license','--json'],{encoding:'utf8'}));
   if(metadata.version!==version||metadata.license!=='Apache-2.0'||!/^([a-f0-9]{40})$/.test(metadata.gitHead||''))throw Error('Missing verified Spectrum release source metadata: '+JSON.stringify(metadata));
   const base='https://raw.githubusercontent.com/adobe/spectrum-css/'+metadata.gitHead+'/';
   let found=false;
   for(const name of ['LICENSE','LICENSE.txt','LICENSE.md','NOTICE','NOTICE.txt','COPYRIGHT']){
    const response=await fetch(base+name,{signal:AbortSignal.timeout(20000)});
    if(response.status===404)continue;
    if(!response.ok)throw Error('Cannot retrieve Spectrum release notice '+name+': '+response.status);
    const content=await response.text();
    if(/^LICENSE/.test(name)){
     if(!content.includes('Apache License')||!content.includes('Version 2.0'))throw Error('Unexpected Spectrum license at '+base+name);
     found=true;
    }
    licenses.push(pkg+' '+version+' '+base+name+'\n'+content);
   }
   if(!found)throw Error('Missing Spectrum license at '+base);
  }else throw Error('Missing redistribution license: '+pkg);
 }
 assets[id]={version,css:'vendor/'+id+'/'+css,styles:styles.map(file=>'vendor/'+id+'/'+file),bytes:sizes.reduce((n,x)=>n+x.bytes,0),gzip:sizes.reduce((n,x)=>n+x.gzip,0)};
}
const cozy=readFileSync(join(site,'mira-native-theme.css'));
copyFileSync(join(site,'mira-native-theme.css'),join(out,'cozy.css'));
copyFileSync(join(site,'cozy-palette.js'),join(out,'cozy-palette.js'));
assets.cozy={version:'Mira native Cozy',css:'cozy.css',...size(cozy)};
for(const name of ['ui-host.js'])copyFileSync(join(site,name),join(out,name));
const ctx={};runInNewContext(readFileSync(join(site,'compiler.js'),'utf8'),ctx);
for(const [source,output,exports] of [
 ['studio/ui-compare/app.mira','app-program.js','compare_view,compareInitial'],
 ['studio/ide/kitchen-view.mira','widget-program.js','kitchen_view,kitchenInitial']
]){
 const text=readFileSync(source,'utf8');
 for(const target of ['js','php']){
  const c=ctx.MiraStudioCompiler.compile(text,target);
  if(!c.ok)throw Error(source+' '+target+': '+c.message);
  if(target==='js')writeFileSync(join(out,output),c.output+'\nexport {'+exports+'};\n');
 }
 copyFileSync(source,join(out,output.replace('-program.js','.mira')));
}
for(const name of ['index.html','comparison.js','structure.css','adapters.js'])copyFileSync(join('studio/ui-compare',name),join(out,name));
writeFileSync(join(out,'assets.json'),JSON.stringify(assets,null,2));
const overhead={};for(const name of ['adapters.js','structure.css','comparison.js','ui-host.js','app-program.js','widget-program.js'])overhead[name]=size(readFileSync(join(out,name)));
writeFileSync(join(out,'overhead.json'),JSON.stringify(overhead,null,2));
writeFileSync(join(out,'LICENSES.txt'),licenses.join('\n\n----------------\n\n'));
const lab=join(site,'theme-lab.html'),html=readFileSync(lab,'utf8');
writeFileSync(lab,html.replace('</body>','<p><a href="./ui-compare/index.html">Confronto UI: 8 sistemi grafici</a></p></body>'));
const sw=join(site,'sw.js'),source=readFileSync(sw,'utf8');
const anchor="  // Historical editions own their service workers and cache namespaces.";
if(!source.includes(anchor))throw Error('Missing service worker routing anchor');
writeFileSync(sw,source.replace(anchor,"  // Experimental comparison uses ordinary HTTP; never cache as Studio index.\n  if (url.pathname.startsWith(new URL('ui-compare/', scope).pathname)) return;\n"+anchor));
console.log(JSON.stringify(assets,null,2));
