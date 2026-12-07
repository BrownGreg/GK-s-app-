import { describe, expect, it } from 'vitest'
import { jourLocal } from './store'
import { avecReaction, prochaineReaction, reactionDe } from './messagesJourLogic'
import {
  EMOJIS_MOMENTS, avecVue, cheminStorage, delaiProchaineExpiration, estActif, etatAnneau, filtrerActifs,
  heureAffichee, indexPremierNonVu, momentsDe, momentsParJour, motsSurMoments, normaliserMoment, vuParPartenaireLe
} from './storiesLogic'

const moi = 'moi'
const kim = 'kim'
const H = 60 * 60 * 1000
const maintenant = new Date('2026-12-07T12:00:00Z')
const ilYa = (ms) => new Date(maintenant.getTime() - ms).toISOString()

const moment = (patch = {}) => ({
  id: 'm1', author_id: kim, posted_at: ilYa(H), taken_at: ilYa(H), local_day: '2026-12-07',
  position: 0, vues: [], reactions: [], mots: [], ...patch
})

describe('fenêtre de 24 h', () => {
  it('garde un moment de 23 h 59 et écarte celui de 24 h pile ou plus', () => {
    expect(estActif(moment({ posted_at: ilYa(24 * H - 60000) }), maintenant)).toBe(true)
    expect(estActif(moment({ posted_at: ilYa(24 * H) }), maintenant)).toBe(false)
    expect(estActif(moment({ posted_at: ilYa(30 * H) }), maintenant)).toBe(false)
  })

  it('filtre le fil et calcule le délai avant la prochaine expiration', () => {
    const liste = [moment({ id: 'a', posted_at: ilYa(2 * H) }), moment({ id: 'b', posted_at: ilYa(23 * H) }), moment({ id: 'c', posted_at: ilYa(25 * H) })]
    expect(filtrerActifs(liste, maintenant).map((m) => m.id)).toEqual(['a', 'b'])
    expect(delaiProchaineExpiration(liste, maintenant)).toBe(H)
    expect(delaiProchaineExpiration([], maintenant)).toBeNull()
  })
})

describe('story d’une personne', () => {
  it('un lot garde l’ordre choisi même si ses photos arrivent dans le désordre', () => {
    const liste = [
      moment({ id: 'b2', batch_id: 'B', position: 1, posted_at: ilYa(H) }),
      moment({ id: 'a1', batch_id: 'A', position: 0, posted_at: ilYa(3 * H) }),
      moment({ id: 'b1', batch_id: 'B', position: 0, posted_at: ilYa(H - 500) }),
      moment({ id: 'b3', batch_id: 'B', position: 2, posted_at: ilYa(H + 900) })
    ]
    expect(momentsDe(liste, kim).map((m) => m.id)).toEqual(['a1', 'b1', 'b2', 'b3'])
  })

  it('trie chronologiquement puis par position dans le lot', () => {
    const t = ilYa(H)
    const liste = [
      moment({ id: 'c', posted_at: t, position: 2 }),
      moment({ id: 'x', author_id: moi }),
      moment({ id: 'a', posted_at: ilYa(2 * H) }),
      moment({ id: 'b', posted_at: t, position: 1 })
    ]
    expect(momentsDe(liste, kim).map((m) => m.id)).toEqual(['a', 'b', 'c'])
  })

  it('anneau : n = 3 dont 1 vu donne 3 segments, le premier vu', () => {
    const liste = [
      moment({ id: 'a', posted_at: ilYa(3 * H), vues: [{ profil_id: moi, seen_at: ilYa(H) }] }),
      moment({ id: 'b', posted_at: ilYa(2 * H) }),
      moment({ id: 'c', posted_at: ilYa(H) })
    ]
    const anneau = etatAnneau(liste, moi)
    expect(anneau.segments).toEqual([true, false, false])
    expect(anneau).toMatchObject({ etat: 'partielle', total: 3, vus: 1, nonVus: 2, plein: false })
  })

  it('anneau : aucune, non vue, vue, et plein à partir de 9', () => {
    expect(etatAnneau([], moi).etat).toBe('aucune')
    expect(etatAnneau([moment()], moi).etat).toBe('nonvue')
    expect(etatAnneau([moment({ vues: [{ profil_id: moi, seen_at: ilYa(1) }] })], moi).etat).toBe('vue')
    const neuf = Array.from({ length: 9 }, (_, i) => moment({ id: `m${i}`, position: i }))
    expect(etatAnneau(neuf, moi).plein).toBe(true)
    expect(etatAnneau(neuf.slice(0, 8), moi).plein).toBe(false)
  })

  it('ouvre sur le premier moment non vu, sinon le premier', () => {
    const vu = { vues: [{ profil_id: moi, seen_at: ilYa(1) }] }
    expect(indexPremierNonVu([moment(vu), moment(), moment()], moi)).toBe(1)
    expect(indexPremierNonVu([moment(vu), moment(vu)], moi)).toBe(0)
  })

  it('« vu » veut dire vu par l’autre, jamais par l’auteur·e', () => {
    expect(vuParPartenaireLe(moment({ vues: [{ profil_id: kim, seen_at: 'x' }] }))).toBeNull()
    expect(vuParPartenaireLe(moment({ vues: [{ profil_id: moi, seen_at: 'y' }] }))).toBe('y')
  })

  it('marque vu de façon optimiste, sans doublon', () => {
    let liste = avecVue([moment()], 'm1', moi, 't1')
    liste = avecVue(liste, 'm1', moi, 't2')
    expect(liste[0].vues).toEqual([{ profil_id: moi, seen_at: 't1' }])
  })
})

