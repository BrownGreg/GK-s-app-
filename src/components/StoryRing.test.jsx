import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { StoryRing } from './StoryRing'

const cercles = (html) => [...html.matchAll(/<circle([^>]*)>/g)].map(([, attrs]) => attrs)
const OR = 'stroke="#D4AE5C"'
const VU = 'stroke="rgba(244, 239, 230, 0.38)"'

describe('StoryRing', () => {
  it('n = 3 dont 1 vu : 3 cercles, le premier en couleur « vu », les deux autres en or', () => {
    const c = cercles(renderToStaticMarkup(<StoryRing segments={[true, false, false]} />))
    expect(c).toHaveLength(3)
    expect(c[0]).toContain(VU)
    expect(c[1]).toContain(OR)
    expect(c[2]).toContain(OR)
    // 4 % d'espace entre segments, chacun décalé de son rang.
    expect(c[1]).toContain('stroke-dasharray="29.333 100"')
    expect(c[1]).toContain('stroke-dashoffset="-35.333"')
  })

  it('n ≥ 9 : un seul cercle plein', () => {
    const neuf = Array(9).fill(false)
    const c = cercles(renderToStaticMarkup(<StoryRing segments={neuf} plein />))
    expect(c).toHaveLength(1)
    expect(c[0]).toContain(OR)
    expect(c[0]).not.toContain('stroke-dasharray')
  })

  it('aucun moment : pas d’anneau', () => {
    expect(renderToStaticMarkup(<StoryRing segments={[]} />)).toBe('')
  })

  it('story vue : anneau crème à 38 % ; ta story : anneau crème plein', () => {
    expect(cercles(renderToStaticMarkup(<StoryRing segments={[true, true]} plein />))[0]).toContain(VU)
    expect(cercles(renderToStaticMarkup(<StoryRing variante="moi" />))[0]).toContain('stroke="#F4EFE6"')
  })

  it('envoi en cours : arc doré proportionnel', () => {
    const c = cercles(renderToStaticMarkup(<StoryRing progression={0.5} />))
    expect(c[1]).toContain('stroke-dasharray="50 100"')
  })

  it('reste décoratif pour les lecteurs d’écran', () => {
    expect(renderToStaticMarkup(<StoryRing segments={[false]} />)).toContain('aria-hidden="true"')
  })
})
