import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { StoryHalo } from './StoryHalo'
import { etatAnneau, etatHalo } from '../lib/storiesLogic'

const html = (props) => renderToStaticMarkup(<StoryHalo {...props} />)

describe('StoryHalo', () => {
  it('new : bordure or 2,5 px et lueur douce', () => {
    const h = html({ etat: 'new' })
    expect(h).toContain('data-halo="new"')
    expect(h).toContain('border:2.5px solid #D4AE5C')
    expect(h).toContain('box-shadow:0 0 12px 1px rgba(212, 174, 92, 0.55)')
  })

  it('seen : bordure grise 2 px, sans lueur', () => {
    const h = html({ etat: 'seen' })
    expect(h).toContain('border:2px solid #8A93A3')
    expect(h).not.toContain('box-shadow')
  })

  it('none : rien', () => {
    expect(html({ etat: 'none' })).toBe('')
  })

  it('sur fond crème : or #A68026 et gris #8A8F99', () => {
    expect(html({ etat: 'new', fond: 'creme' })).toContain('border:2.5px solid #A68026')
    expect(html({ etat: 'new', fond: 'creme' })).toContain('rgba(166, 128, 38, 0.45)')
    expect(html({ etat: 'seen', fond: 'creme' })).toContain('border:2px solid #8A8F99')
  })

  it('envoi en cours : arc doré proportionnel, prioritaire sur le halo', () => {
    const h = html({ etat: 'seen', progression: 0.5 })
    expect(h).toContain('stroke-dasharray="50 100"')
    expect(h).not.toContain('data-halo')
  })

  it('reste décoratif, sans animation', () => {
    expect(html({ etat: 'new' })).toContain('aria-hidden="true"')
    expect(html({ etat: 'new' })).not.toMatch(/animation|transition/)
  })
})

describe('état du halo', () => {
  const moment = (id, vues = []) => ({ id, author_id: 'kim', posted_at: '2026-12-07T10:00:00Z', taken_at: '2026-12-07T10:00:00Z', position: 0, vues })
  const vu = [{ profil_id: 'moi', seen_at: '2026-12-07T11:00:00Z' }]

  it('un moment non vu sur 3 donne « new »', () => {
    expect(etatHalo(etatAnneau([moment('a', vu), moment('b', vu), moment('c')], 'moi'))).toBe('new')
  })
  it('tous vus : « seen » ; rien en ligne : « none »', () => {
    expect(etatHalo(etatAnneau([moment('a', vu), moment('b', vu)], 'moi'))).toBe('seen')
    expect(etatHalo(etatAnneau([], 'moi'))).toBe('none')
  })
  it('ses propres moments en ligne : « seen », même non vus par l’autre', () => {
    expect(etatHalo(etatAnneau([moment('a')], 'kim'), { proprietaire: true })).toBe('seen')
  })
})
