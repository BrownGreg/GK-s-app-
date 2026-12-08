import { expect, test } from '@playwright/test'
import { appuiLong, connecterLocal, monAvatar } from './outils'

// ACCEPTANCE §4, en mode local forcé (démo DEV). Le temps réel entre deux
// comptes est couvert par storiesRepo.integration.test.js (Supabase local).

test.beforeEach(async ({ page }) => connecterLocal(page))

const visionneuse = (page) => page.getByRole('dialog', { name: /moments/i })
const position = (page) => page.locator('.visionneuse [aria-live="polite"]')

async function ouvrirKim(page, etat = 'nonvue') {
  await page.goto(`/?demo-moments=${etat}`)
  const kim = page.getByRole('button', { name: /moments de Kim/ })
  await kim.click()
  await expect(visionneuse(page)).toBeVisible()
  return kim
}

async function taper(page, ratioX) {
  const zone = await page.getByTestId('visionneuse-scene').boundingBox()
  await page.mouse.click(zone.x + zone.width * ratioX, zone.y + zone.height / 2)
}

const largeurBarre = (page) => page.getByTestId('barre-courante').evaluate((el) => parseFloat(el.style.width))

test('tap à droite : suivant ; tiers gauche : précédent ; après le dernier : fermeture', async ({ page }) => {
  await ouvrirKim(page)
  await expect(position(page)).toContainText('Moment 1 sur 3')
  await taper(page, 0.8)
  await expect(position(page)).toContainText('Moment 2 sur 3')
  await taper(page, 0.1)
  await expect(position(page)).toContainText('Moment 1 sur 3')
  await taper(page, 0.1) // au premier : redémarre, ne ferme pas
  await expect(position(page)).toContainText('Moment 1 sur 3')
  for (let i = 0; i < 3; i++) await taper(page, 0.8)
  await expect(visionneuse(page)).toHaveCount(0)
})

test('appui de 400 ms : pause, la barre ne progresse plus, l’interface s’estompe', async ({ page }) => {
  await ouvrirKim(page)
  await page.waitForTimeout(400)
  const zone = await page.getByTestId('visionneuse-scene').boundingBox()
  await page.mouse.move(zone.x + zone.width / 2, zone.y + zone.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(400)
  const pendant = await largeurBarre(page)
  await expect(page.locator('.visionneuse--appui')).toBeVisible()
  await page.waitForTimeout(800)
  expect(await largeurBarre(page)).toBe(pendant)
  await page.mouse.up()
  await expect(position(page)).toContainText('Moment 1 sur 3') // relâcher n'est pas un tap
  await expect.poll(() => largeurBarre(page)).toBeGreaterThan(pendant)
})

test('glisser de 150 px vers le bas ferme, le focus revient sur l’avatar de Kim', async ({ page }) => {
  const kim = await ouvrirKim(page)
  const zone = await page.getByTestId('visionneuse-scene').boundingBox()
  const x = zone.x + zone.width / 2
  await page.mouse.move(x, 300)
  await page.mouse.down()
  await page.mouse.move(x, 380, { steps: 5 })
  await page.mouse.move(x, 450, { steps: 5 })
  await page.mouse.up()
  await expect(visionneuse(page)).toHaveCount(0)
  await expect(kim).toBeFocused()
})

test('clavier : → ← Espace Échap', async ({ page }) => {
  const kim = await ouvrirKim(page)
  await page.keyboard.press('ArrowRight')
  await expect(position(page)).toContainText('Moment 2 sur 3')
  await page.keyboard.press('ArrowLeft')
  await expect(position(page)).toContainText('Moment 1 sur 3')
  await page.keyboard.press(' ')
  await expect(page.locator('.visionneuse__heure')).toContainText('en pause')
  const avant = await largeurBarre(page)
  await page.waitForTimeout(600)
  expect(await largeurBarre(page)).toBe(avant)
  await page.keyboard.press(' ')
  await expect(page.locator('.visionneuse__heure')).not.toContainText('en pause')
  await expect(visionneuse(page)).toBeVisible() // Espace n'a pas activé « Fermer »
  await page.keyboard.press('Escape')
  await expect(visionneuse(page)).toHaveCount(0)
  await expect(kim).toBeFocused()
})

test('Tab reste dans la visionneuse (piège à focus)', async ({ page }) => {
  await ouvrirKim(page)
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab')
    expect(await page.evaluate(() => !!document.activeElement.closest('.visionneuse'))).toBe(true)
  }
})

