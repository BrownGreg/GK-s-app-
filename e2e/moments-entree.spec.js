import { expect, test } from '@playwright/test'
import { appuiLong, connecterLocal, monAvatar } from './outils'

const ONGLETS = ['Carte', 'Listes', 'To-do', 'Envies', 'Demandes', 'Assistant']

async function boiteMinimale(locator) {
  const b = await locator.boundingBox()
  return Math.min(b.width, b.height)
}

test.beforeEach(async ({ page }) => connecterLocal(page))

test('chaque onglet porte « + », l’avatar de Kim et le sien, cibles ≥ 44 px', async ({ page }) => {
  await page.goto('/?demo-moments=partielle')
  for (const onglet of ONGLETS) {
    await page.locator('nav').getByRole('button', { name: new RegExp(`^${onglet}`) }).click()
    const ajouter = page.getByRole('button', { name: 'Ajouter un moment' })
    const kim = page.getByRole('button', { name: /moments de Kim/ })
    const moi = page.getByRole('button', { name: 'Votre profil' })
    for (const cible of [ajouter, kim, moi]) {
      await expect(cible, `${onglet}`).toBeVisible()
      expect(await boiteMinimale(cible), `${onglet}`).toBeGreaterThanOrEqual(44)
    }
  }
})

test('anneau partiel : 3 segments dont 1 vu ; libellé accessible', async ({ page }) => {
  await page.goto('/?demo-moments=partielle')
  const kim = page.getByRole('button', { name: 'Voir les moments de Kim, 2 non vus' })
  await expect(kim).toBeVisible()
  await expect(kim.locator('circle[data-vu="true"]')).toHaveCount(1)
  await expect(kim.locator('circle[data-vu="false"]')).toHaveCount(2)
})

test('à partir de 9 moments, l’anneau est plein', async ({ page }) => {
  await page.goto('/?demo-moments=plein')
  await expect(page.getByRole('button', { name: /moments de Kim/ }).locator('circle')).toHaveCount(1)
})

test('sans moment chez Kim : pas d’anneau, un tap ouvre « Rien aujourd’hui »', async ({ page }) => {
  await page.goto('/?demo-moments=aucune')
  const kim = page.getByRole('button', { name: 'Kim, aucun moment aujourd’hui' })
  await expect(kim.locator('circle')).toHaveCount(0)
  await kim.click()
  const feuille = page.getByRole('dialog', { name: 'Kim n’a encore rien partagé aujourd’hui' })
  await expect(feuille).toBeVisible()
  await expect(feuille.getByRole('button', { name: 'Lui faire signe' })).toBeVisible()
  await expect(feuille.getByRole('button', { name: 'Partager un moment' })).toBeVisible()
})

test('ta story active : anneau crème plein ; tap = Profil, appui long = ta story (OWN_AVATAR_TAP)', async ({ page }) => {
  await page.goto('/?demo-moments=vue,moi')
  const moi = monAvatar(page)
  await expect(moi.locator('circle[stroke="#F4EFE6"]')).toHaveCount(1)
  await appuiLong(page, moi)
  await expect(page.getByRole('dialog', { name: 'Tes moments' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Tes moments' })).toHaveCount(0)
  await moi.click()
  await expect(page.getByRole('region', { name: 'Moments du jour' })).toBeVisible() // le Profil
  await expect(page.locator('.visionneuse')).toHaveCount(0)
})

test('sans story active, l’appui long sur ton avatar ouvre simplement le Profil', async ({ page }) => {
  await page.goto('/?demo-moments=vue')
  await appuiLong(page, monAvatar(page))
  await expect(page.locator('.visionneuse')).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Moments du jour' })).toBeVisible()
})

test('le Profil (tap sur ton avatar) affiche « Moments du jour » ; ses cartes ouvrent les stories', async ({ page }) => {
  await page.goto('/?demo-moments=partielle,moi')
  await monAvatar(page).click()
  const section = page.getByRole('region', { name: 'Moments du jour' })
  await expect(section).toBeVisible()
  await expect(section.getByRole('button', { name: 'Voir les moments de Kim, 2 non vus' })).toContainText(/2 nouveaux moments · \d\d:\d\d/)
  await expect(section.getByRole('button', { name: 'Voir tes moments' })).toContainText('2 moments · 1 sur 2 vus')
  await section.getByRole('button', { name: 'Voir les moments de Kim, 2 non vus' }).click()
  // S'ouvre sur le premier moment non vu (le 2e).
  await expect(page.locator('.visionneuse [aria-live="polite"]')).toContainText('Moment 2 sur 3')
})
