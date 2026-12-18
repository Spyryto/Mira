/* This cache version is stamped with the Git commit during the PWA build. */
const CACHE = 'mira-studio-__CACHE_VERSION__';
const VERSION = '__CACHE_VERSION__';
const IDE_BUILD = /* MIRA_IDE_BUILD */ null;
const IDE_ASSETS = /* MIRA_IDE_ASSETS */ [];
const IDE_CACHE_PREFIX = 'ide-assets-mira-studio-';
const IDE_CACHE = 'ide-assets-'+CACHE;
const DOC_ASSETS = /* MIRA_DOC_ASSETS */ [];
const DOC_SHARED = ['./atelier-tokens.css','./mira-atelier.css','./ui-host.js','./typed-data.js','./persistent-state.js','./compiler.js','./worker.js','./cozy-palette.js','./gui-specialize.js','./ui-preview.js','./syntax-highlight.js'];
const docPaths = new Set(DOC_ASSETS.map(path=>path.slice(2)));
const sharedDocPaths = new Set(DOC_SHARED.map(path=>path.slice(2)));
const ASSETS = [
  './',
  './index.html',
  './guide.html',
  './labs.html',
  './guide.js',
  './projection-lab.html',
  './projection-lab.css',
  './projection-lab.js',
  './projection-core.js',
  './projection-model.mira',
  './projection-program.js',
  './styles.css',
  './app.js',
  './project-storage.js',
  './workbench-fullscreen.js',
  './syntax-highlight.js',
  './lab-highlight.js',
  './lab-highlight.css',
  './cozy-labs.css',
  './reference-ui.js',
  './atlas-ui.js',
  './benchmark-ui.js',
  './benchmark-cases.js',
  './benchmark-worker.js',
  './gui-benchmark.js',
  './gui-specialize.js',
  './gui-benchmark.html',
  './laboratory.html',
  './lab-gui-rendering.json',
  './atlas-program.js',
  './atlas-data.json',
  './ast-inspector.js',
  './inspector-host.js',
  './collection-host.js',
  './inspector-worker.js',
  './inspector.mira',
  './inspector-host.json',
  './host.json',
  './checked-host.js',
  './reference.json',
  './examples.js',
  './compiler.js',
  './worker.js',
  './ui-preview.html',
  './atelier-lab.html',
  './atelier-tokens.css',
  './mira-atelier.css',
  './studio-ui-status.css',
  './studio-atelier.css',
  './atelier-feedback.js',
  './theme-lab.html',
  './theme-native-lab.html',
  './theme-lab.js',
  './mira-theme.css',
  './mira-native-theme.css',
  './cozy-palette.js',
  './ui-host.js',
  './persistent-state.js',
  './persistent-ledger.html',
  './persistent-ledger.css',
  './persistent-ledger.js',
  './persistent-ledger.mira',
  './persistent-ledger-program.js',
  './effects.js',
  './typed-data.js',
  './type-lab.html',
  './grammar-lab.html',
  './grammar-lab.js',
  './design-notes.html',
  './type-lab.js',
  './host-module-lab.html',
  './host-module-fixtures.js',
  './host-module-lab.js',
  './host-module-worker.js',
  './text-module-lab.js',
  './text-module-data.js',
  './text-host.js',
  './json-module-data.js',
  './json-host.js',
  './date-host.js',
  './date-module-data.js',
  './storage-host.js',
  './soil-storage-host.js',
  './storage-module-data.js',
  './storage-module-program.js',
  './storage-module-lab.js',
  './http-host.js',
  './http-module-data.js',
  './http-module-program.js',
  './http-module-lab.js',
  './http-lab.html',
  './http-lab.mira',
  './http-lab.js',
  './http-lab-program.js',
  './soil-http-program.js',
  './http-example.txt',
  './lesson-import.html',
  './lesson-import.css',
  './lesson-import.js',
  './lesson-import-data.js',
  './lesson-import-program.js',
  './lesson-import-sample.json',
  './module-explorer.html',
  './module-explorer.js',
  './interface-impact.js',
  './module-benchmark.js',
  './effects-demo.mira',
  './effects-demo.js',
  './effects-demo.html',
  './effects-demo-program.js',
  './ui-preview.js',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png'
];

