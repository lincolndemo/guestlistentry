// Offline check-in shell only. Authentication and guest data are never cached here.
const CACHE='gel-shell-v18';
const SHELL=['/','/assets/jakarta-latin.woff2','/assets/qrcode.js','/assets/jsqr.js','/assets/xlsx.js','/assets/offline.js','/assets/pricing-v18.js','/assets/marketing-v18.js','/assets/slider-v9.js','/assets/app-v18.js'];
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const c=await caches.open(CACHE);
  for(const path of SHELL){
    const request=new Request(path,{cache:'reload',credentials:'same-origin'});
    const response=await fetch(request);
    if(!response.ok||response.redirected||!response.url.startsWith(self.location.origin+'/')) throw Error('Unable to prepare offline scanner');
    await c.put(path,response);
  }
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith('gel-shell-')&&name!==CACHE)await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url);
  if(url.origin!==self.location.origin||url.pathname.startsWith('/api/'))return;
  const asset=url.pathname+url.search;
  if(!SHELL.includes(asset))return;
  event.respondWith((async()=>{
    const c=await caches.open(CACHE),cached=await c.match(asset);
    // Versioned scripts are stable for this service worker. Navigation is network-first;
    // the cached shell and matching scripts are used only if connectivity is interrupted.
    if(url.pathname!=='/'&&cached)return cached;
    try{const r=await fetch(req);if(r.ok&&!r.redirected&&r.url.startsWith(self.location.origin+'/'))await c.put(asset,r.clone());return r;}
    catch(e){if(cached)return cached;throw e;}
  })());
});
