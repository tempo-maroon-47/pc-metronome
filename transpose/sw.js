// 악보 인식은 여러 계산을 동시에 돌린다. 브라우저가 이를 허락하는 데 필요한 응답 표시를 붙여 준다.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{
  const q=e.request;if(q.cache==='only-if-cached'&&q.mode!=='same-origin')return;
  e.respondWith(fetch(q).then(r=>{
    if(!r.status||r.type==='opaque')return r;
    const h=new Headers(r.headers);
    h.set('Cross-Origin-Embedder-Policy','require-corp');h.set('Cross-Origin-Opener-Policy','same-origin');h.set('Cross-Origin-Resource-Policy','cross-origin');
    return new Response([101,204,205,304].includes(r.status)?null:r.body,{status:r.status,statusText:r.statusText,headers:h});
  }));
});
