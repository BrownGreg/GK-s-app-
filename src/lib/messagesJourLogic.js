// Logique pure des messages du jour (sans React ni Supabase), testée à part.

// Le cœur d'abord : c'est la réaction en un tap (et au double-tap).
export const EMOJIS_REACTION = ['❤️', '😂', '😮', '🥹', '😘', '🔥', '👏', '😢']

export function messageDe(messages, auteurId, jour) {
  return messages.find((m) => m.auteur === auteurId && m.jour === jour) || null
}

export function reactionDe(message, profilId) {
  return message?.reactions?.find((r) => r.profil_id === profilId)?.emoji || null
}

// Un message dont toutes les versions sont vides n'a jamais rien dit : on ne
// le montre pas. Retiré après avoir été écrit, il reste visible (historique).
export function aEteEcrit(message) {
  return !!message && (message.texte !== '' || (message.versions || []).some((v) => v.texte !== ''))
}

// { 'AAAA-MM-JJ': [messages visibles du jour] }
export function messagesParJour(messages) {
  const parJour = {}
  messages.filter(aEteEcrit).forEach((m) => {
    if (!parJour[m.jour]) parJour[m.jour] = []
    parJour[m.jour].push(m)
  })
  return parJour
}

// Applique (ou retire, si emoji est null) la réaction de profilId : une seule
// réaction par personne, comme sur Instagram.
export function avecReaction(message, profilId, emoji) {
  const autres = (message.reactions || []).filter((r) => r.profil_id !== profilId)
  return { ...message, reactions: emoji ? [...autres, { profil_id: profilId, emoji }] : autres }
}

// Toucher la réaction déjà posée la retire ; une autre la remplace.
export function prochaineReaction(message, profilId, emoji) {
  return reactionDe(message, profilId) === emoji ? null : emoji
}
