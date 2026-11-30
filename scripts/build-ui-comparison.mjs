import {readFileSync,writeFileSync,mkdirSync,copyFileSync,readdirSync,cpSync,existsSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {runInNewContext} from 'node:vm';
import {gzipSync} from 'node:zlib';
const site=resolve('dist/studio'),out=resolve(site,'ui-compare'),deps=resolve('dist/ui-comparison-deps/node_modules');
mkdirSync(out,{recursive:true});
const packages=[
 ['pico','@picocss/pico','2.1.1','css/pico.classless.min.css'],
 ['beer','beercss','5.0.3','dist/cdn/beer.min.css'],
 ['bulma','bulma','1.0.4','css/bulma.min.css']
];
const assets={},licenses=[];
const size=bytes=>({bytes:bytes.length,gzip:gzipSync(bytes).length});
for(const [id,pkg,version,css] of packages){
 const dir=resolve(deps,pkg),manifest=JSON.parse(readFileSync(join(dir,'package.json'),'utf8'));
 if(manifest.version!==version)throw Error('Unpinned package: '+pkg);
 const bytes=readFileSync(join(dir,css));
 // Preserve the upstream directory layout for any relative font resources.
 const cssDir=dirname(css),dest=join(out,'vendor',id);
 mkdirSync(dest,{recursive:true});cpSync(join(dir,cssDir),dest,{recursive:true});
 const files=readdirSync(dir).filter(x=>/^(licen[cs]e|copying)([.-].*)?$/i.test(x));
 if(!files.length)throw Error('Missing redistribution license: '+pkg);
 for(const file of files)licenses.push(pkg+' '+version+'\n'+readFileSync(join(dir,file),'utf8'));
 assets[id]={version,css:'vendor/'+id+'/'+css.split('/').pop(),...size(bytes)};
}
const minimal=readFileSync('studio/mira-minimal.css');
copyFileSync('studio/mira-minimal.css',join(out,'minimal.css'));
copyFileSync('studio/mira-layout.css',join(out,'mira-layout.css'));
assets.minimal={version:'Mira native minimal',css:'minimal.css',...size(minimal)};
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
const overhead={};for(const name of ['adapters.js','structure.css','mira-layout.css','comparison.js','ui-host.js','app-program.js','widget-program.js'])overhead[name]=size(readFileSync(join(out,name)));
writeFileSync(join(out,'overhead.json'),JSON.stringify(overhead,null,2));
writeFileSync(join(out,'LICENSES.txt'),licenses.join('\n\n----------------\n\n'));
const lab=join(site,'theme-lab.html'),html=readFileSync(lab,'utf8');
writeFileSync(lab,html.replace('</body>','<p><a href="./ui-compare/index.html">Confronto UI: Minimal, Pico, Beer, Bulma, Cozy</a></p></body>'));
const sw=join(site,'sw.js'),source=readFileSync(sw,'utf8');
const anchor="  // Historical editions own their service workers and cache namespaces.";
if(!source.includes(anchor))throw Error('Missing service worker routing anchor');
writeFileSync(sw,source.replace(anchor,"  // Experimental comparison uses ordinary HTTP; never cache as Studio index.\n  if (url.pathname.startsWith(new URL('ui-compare/', scope).pathname)) return;\n"+anchor));
console.log(JSON.stringify(assets,null,2));
