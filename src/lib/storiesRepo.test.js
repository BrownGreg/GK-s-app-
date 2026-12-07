import { describe, expect, it } from 'vitest'
import { creerStoriesDistant, creerStoriesLocal } from './storiesRepo'

const maintenant = new Date('2026-12-07T12:00:00Z')
const H = 60 * 60 * 1000
const ilYa = (ms) => new Date(maintenant.getTime() - ms).toISOString()

// Faux client Supabase : enregistre la chaîne d'appels de chaque requête.
// `reseau.coupe = true` : chaque requête répond comme supabase-js sans réseau.
function fauxClient({ lignes = [], erreurStorage = null, reseau = { coupe: false } } = {}) {
  const requetes = []
  const appelsStorage = []
  const panne = { message: 'TypeError: Failed to fetch' }
  const constructeur = (table) => {
    const appels = [['from', table]]
    requetes.push(appels)
    const q = new Proxy({}, {
      get(_, nom) {
        if (nom === 'then') return (ok) => ok(reseau.coupe ? { data: null, error: panne } : { data: lignes, error: null })
        return (...args) => { appels.push([nom, ...args]); return q }
      }
    })
    return q
  }
  return {
    requetes,
    appelsStorage,
    reseau,
    storageUrl: 'https://x.supabase.co/storage/v1',
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'moi' } } } }),
      getUser: async () => ({ data: { user: { id: 'moi' } } })
    },
    from: constructeur,
    storage: {
      from: (bucket) => ({
        remove: async (chemins) => { appelsStorage.push(['remove', bucket, chemins]); return { error: erreurStorage } },
        createSignedUrls: async (chemins, duree) => {
          if (reseau.coupe) throw new TypeError('Failed to fetch')
          appelsStorage.push(['createSignedUrls', bucket, chemins, duree])
          return { data: chemins.map((path) => ({ path, signedUrl: `https://x/${path}?token=t` })), error: null }
        }
      })
    }
  }
}

function kvMemoire() {
  const m = new Map()
  return { m, get: async (k) => m.get(k), set: async (k, v) => { m.set(k, v) }, del: async (k) => { m.delete(k) } }
}

describe('repo distant', () => {
  it('le fil ne demande que les 24 dernières heures, relations incluses', async () => {
    const client = fauxClient({ lignes: [{ id: 'm1', story_views: [], story_reactions: [], story_replies: [] }] })
    const repo = creerStoriesDistant(client, { kv: kvMemoire(), maintenant: () => maintenant })
    const fil = await repo.listerFil()
    const appels = client.requetes[0]
    expect(appels[0]).toEqual(['from', 'story_moments'])
    expect(appels.find(([n]) => n === 'select')[1]).toMatch(/story_views.*story_reactions.*story_replies/)
    expect(appels).toContainEqual(['gt', 'posted_at', ilYa(24 * H)])
    expect(fil[0]).toMatchObject({ id: 'm1', vues: [], reactions: [], mots: [] })
  })

  it('l’archive interroge local_day, bornes incluses', async () => {
    const client = fauxClient()
    await creerStoriesDistant(client, { kv: kvMemoire() }).listerArchive('2026-12-01', '2026-12-31')
    expect(client.requetes[0]).toContainEqual(['gte', 'local_day', '2026-12-01'])
    expect(client.requetes[0]).toContainEqual(['lte', 'local_day', '2026-12-31'])
  })

  it('« vu » et mots ignorent les doublons ; la réaction se remplace ou se retire', async () => {
    const client = fauxClient()
    const repo = creerStoriesDistant(client, { kv: kvMemoire() })
    await repo.marquerVu('m1')
    await repo.repondre({ id: 'r1', momentId: 'm1', texte: 'coucou' })
    await repo.reagir('m1', '❤️')
    await repo.reagir('m1', null)
    const [vu, mot, reaction, retrait] = client.requetes
    expect(vu).toContainEqual(['upsert', { moment_id: 'm1', viewer_id: 'moi' }, { onConflict: 'moment_id,viewer_id', ignoreDuplicates: true }])
    expect(mot).toContainEqual(['upsert', { id: 'r1', moment_id: 'm1', author_id: 'moi', body: 'coucou' }, { onConflict: 'id', ignoreDuplicates: true }])
    expect(reaction).toContainEqual(['upsert', { moment_id: 'm1', user_id: 'moi', emoji: '❤️' }, { onConflict: 'moment_id,user_id' }])
    expect(retrait).toContainEqual(['delete'])
    expect(retrait).toContainEqual(['eq', 'user_id', 'moi'])
  })

  it('supprime la ligne puis le fichier ; un fichier non supprimé est retenté plus tard', async () => {
    const kv = kvMemoire()
    const client = fauxClient({ lignes: [{ id: 'm1' }], erreurStorage: { message: 'réseau' } })
    const repo = creerStoriesDistant(client, { kv })
    await repo.supprimer({ id: 'm1', storage_path: 'c/a/m1.jpg' })
    expect(client.requetes[0]).toContainEqual(['delete'])
    expect(client.appelsStorage[0]).toEqual(['remove', 'stories', ['c/a/m1.jpg']])
    expect(kv.m.get('stories:orphelins')).toEqual(['c/a/m1.jpg'])
  })

  it('échoue si la base n’a rien supprimé (moment d’un autre)', async () => {
    const client = fauxClient({ lignes: [] })
    const repo = creerStoriesDistant(client, { kv: kvMemoire() })
    await expect(repo.supprimer({ id: 'm1', storage_path: 'c/a/m1.jpg' })).rejects.toThrow('moments.error.deleteRefused')
    expect(client.appelsStorage).toEqual([])
  })

  it('met les URL signées en cache jusqu’à 5 min de leur expiration', async () => {
    let t = maintenant.getTime()
    const client = fauxClient()
    const repo = creerStoriesDistant(client, { kv: kvMemoire(), maintenant: () => new Date(t) })
    const urls = await repo.urlsSignees(['a.jpg', 'b.jpg'])
    expect(urls['a.jpg']).toContain('token=')
    expect(client.appelsStorage[0]).toEqual(['createSignedUrls', 'stories', ['a.jpg', 'b.jpg'], 3600])
    t += 50 * 60 * 1000
    await repo.urlsSignees(['a.jpg'])
    expect(client.appelsStorage).toHaveLength(1)
    t += 6 * 60 * 1000
    await repo.urlsSignees(['a.jpg'])
    expect(client.appelsStorage).toHaveLength(2)
  })
})

