import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { connecterLocal } from './outils'

const photo = readFileSync(new URL('./fixtures/photo-1.jpg', import.meta.url))
const fichiers = (n) => Array.from({ length: n }, (_, i) => ({ name: `p${i}.jpg`, mimeType: 'image/jpeg', buffer: photo }))

test.beforeEach(async ({ page }) => connecterLocal(page))

async function ouvrirSource(page) {
  await page.getByRole('button', { name: 'Ajouter un moment' }).click()
  return page.getByRole('dialog', { name: 'Partager un moment' })
}

test('caméra simulée : déclencher ajoute au lot, « Suivant » apparaît, la bascule change de caméra', async ({ page }) => {
  await page.addInitScript(() => {
    window.__contraintes = []
    const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = (c) => { window.__contraintes.push(c.video.facingMode.ideal); return orig(c) }
  })
  await page.goto('/?demo-moments=nonvue')
  await (await ouvrirSource(page)).getByRole('button', { name: /Prendre une photo/ }).click()
  const camera = page.getByRole('dialog', { name: 'Prendre une photo' })
  await expect(camera).toBeVisible()
  await expect(camera.getByText('Pour Kim · 24 h')).toBeVisible()

  const declencheur = camera.getByRole('button', { name: 'Prendre la photo' })
  await expect(declencheur).toBeEnabled()
  await expect(camera.getByRole('button', { name: 'Suivant' })).toHaveCount(0)
  await declencheur.click()
  await expect(camera.getByText('1 dans le lot')).toBeVisible()
  await expect(camera.getByRole('button', { name: 'Suivant' })).toBeVisible()
  await declencheur.click()
  await expect(camera.getByText('2 dans le lot')).toBeVisible()

  await camera.getByRole('button', { name: 'Basculer caméra avant / arrière' }).click()
  // (StrictMode monte deux fois en dev : on regarde la fin de la séquence.)
  await expect.poll(() => page.evaluate(() => window.__contraintes.at(-1))).toBe('user')
  expect(await page.evaluate(() => window.__contraintes.slice(0, -1).every((f) => f === 'environment'))).toBe(true)
  await expect(camera.locator('video')).toHaveClass(/camera__viseur--miroir/)

  // Fermer avec un lot non vide demande confirmation.
  await camera.getByRole('button', { name: 'Fermer la caméra' }).click()
  const confirmation = page.getByRole('dialog', { name: 'Abandonner 2 photos ?' })
  await expect(confirmation).toBeVisible()
  await confirmation.getByRole('button', { name: 'Continuer' }).click()
  await expect(camera.getByText('2 dans le lot')).toBeVisible()

  // « Suivant » coupe les pistes et quitte la caméra.
  await camera.getByRole('button', { name: 'Suivant' }).click()
  await expect(camera).toHaveCount(0)
})

test('permission refusée : écran 4b, et « Choisir dans la galerie » ouvre le sélecteur', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('refus', 'NotAllowedError'))
  })
  await page.goto('/')
  await (await ouvrirSource(page)).getByRole('button', { name: /Prendre une photo/ }).click()
  await expect(page.getByRole('heading', { name: 'L’appareil photo n’est pas accessible' })).toBeVisible()
  await expect(page.getByText(/Autorise l’accès à l’appareil photo/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Réessayer' })).toBeVisible()
  const selecteur = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Choisir dans la galerie' }).click()
  expect((await selecteur).isMultiple()).toBe(true)
})

test('sans mediaDevices : la Source propose l’appareil photo natif', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', { value: undefined })
    // Comme Safari iOS : l'attribut capture est pris en charge.
    Object.defineProperty(HTMLInputElement.prototype, 'capture', { value: '', configurable: true, writable: true })
  })
  await page.goto('/')
  const source = await ouvrirSource(page)
  await expect(source.getByRole('button', { name: /Ouvrir l’appareil photo/ })).toBeVisible()
  await expect(source.getByTestId('moments-natif')).toHaveAttribute('capture', 'environment')
})

test('ni caméra web ni capture native : la ligne est désactivée et dit pourquoi', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, 'mediaDevices', { value: undefined }) })
  await page.goto('/')
  const ligne = (await ouvrirSource(page)).getByRole('button', { name: /Ce navigateur ne permet pas/ })
  await expect(ligne).toBeDisabled()
})

