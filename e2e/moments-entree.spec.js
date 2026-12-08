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

const halo = (bouton) => bouton.locator('[data-halo]')

test('halo doré : un moment non vu sur 3 suffit ; libellé accessible porté par le bouton', async ({ page }) => {
  await page.goto('/?demo-moments=partielle')
  const kim = page.getByRole('button', { name: 'Voir les moments de Kim, 2 non vus' })
  await expect(kim).toBeVisible()
  await expect(halo(kim)).toHaveAttribute('data-halo', 'new')
  // Style déclaré : Chromium arrondit la bordure calculée au pixel physique.
  const style = await halo(kim).evaluate((el) => { const c = getComputedStyle(el); return [el.style.borderWidth || el.style.borderTopWidth, c.borderTopColor, c.boxShadow] })
  expect(style[0]).toBe('2.5px')
  expect(style[1]).toBe('rgb(212, 174, 92)')
  expect(style[2]).toContain('12px')
  await expect(kim.locator('circle')).toHaveCount(0) // plus de segments
})

test('halo gris : tout vu (même avec 9 moments), sans lueur ni animation', async ({ page }) => {
  for (const etat of ['vue', 'plein']) {
    await page.goto(`/?demo-moments=${etat}`)
    const kim = page.getByRole('button', { name: /moments de Kim/ })
    if (etat === 'plein') { await expect(halo(kim)).toHaveAttribute('data-halo', 'new'); continue }
    await expect(halo(kim)).toHaveAttribute('data-halo', 'seen')
    const [bord, couleur, ombre, anim] = await halo(kim).evaluate((el) => { const c = getComputedStyle(el); return [c.borderTopWidth, c.borderTopColor, c.boxShadow, c.animationName] })
    expect([bord, couleur, ombre, anim]).toEqual(['2px', 'rgb(138, 147, 163)', 'none', 'none'])
  }
})

test('sans moment chez Kim : pas d’anneau, un tap ouvre « Rien aujourd’hui »', async ({ page }) => {
  await page.goto('/?demo-moments=aucune')
  const kim = page.getByRole('button', { name: 'Kim, aucun moment aujourd’hui' })
  await expect(halo(kim)).toHaveCount(0)
  await kim.click()
  const feuille = page.getByRole('dialog', { name: 'Kim n’a encore rien partagé aujourd’hui' })
  await expect(feuille).toBeVisible()
  await expect(feuille.getByRole('button', { name: 'Lui faire signe' })).toBeVisible()
  await expect(feuille.getByRole('button', { name: 'Partager un moment' })).toBeVisible()
})

test('ta story active : halo gris ; tap = Profil, appui long = ta story (OWN_AVATAR_TAP)', async ({ page }) => {
  await page.goto('/?demo-moments=vue,moi')
  const moi = monAvatar(page)
  await expect(halo(moi)).toHaveAttribute('data-halo', 'seen')
  await appuiLong(page, moi)
  await expect(page.getByRole('dialog', { name: 'Tes moments' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Tes moments' })).toHaveCount(0)
  await moi.click()
  await expect(page.locator('.couple-carte')).toBeVisible() // le Profil
  await expect(page.locator('.visionneuse')).toHaveCount(0)
})

test('sans story active, l’appui long sur ton avatar ouvre simplement le Profil', async ({ page }) => {
  await page.goto('/?demo-moments=vue')
  await appuiLong(page, monAvatar(page))
  await expect(page.locator('.visionneuse')).toHaveCount(0)
  await expect(page.locator('.couple-carte')).toBeVisible()
})

test('Profil : plus de « Moments du jour » ; les photos du couple portent le halo et ouvrent les stories', async ({ page }) => {
  await page.goto('/?demo-moments=partielle,moi')
  await monAvatar(page).click()
  const carte = page.locator('.couple-carte')
  await expect(carte).toBeVisible()
  await expect(page.getByRole('region', { name: 'Moments du jour' })).toHaveCount(0)
  await expect(page.getByText('Moments du jour')).toHaveCount(0)

  const kim = carte.getByRole('button', { name: 'Voir les moments de Kim, 2 non vus' })
  const moi = carte.getByRole('button', { name: 'Voir tes moments' })
  // Prénom et sous-texte sous la photo, hors du bouton (nom accessible inchangé).
  await expect(carte.locator('.couple-carte__autre')).toContainText('Kimnouveau')
  await expect(carte.locator('.couple-carte__moi')).toContainText('Toien ligne')
  await expect(kim).toHaveText('K')
  // Sur crème : or #A68026, gris #8A8F99. Photos de 58 px, séparées de 28 px.
  expect(await halo(kim).evaluate((el) => getComputedStyle(el).borderTopColor)).toBe('rgb(166, 128, 38)')
  expect(await halo(moi).evaluate((el) => getComputedStyle(el).borderTopColor)).toBe('rgb(138, 143, 153)')
  const [bk, bm] = [await kim.locator('.avatar-story__visage').boundingBox(), await moi.locator('.avatar-story__visage').boundingBox()]
  expect(Math.round(bk.width)).toBe(58)
  expect(bk.x - (bm.x + bm.width)).toBeGreaterThan(28) // pas de chevauchement
  for (const b of [kim, moi]) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44)

  await expect(carte.getByRole('button', { name: 'Moment', exact: true })).toBeVisible()
  await kim.click()
  // S'ouvre sur le premier moment non vu (le 2e).
  await expect(page.locator('.visionneuse [aria-live="polite"]')).toContainText('Moment 2 sur 3')
})

test('Profil : « + Moment » ouvre la feuille Source ; ✎ change toujours la photo de profil', async ({ page }) => {
  await page.goto('/?demo-moments=vue')
  await monAvatar(page).click()
  const carte = page.locator('.couple-carte')
  await expect(carte.getByLabel('Changer ta photo de profil')).toHaveCount(1)
  expect(await boiteMinimale(carte.locator('.couple-carte__changer'))).toBeGreaterThanOrEqual(44)
  await carte.getByRole('button', { name: 'Moment', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Partager un moment' })).toBeVisible()
})
