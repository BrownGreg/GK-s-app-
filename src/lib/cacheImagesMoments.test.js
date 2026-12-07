import { describe, expect, it } from 'vitest'
import { cleSansJeton, estImageMoment, urlHorsLigne } from './cacheImagesMoments'

const base = 'https://abc.supabase.co/storage/v1'
const signee = (jeton) => `${base}/object/sign/stories/c/a/m1.jpg?token=${jeton}`

describe('cache des images Moments', () => {
  it('deux URL signées du même fichier partagent la même clé, sans jeton', () => {
    expect(cleSansJeton(signee('AAA'))).toBe(cleSansJeton(signee('BBB')))
    expect(cleSansJeton(signee('AAA'))).toBe(`${base}/object/sign/stories/c/a/m1.jpg`)
  })

  it('l’URL de repli hors ligne tombe sur cette clé', () => {
    expect(urlHorsLigne(`${base}/`, 'c/a/m1.jpg')).toBe(cleSansJeton(signee('ZZZ')))
  })

  it('ne vise que le bucket stories', () => {
    expect(estImageMoment(new URL(signee('x')))).toBe(true)
    expect(estImageMoment(new URL(`${base}/object/public/photos/x.jpg`))).toBe(false)
    expect(estImageMoment(new URL('https://basemaps.cartocdn.com/a.png'))).toBe(false)
  })
})
