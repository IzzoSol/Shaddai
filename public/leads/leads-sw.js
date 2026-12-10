'use strict';
/*
 * Shaddai Lead Desk service worker — scope /leads/ only.
 * Registered from leads-install.js with { scope: '/leads/' }, so it never
 * controls / or any other page. Cache cleanup touches only `leads-` caches.
 * User data (leads, memory, drafts) lives in IndexedDB, never in Cache
 * Storage, so a cache purge can only lose the offline app shell.
 */
var LEADS_SW_VERSION = 1;
var LEADS_CACHE = 'leads-shell-v' + LEADS_SW_VERSION;
var LEADS_SHELL = [
  './',
  'index.html',
  'leads.css',
  'leads.js',
  'leads-db.js',
  'leads-install.js',
  'leads-manifest.json',
  'offline.html',
  'icons/icon.svg',
];

self.addEventListener('install', function (event) {
  // No skipWaiting here: a new version waits until the user taps Reload.
  event.waitUntil(
    caches.open(LEADS_CACHE).then(function (cache) {
      return Promise.allSettled(
        LEADS_SHELL.map(function (url) { return cache.add(url); })
      );
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (names) {
      return Promise.all(
        names
          .filter(function (name) {
            return name.indexOf('leads-') === 0 && name !== LEADS_CACHE;
          })
          .map(function (name) { return caches.delete(name); })
      );
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function isLeadsPath(url) {
  return url.pathname === '/leads' || url.pathname.indexOf('/leads/') === 0;
}

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;
  var url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // API responses are never cached.
  if (url.pathname.indexOf('/api/') === 0) {
    event.respondWith(fetch(request));
    return;
  }
  if (!isLeadsPath(url)) return;

  if (request.mode === 'navigate') {
    // Network first for pages; offline falls back to the saved shell,
    // then to offline.html.
    event.respondWith(
      fetch(request).catch(function () {
        return caches.match('index.html').then(function (cached) {
          return cached || caches.match('offline.html');
        });
      })
    );
    return;
  }

  // Shell assets: stale-while-revalidate.
  event.respondWith(
    caches.open(LEADS_CACHE).then(function (cache) {
      return cache.match(request).then(function (cached) {
        var network = fetch(request).then(function (response) {
          if (response && response.ok) cache.put(request, response.clone());
          return response;
        });
        return cached || network;
      });
    })
  );
});
