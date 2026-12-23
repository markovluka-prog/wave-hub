const C='hub-v4',A=['./','index.html','manifest.json','icon.svg','icon-180.png','config.js','supabase.js'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(A)));self.skipWaiting()});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('hub-')&&x!==C).map(x=>caches.delete(x)))).then(()=>clients.claim())));
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(u.origin!==location.origin)return;
  // games.json и игры: сеть, при неудаче кэш; хаб: кэш, потом сеть
  const net=u.pathname.endsWith('games.json');
  e.respondWith(net?fetch(e.request).then(r=>{const k=r.clone();caches.open(C).then(c=>c.put(e.request,k));return r}).catch(()=>caches.match(e.request))
    :caches.match(e.request).then(r=>r||fetch(e.request)));
});
