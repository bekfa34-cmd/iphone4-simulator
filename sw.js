const C='iphone4-v6',F=['./','index.html','render.js','manifest.webmanifest','icon-192.png','icon-512.png','apple-touch-icon.png'];
addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(F)));skipWaiting()});addEventListener('activate',e=>e.waitUntil(clients.claim()));
addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('iphone4-')&&x!==C).map(x=>caches.delete(x))))));
addEventListener('fetch',e=>e.respondWith(fetch(e.request).then(r=>{const c2=r.clone();caches.open(C).then(c=>c.put(e.request,c2));return r}).catch(()=>caches.match(e.request))));
