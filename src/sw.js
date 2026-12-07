import { precacheAndRoute } from 'workbox-precaching'
import { registerRoute } from 'workbox-routing'
import { CacheFirst } from 'workbox-strategies'
import { ExpirationPlugin } from 'workbox-expiration'
import { DUREE_CACHE_S, MAX_IMAGES, NOM_CACHE_IMAGES, cleSansJeton, estImageMoment } from './lib/cacheImagesMoments'

precacheAndRoute(self.__WB_MANIFEST)

// Repris à l'identique de la config generateSW d'avant (tuiles de carte et polices,
// mis en cache pour que l'app reste utilisable hors-ligne une fois déjà visitée).
registerRoute(
  ({ url }) => url.hostname === 'basemaps.cartocdn.com',
  new CacheFirst({
    cacheName: 'tuiles-carte',
    plugins: [new ExpirationPlugin({ maxEntries: 600, maxAgeSeconds: 60 * 60 * 24 * 30 })]
  })
)
registerRoute(
  ({ url }) => url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'polices',
    plugins: [new ExpirationPlugin({ maxEntries: 20 })]
  })
)

// Moments (TECH §6) : images du bucket privé `stories`, clé sans `token`
// (sinon chaque nouvelle URL signée manquerait le cache), 80 images, 48 h.
// Seules les réponses 200 sont gardées (jamais un 400 de jeton expiré).
registerRoute(
  ({ url, request }) => request.destination === 'image' && estImageMoment(url),
  new CacheFirst({
    cacheName: NOM_CACHE_IMAGES,
    plugins: [
      {
        cacheKeyWillBeUsed: async ({ request }) => cleSansJeton(request.url),
        cacheWillUpdate: async ({ response }) => (response?.status === 200 ? response : null)
      },
      new ExpirationPlugin({ maxEntries: MAX_IMAGES, maxAgeSeconds: DUREE_CACHE_S, purgeOnQuotaError: true })
    ]
  })
)

/* ------------------------------------------------------------------ */
/* Notifications push : l'Edge Function `notifier-partenaire` envoie    */
/* un payload JSON { titre, corps, url, tag? } signé avec la clé VAPID. */
/* Même tag = la nouvelle notification remplace l'ancienne, sans        */
/* re-sonner si l'ancienne est encore affichée (renotify: false).       */
/* ------------------------------------------------------------------ */

self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data?.json() || {} } catch { /* payload non-JSON, on ignore */ }

  event.waitUntil(
    self.registration.showNotification(data.titre || 'Nos envies', {
      body: data.corps || '',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      ...(data.tag ? { tag: data.tag, renotify: false } : {}),
      data: { url: data.url || '/' }
    })
  )
})

// Moments : l'URL porte `?moments=<auteur>` (story-notify). App déjà
// ouverte : on la met au premier plan et on lui demande d'ouvrir la story
// (pas de rechargement) ; sinon on l'ouvre sur cette URL.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = event.notification.data?.url || '/'
  const auteur = new URL(url, self.location.origin).searchParams.get('moments')
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clients) => {
      const ouvert = clients.find((c) => c.url.includes(self.location.origin))
      if (ouvert) {
        await ouvert.focus()
        if (auteur) ouvert.postMessage({ type: 'moments:ouvrir', auteur })
        return
      }
      return self.clients.openWindow(url)
    })
  )
})
