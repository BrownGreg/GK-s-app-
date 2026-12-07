// Cache des images des Moments (TECH §6), partagé par le service worker et
// le repo distant. Les URL signées changent à chaque génération (paramètre
// `token`) : la clé de cache est l'URL SANS jeton, sinon chaque nouvelle URL
// manquerait le cache. Hors ligne, le repo fabrique cette même URL sans
// jeton : une image déjà vue s'affiche, les autres échouent proprement.

export const NOM_CACHE_IMAGES = 'moments-images'
export const MAX_IMAGES = 80
export const DUREE_CACHE_S = 48 * 60 * 60

const SEGMENT = '/storage/v1/object/sign/stories/'

export function estImageMoment(url) {
  return url.pathname.includes(SEGMENT)
}

export function cleSansJeton(href) {
  const u = new URL(href)
  u.searchParams.delete('token')
  return u.href
}

// URL de repli hors ligne : même forme qu'une URL signée, sans jeton.
export function urlHorsLigne(urlStorage, chemin) {
  return `${urlStorage.replace(/\/$/, '')}/object/sign/stories/${chemin.split('/').map(encodeURIComponent).join('/')}`
}
