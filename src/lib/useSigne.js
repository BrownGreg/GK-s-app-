import { useCallback, useState } from 'react'
import { jourLocal, store } from './store'

const CLE = 'envies:signe_le'

// « Lui faire signe » : une fois par jour (SPEC §9a), partagé entre le Profil
// et la feuille « Rien aujourd'hui ». Le jour d'envoi est gardé sur l'appareil.
export function useSigne(profil, t) {
  const [envoyeLe, setEnvoyeLe] = useState(() => localStorage.getItem(CLE))
  const signeEnvoye = envoyeLe === jourLocal()

  const envoyerSigne = useCallback(() => {
    if (localStorage.getItem(CLE) === jourLocal()) return
    store.envoyerNotification(t('notif_signe_titre'), t('notif_signe_corps', { prenom: profil.prenom }))
    const jour = jourLocal()
    localStorage.setItem(CLE, jour)
    setEnvoyeLe(jour)
  }, [profil, t])

  return { signeEnvoye, envoyerSigne }
}
