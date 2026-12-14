import { useCallback, useEffect, useState } from 'react'
import { store } from './store'

// Cloche de l'en-tête : dernières notifications reçues et nombre de non lues.
// Rechargées en temps réel et au retour sur l'app (le temps réel peut avoir
// décroché pendant que le téléphone dormait).
export function useNotifications(actif) {
  const [liste, setListe] = useState([])

  const recharger = useCallback(async () => {
    try { setListe(await store.listerNotifications()) } catch { /* migration absente ou hors ligne : cloche vide */ }
  }, [])

  useEffect(() => {
    if (!actif) { setListe([]); return }
    recharger()
    const auRetour = () => { if (document.visibilityState === 'visible') recharger() }
    document.addEventListener('visibilitychange', auRetour)
    const arreter = store.ecouterNotifications(recharger)
    return () => { document.removeEventListener('visibilitychange', auRetour); arreter() }
  }, [actif, recharger])

  // Optimiste : la pastille s'éteint tout de suite.
  const toutMarquerLu = useCallback(() => {
    const maintenant = new Date().toISOString()
    setListe((l) => (l.some((n) => !n.lue_le) ? l.map((n) => (n.lue_le ? n : { ...n, lue_le: maintenant })) : l))
    store.marquerNotificationsLues().catch(recharger)
  }, [recharger])

  return { liste, nonLues: liste.filter((n) => !n.lue_le).length, toutMarquerLu }
}
