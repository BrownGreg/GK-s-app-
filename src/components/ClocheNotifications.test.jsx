import { describe, expect, it } from 'vitest'
import { quandRelatif } from './ClocheNotifications'

const MAINTENANT = new Date('2026-12-14T12:00:00Z').getTime()
const ilYa = (s) => new Date(MAINTENANT - s * 1000).toISOString()

describe('quandRelatif', () => {
  it('en français : maintenant, minutes, heures, hier', () => {
    expect(quandRelatif(ilYa(10), 'fr', MAINTENANT)).toBe('maintenant')
    expect(quandRelatif(ilYa(5 * 60), 'fr', MAINTENANT)).toBe('il y a 5 minutes')
    expect(quandRelatif(ilYa(3 * 3600), 'fr', MAINTENANT)).toBe('il y a 3 heures')
    expect(quandRelatif(ilYa(26 * 3600), 'fr', MAINTENANT)).toBe('hier')
  })

  it('au-delà d’une semaine : la date', () => {
    expect(quandRelatif(ilYa(10 * 86400), 'fr', MAINTENANT)).toBe('4 déc.')
    expect(quandRelatif(ilYa(10 * 86400), 'en', MAINTENANT)).toBe('Dec 4')
  })
})
