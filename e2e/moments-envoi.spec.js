import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { appuiLong, connecterLocal, monAvatar } from './outils'

const photo = readFileSync(new URL('./fixtures/photo-1.jpg', import.meta.url))
const fichiers = (n) => Array.from({ length: n }, (_, i) => ({ name: `p${i}.jpg`, mimeType: 'image/jpeg', buffer: photo }))

test.beforeEach(async ({ page }) => connecterLocal(page))

async function apercuDe(page, n) {
  await page.getByRole('button', { name: 'Ajouter un moment' }).click()
  await page.getByRole('dialog', { name: 'Partager un moment' }).getByTestId('moments-galerie').setInputFiles(fichiers(n))
  const apercu = page.locator('.apercu')
  await expect(apercu).toBeVisible()
  return apercu
}

test('aperçu : « 1 / 3 », 3 vignettes ; Retirer puis Annuler ; retirer la dernière ramène à la Source', async ({ page }) => {
  await page.goto('/?demo-moments=nonvue')
  const apercu = await apercuDe(page, 3)
  await expect(apercu.locator('.camera__pastille')).toHaveText('1 / 3')
  await expect(apercu.locator('.apercu__vignette img')).toHaveCount(3)
  // L'image s'affiche vraiment (URL blob valide, même en StrictMode).
  await expect.poll(() => apercu.locator('.apercu__photo').evaluate((img) => img.complete && img.naturalWidth)).toBeGreaterThan(0)
  await expect(apercu.getByRole('button', { name: 'Partager les 3' })).toBeVisible()

  await apercu.getByRole('button', { name: 'Retirer' }).click()
  await expect(apercu.locator('.camera__pastille')).toHaveText('1 / 2')
  await expect(apercu.getByText('Photo retirée')).toBeVisible()
  await apercu.getByRole('button', { name: 'Annuler' }).click()
  await expect(apercu.locator('.camera__pastille')).toHaveText('1 / 3')

  for (let i = 0; i < 3; i++) await apercu.getByRole('button', { name: 'Retirer' }).click()
  await expect(apercu).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: 'Partager un moment' })).toBeVisible()
})

test('légende : 80 graphèmes, compteur exact avec les emojis', async ({ page }) => {
  await page.goto('/')
  const apercu = await apercuDe(page, 1)
  const champ = apercu.getByLabel('Légende (facultative)')
  await champ.fill('Le marché 👨‍👩‍👧')
  await expect(apercu.locator('#apercu-compteur')).toHaveText('11/80')
  await champ.fill('x'.repeat(95))
  await expect(champ).toHaveValue('x'.repeat(80))
  await expect(apercu.locator('#apercu-compteur')).toHaveText('80/80')
})

test('Partager : retour immédiat, bandeau d’envoi puis succès, anneau crème sur ton avatar', async ({ page }) => {
  await page.goto('/?demo-moments=nonvue')
  const apercu = await apercuDe(page, 3)
  await apercu.getByLabel('Légende (facultative)').fill('Le marché ce matin')
  const t0 = Date.now()
  await apercu.getByRole('button', { name: 'Partager les 3' }).click()
  await expect(apercu).toHaveCount(0)
  expect(Date.now() - t0).toBeLessThan(300)
  const succes = page.getByRole('status').filter({ hasText: '3 moments partagés avec Kim' })
  await expect(succes).toBeVisible()
  await expect(succes).toContainText(/Visibles jusqu’à demain \d\d:\d\d/)
  await expect(monAvatar(page).locator('[data-halo]')).toHaveAttribute('data-halo', 'seen')
  await expect(succes).toHaveCount(0, { timeout: 6000 }) // se ferme seul après 4 s
})

