/// <reference types="@sveltejs/kit" />
/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />

import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';

const sw = self as unknown as ServiceWorkerGlobalScope;
const STATIC_CACHE = `peel-static-${version}`;
const PAGE_CACHE = `peel-pages-${version}`;
const PAGE_CACHE_PREFIX = 'peel-pages-';

function toUrlPath(entry: string | { path: string }): string {
  const raw = typeof entry === 'string' ? entry : entry.path;
  return raw.startsWith('/') ? raw : `/${raw}`;
}

const PRECACHE_URLS = [...immutable, ...assets].map(toUrlPath);
const PRECACHE_SET = new Set(PRECACHE_URLS);

function isPublicAuthPath(pathname: string): boolean {
  return pathname === '/login' || pathname === '/setup';
}

sw.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => sw.skipWaiting())
  );
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== STATIC_CACHE && key !== PAGE_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => sw.clients.claim())
  );
});

sw.addEventListener('message', (event) => {
  const data = event.data as { type?: string } | undefined;
  if (data?.type === 'CLEAR_USER_CACHES') {
    event.waitUntil(
      caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((key) => key.startsWith(PAGE_CACHE_PREFIX))
              .map((key) => caches.delete(key))
          )
        )
        .then(() => {
          event.ports[0]?.postMessage({ cleared: true });
        })
    );
  }
});

sw.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== sw.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (url.pathname.endsWith('/__data.json')) return;

  // Cache-first for immutable & static brand/font assets (never contains financial data)
  if (PRECACHE_SET.has(url.pathname)) {
    event.respondWith(
      caches.open(STATIC_CACHE).then((cache) =>
        cache.match(request).then((cached) => cached ?? fetch(request))
      )
    );
    return;
  }

  // Network-first with offline fallback cache for authenticated navigation views
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const finalUrl = response.url ? new URL(response.url) : url;
          // If server redirected to /login or /setup, clear cached financial pages immediately
          if (isPublicAuthPath(finalUrl.pathname)) {
            void caches.delete(PAGE_CACHE);
            return response;
          }
          if (response.ok && !isPublicAuthPath(url.pathname)) {
            const copy = response.clone();
            void caches.open(PAGE_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          // Never serve financial pages when navigating to /login or /setup, or after logout cleared PAGE_CACHE
          if (isPublicAuthPath(url.pathname)) {
            return new Response('Offline — log in when back online.', {
              status: 503,
              headers: { 'content-type': 'text/plain; charset=utf-8' }
            });
          }
          const pageCache = await caches.open(PAGE_CACHE);
          const cached = await pageCache.match(request);
          if (cached) return cached;
          const fallback = await pageCache.match('/');
          return (
            fallback ??
            new Response('Offline — sign in when connected to view your Peel data.', {
              status: 503,
              headers: { 'content-type': 'text/plain; charset=utf-8' }
            })
          );
        })
    );
  }
});

// Web Push notification handler
sw.addEventListener('push', (event) => {
  let payload: { title: string; body: string; url: string; badgeCount?: number } = {
    title: 'Peel',
    body: 'You have a new update in Peel.',
    url: '/'
  };
  try {
    if (event.data) {
      payload = { ...payload, ...(event.data.json() as Partial<typeof payload>) };
    }
  } catch {
    if (event.data) payload.body = event.data.text();
  }

  const tasks: Promise<unknown>[] = [
    sw.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { url: payload.url }
    })
  ];

  // Update App Badge where supported
  const nav = sw.navigator as Navigator & {
    setAppBadge?: (count?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  if (typeof payload.badgeCount === 'number' && typeof nav.setAppBadge === 'function') {
    tasks.push(
      payload.badgeCount > 0 ? nav.setAppBadge(payload.badgeCount).catch(() => {}) : nav.clearAppBadge?.().catch(() => {}) ?? Promise.resolve()
    );
  }

  event.waitUntil(Promise.all(tasks));
});

sw.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    (event.notification.data as { url?: string } | undefined)?.url ?? '/';
  event.waitUntil(
    sw.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          void client.navigate(targetUrl);
          return client.focus();
        }
      }
      return sw.clients.openWindow(targetUrl);
    })
  );
});