test('prefers-reduced-motion : aucune animation de transformation à l’ouverture', async ({ page }) => {
  const transformees = () => page.locator('.visionneuse').evaluate((el) => el.getAnimations()
    .flatMap((a) => a.effect.getKeyframes())
    .filter((k) => k.transform && k.transform !== 'none').length)

  await ouvrirKim(page)
  expect(await transformees()).toBeGreaterThan(0) // témoin : le zoom existe
  await page.keyboard.press('Escape')

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByRole('button', { name: /moments de Kim/ }).click()
  await expect(visionneuse(page)).toBeVisible()
  expect(await transformees()).toBe(0)
  await expect.poll(() => largeurBarre(page)).toBe(100) // barre pleine d'un coup
})

test('vu après 1 s : l’anneau de Kim passe de 3 à 2 non vus', async ({ page }) => {
  await ouvrirKim(page)
  await expect.poll(() => largeurBarre(page)).toBeGreaterThan(24) // ≥ 1,2 s de lecture réelle
  await page.keyboard.press(' ') // pause : on reste sur le 1er
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Voir les moments de Kim, 2 non vus' })).toBeVisible()
})

test('réactions : un tap pose, un autre remplace, le même retire ; la story continue', async ({ page }) => {
  await ouvrirKim(page)
  const coeur = page.getByRole('button', { name: 'Réagir ❤️' })
  const rire = page.getByRole('button', { name: 'Réagir 😂' })
  await expect(page.locator('.visionneuse__emojis button')).toHaveCount(6)
  await coeur.click()
  await expect(coeur).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.visionneuse__toast')).toHaveText('❤️ Réaction envoyée')
  await expect(page.locator('.visionneuse__heure')).not.toContainText('en pause')
  await rire.click()
  await expect(rire).toHaveAttribute('aria-pressed', 'true')
  await expect(coeur).toHaveAttribute('aria-pressed', 'false')
  await rire.click()
  await expect(page.locator('.visionneuse__emojis [aria-pressed="true"]')).toHaveCount(0)
})

test('mot : le focus met en pause, cœur puis « Envoyer le mot », toast et reprise', async ({ page }) => {
  await ouvrirKim(page)
  const champ = page.getByLabel('Répondre à Kim')
  await expect(champ).toHaveAttribute('placeholder', 'Un petit mot pour Kim…')
  await expect(page.getByRole('button', { name: 'Envoyer un cœur' })).toBeVisible()
  await champ.focus()
  await expect(page.locator('.visionneuse__heure')).toContainText('en pause')
  const avant = await largeurBarre(page)
  await page.waitForTimeout(600)
  expect(await largeurBarre(page)).toBe(avant)
  await champ.fill('Garde-m’en un !')
  await page.getByRole('button', { name: 'Envoyer le mot' }).click()
  await expect(page.locator('.visionneuse__toast')).toHaveText('Mot envoyé')
  await expect(champ).toHaveValue('')
  await expect(page.locator('.visionneuse__heure')).not.toContainText('en pause')
})

