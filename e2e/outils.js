// Profil local (mode sans Supabase) posé avant le chargement de l'app.
export async function connecterLocal(page, { prenom = 'Greg', langue = 'fr' } = {}) {
  await page.addInitScript(({ prenom, langue }) => {
    if (!localStorage.getItem('envies:profil')) {
      localStorage.setItem('envies:profil', JSON.stringify({
        id: 'profil-e2e', prenom, couple_id: 'couple-e2e', code_invitation: 'E2E000', phrase_perso: '', avatar_url: ''
      }))
    }
    localStorage.setItem('envies:langue', langue)
  }, { prenom, langue })
}

// Son avatar dans la barre (tap = Profil) : l'appui long ouvre sa story.
export const monAvatar = (page, nom = 'Votre profil') =>
  page.locator('.barre-moments').getByRole('button', { name: nom, exact: true }).first()

export async function appuiLong(page, cible, ms = 650) {
  const zone = await cible.boundingBox()
  await page.mouse.move(zone.x + zone.width / 2, zone.y + zone.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(ms)
  await page.mouse.up()
}