test('succès : « Voir » ouvre ta story, dans l’ordre du lot, avec la légende', async ({ page }) => {
  await page.goto('/?demo-moments=nonvue')
  const apercu = await apercuDe(page, 2)
  await apercu.getByLabel('Légende (facultative)').fill('Le marché ce matin')
  await apercu.getByRole('button', { name: 'Partager les 2' }).click()
  await page.getByRole('status').filter({ hasText: '2 moments partagés avec Kim' }).getByRole('button', { name: 'Voir' }).click()
  const story = page.getByRole('dialog', { name: 'Tes moments' })
  await expect(story.locator('[aria-live="polite"]')).toContainText('Moment 1 sur 2')
  await expect(story.locator('.visionneuse__legende')).toHaveText('Le marché ce matin')
  await expect(story.locator('.visionneuse__statut')).toHaveCount(0) // pas encore vu : rien
})

test('hors ligne : « Sera envoyé à ton retour », envoi au retour du réseau', async ({ page, context }) => {
  await page.goto('/?demo-moments=nonvue')
  const apercu = await apercuDe(page, 2)
  await context.setOffline(true)
  await apercu.getByRole('button', { name: 'Partager les 2' }).click()
  await expect(page.getByText('Sera envoyé à ton retour en ligne')).toBeVisible()
  await context.setOffline(false)
  await expect(page.getByRole('status').filter({ hasText: '2 moments partagés avec Kim' })).toBeVisible()
})

test('reprise après rechargement : la file en IndexedDB repart seule', async ({ page }) => {
  await page.goto('/?demo-moments=nonvue')
  await page.evaluate(() => { window.__momentsPanne = true })
  await (await apercuDe(page, 2)).getByRole('button', { name: 'Partager les 2' }).click()
  await expect(page.getByText('Envoi des moments…')).toBeVisible()
  await page.reload() // la panne (variable de page) disparaît, la file reste
  await expect(page.getByRole('status').filter({ hasText: '2 moments partagés avec Kim' })).toBeVisible({ timeout: 10_000 })
})

test('échec réseau : bandeau d’alerte et pastille « ! », Réessayer mène au succès', async ({ page }) => {
  test.setTimeout(45_000)
  await page.goto('/?demo-moments=nonvue')
  await page.evaluate(() => { window.__momentsPanne = true })
  const apercu = await apercuDe(page, 2)
  await apercu.getByRole('button', { name: 'Partager les 2' }).click()
  const alerte = page.getByRole('alert')
  await expect(alerte).toContainText('2 moments non envoyés', { timeout: 20_000 }) // 2 s + 4 s + 8 s
  await expect(alerte).toContainText('Ils sont gardés sur ton téléphone')
  await expect(page.locator('.avatar-story__echec')).toHaveText('!')

  await page.evaluate(() => { window.__momentsPanne = false })
  await alerte.getByRole('button', { name: 'Réessayer' }).click()
  await expect(page.getByRole('status').filter({ hasText: '2 moments partagés avec Kim' })).toBeVisible()
  await expect(page.locator('.avatar-story__echec')).toHaveCount(0)
})

test('échec : « Voir » rouvre l’aperçu du lot pour retirer une photo', async ({ page }) => {
  test.setTimeout(45_000)
  await page.goto('/?demo-moments=nonvue')
  await page.evaluate(() => { window.__momentsPanne = true })
  await (await apercuDe(page, 2)).getByRole('button', { name: 'Partager les 2' }).click()
  const alerte = page.getByRole('alert')
  await expect(alerte).toBeVisible({ timeout: 20_000 })
  await alerte.getByRole('button', { name: 'Voir' }).click()
  const apercu = page.locator('.apercu')
  await expect(apercu.locator('.camera__pastille')).toHaveText('1 / 2')
  await apercu.getByRole('button', { name: 'Retirer' }).click()
  await page.evaluate(() => { window.__momentsPanne = false })
  await apercu.getByRole('button', { name: 'Réessayer' }).click()
  await expect(page.getByRole('status').filter({ hasText: '1 moment partagé avec Kim' })).toBeVisible()
})
