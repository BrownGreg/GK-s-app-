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
