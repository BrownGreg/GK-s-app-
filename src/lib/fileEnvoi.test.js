import { describe, expect, it } from 'vitest'
import { ESSAIS_MAX, creerFileEnvoi, delaiApres } from './fileEnvoi'
import { classerErreurEnvoi } from './storiesRepo'

function kvMemoire() {
  const m = new Map()
  return { m, get: async (k) => structuredClone(m.get(k)), set: async (k, v) => { m.set(k, structuredClone(v)) }, del: async (k) => { m.delete(k) } }
}

function horloge() {
  let t = 1_000_000
  const plans = []
  return {
    maintenant: () => t,
    planifier: (f, ms) => { plans.push({ f, a: t + ms }); return plans.length },
    annulerPlan: () => {},
    plans,
    async avancer(ms) {
      t += ms
      for (const p of plans.splice(0).filter((p) => p.a <= t)) await p.f()
    }
  }
}

function transportEspion({ echecs = {} } = {}) {
  const appels = []
  const restants = { ...echecs }
  return {
    appels,
    async creerLot(l) { appels.push(['creerLot', l.batchId, l.expected]) },
    async envoyerMoment(m) {
      appels.push(['envoyer', m.momentId, m.caption, m.position])
      const e = restants[m.momentId]
      if (typeof e === 'number' && e > 0) { restants[m.momentId] = e - 1; throw new Error('réseau') }
      if (e === 'definitif') throw Object.assign(new Error('refusé'), { definitif: true, cleMessage: 'moments.error.unreadable' })
      if (e === 'toujours') throw new Error('réseau')
    },
    async finaliserLot(l) { appels.push(['finaliser', l.batchId, l.count]) },
    async annulerLot(id) { appels.push(['annuler', id]) },
    notifs: [],
    async notifierLot(l) { this.notifs.push(l.batchId) }
  }
}

const photo = (id, caption = '') => ({ id, blob: new Blob(['x'], { type: 'image/jpeg' }), caption, takenAt: '2026-12-07T10:00:00Z', largeur: 4, hauteur: 3 })
const lot = (ids, batchId = 'b1') => ({ batchId, coupleId: 'c', authorId: 'a', localDay: '2026-12-07', photos: ids.map((id) => photo(id)) })
const attendre = async (file) => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); return file.instantane() }

