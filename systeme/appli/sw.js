/**
 * sw.js — Service Worker pour l'éditeur de feu de pharmacie 16×16
 *
 * Stratégie : Cache-first pour les ressources statiques.
 * À chaque déploiement, incrémentez CACHE_VERSION pour invalider l'ancien cache.
 */

const CACHE_VERSION = 'v1';
const CACHE_NAME    = `feu-pharmacie-${CACHE_VERSION}`;

// Fichiers à mettre en cache dès l'installation
const PRECACHE = [
  './',
  './editeur_feu_pharmacie.html',
  './src/eprom.js',
];

// ── Installation : mise en cache initiale ─────────────────────────────────────
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()) // activation immédiate sans attendre la fermeture des onglets
  );
});

// ── Activation : suppression des anciens caches ───────────────────────────────
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(k => k !== CACHE_NAME)   // tous les caches sauf le courant
          .map(k => caches.delete(k))
      )
    ).then(() => self.clients.claim())     // prend le contrôle immédiatement
  );
});

// ── Interception des requêtes : Cache-first, réseau en fallback ───────────────
self.addEventListener('fetch', event => {
  // Ignorer les requêtes non-GET et les extensions de navigateur
  if (event.request.method !== 'GET') return;
  if (!event.request.url.startsWith('http'))  return;

  event.respondWith(
    caches.match(event.request).then(cached => {
      if (cached) return cached; // servi depuis le cache

      // Pas en cache : on va chercher sur le réseau et on met en cache pour la prochaine fois
      return fetch(event.request).then(response => {
        // Ne mettre en cache que les réponses valides
        if (!response || response.status !== 200 || response.type !== 'basic') {
          return response;
        }
        const toCache = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(event.request, toCache));
        return response;
      });
    }).catch(() => {
      // Réseau inaccessible et pas en cache : réponse de secours minimale
      return new Response('Hors ligne — ressource non disponible dans le cache.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    })
  );
});
