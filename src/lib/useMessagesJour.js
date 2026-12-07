import { useCallback, useEffect, useState } from 'react'
import { store } from './store'
import { avecReaction, prochaineReaction } from './messagesJourLogic'

// Messages du jour entre deux dates (AAAA-MM-JJ), tenus à jour en temps réel.
// `reagir` est optimiste et prévient l'auteur·e du message par notification.
export function useMessagesJour(debut, fin, { actif = true, profil, t } = {}) {
  const [messages, setMessages] = useState([])

  const recharger = useCallback(async () => {
    try { setMessages(await store.listerMessagesJour(debut, fin)) } catch { /* pas critique, on retentera */ }
  }, [debut, fin])

  useEffect(() => {
    if (!actif) return
    recharger()
    return store.ecouterMessagesJour(recharger)
  }, [actif, recharger])

  const reagir = useCallback(async (message, emoji) => {
    const nouvelle = prochaineReaction(message, profil.id, emoji)
    setMessages((liste) => liste.map((m) => (m.id === message.id ? avecReaction(m, profil.id, nouvelle) : m)))
    try {
      await store.reagirMessageJour(message.id, nouvelle)
      if (nouvelle && message.auteur !== profil.id) {
        store.envoyerNotification(
          t('notif_reaction_titre', { prenom: profil.prenom }),
          t('notif_reaction_corps', { emoji: nouvelle, texte: message.texte }),
          `reaction-${message.id}`
        )
      }
    } catch {
      recharger()
    }
  }, [profil, t, recharger])

  return { messages, setMessages, recharger, reagir }
}