test('ma story : vu / pas vu, bande de vignettes, suppression jusqu’à fermeture', async ({ page }) => {
  await page.goto('/?demo-moments=nonvue,moi')
  await appuiLong(page, monAvatar(page))
  const dialogue = page.getByRole('dialog', { name: 'Tes moments' })
  await expect(dialogue).toBeVisible()
  await expect(dialogue.locator('.visionneuse__nom')).toHaveText('Toi')
  await expect(page.getByRole('button', { name: 'Réagir ❤️' })).toHaveCount(0)
  // « Vu » discret : un œil et le prénom ; la phrase complète pour les lecteurs d'écran.
  const statut = dialogue.locator('.visionneuse__statut')
  await expect(statut.locator('[aria-hidden="true"]').filter({ hasText: /./ })).toHaveText('Kim')
  await expect(statut.locator('svg')).toHaveCount(1)
  await expect(statut.locator('.sr-only')).toHaveText(/^Vu par Kim à \d\d:\d\d$/)

  const vignettes = dialogue.locator('.visionneuse__bande').getByRole('button', { name: /^Moment de/ })
  await expect(vignettes).toHaveCount(2)
  await expect(vignettes.nth(0)).toHaveAccessibleName(/vu par Kim$/)
  await expect(vignettes.nth(1)).toHaveAccessibleName(/pas encore vu$/)
  // Pastille œil sur les seules vignettes vues.
  await expect(vignettes.nth(0).locator('.visionneuse__vignette-vu')).toHaveCount(1)
  await expect(vignettes.nth(1).locator('.visionneuse__vignette-vu')).toHaveCount(0)
  await vignettes.nth(1).click()
  await expect(position(page)).toContainText('Moment 2 sur 2')
  await expect(statut).toHaveCount(0) // pas encore vu : rien
  await expect(dialogue.getByText('Pas encore vu')).toHaveCount(0)
  await expect(dialogue.getByRole('button', { name: 'Ajouter un moment' })).toBeVisible()

  await dialogue.getByRole('button', { name: 'Supprimer ce moment' }).click()
  const feuille = page.getByRole('dialog', { name: 'Supprimer ce moment ?' })
  await expect(feuille).toContainText('Il disparaît pour Kim et de votre calendrier.')
  await expect(dialogue.locator('.visionneuse__heure')).toContainText('en pause')
  await feuille.getByRole('button', { name: 'Supprimer' }).click()
  await expect(position(page)).toContainText('Moment 1 sur 1')

  await dialogue.getByRole('button', { name: 'Supprimer ce moment' }).click()
  await page.getByRole('dialog', { name: 'Supprimer ce moment ?' }).getByRole('button', { name: 'Supprimer' }).click()
  await expect(dialogue).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Votre profil' })).toBeVisible()
})

test('lecture automatique : 5 s par moment, puis fermeture après le dernier', async ({ page }) => {
  test.setTimeout(30_000)
  await ouvrirKim(page, 'nonvue')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(position(page)).toContainText('Moment 3 sur 3')
  await expect(visionneuse(page)).toHaveCount(0, { timeout: 8000 })
})

test('ma story : le « Vu » apparaît quand Kim regarde (Realtime), sans rouvrir', async ({ page }) => {
  await page.goto('/?demo-moments=nonvue,moi')
  await appuiLong(page, monAvatar(page))
  const dialogue = page.getByRole('dialog', { name: 'Tes moments' })
  await dialogue.locator('.visionneuse__bande').getByRole('button', { name: /pas encore vu$/ }).click()
  await page.keyboard.press(' ') // pause
  await expect(position(page)).toContainText('Moment 2 sur 2')
  const statut = dialogue.locator('.visionneuse__statut')
  await expect(statut).toHaveCount(0)
  await expect(dialogue.locator('.visionneuse__vignette-vu')).toHaveCount(1)

  await page.evaluate(() => window.__momentsVueKim('demo-profil-e2e-1')) // ton 2e moment
  await expect(statut).toBeVisible()
  await expect(statut.locator('svg')).toHaveCount(1)
  await expect(statut.locator('.sr-only')).toHaveText(/^Vu par Kim à \d\d:\d\d$/)
  await expect(dialogue.locator('.visionneuse__vignette-vu')).toHaveCount(2)
})