describe('heure affichée', () => {
  it('prend taken_at si la photo est du jour de publication, sinon posted_at', () => {
    const prise = new Date(2026, 11, 7, 9, 30)
    const publiee = new Date(2026, 11, 7, 14, 0)
    const base = { posted_at: publiee.toISOString(), local_day: jourLocal(publiee) }
    expect(heureAffichee({ ...base, taken_at: prise.toISOString() })).toBe(prise.toISOString())
    const vieille = new Date(2026, 10, 2, 9, 30)
    expect(heureAffichee({ ...base, taken_at: vieille.toISOString() })).toBe(publiee.toISOString())
  })
})

describe('archive', () => {
  it('un moment publié à 23:50 le 5 (heure locale) a local_day = le 5', () => {
    expect(jourLocal(new Date(2026, 11, 5, 23, 50))).toBe('2026-12-05')
  })

  it('range les moments par jour local, triés', () => {
    const parJour = momentsParJour([
      moment({ id: 'b', local_day: '2026-12-05', posted_at: '2026-12-05T20:00:00Z' }),
      moment({ id: 'a', local_day: '2026-12-05', posted_at: '2026-12-05T08:00:00Z' }),
      moment({ id: 'c', local_day: '2026-12-06' })
    ])
    expect(Object.keys(parJour).sort()).toEqual(['2026-12-05', '2026-12-06'])
    expect(parJour['2026-12-05'].map((m) => m.id)).toEqual(['a', 'b'])
  })
})

describe('réactions (logique partagée avec le message du jour)', () => {
  it('6 emojis, le cœur d’abord', () => {
    expect(EMOJIS_MOMENTS).toEqual(['❤️', '😂', '😮', '🥹', '🔥', '👏'])
  })

  it('un tap pose, un autre remplace, le même retire', () => {
    let m = moment()
    m = avecReaction(m, moi, prochaineReaction(m, moi, '❤️'))
    expect(reactionDe(m, moi)).toBe('❤️')
    m = avecReaction(m, moi, prochaineReaction(m, moi, '😂'))
    expect(m.reactions).toEqual([{ profil_id: moi, emoji: '😂' }])
    m = avecReaction(m, moi, prochaineReaction(m, moi, '😂'))
    expect(m.reactions).toEqual([])
  })
})

describe('normalisation', () => {
  it('convertit les relations du SDK vers la forme UI', () => {
    const ligne = {
      id: 'm1', author_id: kim,
      story_views: [{ viewer_id: moi, seen_at: 's' }],
      story_reactions: [{ user_id: moi, emoji: '🔥' }],
      story_replies: [
        { id: 'r2', author_id: moi, body: 'deux', created_at: '2026-12-07T10:00:00Z' },
        { id: 'r1', author_id: moi, body: 'un', created_at: '2026-12-07T09:00:00Z' }
      ]
    }
    const m = normaliserMoment(ligne)
    expect(m.vues).toEqual([{ profil_id: moi, seen_at: 's' }])
    expect(m.reactions).toEqual([{ profil_id: moi, emoji: '🔥' }])
    expect(m.mots.map((x) => x.texte)).toEqual(['un', 'deux'])
    expect(m).not.toHaveProperty('story_views')
  })

  it('construit le chemin Storage imposé par la base', () => {
    expect(cheminStorage('c', 'a', 'm')).toBe('c/a/m.jpg')
  })
})

describe('légende en graphèmes', () => {
  it('compte un emoji composé pour 1 et tronque sans le couper', async () => {
    const { compterGraphemes, tronquerGraphemes } = await import('./storiesLogic')
    expect(compterGraphemes('Le marché ce matin')).toBe(18)
    expect(compterGraphemes('👨‍👩‍👧 ❤️')).toBe(3)
    expect(tronquerGraphemes('👨‍👩‍👧👨‍👩‍👧👨‍👩‍👧', 2)).toBe('👨‍👩‍👧👨‍👩‍👧')
    expect(compterGraphemes(tronquerGraphemes('x'.repeat(90), 80))).toBe(80)
  })
})

describe('mots dans les Messages du jour', () => {
  const m1 = { id: 'm1', author_id: moi, mots: [
    { id: 'a', auteur: kim, texte: 'Beau', cree_le: '2026-12-07T10:00:00' },
    { id: 'b', auteur: moi, texte: 'Merci', cree_le: '2026-12-07T09:00:00' }
  ] }
  const m2 = { id: 'm2', author_id: moi, mots: [{ id: 'c', auteur: kim, texte: 'Hier', cree_le: '2026-12-06T23:00:00' }] }
  const m3 = { id: 'm3', author_id: kim }

  it('ordre chronologique, chaque mot avec son moment', () => {
    expect(motsSurMoments([m1, m2, m3]).map(({ mot, moment }) => `${mot.id}@${moment.id}`)).toEqual(['c@m2', 'b@m1', 'a@m1'])
  })
  it('filtre par auteur·e et par jour local', () => {
    expect(motsSurMoments([m1, m2], { auteurId: kim, jour: '2026-12-07' }).map(({ mot }) => mot.id)).toEqual(['a'])
    expect(motsSurMoments([m1, m2], { jour: jourLocal(new Date('2026-12-06T23:00:00')) }).map(({ mot }) => mot.id)).toEqual(['c'])
  })
})
