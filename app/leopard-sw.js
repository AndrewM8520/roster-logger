// Keeps a copy of the calendar's page on the phone, so it opens straight away and without
// internet. It only looks after leopard.html. The shifts aren't in here: see js/services/store.js.
/* global FILES */
importScripts('vendor/leopard-files.js');   // made by `npm run build`: { version, files }

const NAME = `leopard-${FILES.version}`;
const PAGE = new URL('leopard.html', self.location).href;
const KEPT = new Set(FILES.files.map(file => new URL(file, self.location).href));

// All of one version or none of it, so an old page never gets a new script
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(NAME);
  await Promise.all([...KEPT].map(async url => {
    const reply = await fetch(url, { cache: 'reload' });
    if (!reply.ok) throw new Error(`${url}: ${reply.status}`);
    // A browser won't open a page from a reply that was redirected, so it's kept as a plain one
    await cache.put(url, reply.redirected ? new Response(await reply.blob(), { headers: reply.headers }) : reply);
  }));
})()));

self.addEventListener('activate', event => event.waitUntil((async () => {
  const names = await caches.keys();
  await Promise.all(names.filter(name => name.startsWith('leopard-') && name !== NAME).map(name => caches.delete(name)));
  await self.clients.claim();   // so the first visit also gets all its files from one version
})()));

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const at = request.mode === 'navigate' ? PAGE : url.origin + url.pathname;
  if (!KEPT.has(at)) return;   // the text reader is big, so it comes from the site when it's needed
  event.respondWith((async () => await (await caches.open(NAME)).match(at) ?? fetch(request))());
});
