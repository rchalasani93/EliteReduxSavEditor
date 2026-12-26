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

// The Play-test page and the emulator files it loads get the headers that make the page
// cross-origin isolated (needed for SharedArrayBuffer). Nothing else on the site gets them.
const isPlay = url =>
  url.pathname === new URL('play.html', scope).pathname ||
  url.pathname.startsWith(new URL('emu/', scope).pathname);
function isolate(res) {
  if (!res || res.type === 'opaque' || res.type === 'opaqueredirect' || res.status === 0)
    return res;
  const headers = new Headers(res.headers);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
// Network first (so updates arrive), cached copy offline.
async function playFetch(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return isolate(res);
  } catch {
    const hit = await cache.match(req, { ignoreSearch: true });
    return hit ? isolate(hit) : Response.error();
  }
}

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
  if (isPlay(url)) {
    e.respondWith(playFetch(req));
    return;
  }
  if (req.mode === 'navigate') {
    // Only the editor page itself becomes the offline copy. Other pages (the search pages, the
    // sign-in return page) must never replace it.
    const isApp = url.pathname === new URL('./', scope).pathname;
    e.respondWith(
      fetch(req)
        .then(res => {
          if (res.ok && isApp) {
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