test('galerie : 12 images → 10 gardées et toast de limite', async ({ page }) => {
  await page.goto('/')
  const source = await ouvrirSource(page)
  await source.getByTestId('moments-galerie').setInputFiles(fichiers(12))
  await expect(page.getByText('10 photos maximum par envoi')).toBeVisible()
  await expect(source).toHaveCount(0)
})

test('préparation : ≤ 1600 px, JPEG, orientation corrigée, aucune donnée EXIF/GPS', async ({ page }) => {
  await page.goto('/')
  const r = await page.evaluate(async () => {
    const { preparerFichier } = await import('/src/lib/preparerImage.js')
    const brut = await (await fetch('/e2e/fixtures/exif-gps.jpg')).blob()
    const p = await preparerFichier(new File([brut], 'exif.jpg', { type: 'image/jpeg', lastModified: Date.UTC(2026, 11, 5, 9) }))
    const octets = new Uint8Array(await p.blob.arrayBuffer())
    const texte = Array.from(octets.slice(0, 4096), (b) => String.fromCharCode(b)).join('')
    const bm = await createImageBitmap(p.blob)
    return { type: p.blob.type, l: p.largeur, h: p.hauteur, bl: bm.width, bh: bm.height, exif: texte.includes('Exif'), gps: texte.includes('TestCam'), mini: p.miniature.startsWith('blob:'), takenAt: p.takenAt }
  })
  // Source 2400×1200 avec orientation 6 : affichée 1200×2400, réduite à 800×1600.
  expect(r).toMatchObject({ type: 'image/jpeg', l: 800, h: 1600, bl: 800, bh: 1600, exif: false, gps: false, mini: true, takenAt: '2026-12-05T09:00:00.000Z' })
})

test('flash : « Non » à chaque ouverture, même si « Oui » était choisi avant ; cycle Non → Oui → Auto ; masqué sans torche', async ({ page }) => {
  await page.addInitScript(() => {
    if (window.location.search.includes('sans-torche')) return
    const orig = MediaStreamTrack.prototype.getCapabilities
    MediaStreamTrack.prototype.getCapabilities = function () { return { ...(orig?.call(this) || {}), torch: true } }
    MediaStreamTrack.prototype.applyConstraints = async () => {} // la caméra simulée n'a pas de torche réelle
  })
  const ouvrirCamera = async () => {
    await (await ouvrirSource(page)).getByRole('button', { name: /Prendre une photo/ }).click()
    const camera = page.getByRole('dialog', { name: 'Prendre une photo' })
    await expect(camera.getByRole('button', { name: 'Prendre la photo' })).toBeEnabled()
    return camera
  }
  const fermer = async (camera) => {
    await camera.getByRole('button', { name: 'Fermer la caméra' }).click()
    await expect(camera).toHaveCount(0)
  }

  await page.goto('/?demo-moments=nonvue')
  let camera = await ouvrirCamera()
  const flash = camera.locator('.camera__flash')
  await expect(flash).toHaveAttribute('aria-label', 'Flash : désactivé')
  await expect(flash.locator('path[d="M3 3l18 18"]')).toHaveCount(1) // éclair barré
  await flash.click()
  await expect(flash).toHaveAttribute('aria-label', 'Flash : activé')
  await expect(flash.locator('path[d="M3 3l18 18"]')).toHaveCount(0)
  await flash.click()
  await expect(flash).toHaveAttribute('aria-label', 'Flash : automatique')
  await flash.click()
  await expect(flash).toHaveAttribute('aria-label', 'Flash : désactivé')
  await flash.click() // « Oui » en quittant
  await fermer(camera)

  camera = await ouvrirCamera() // même session
  await expect(camera.locator('.camera__flash')).toHaveAttribute('aria-label', 'Flash : désactivé')
  await camera.locator('.camera__flash').click()
  await fermer(camera)

  await page.reload() // session suivante
  camera = await ouvrirCamera()
  await expect(camera.locator('.camera__flash')).toHaveAttribute('aria-label', 'Flash : désactivé')
  await fermer(camera)

  await page.goto('/?demo-moments=nonvue&sans-torche')
  camera = await ouvrirCamera()
  await expect(camera.locator('.camera__flash')).toHaveCount(0)
})
