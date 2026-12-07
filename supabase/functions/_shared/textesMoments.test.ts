import { describe, expect, it } from 'vitest'
import { texteNotification } from './textesMoments'

describe('texte de la notification Moments', () => {
  it('singulier, pluriel, langue du destinataire, français par défaut', () => {
    expect(texteNotification('fr', 'Grégory', 1)).toBe('Grégory a partagé un moment')
    expect(texteNotification('fr', 'Grégory', 3)).toBe('Grégory a partagé 3 moments')
    expect(texteNotification('en', 'Kim', 2)).toBe('Kim shared 2 moments')
    expect(texteNotification('de', 'Kim', 1)).toBe('Kim a partagé un moment')
  })
})
