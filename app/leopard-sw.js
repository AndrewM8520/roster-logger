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
  await cache.addAll([...KEPT].map(url => new Request(url, { cache: 'reload' })));
})()));

self.addEventListener('activate', event => event.waitUntil((async () => {
  const names = await caches.keys();
  await Promise.all(names.filter(name => name.startsWith('leopard-') && name !== NAME).map(name => caches.delete(name)));
})()));

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const at = request.mode === 'navigate' ? PAGE : url.origin + url.pathname;
  if (!KEPT.has(at)) return;   // the text reader is big, so it comes from the site when it's needed
  event.respondWith((async () => await (await caches.open(NAME)).match(at) ?? fetch(request))());
});