describe('repo distant hors ligne (SPEC §9c, TECH §6)', () => {
  const recent = { id: 'm1', posted_at: ilYa(H), story_views: [], story_reactions: [], story_replies: [] }
  const vieux = { id: 'm0', posted_at: ilYa(23 * H + 59 * 60 * 1000), story_views: [], story_reactions: [], story_replies: [] }

  it('le fil sans réseau : la dernière réponse gardée, sans les moments expirés depuis', async () => {
    let t = maintenant.getTime()
    const kv = kvMemoire()
    const client = fauxClient({ lignes: [vieux, recent] })
    const repo = creerStoriesDistant(client, { kv, maintenant: () => new Date(t) })
    await repo.listerFil()
    client.reseau.coupe = true
    t += 2 * 60 * 1000
    expect((await repo.listerFil()).map((m) => m.id)).toEqual(['m1'])
    expect((await repo.filEnCache()).map((m) => m.id)).toEqual(['m1'])
  })

  it('sans réseau ni réponse gardée : l’erreur remonte ; un refus du serveur aussi', async () => {
    const client = fauxClient({ reseau: { coupe: true } })
    await expect(creerStoriesDistant(client, { kv: kvMemoire() }).listerFil()).rejects.toMatchObject({ message: /Failed to fetch/ })
  })

  it('vue, réaction et mot hors ligne : en file ; rejoués au retour, la dernière réaction gagne', async () => {
    const kv = kvMemoire()
    const client = fauxClient()
    let enLigne = false
    const repo = creerStoriesDistant(client, { kv, enLigne: () => enLigne })
    expect(await repo.marquerVu('m1')).toBe('file')
    expect(await repo.reagir('m1', '❤️')).toBe('file')
    expect(await repo.reagir('m1', '😂')).toBe('file')
    expect(await repo.repondre({ id: 'r1', momentId: 'm1', texte: 'Garde-m’en un !' })).toBe('file')
    expect(await repo.repondre({ id: 'r1', momentId: 'm1', texte: 'Garde-m’en un !' })).toBe('file')
    expect(client.requetes).toEqual([])
    expect(kv.m.get('stories:actions:v1').map((a) => a.type)).toEqual(['vue', 'reaction', 'mot'])

    expect(await repo.rejouerActions()).toBe(0) // toujours hors ligne
    enLigne = true
    expect(await repo.rejouerActions()).toBe(3)
    const [vu, reaction, mot] = client.requetes
    expect(vu).toContainEqual(['upsert', { moment_id: 'm1', viewer_id: 'moi' }, { onConflict: 'moment_id,viewer_id', ignoreDuplicates: true }])
    expect(reaction).toContainEqual(['upsert', { moment_id: 'm1', user_id: 'moi', emoji: '😂' }, { onConflict: 'moment_id,user_id' }])
    expect(mot).toContainEqual(['upsert', { id: 'r1', moment_id: 'm1', author_id: 'moi', body: 'Garde-m’en un !' }, { onConflict: 'id', ignoreDuplicates: true }])
    expect(kv.m.get('stories:actions:v1')).toEqual([])
  })

  it('le réseau tombe en cours de route : l’action passe en file ; une réaction faite en ligne annule l’ancienne en attente', async () => {
    const kv = kvMemoire()
    const client = fauxClient({ reseau: { coupe: true } })
    const repo = creerStoriesDistant(client, { kv, enLigne: () => true })
    expect(await repo.reagir('m1', '❤️')).toBe('file')
    client.reseau.coupe = false
    expect(await repo.reagir('m1', null)).toBe('envoye')
    expect(kv.m.get('stories:actions:v1')).toEqual([])
  })

  it('un refus du serveur n’est pas mis en file : l’erreur remonte', async () => {
    const client = fauxClient()
    client.from = () => ({ upsert: () => Promise.resolve({ error: { code: '42501', message: 'row-level security' } }) })
    const repo = creerStoriesDistant(client, { kv: kvMemoire(), enLigne: () => true })
    await expect(repo.marquerVu('m1')).rejects.toMatchObject({ code: '42501' })
  })

  it('URL sans réseau : même forme qu’une URL signée, sans jeton (clé du cache du service worker)', async () => {
    const client = fauxClient({ reseau: { coupe: true } })
    const repo = creerStoriesDistant(client, { kv: kvMemoire() })
    expect(await repo.urlsSignees(['c/a/m1.jpg'])).toEqual({ 'c/a/m1.jpg': 'https://x.supabase.co/storage/v1/object/sign/stories/c/a/m1.jpg' })
  })
})

