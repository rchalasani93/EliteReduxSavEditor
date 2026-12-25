// Service worker for the installed app: works offline, and receives save files shared to it
// (Android "Share" and installed-app file opening). Pages load from the network first so updates
// arrive at once; the sprite and guide files are named by their hash, so cached copies are safe.
'use strict';
const VERSION = '__VERSION__';
const FILES = __FILES__;
const CACHE = `studio-${VERSION}`;
const SHARED = 'studio-shared';
const scope = new URL(self.registration.scope);
// The site's /dev/ preview has its own worker; the main one leaves those pages alone.
const isOtherScope = url =>
  !scope.pathname.endsWith('/dev/') && url.pathname.startsWith(`${scope.pathname}dev/`);

self.addEventListener('install', e => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then(c => c.addAll(FILES))
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener('activate', e => {
  e.waitUntil(
    caches
      .keys()
      .then(keys =>
        Promise.all(
          keys
            .filter(k => k.startsWith('studio-') && k !== CACHE && k !== SHARED)
            .map(k => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

async function receiveShare(request) {
  try {
    const form = await request.formData();
    const file = form.get('save');
    if (file && typeof file === 'object' && file.size >= 128 * 1024 && file.size <= 256 * 1024) {
      const cache = await caches.open(SHARED);
      await cache.put(
        new Request(new URL('shared-save', scope).href),
        new Response(file, {
          headers: {
            'x-file-name': encodeURIComponent(String(file.name || 'Shared.sav').slice(0, 120)),
          },
        }),
      );
      return Response.redirect(new URL('./?shared=1#/', scope).href, 303);
    }
  } catch {
    /* fall through to the page */
  }
  return Response.redirect(new URL('./?shared=bad#/', scope).href, 303);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.origin !== location.origin || isOtherScope(url)) return;
  if (req.method === 'POST' && url.pathname === new URL('share-target', scope).pathname) {
    e.respondWith(receiveShare(req));
    return;
  }
  if (req.method !== 'GET') return;
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then(res => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then(c => c.put(new URL('./', scope).href, copy));
          }
          return res;
        })
        .catch(() => caches.match(new URL('./', scope).href).then(r => r || Response.error())),
    );
    return;
  }
  e.respondWith(
    caches.match(req).then(
      hit =>
        hit ||
        fetch(req).then(res => {
          if (
            res.ok &&
            /\/(icons|guide)-[a-f0-9]+\.json$|\.png$|\.webmanifest$/.test(url.pathname)
          ) {
            const copy = res.clone();
            caches.open(CACHE).then(c => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
