import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { expect, test } from '@playwright/test'
import { appuiLong, connecterLocal, monAvatar } from './outils'

// Étape 9 (ACCEPTANCE §7) : hors ligne, accessibilité (axe-core), mise en
// page anglaise à 320 px et à 130 % de zoom. Mode local forcé (démo DEV).

const require = createRequire(import.meta.url)
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')
const photo = readFileSync(new URL('./fixtures/photo-1.jpg', import.meta.url))
const fichiers = (n) => Array.from({ length: n }, (_, i) => ({ name: `p${i}.jpg`, mimeType: 'image/jpeg', buffer: photo }))

/* ------------------------------------------------------------------ outils */

// Violations axe « serious » ou « critical » dans `selecteur`.
async function violationsGraves(page, selecteur) {
  // Les feuilles s'ouvrent en fondu : on attend la fin des animations finies
  // (les infinies, comme la barre de progression, sont ignorées).
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
    .map((a) => a.finished.catch(() => {}))))
  if (!(await page.evaluate(() => Boolean(window.axe)))) await page.addScriptTag({ content: axeSource })
  const resultats = await page.evaluate((sel) => window.axe.run(document.querySelector(sel), {
    resultTypes: ['violations'],
    rules: { region: { enabled: false } } // fragments d'écran, pas des pages
  }), selecteur)
  return resultats.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}) : ${v.nodes.map((n) => `${n.target.join(' ')} [${n.any[0]?.message || n.failureSummary}]`).join(', ')}`)
}

// Textes tronqués ou sortis de l'écran dans `selecteur` : un élément qui
// porte du texte et dont le contenu déborde (ellipse, overflow caché) ou qui
// dépasse du viewport horizontalement.
async function textesTronques(page, selecteur) {
  return page.evaluate((sel) => {
    const racine = document.querySelector(sel)
    if (!racine) return [`${sel} absent`]
    const largeur = window.innerWidth
    const fautes = []
    for (const el of racine.querySelectorAll('*')) {
      const texte = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim()
      if (!texte) continue
      const r = el.getBoundingClientRect()
      if (!r.width || !r.height) continue
      const style = getComputedStyle(el)
      if (style.visibility === 'hidden' || Number(style.opacity) === 0) continue
      if (style.clip === 'rect(0px, 0px, 0px, 0px)' || r.width <= 1) continue // .sr-only
      const coupe = (style.overflowX !== 'visible' || style.textOverflow === 'ellipsis') && el.scrollWidth > el.clientWidth + 1
      const coupeV = style.overflowY === 'hidden' && el.scrollHeight > el.clientHeight + 2
      const dehors = r.left < -1 || r.right > largeur + 1
      const deborde = !coupe && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 // chevauche ses voisins
      if (coupe || coupeV || dehors || deborde) {
        fautes.push(`« ${texte.slice(0, 40)} » (${coupe ? 'tronqué' : coupeV ? 'coupé en hauteur' : dehors ? 'hors écran' : 'déborde'})`)
      }
    }
    return fautes
  }, selecteur)
}

/* ----------------------------------------------------------------- hors ligne */

test.describe('hors ligne', () => {
  test.beforeEach(async ({ page }) => connecterLocal(page))

  test('visionneuse : pastille « Hors ligne », réaction et mot annoncés « partira à ton retour »', async ({ page, context }) => {
    await page.goto('/?demo-moments=nonvue')
    await page.getByRole('button', { name: /moments de Kim/ }).click()
    const dialogue = page.getByRole('dialog', { name: 'Moments de Kim' })
    await expect(dialogue).toBeVisible()
    await expect(dialogue.locator('.visionneuse__hors-ligne')).toHaveCount(0)

    await context.setOffline(true)
    await expect(dialogue.getByRole('status').filter({ hasText: 'Hors ligne' })).toBeVisible()

    await dialogue.getByRole('button', { name: 'Réagir 🔥' }).click()
    await expect(dialogue.locator('.visionneuse__toast')).toHaveText('🔥 Ta réponse partira à ton retour en ligne')

    await dialogue.getByRole('textbox').fill('Trop beau')
    await dialogue.getByRole('button', { name: 'Envoyer le mot' }).click()
    await expect(dialogue.locator('.visionneuse__toast')).toHaveText('Ta réponse partira à ton retour en ligne')

    await context.setOffline(false)
    await expect(dialogue.locator('.visionneuse__hors-ligne')).toHaveCount(0)
  })
})

/* ------------------------------------------------------------- axe-core */

test.describe('accessibilité (axe-core) : 0 violation grave ou critique', () => {
  test.beforeEach(async ({ page }) => connecterLocal(page))

  test('entrée, feuille Source, aperçu', async ({ page }) => {
    await page.goto('/?demo-moments=partielle,moi')
    expect(await violationsGraves(page, '.barre-moments')).toEqual([])
    await page.getByRole('button', { name: 'Ajouter un moment' }).click()
    await expect(page.getByRole('dialog', { name: 'Partager un moment' })).toBeVisible()
    expect(await violationsGraves(page, '.sheet')).toEqual([])
    await page.getByRole('dialog', { name: 'Partager un moment' }).getByTestId('moments-galerie').setInputFiles(fichiers(2))
    await expect(page.locator('.apercu')).toBeVisible()
    expect(await violationsGraves(page, '.apercu')).toEqual([])
  })

  test('visionneuse : story de Kim, puis la tienne', async ({ page }) => {
    await page.goto('/?demo-moments=nonvue,moi')
    await page.getByRole('button', { name: /moments de Kim/ }).click()
    await expect(page.getByRole('dialog', { name: 'Moments de Kim' })).toBeVisible()
    await page.keyboard.press(' ') // pause : l'écran reste stable pendant l'analyse
    expect(await violationsGraves(page, '.visionneuse')).toEqual([])
    await page.keyboard.press('Escape')
    await expect(page.locator('.visionneuse')).toHaveCount(0)

    await appuiLong(page, monAvatar(page))
    await expect(page.getByRole('dialog', { name: 'Tes moments' })).toBeVisible()
    await page.keyboard.press(' ')
    expect(await violationsGraves(page, '.visionneuse')).toEqual([])
  })

  test('Profil : carte du couple avec halos et « + Moment »', async ({ page }) => {
    await page.goto('/?demo-moments=partielle,moi')
    await monAvatar(page).click()
    await expect(page.locator('.couple-carte--moments')).toBeVisible()
    expect(await violationsGraves(page, '.couple-carte')).toEqual([])
  })

  test('calendrier : mois et détail du jour', async ({ page }) => {
    await page.goto('/?demo-moments=nonvue,archive')
    await page.locator('nav').getByRole('button', { name: /^To-do/ }).click()
    await page.getByRole('button', { name: 'Voir le calendrier' }).click()
    const feuille = page.locator('.sheet')
    await expect(feuille.locator('.calendrier__legende')).toBeVisible()
    expect(await violationsGraves(page, '.sheet')).toEqual([])
    await feuille.locator('.avec-moments').first().click()
    await expect(feuille.getByRole('button', { name: 'Retour au mois' })).toBeVisible()
    expect(await violationsGraves(page, '.sheet')).toEqual([])
  })
})

/* ------------------------------------------- anglais : 320 px et zoom 130 % */

// Zoom 130 % sur un écran de 320 px ≈ un viewport CSS de 246 px.
for (const largeur of [320, 246]) {
  test.describe(`anglais à ${largeur} px : aucun libellé tronqué`, () => {
    test.use({ viewport: { width: largeur, height: 640 } })
    test.beforeEach(async ({ page }) => connecterLocal(page, { langue: 'en' }))

    test('barre d’entrée, « Rien aujourd’hui », feuille Source, aperçu, bandeau', async ({ page, context }) => {
      await page.goto('/?demo-moments=aucune')
      expect(await textesTronques(page, '.barre-moments')).toEqual([])
      expect(await textesTronques(page, '.tabbar')).toEqual([])
      await expect(page.locator('nav').getByRole('button', { name: 'Assistant' })).toBeVisible()
      // La barre d'onglets ne décale plus l'app (sinon les feuilles sortent de l'écran).
      expect(await page.locator('.app').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
      await page.getByRole('button', { name: 'Kim, no moments today' }).click()
      const vide = page.getByRole('dialog', { name: 'Kim hasn’t shared anything today' })
      await expect(vide).toBeVisible()
      expect(await textesTronques(page, '.sheet')).toEqual([])
      await page.keyboard.press('Escape')
      await expect(vide).toHaveCount(0)

      await page.getByRole('button', { name: 'Add a moment' }).click()
      await expect(page.getByRole('dialog', { name: 'Share a moment' })).toBeVisible()
      expect(await textesTronques(page, '.sheet')).toEqual([])
      await page.getByRole('dialog', { name: 'Share a moment' }).getByTestId('moments-galerie').setInputFiles(fichiers(3))
      const apercu = page.locator('.apercu')
      await expect(apercu.getByRole('button', { name: 'Share all 3' })).toBeVisible()
      expect(await textesTronques(page, '.apercu')).toEqual([])

      await context.setOffline(true)
      await apercu.getByRole('button', { name: 'Share all 3' }).click()
      const bandeau = page.getByRole('status').filter({ hasText: 'Will send when you’re back online' })
      await expect(bandeau).toBeVisible()
      expect(await textesTronques(page, '.bandeau-envoi')).toEqual([])
      await context.setOffline(false)
      const succes = page.getByRole('status').filter({ hasText: '3 moments shared with Kim' })
      await expect(succes).toBeVisible()
      expect(await textesTronques(page, '.bandeau-envoi')).toEqual([])
    })

    test('visionneuse (Kim, hors ligne, puis la tienne)', async ({ page, context }) => {
      await page.goto('/?demo-moments=nonvue,moi')
      await page.getByRole('button', { name: /View Kim’s moments/ }).click()
      const kim = page.getByRole('dialog', { name: 'Kim’s moments' })
      await expect(kim).toBeVisible()
      await page.keyboard.press(' ')
      expect(await textesTronques(page, '.visionneuse')).toEqual([])
      await context.setOffline(true)
      await kim.getByRole('button', { name: 'React 🔥' }).click()
      await expect(kim.locator('.visionneuse__toast')).toContainText('Your reply will send when you’re back online')
      await expect(kim.locator('.visionneuse__hors-ligne')).toHaveText('Offline')
      expect(await textesTronques(page, '.visionneuse')).toEqual([])
      await context.setOffline(false)
      await page.keyboard.press('Escape')
      await expect(kim).toHaveCount(0)

      await appuiLong(page, monAvatar(page, 'Your profile'))
      await expect(page.getByRole('dialog', { name: 'Your moments' })).toBeVisible()
      await page.keyboard.press(' ')
      expect(await textesTronques(page, '.visionneuse')).toEqual([])
    })

    test('Profil : carte du couple', async ({ page }) => {
      await page.goto('/?demo-moments=partielle,moi')
      await monAvatar(page, 'Your profile').click()
      await expect(page.locator('.couple-carte--moments')).toBeVisible()
      expect(await textesTronques(page, '.couple-carte')).toEqual([])
    })

    test('calendrier : légende et détail du jour', async ({ page }) => {
      await page.goto('/?demo-moments=nonvue,archive')
      await page.locator('nav').getByRole('button', { name: /^To-do/ }).click()
      await page.getByRole('button', { name: 'View the calendar' }).click()
      const feuille = page.locator('.sheet')
      await expect(feuille.locator('.calendrier__legende')).toBeVisible()
      expect(await textesTronques(page, '.calendrier__legende')).toEqual([])
      await feuille.locator('.avec-moments').first().click()
      await expect(feuille.locator('.calendrier__sous-titre').first()).toBeVisible()
      expect(await textesTronques(page, '.sheet')).toEqual([])
    })
  })
}
