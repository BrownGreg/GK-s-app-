import { expect, test } from '@playwright/test'
import { connecterLocal } from './outils'

// Étape 8, côté app : tap sur la notification → la visionneuse s'ouvre sur
// la story de l'auteur (ACCEPTANCE §8.3). L'envoi (story-notify, anti-rafale)
// est couvert par pgTAP et par storiesRepo.integration.test.js.

test.beforeEach(async ({ page }) => connecterLocal(page))

test('?moments=<partenaire> ouvre la story de Kim au premier non vu, puis le paramètre disparaît', async ({ page }) => {
  await page.goto('/?demo-moments=partielle&moments=demo-partenaire')
  const story = page.getByRole('dialog', { name: 'Moments de Kim' })
  await expect(story).toBeVisible()
  await expect(story.locator('[aria-live="polite"]')).toContainText('Moment 2 sur 3')
  await expect.poll(() => new URL(page.url()).searchParams.has('moments')).toBe(false)
  expect(new URL(page.url()).searchParams.get('demo-moments')).toBe('partielle')
  await page.keyboard.press('Escape')
  await page.reload()
  await expect(page.getByRole('button', { name: /moments de Kim/ })).toBeVisible()
  await expect(story).toHaveCount(0) // pas de réouverture au rechargement
})

test('?moments=<moi> ouvre ta story ; un auteur inconnu ou sans story n’ouvre rien', async ({ page }) => {
  await page.goto('/?demo-moments=nonvue,moi&moments=profil-e2e')
  await expect(page.getByRole('dialog', { name: 'Tes moments' })).toBeVisible()

  await page.goto('/?demo-moments=aucune&moments=demo-partenaire')
  await expect(page.getByRole('button', { name: 'Ajouter un moment' })).toBeVisible()
  await page.waitForTimeout(500)
  await expect(page.locator('.visionneuse')).toHaveCount(0)
})

test('app déjà ouverte : le message du service worker ouvre la story sans recharger', async ({ page }) => {
  await page.goto('/?demo-moments=nonvue')
  await expect(page.getByRole('button', { name: /moments de Kim/ })).toBeVisible()
  await page.evaluate(() => { window.__meme = true })
  await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'moments:ouvrir', auteur: 'demo-partenaire' } })))
  await expect(page.getByRole('dialog', { name: 'Moments de Kim' })).toBeVisible()
  expect(await page.evaluate(() => window.__meme)).toBe(true)
})
