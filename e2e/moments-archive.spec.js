import { expect, test } from '@playwright/test'
import { connecterLocal } from './outils'

// ACCEPTANCE §5, en mode local forcé. La démo « archive » range, il y a
// 2 jours : 2 moments de Kim (08:00, 14:15 ; le 1er avec ta réaction 🔥 et
// ton mot) et 1 à toi (09:00, vu et aimé par Kim).

const ilYaDeuxJours = () => { const d = new Date(); d.setDate(d.getDate() - 2); return d }
const jourIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const libelleJour = (d) => d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })

test.beforeEach(async ({ page }) => {
  await connecterLocal(page)
  // Un message du jour à toi, le même jour que les moments archivés.
  const jour = jourIso(ilYaDeuxJours())
  await page.addInitScript((jour) => {
    localStorage.setItem('envies:messages_jour', JSON.stringify([{
      id: 'msg-e2e', auteur: 'profil-e2e', jour, texte: 'Pense au pain', maj_le: `${jour}T08:00:00Z`,
      versions: [{ texte: 'Pense au pain', cree_le: `${jour}T08:00:00Z` }], reactions: []
    }]))
  }, jour)
})

async function ouvrirCalendrier(page) {
  await page.goto('/?demo-moments=nonvue,archive')
  await page.locator('nav').getByRole('button', { name: /^To-do/ }).click()
  await page.getByRole('button', { name: 'Voir le calendrier' }).click()
  const feuille = page.locator('.sheet')
  await expect(feuille.locator('.calendrier__grille').nth(1)).toBeVisible()
  const d = ilYaDeuxJours()
  if (d.getMonth() !== new Date().getMonth()) await feuille.getByRole('button', { name: 'Mois précédent' }).click()
  return feuille
}

test('calendrier : anneau les jours à moments, point les jours à message, les deux coexistent ; légende', async ({ page }) => {
  const feuille = await ouvrirCalendrier(page)
  const d = ilYaDeuxJours()
  const jour = feuille.getByRole('button', { name: `${libelleJour(d)}, Moments, Message du jour` })
  await expect(jour).toBeVisible()
  await expect(jour).toHaveClass(/avec-moments/)
  await expect(jour).toHaveClass(/avec-message/)
  const ringColor = await jour.evaluate((el) => getComputedStyle(el, '::before').borderTopColor)
  expect(ringColor).toBe('rgb(142, 106, 34)') // #8E6A22

  const veille = new Date(d); veille.setDate(d.getDate() - 1)
  if (veille.getMonth() === d.getMonth()) {
    await expect(feuille.getByRole('button', { name: libelleJour(veille), exact: true })).not.toHaveClass(/avec-moments/)
  }
  const legende = feuille.locator('.calendrier__legende')
  for (const texte of ['Envies', 'Message du jour', 'Moments', 'Aujourd’hui']) await expect(legende).toContainText(texte)
})

test('détail du jour : message, puis moments de Kim, puis les tiens, triés par heure ; retour au mois', async ({ page }) => {
  const feuille = await ouvrirCalendrier(page)
  const d = ilYaDeuxJours()
  await feuille.getByRole('button', { name: new RegExp(`^${libelleJour(d)},`) }).click()
  const titre = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
  await expect(feuille.getByRole('heading', { level: 2 })).toHaveText(titre[0].toUpperCase() + titre.slice(1)) // « Samedi 5 décembre »

  await expect(feuille.locator('.calendrier__sous-titre')).toHaveText(['Messages du jour', 'Moments de Kim · 2', 'Tes moments · 1'])
  await expect(feuille.getByText('Pense au pain')).toBeVisible()
  const grilles = feuille.locator('.calendrier__moments')
  const kim = await grilles.nth(0).getByRole('button').evaluateAll((b) => b.map((x) => x.getAttribute('aria-label')))
  expect(kim).toEqual(['Moment de 08:00', 'Moment de 14:15'])
  await expect(grilles.nth(1).getByRole('button')).toHaveAccessibleName('Moment de 09:00, vu par Kim')
  await expect(grilles.nth(1).locator('.visionneuse__vignette-vu')).toHaveCount(1)
  await expect(grilles.nth(0).locator('.visionneuse__vignette-vu')).toHaveCount(0) // ceux de Kim : pas de pastille

  await feuille.getByRole('button', { name: 'Retour au mois' }).click()
  await expect(feuille.locator('.calendrier__legende')).toBeVisible()
})