// Match the versioned Theme Lab dependency URLs emitted by the build.
const THEME_ASSETS = [
  './mira-theme.css', './mira-native-theme.css', './cozy-palette.js',
  './compiler.js', './ui-host.js', './gui-specialize.js', './theme-lab.js',
  './lab-highlight.css', './lab-highlight.js'
].map(path => path + '?v=__CACHE_VERSION__');

self.addEventListener('install', event => {
  event.waitUntil((async()=>{
    const assets=[...ASSETS,...THEME_ASSETS,...DOC_ASSETS,...DOC_SHARED];
    // The trusted preview packager already prefixes CACHE and adds metadata.
    if(CACHE.startsWith('mira-preview-pr-')){
      const response=await fetch(new URL('preview.json',self.registration.scope),{cache:'no-store'});
      if(!response.ok)throw Error('Missing preview metadata');
      const metadata=await response.json();
      if(!/^[a-f0-9]{40}$/.test(metadata.sha)||!Number.isSafeInteger(metadata.pr)||!CACHE.startsWith('mira-preview-pr-'+metadata.pr+'-'))throw Error('Invalid preview metadata');
      assets.push('./preview-context.js?v='+metadata.sha);
    }
    const cache=await caches.open(CACHE);
    await cache.addAll([...new Set(assets)].map(path=>new Request(path,{cache:'reload'})));
    if(IDE_ASSETS.length){
      const shell=await cache.match('./ide.html');
      if(!shell||!(await shell.text()).includes('name="mira-ide-build" content="'+IDE_BUILD+'"'))
        throw Error('IDE shell does not match the installing edition');
      try{
        const ideCache=await caches.open(IDE_CACHE);
        await ideCache.addAll(IDE_ASSETS.map(path=>new Request(path,{cache:'reload'})));
      }catch(error){await caches.delete(IDE_CACHE);throw error;}
    }
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith('mira-studio-') && key !== CACHE)
      .map(key => caches.delete(key)));
    if(IDE_ASSETS.length){
      // A second tab may be unable to reload (open folder or storage
      // conflict). Retain the previous immutable IDE edition, not its
      // floating Studio cache. Never retain caches of other preview scopes.
      const previous=keys.filter(key=>key.startsWith(IDE_CACHE_PREFIX)&&key!==IDE_CACHE);
      await Promise.all(previous.slice(0,-1).map(key=>caches.delete(key)));
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if(event.data?.type==='GET_IDE_BUILD'){
    event.ports[0]?.postMessage(IDE_BUILD);
    return;
  }
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  const scope = new URL('./', self.registration.scope);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  // URLs contain the immutable edition directory. Don't use the generic
  // navigation fallback for a pinned iframe, nor substitute a root asset.
  if(relative.startsWith('ide-build/')){
    event.respondWith((async()=>{
      const keys=await caches.keys();
      for(const key of [IDE_CACHE,...keys.filter(k=>k!==IDE_CACHE&&k.startsWith(IDE_CACHE_PREFIX)).reverse()]){
        if(!keys.includes(key))continue;
        const hit=await (await caches.open(key)).match(request);
        if(hit)return hit;
      }
      return fetch(request);
    })());
    return;
  }
  if(IDE_BUILD&&request.mode==='navigate'&&relative==='ide.html'){
    // An installed IDE opens as one edition, even if Pages has just changed.
    // The lifecycle adapter activates the fully precached replacement.
    event.respondWith(caches.open(CACHE).then(cache=>cache.match('./ide.html')).then(hit=>hit||fetch(request)));
    return;
  }
  // Known documentation resources are one immutable installed edition.
  const relative=url.pathname.slice(scope.pathname.length);
  const docPath=relative==='docs'?'docs/index.html':
    relative.endsWith('/')?relative+'index.html':
    docPaths.has(relative+'/index.html')?relative+'/index.html':relative;
  // Preserve relative URL bases for directory aliases even without network.
  if(request.mode==='navigate'&&!relative.endsWith('/')&&docPaths.has(relative+'/index.html')){
    const canonical=new URL(url.href);
    canonical.pathname+='/';
    event.respondWith(Promise.resolve(Response.redirect(canonical.href,308)));
    return;
  }
  const stamped=url.searchParams.has('doc-build');
  if(docPaths.has(docPath)||(stamped&&sharedDocPaths.has(relative))){
    if(stamped&&url.searchParams.get('doc-build')!==VERSION){
      event.respondWith(Promise.resolve(new Response('Versione Mira Doc non più attiva. Ricaricare il documento.',{status:409,headers:{'Content-Type':'text/plain; charset=utf-8'}})));
      return;
    }
    const asset='./'+(docPaths.has(docPath)?docPath:relative);
    event.respondWith(caches.open(CACHE).then(cache=>cache.match(asset)).then(hit=>hit||new Response('Risorsa documentale non disponibile nella versione installata.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}})));
    return;
  }
  if(relative==='docs'||relative.startsWith('docs/'))return;
  // Historical editions own their service workers and cache namespaces.
  if (url.pathname.startsWith(new URL('archive/', scope).pathname)) return;

  if (request.mode === 'navigate') {
    // Cache known standalone pages under their own keys, not index.html.
    if (url.pathname.endsWith('/laboratory.html') || url.pathname.endsWith('/lab-gui-rendering.json')) {
      // The report and its data belong to the same installed build.
      event.respondWith(caches.open(CACHE).then(cache =>
        cache.match(url.pathname.endsWith('/lab-gui-rendering.json') ? './lab-gui-rendering.json' : './laboratory.html')
          .then(hit => hit || fetch(request))));
      return;
    }
    const page = url.pathname.endsWith('/guide.html') ? './guide.html'
      : url.pathname.endsWith('/labs.html') ? './labs.html'
      : url.pathname.endsWith('/atelier-lab.html') ? './atelier-lab.html'
      : url.pathname.endsWith('/projection-lab.html') ? './projection-lab.html'
      : url.pathname.endsWith('/design-notes.html') ? './design-notes.html'
      : url.pathname.endsWith('/host-module-lab.html') ? './host-module-lab.html'
      : url.pathname.endsWith('/http-lab.html') ? './http-lab.html'
      : url.pathname.endsWith('/module-explorer.html') ? './module-explorer.html'
      : url.pathname.endsWith('/grammar-lab.html') ? './grammar-lab.html'
      : url.pathname.endsWith('/type-lab.html') ? './type-lab.html'
      : url.pathname.endsWith('/effects-demo.html') ? './effects-demo.html'
      : url.pathname.endsWith('/lesson-import.html') ? './lesson-import.html'
      : url.pathname.endsWith('/persistent-ledger.html') ? './persistent-ledger.html'
      : url.pathname.endsWith('/gui-benchmark.html') ? './gui-benchmark.html'
      : url.pathname.endsWith('/theme-native-lab.html') ? './theme-native-lab.html'
      : url.pathname.endsWith('/theme-lab.html') ? './theme-lab.html'
      : url.pathname.endsWith('/ui-preview.html') ? './ui-preview.html' : './index.html';
    event.respondWith(
      fetch(request).then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then(cache => cache.put(page, copy));
        }
        return response;
      }).catch(() => caches.match(page))
    );
    return;
  }

  event.respondWith(
    caches.open(CACHE).then(cache => cache.match(request)).then(hit => hit || fetch(request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then(cache => cache.put(request, copy));
      }
      return response;
    }))
  );
});