describe('repo local (mode sans Supabase)', () => {
  const blob = { type: 'image/jpeg' }
  const repoLocal = (kv) => creerStoriesLocal({ kv, maintenant: () => maintenant, creerUrl: () => 'blob:local' })

  it('un moment de plus de 24 h quitte le fil mais reste dans l’archive', async () => {
    const repo = repoLocal(kvMemoire())
    await repo.ajouterLocal({ id: 'recent', storage_path: 'p/recent.jpg', posted_at: ilYa(2 * H), local_day: '2026-12-07' }, blob)
    await repo.ajouterLocal({ id: 'vieux', storage_path: 'p/vieux.jpg', posted_at: ilYa(30 * H), local_day: '2026-12-06' }, blob)
    expect((await repo.listerFil()).map((m) => m.id)).toEqual(['recent'])
    expect((await repo.listerArchive('2026-12-01', '2026-12-31')).map((m) => m.id).sort()).toEqual(['recent', 'vieux'])
  })

  it('sert les images en object URL et supprime ligne et blob', async () => {
    const kv = kvMemoire()
    const repo = repoLocal(kv)
    const m = { id: 'm1', storage_path: 'p/m1.jpg', posted_at: ilYa(H), local_day: '2026-12-07' }
    await repo.ajouterLocal(m, blob)
    expect(await repo.urlsSignees(['p/m1.jpg', 'inconnu.jpg'])).toEqual({ 'p/m1.jpg': 'blob:local' })
    await repo.supprimer(m)
    expect(await repo.listerFil()).toEqual([])
    expect(kv.m.has('stories:blob:m1')).toBe(false)
  })

  it('garde vues, réaction (remplacée puis retirée) et mots, sans doublon', async () => {
    const repo = repoLocal(kvMemoire())
    await repo.ajouterLocal({ id: 'm1', storage_path: 'p/m1.jpg', posted_at: ilYa(H), local_day: '2026-12-07' }, blob)
    await repo.marquerVu('m1', 'moi')
    await repo.marquerVu('m1', 'moi')
    await repo.reagir('m1', '❤️', 'moi')
    await repo.reagir('m1', '😂', 'moi')
    await repo.repondre({ id: 'r1', momentId: 'm1', texte: 'Coucou' }, 'moi')
    await repo.repondre({ id: 'r1', momentId: 'm1', texte: 'Coucou' }, 'moi')
    let [m] = await repo.listerFil()
    expect(m.vues).toEqual([{ profil_id: 'moi', seen_at: maintenant.toISOString() }])
    expect(m.reactions).toEqual([{ profil_id: 'moi', emoji: '😂' }])
    expect(m.mots.map((x) => x.texte)).toEqual(['Coucou'])
    await repo.reagir('m1', null, 'moi');
    [m] = await repo.listerFil()
    expect(m.reactions).toEqual([])
  })
})
