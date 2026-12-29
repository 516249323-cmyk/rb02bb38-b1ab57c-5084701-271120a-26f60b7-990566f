'use strict';

// Only the public entry page uses the worker. Encrypted files have immutable
// random names and are handled by the page after successful authentication.
const base=new URL(self.registration.scope);
const index=new URL('index.html',base).href;
const cacheName='monica-offline-v1:'+base.pathname;
const bin=/^[a-f0-9]{32}\.bin$/;
const sameEntry=url=>url.origin===base.origin&&
  (url.pathname===base.pathname||url.pathname===base.pathname+'index.html');

self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));

async function remember({entry,packed,files}){
  if(!bin.test(entry)||!bin.test(packed)||!Array.isArray(files)||!files.every(f=>bin.test(f)))return;
  const cache=await caches.open(cacheName);
  const old=await cache.match(index);
  if(old?.headers.get('X-Monica-Entry')===entry)return;
  // Read the public file directly. Never snapshot a document containing
  // user input, decrypted scripts, a query string or a fragment.
  const response=await fetch(index,{cache:'no-cache',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
  if(response.status!==200||!/^text\/html/i.test(response.headers.get('Content-Type')||''))return;
  const page=await response.text();
  if(!page.includes('data-entry="'+entry+'" data-packed="'+packed+'"'))return;
  // No private material or cached access link goes into this response.
  await cache.put(index,new Response(page,{headers:{
    'Content-Type':'text/html; charset=utf-8','Referrer-Policy':'no-referrer','X-Monica-Entry':entry
  }}));
  const keep=new Set([entry,packed,...files].map(f=>new URL('files/'+f,base).href));
  for(const key of await cache.keys()){
    if(key.url.startsWith(base.href+'files/')&&!keep.has(key.url))await cache.delete(key);
  }
}
self.addEventListener('message',event=>{
  if(event.data?.type!=='monica-ready'||!event.source?.url||!sameEntry(new URL(event.source.url)))return;
  event.waitUntil(remember(event.data).catch(()=>{}));
});

async function navigate(request){
  // Include the small public HTML body in the deadline. Some connections
  // return headers immediately and then stall or send an empty gateway page.
  const explicit=new URL(request.url).searchParams.has('rev');
  const network=fetch(request,{cache:'no-store'}).then(async response=>{
    const text=response.status===200?await response.clone().text():'';
    return {response,valid:/data-entry="[a-f0-9]{32}\.bin" data-packed="[a-f0-9]{32}\.bin"/.test(text)&&text.includes('</html>')};
  }).catch(()=>null);
  // A manual reload gives a slow connection more time to reach the newest
  // build. A connection failure uses the last opened version immediately.
  const limit=explicit||['reload','no-cache'].includes(request.cache)?12000:4000;
  let timer;
  const first=await Promise.race([network,new Promise(resolve=>{timer=setTimeout(resolve,limit,null);})]);
  clearTimeout(timer);
  if(first?.valid)return first.response;
  const saved=await caches.match(index,{cacheName}).catch(()=>null);
  if(saved){
    // A slow first navigation may open the offline copy. Let the next
    // visit fetch the upgrade, without deleting any user data.
    return saved;
  }
  return (await network)?.response||Response.error();
}
self.addEventListener('fetch',event=>{
  const r=event.request;
  if(r.method==='GET'&&r.mode==='navigate'&&sameEntry(new URL(r.url)))event.respondWith(navigate(r));
});
