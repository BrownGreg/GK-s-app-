// Préparation des photos avant envoi (TECH §2), côté client :
//   décodage avec l'orientation EXIF appliquée, 1600 px max sur le grand côté,
//   JPEG 0.82 (repasse à 0.7 au-delà de 2 Mo), miniature 240 px en mémoire.
// Le ré-encodage canvas supprime toutes les métadonnées (EXIF, GPS compris).

import { versJPEGSiHEIC } from './store'

export const COTE_MAX = 1600
export const COTE_MINIATURE = 240
export const QUALITE = 0.82
export const QUALITE_REPLI = 0.7
export const SEUIL_REPLI = 2 * 1024 * 1024

export class ImageIllisible extends Error {
  constructor(cause) { super('moments.error.unreadable'); this.cause = cause }
}

// Dimensions réduites, proportions gardées, jamais agrandies.
export function dimensionsReduites(largeur, hauteur, max = COTE_MAX) {
  const echelle = Math.min(1, max / Math.max(largeur, hauteur))
  return { largeur: Math.max(1, Math.round(largeur * echelle)), hauteur: Math.max(1, Math.round(hauteur * echelle)) }
}

// Combien de photos on peut encore ajouter (10 par lot, 30 actives par personne).
export function placesRestantes({ dansLeLot, actifs, parLot = 10, actifsMax = 30 }) {
  return Math.max(0, Math.min(parLot - dansLeLot, actifsMax - actifs - dansLeLot))
}

// Mode de capture disponible, détecté à l'exécution (jamais par user-agent).
//   'direct' : getUserMedia ; 'natif' : <input capture> ; 'aucun'
export function modeCamera(env = globalThis) {
  if (env.navigator?.mediaDevices?.getUserMedia) return 'direct'
  const input = env.document?.createElement?.('input')
  if (input && 'capture' in input) return 'natif'
  return 'aucun'
}

function versBlob(canvas, type, qualite) {
  return new Promise((ok, ko) => canvas.toBlob((b) => (b ? ok(b) : ko(new Error('toBlob'))), type, qualite))
}

// miroir : retournement horizontal (selfie enregistré tel que vu dans le viseur).
export function dessiner(ctx, source, largeur, hauteur, miroir = false) {
  ctx.imageSmoothingQuality = 'high'
  if (miroir) { ctx.translate(largeur, 0); ctx.scale(-1, 1) }
  ctx.drawImage(source, 0, 0, largeur, hauteur)
}

function canvasDe(source, largeur, hauteur, miroir = false) {
  const canvas = document.createElement('canvas')
  canvas.width = largeur
  canvas.height = hauteur
  dessiner(canvas.getContext('2d'), source, largeur, hauteur, miroir)
  return canvas
}

async function decoder(fichier) {
  try {
    return await createImageBitmap(fichier, { imageOrientation: 'from-image' })
  } catch (e) {
    // HEIC non décodable par le navigateur : conversion (déjà utilisée ailleurs).
    try {
      const converti = await versJPEGSiHEIC(fichier)
      if (converti === fichier) throw e
      return await createImageBitmap(converti, { imageOrientation: 'from-image' })
    } catch (e2) {
      throw new ImageIllisible(e2)
    }
  }
}

// À partir d'une source dessinable (ImageBitmap, <video>, <canvas>).
async function encoder(source, largeurSource, hauteurSource) {
  const { largeur, hauteur } = dimensionsReduites(largeurSource, hauteurSource)
  const canvas = canvasDe(source, largeur, hauteur)
  let blob = await versBlob(canvas, 'image/jpeg', QUALITE)
  if (blob.size > SEUIL_REPLI) blob = await versBlob(canvas, 'image/jpeg', QUALITE_REPLI)
  const mini = dimensionsReduites(largeur, hauteur, COTE_MINIATURE)
  const miniature = URL.createObjectURL(await versBlob(canvasDe(canvas, mini.largeur, mini.hauteur), 'image/jpeg', 0.7))
  return { blob, largeur, hauteur, miniature }
}

// Photo choisie dans la galerie ou prise par l'appareil photo natif.
export async function preparerFichier(fichier) {
  const bitmap = await decoder(fichier)
  try {
    const sortie = await encoder(bitmap, bitmap.width, bitmap.height)
    // Sans lecture EXIF (exifr non retenu) : date du fichier, sinon maintenant.
    const prise = fichier.lastModified ? new Date(fichier.lastModified) : new Date()
    return { id: crypto.randomUUID(), ...sortie, takenAt: prise.toISOString() }
  } finally {
    bitmap.close?.()
  }
}

// Image courante du viseur, à la résolution réelle de la piste (TECH §1).
// Caméra avant : la photo est enregistrée en miroir, comme le viseur
// (choix du 2026-12-07 ; TECH.md demandait l'inverse).
export async function capturerVideo(video, { miroir = false } = {}) {
  const canvas = canvasDe(video, video.videoWidth, video.videoHeight, miroir)
  const sortie = await encoder(canvas, canvas.width, canvas.height)
  return { id: crypto.randomUUID(), ...sortie, takenAt: new Date().toISOString() }
}

export function libererLot(lot) {
  for (const p of lot) if (p.miniature) URL.revokeObjectURL(p.miniature)
}
