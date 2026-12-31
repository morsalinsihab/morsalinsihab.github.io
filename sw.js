/* Morsalin Sihab — service worker
   - Navigation: network-first with HTTP cache bypass (GitHub Pages
     sends Cache-Control max-age=600, so a plain fetch can serve a
     10-minute-old index.html — 'no-cache' forces revalidation),
     cache only when offline.
   - Same-origin static files: stale-while-revalidate.
   - Supabase API/auth/storage and every cross-origin request:
     never cached, always straight to the network.
   IMPORTANT: bump CACHE version on EVERY publish that changes
   index.html or other precached files, so installed apps purge
   the old cache and pick up the new version. */
var CACHE = 'morsalin-sihab-v48';
var PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './logo.svg',
  './icon.svg'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function (cache) { return cache.addAll(PRECACHE); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return key === CACHE ? null : caches.delete(key);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;

  var url = new URL(request.url);

  /* Never touch Supabase (API, auth, storage) or any cross-origin
     request — no caching, no interception. */
  if (url.origin !== self.location.origin) return;
  if (url.hostname.indexOf('supabase.co') !== -1) return;

  if (request.mode === 'navigate') {
    /* Only home/index navigations may refresh the cached index.
       privacy.html / 404 / any other page must never be stored
       under the index key. */
    var path = url.pathname;
    var isHome = path === '/' || path === '/index.html';
    event.respondWith(
      fetch(request.url, { cache: 'no-cache', credentials: 'same-origin' })
        .then(function (response) {
          if (isHome && response && response.ok) {
            var copy = response.clone();
            caches.open(CACHE).then(function (cache) {
              cache.put('./index.html', copy);
            });
          }
          return response;
        }).catch(function () {
          if (!isHome) return Response.error();
          return caches.match('./index.html')
            .then(function (cached) { return cached || caches.match('./'); });
        })
    );
    return;
  }

  /* Stale-while-revalidate: serve cache instantly, refresh it in
     the background so the next open gets the newest file. */
  event.respondWith(
    caches.match(request).then(function (cached) {
      var network = fetch(request, { cache: 'no-cache' })
        .then(function (response) {
          if (response && response.ok) {
            var copy = response.clone();
            caches.open(CACHE).then(function (cache) {
              cache.put(request, copy);
            });
          }
          return response;
        }).catch(function () { return cached; });
      return cached || network;
    })
  );
});

/* Web Push: payload {title, body, url, tag, icon} from push-sender
   Edge Function. Message pushes are Messenger-style heads-up:
   sender name as title, message text as body, tag per conversation
   so a new message replaces/updates the previous one. */
self.addEventListener('push', function (event) {
  var data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) {
    data = { body: event.data ? event.data.text() : '' };
  }
  var title = data.title || 'Morsalin Sihab';
  var options = {
    body: data.body || '',
    icon: data.icon || './icon-192.png',
    badge: './icon-192.png',
    tag: data.tag || undefined,
    renotify: !!data.tag,
    vibrate: [200, 100, 200],
    requireInteraction: false,
    timestamp: data.timestamp || Date.now(),
    data: { url: data.url || './' }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var target = (event.notification.data && event.notification.data.url) || './';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then(function (list) {
        for (var i = 0; i < list.length; i++) {
          if ('focus' in list[i]) {
            if ('navigate' in list[i]) list[i].navigate(target);
            return list[i].focus();
          }
        }
        return clients.openWindow(target);
      })
  );
});
