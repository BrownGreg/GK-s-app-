import { describe, expect, it } from 'vitest'
import { dessiner, dimensionsReduites, modeCamera, placesRestantes } from './preparerImage'
import { causeErreurCamera } from '../components/CameraMoments'

describe('préparation des images', () => {
  it('ramène le grand côté à 1600 px sans déformer ni agrandir', () => {
    expect(dimensionsReduites(4032, 3024)).toEqual({ largeur: 1600, hauteur: 1200 })
    expect(dimensionsReduites(1200, 2400)).toEqual({ largeur: 800, hauteur: 1600 })
    expect(dimensionsReduites(800, 600)).toEqual({ largeur: 800, hauteur: 600 })
    expect(dimensionsReduites(1600, 1200, 240)).toEqual({ largeur: 240, hauteur: 180 })
  })

  it('limite : 10 par lot, 30 actifs par personne', () => {
    expect(placesRestantes({ dansLeLot: 0, actifs: 0 })).toBe(10)
    expect(placesRestantes({ dansLeLot: 7, actifs: 0 })).toBe(3)
    expect(placesRestantes({ dansLeLot: 0, actifs: 25 })).toBe(5)
    expect(placesRestantes({ dansLeLot: 3, actifs: 25 })).toBe(2)
    expect(placesRestantes({ dansLeLot: 0, actifs: 30 })).toBe(0)
  })
})

describe('détection de la caméra (à l’exécution)', () => {
  const doc = (avecCapture) => ({ createElement: () => (avecCapture ? { capture: '' } : {}) })

  it('caméra en direct si getUserMedia existe', () => {
    expect(modeCamera({ navigator: { mediaDevices: { getUserMedia() {} } }, document: doc(true) })).toBe('direct')
  })

  it('sans mediaDevices : repli sur l’appareil photo natif (input capture)', () => {
    expect(modeCamera({ navigator: {}, document: doc(true) })).toBe('natif')
  })

  it('ni l’un ni l’autre : aucun', () => {
    expect(modeCamera({ navigator: {}, document: doc(false) })).toBe('aucun')
  })

  it('cause d’erreur selon err.name (SPEC §4b)', () => {
    expect(causeErreurCamera({ name: 'NotAllowedError' })).toBe('denied')
    expect(causeErreurCamera({ name: 'SecurityError' })).toBe('denied')
    expect(causeErreurCamera({ name: 'NotFoundError' })).toBe('none')
    expect(causeErreurCamera({ name: 'OverconstrainedError' })).toBe('none')
    expect(causeErreurCamera({ name: 'NotReadableError' })).toBe('busy')
  })
})

describe('selfie en miroir', () => {
  const ctxEspion = () => {
    const appels = []
    const ctx = new Proxy({}, { get: (_, nom) => (nom === 'appels' ? appels : (...a) => appels.push([nom, ...a])), set: () => true })
    return ctx
  }
  it('caméra avant : retournement horizontal avant de dessiner', () => {
    const ctx = ctxEspion()
    dessiner(ctx, 'video', 1080, 1920, true)
    expect(ctx.appels).toEqual([['translate', 1080, 0], ['scale', -1, 1], ['drawImage', 'video', 0, 0, 1080, 1920]])
  })
  it('caméra arrière et galerie : dessin tel quel', () => {
    const ctx = ctxEspion()
    dessiner(ctx, 'video', 1080, 1920)
    expect(ctx.appels).toEqual([['drawImage', 'video', 0, 0, 1080, 1920]])
  })
})