describe('file d’envoi', () => {
  it('crée le lot avant le premier envoi, envoie tout, clôt avec le bon nombre', async () => {
    const kv = kvMemoire()
    const transport = transportEspion()
    const evts = []
    const file = creerFileEnvoi({ transport, kv, ...horloge() })
    file.ecouterEvenements((e) => evts.push(e.type))
    await file.ajouterLot(lot(['m1', 'm2', 'm3']))
    await attendre(file)
    expect(transport.appels[0]).toEqual(['creerLot', 'b1', 3])
    expect(transport.appels.filter(([n]) => n === 'envoyer').map(([, id]) => id).sort()).toEqual(['m1', 'm2', 'm3'])
    expect(transport.appels.at(-1)).toEqual(['finaliser', 'b1', 3])
    expect(transport.notifs).toEqual(['b1']) // exactement un appel à story-notify
    expect(evts).toContain('termine')
    expect(file.instantane().lots).toMatchObject([{ batchId: 'b1', statut: 'succes', total: 3 }])
    expect([...kv.m.keys()].filter((k) => k.startsWith('moments:envoi:'))).toEqual([])
  })

  it('reprend après un rechargement, sans doublon (mêmes id)', async () => {
    const kv = kvMemoire()
    const t1 = transportEspion()
    const avant = creerFileEnvoi({ transport: t1, kv, enLigne: () => false, ...horloge() })
    await avant.ajouterLot(lot(['m1', 'm2']))
    expect((await attendre(avant)).lots[0].statut).toBe('attente')
    expect(t1.appels).toEqual([])

    // Nouvelle « page » : même IndexedDB, réseau revenu.
    const t2 = transportEspion()
    const apres = creerFileEnvoi({ transport: t2, kv, ...horloge() })
    await apres.demarrer()
    await attendre(apres)
    expect(t2.appels.filter(([n]) => n === 'envoyer').map(([, id]) => id).sort()).toEqual(['m1', 'm2'])
    expect(t2.appels.at(-1)).toEqual(['finaliser', 'b1', 2])
  })

  it('un envoi interrompu en plein upload repart au démarrage', async () => {
    const kv = kvMemoire()
    const avant = creerFileEnvoi({ transport: transportEspion(), kv, enLigne: () => false, ...horloge() })
    await avant.ajouterLot(lot(['m1']))
    const e = await kv.get('moments:file:v1')
    e.items[0].state = 'uploading'
    e.lots[0].cree = true
    await kv.set('moments:file:v1', e)
    const t2 = transportEspion()
    const apres = creerFileEnvoi({ transport: t2, kv, ...horloge() })
    await apres.demarrer()
    await attendre(apres)
    expect(t2.appels).toEqual([['envoyer', 'm1', null, 0], ['finaliser', 'b1', 1]])
  })

  it('backoff 2 s, 4 s, 8 s ; 4 échecs → « failed » ; online relance jusqu’au succès', async () => {
    expect([1, 2, 3].map(delaiApres)).toEqual([2000, 4000, 8000])
    const h = horloge()
    const transport = transportEspion({ echecs: { m1: ESSAIS_MAX } })
    const file = creerFileEnvoi({ transport, kv: kvMemoire(), ...h })
    await file.ajouterLot(lot(['m1']))
    await attendre(file)
    expect(h.plans.at(-1).a - h.maintenant()).toBe(2000)
    await h.avancer(2000); await attendre(file)
    expect(h.plans.at(-1).a - h.maintenant()).toBe(4000)
    await h.avancer(4000); await attendre(file)
    expect(h.plans.at(-1).a - h.maintenant()).toBe(8000)
    await h.avancer(8000)
    const apresQuatre = await attendre(file)
    expect(transport.appels.filter(([n]) => n === 'envoyer')).toHaveLength(4)
    expect(apresQuatre.lots[0]).toMatchObject({ statut: 'echec', enEchec: 1 })
    expect(file._etat().items[0].state).toBe('failed')

    await file.relancer() // évènement `online` ou bouton « Réessayer »
    const fin = await attendre(file)
    expect(fin.lots[0].statut).toBe('succes')
  })

  it('erreur définitive : le moment est retiré, le reste du lot part', async () => {
    const transport = transportEspion({ echecs: { m2: 'definitif' } })
    const file = creerFileEnvoi({ transport, kv: kvMemoire(), ...horloge() })
    const refus = []
    file.ecouterEvenements((e) => e.type === 'refuse' && refus.push(e.cle))
    await file.ajouterLot(lot(['m1', 'm2', 'm3']))
    await attendre(file)
    expect(refus).toEqual(['moments.error.unreadable'])
    expect(transport.appels.at(-1)).toEqual(['finaliser', 'b1', 2])
  })

  it('une notification par lot, après la clôture ; aucune pour un lot annulé vide ; un échec de notification ne bloque rien', async () => {
    const transport = transportEspion()
    transport.notifierLot = async (l) => { transport.notifs.push(l.batchId); throw new Error('fonction injoignable') }
    const file = creerFileEnvoi({ transport, kv: kvMemoire(), ...horloge() })
    await file.ajouterLot(lot(['m1', 'm2', 'm3'], 'b1'))
    await file.ajouterLot(lot(['m4'], 'b2'))
    const fin = await attendre(file)
    expect(transport.notifs.sort()).toEqual(['b1', 'b2'])
    expect(fin.lots.map((l) => l.statut)).toEqual(['succes', 'succes'])

    const vide = transportEspion({ echecs: { m9: 'toujours' } })
    const file2 = creerFileEnvoi({ transport: vide, kv: kvMemoire(), ...horloge() })
    await file2.ajouterLot(lot(['m9'], 'b9'))
    await attendre(file2)
    await file2.annuler('b9')
    await attendre(file2)
    expect(vide.notifs).toEqual([])
  })

  it('annuler un lot qui n’a rien envoyé le passe à « cancelled »', async () => {
    const transport = transportEspion({ echecs: { m1: 'toujours', m2: 'toujours' } })
    const h = horloge()
    const file = creerFileEnvoi({ transport, kv: kvMemoire(), ...h })
    await file.ajouterLot(lot(['m1', 'm2']))
    await attendre(file)
    await file.annuler('b1')
    expect(transport.appels.at(-1)).toEqual(['annuler', 'b1'])
    expect(file.instantane().lots).toEqual([])
  })

  it('annuler après un envoi partiel clôt le lot avec ce qui est parti', async () => {
    const transport = transportEspion({ echecs: { m2: 'toujours' } })
    const file = creerFileEnvoi({ transport, kv: kvMemoire(), ...horloge() })
    await file.ajouterLot(lot(['m1', 'm2']))
    await attendre(file)
    await file.annuler('b1')
    await attendre(file)
    expect(transport.appels.at(-1)).toEqual(['finaliser', 'b1', 1])
  })

  it('lot en échec rouvert dans l’aperçu : on retire une photo, on corrige une légende, on relance', async () => {
    const transport = transportEspion({ echecs: { m1: ESSAIS_MAX, m2: ESSAIS_MAX } })
    const h = horloge()
    const file = creerFileEnvoi({ transport, kv: kvMemoire(), ...h })
    await file.ajouterLot(lot(['m1', 'm2']))
    for (const ms of [0, 2000, 4000, 8000]) { await h.avancer(ms); await attendre(file) }
    expect(file.instantane().lots[0].statut).toBe('echec')

    const photos = await file.photosDuLot('b1')
    expect(photos.map((p) => p.id)).toEqual(['m1', 'm2'])
    await file.majLot('b1', [{ id: 'm2', caption: 'Corrigée' }])
    await attendre(file)
    expect(transport.appels.filter(([n, id]) => n === 'envoyer' && id === 'm2').at(-1)).toEqual(['envoyer', 'm2', 'Corrigée', 0])
    expect(transport.appels.at(-1)).toEqual(['finaliser', 'b1', 1])
  })
})

describe('classement des erreurs d’envoi', () => {
  it('fichier refusé, contrainte ou limite : définitif ; réseau : on réessaie', () => {
    expect(classerErreurEnvoi({ statusCode: '413', message: 'trop gros' }).definitif).toBe(true)
    expect(classerErreurEnvoi({ code: '23514', message: 'check' }).definitif).toBe(true)
    expect(classerErreurEnvoi({ code: 'P0001', message: 'limite_moments_actifs' })).toMatchObject({ definitif: true, cleMessage: 'moments.limit.active' })
    expect(classerErreurEnvoi(new TypeError('Failed to fetch')).definitif).toBeUndefined()
  })
})