test('visionneuse archive : réactions et mots en lecture seule, ni saisie ni suppression ; Échap revient au jour', async ({ page }) => {
  const feuille = await ouvrirCalendrier(page)
  await feuille.getByRole('button', { name: new RegExp(`^${libelleJour(ilYaDeuxJours())},`) }).click()

  await feuille.getByRole('button', { name: 'Moment de 08:00' }).click()
  const kim = page.getByRole('dialog', { name: 'Moments de Kim' })
  await expect(kim).toBeVisible()
  await expect(kim.locator('[aria-live="polite"]')).toContainText('Moment 1 sur 2, 08:00')
  await expect(kim.getByText('🔥 Tu as réagi')).toBeVisible()
  await expect(kim.locator('.visionneuse__bulle')).toContainText('Garde-m’en un !')
  await expect(kim.locator('.visionneuse__bulle-meta')).toContainText(/^Toi · \d\d:\d\d$/)
  await expect(kim.getByRole('textbox')).toHaveCount(0)
  await expect(kim.getByRole('button', { name: /^Réagir/ })).toHaveCount(0)
  await expect(kim.getByRole('button', { name: 'Supprimer ce moment' })).toHaveCount(0)
  await page.keyboard.press('ArrowRight')
  await expect(kim.locator('[aria-live="polite"]')).toContainText('Moment 2 sur 2, 14:15')

  await page.keyboard.press('Escape')
  await expect(kim).toHaveCount(0)
  await expect(feuille.getByRole('button', { name: 'Retour au mois' })).toBeVisible() // la feuille reste

  await feuille.getByRole('button', { name: 'Moment de 09:00, vu par Kim' }).click()
  const moi = page.getByRole('dialog', { name: 'Tes moments' })
  await expect(moi.getByText('❤️ Kim a réagi')).toBeVisible()
  await expect(moi.locator('.visionneuse__statut')).toContainText(/Vu par Kim à \d\d:\d\d/)
  await expect(moi.getByRole('button', { name: 'Supprimer ce moment' })).toHaveCount(0)
  await expect(moi.locator('.visionneuse__bande')).toHaveCount(0)
})

test('aujourd’hui : les moments encore dans le fil sont aussi rangés au jour du calendrier', async ({ page }) => {
  await page.goto('/?demo-moments=nonvue')
  await page.locator('nav').getByRole('button', { name: /^To-do/ }).click()
  await page.getByRole('button', { name: 'Voir le calendrier' }).click()
  const feuille = page.locator('.sheet')
  await feuille.getByRole('button', { name: new RegExp(`^${libelleJour(new Date())}, Aujourd’hui, Moments`) }).click()
  await expect(feuille.locator('.calendrier__sous-titre')).toContainText(['Moments de Kim · 3'])
})

test('Messages du jour : les mots sur les moments y figurent, dans l’ordre, et rouvrent le bon moment (wireframe 6b)', async ({ page }) => {
  const feuille = await ouvrirCalendrier(page)
  await feuille.getByRole('button', { name: new RegExp(`^${libelleJour(ilYaDeuxJours())},`) }).click()
  const messages = feuille.locator('.calendrier__messages')
  await expect(messages.locator('.message-historique')).toHaveCount(3) // message du jour + 2 mots
  const mots = messages.locator('.mot-moment')
  await expect(mots.nth(0)).toContainText('Toi')
  await expect(mots.nth(0)).toContainText('Garde-m’en un !')
  await expect(mots.nth(1)).toContainText('Kim')
  await expect(mots.nth(1)).toContainText('Quelle lumière !')

  await mots.nth(0).getByRole('button', { name: 'Sur le moment de Kim de 08:00' }).click()
  const kim = page.getByRole('dialog', { name: 'Moments de Kim' })
  await expect(kim.locator('[aria-live="polite"]')).toContainText('Moment 1 sur 2, 08:00')
  await page.keyboard.press('Escape')
  await expect(kim).toHaveCount(0)

  await mots.nth(1).getByRole('button', { name: 'Sur ton moment de 09:00' }).click()
  await expect(page.getByRole('dialog', { name: 'Tes moments' })).toBeVisible()
})
