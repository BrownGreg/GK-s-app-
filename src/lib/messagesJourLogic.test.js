import { describe, expect, it } from 'vitest'
import { aEteEcrit, avecReaction, messageDe, messagesParJour, prochaineReaction, reactionDe } from './messagesJourLogic'

const moi = 'moi'
const toi = 'toi'

const message = (patch = {}) => ({
  id: 'm1', auteur: toi, jour: '2026-12-07', texte: 'coucou',
  versions: [{ texte: 'coucou', cree_le: '2026-12-07T08:00:00Z' }], reactions: [], ...patch
})

describe('messages du jour', () => {
  it('retrouve le message d’une personne pour un jour donné', () => {
    const liste = [message(), message({ id: 'm2', auteur: moi })]
    expect(messageDe(liste, moi, '2026-12-07').id).toBe('m2')
    expect(messageDe(liste, moi, '2026-12-08')).toBeNull()
  })

  it('cache un message jamais écrit mais garde un message retiré', () => {
    expect(aEteEcrit(message({ texte: '', versions: [{ texte: '' }] }))).toBe(false)
    expect(aEteEcrit(message({ texte: '', versions: [{ texte: 'oups' }, { texte: '' }] }))).toBe(true)
  })

  it('regroupe les messages visibles par jour', () => {
    const parJour = messagesParJour([
      message(),
      message({ id: 'm2', jour: '2026-12-06' }),
      message({ id: 'm3', jour: '2026-12-05', texte: '', versions: [] })
    ])
    expect(Object.keys(parJour).sort()).toEqual(['2026-12-06', '2026-12-07'])
  })

  it('une seule réaction par personne, remplaçable et retirable', () => {
    let m = avecReaction(message(), moi, '❤️')
    expect(reactionDe(m, moi)).toBe('❤️')
    m = avecReaction(m, moi, '😂')
    expect(m.reactions).toEqual([{ profil_id: moi, emoji: '😂' }])
    expect(prochaineReaction(m, moi, '😂')).toBeNull()
    expect(prochaineReaction(m, moi, '❤️')).toBe('❤️')
    expect(avecReaction(m, moi, null).reactions).toEqual([])
  })
})
