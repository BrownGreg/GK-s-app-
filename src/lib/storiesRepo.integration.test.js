// Test d'intégration du repo distant contre Supabase LOCAL (jamais la prod).
// Ignoré par défaut. Pour le lancer :
//   npx supabase start
//   npx supabase functions serve --no-verify-jwt   (test story-notify ; sinon ignoré)
//   npm run test:moments-local
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createClient } from '@supabase/supabase-js'
import { creerStoriesDistant, creerTransportDistant } from './storiesRepo'
import { creerFileEnvoi } from './fileEnvoi'
import { cheminStorage, momentsDe } from './storiesLogic'

const actif = process.env.MOMENTS_IT === '1'
const URL_ = process.env.SUPABASE_URL || 'http://127.0.0.1:54321'
const ANON = process.env.SUPABASE_ANON_KEY
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY

function kvMemoire() {
  const m = new Map()
  return { get: async (k) => m.get(k), set: async (k, v) => { m.set(k, v) }, del: async (k) => { m.delete(k) } }
}

describe.skipIf(!actif)('repo distant contre Supabase local', () => {
  if (actif && !/127\.0\.0\.1|localhost/.test(URL_)) throw new Error('Refus : ce test ne tourne que contre Supabase local')

  const admin = actif ? createClient(URL_, SERVICE, { auth: { persistSession: false } }) : null
  const suffixe = Date.now()
  const coupleId = crypto.randomUUID()
  const ids = {}
  const clients = {}
  const momentId = crypto.randomUUID()
  let chemin

  async function connecter(nom) {
    const email = `${nom}-${suffixe}@test.local`
    const { data, error } = await admin.auth.admin.createUser({ email, password: 'motdepasse-test', email_confirm: true })
    if (error) throw error
    ids[nom] = data.user.id
    const client = createClient(URL_, ANON, { auth: { persistSession: false } })
    const { error: e2 } = await client.auth.signInWithPassword({ email, password: 'motdepasse-test' })
    if (e2) throw e2
    clients[nom] = client
  }

  beforeAll(async () => {
    await connecter('greg')
    await connecter('kim')
    await admin.from('couples').insert({ id: coupleId, code_invitation: `T${suffixe}`.slice(0, 12) })
    await admin.from('profils').insert([
      { id: ids.greg, prenom: 'Greg', couple_id: coupleId },
      { id: ids.kim, prenom: 'Kim', couple_id: coupleId }
    ])

    // Greg publie un moment (l'envoi réel arrive à l'étape 5).
    chemin = cheminStorage(coupleId, ids.greg, momentId)
    const greg = clients.greg
    const lot = crypto.randomUUID()
    expect((await greg.from('story_batches').insert({ id: lot, expected_count: 1 })).error).toBeNull()
    const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' })
    expect((await greg.storage.from('stories').upload(chemin, jpeg, { upsert: true, contentType: 'image/jpeg' })).error).toBeNull()
    // Retentative : même chemin, upsert.
    expect((await greg.storage.from('stories').upload(chemin, jpeg, { upsert: true, contentType: 'image/jpeg' })).error).toBeNull()
    const { error } = await greg.from('story_moments').insert({
      id: momentId, batch_id: lot, storage_path: chemin, width: 4, height: 3,
      taken_at: new Date().toISOString(), local_day: '2026-12-07'
    })
    expect(error).toBeNull()
  })

  afterAll(async () => {
    if (!admin) return
    await admin.storage.from('stories').remove([chemin]).catch(() => {})
    for (const id of Object.values(ids)) await admin.auth.admin.deleteUser(id)
    await admin.from('couples').delete().eq('id', coupleId)
  })

  it('Kim voit le moment, le marque vu deux fois, réagit, change, répond', async () => {
    const repo = creerStoriesDistant(clients.kim, { kv: kvMemoire() })
    const fil = await repo.listerFil()
    expect(fil.map((m) => m.id)).toContain(momentId)

    await repo.marquerVu(momentId)
    await repo.marquerVu(momentId) // doublon ignoré, pas d'erreur
    await repo.reagir(momentId, '❤️')
    await repo.reagir(momentId, '😂')
    await repo.repondre({ id: crypto.randomUUID(), momentId, texte: 'Trop beau' })
    const motId = crypto.randomUUID()
    await repo.repondre({ id: motId, momentId, texte: 'Rejoué' })
    await repo.repondre({ id: motId, momentId, texte: 'Rejoué' }) // file rejouée : pas de doublon

    const m = (await repo.listerFil()).find((x) => x.id === momentId)
    expect(m.vues.map((v) => v.profil_id)).toEqual([ids.kim])
    expect(m.reactions).toEqual([{ profil_id: ids.kim, emoji: '😂' }])
    expect(m.mots.map((x) => x.texte)).toEqual(['Trop beau', 'Rejoué'])

    await repo.reagir(momentId, null)
    expect((await repo.listerFil()).find((x) => x.id === momentId).reactions).toEqual([])
  })

  it('URL signée lisible par Kim ; l’archive retrouve le moment par local_day', async () => {
    const repo = creerStoriesDistant(clients.kim, { kv: kvMemoire() })
    const urls = await repo.urlsSignees([chemin])
    expect(urls[chemin]).toContain('token=')
    expect((await fetch(urls[chemin])).status).toBe(200)
    const archive = await repo.listerArchive('2026-12-07', '2026-12-07')
    expect(archive.map((x) => x.id)).toContain(momentId)
  })

  it('URL signée servie en CORS (le service worker peut la mettre en cache)', async () => {
    const repo = creerStoriesDistant(clients.kim, { kv: kvMemoire() })
    const urls = await repo.urlsSignees([chemin])
    const reponse = await fetch(urls[chemin], { headers: { Origin: 'https://nos-envies.example' } })
    expect(reponse.status).toBe(200)
    expect(reponse.headers.get('access-control-allow-origin')).toMatch(/^\*|https:\/\/nos-envies\.example$/)
  })

  it('hors ligne (étape 9) : réaction et mot en file, rejoués au retour du réseau ; fil servi depuis le cache', async () => {
    // Un client Kim dont on coupe le réseau à volonté (navigator.onLine ment :
    // c'est l'échec de fetch qui doit déclencher la file).
    let coupe = false
    const client = createClient(URL_, ANON, {
      auth: { persistSession: false },
      global: { fetch: (...a) => (coupe ? Promise.reject(new TypeError('Failed to fetch')) : fetch(...a)) }
    })
    const { data: { users } } = await admin.auth.admin.listUsers()
    const email = users.find((u) => u.id === ids.kim).email
    expect((await client.auth.signInWithPassword({ email, password: 'motdepasse-test' })).error).toBeNull()
    const kv = kvMemoire()
    const repo = creerStoriesDistant(client, { kv, enLigne: () => true })
    expect((await repo.listerFil()).map((m) => m.id)).toContain(momentId) // remplit le cache

    coupe = true
    expect(await repo.reagir(momentId, '🔥')).toBe('file')
    const motId = crypto.randomUUID()
    expect(await repo.repondre({ id: motId, momentId, texte: 'Écrit dans le métro' })).toBe('file')
    expect((await repo.listerFil()).map((m) => m.id)).toContain(momentId) // depuis le cache
    expect(await repo.rejouerActions()).toBe(0) // toujours coupé : rien de perdu

    const avant = (await admin.from('story_replies').select('id').eq('id', motId)).data
    expect(avant).toEqual([])

    coupe = false
    expect(await repo.rejouerActions()).toBe(2)
    expect(await repo.rejouerActions()).toBe(0) // file vide
    const m = (await repo.listerFil()).find((x) => x.id === momentId)
    expect(m.reactions).toEqual([{ profil_id: ids.kim, emoji: '🔥' }])
    expect(m.mots.filter((x) => x.texte === 'Écrit dans le métro')).toHaveLength(1)
    await repo.reagir(momentId, null)
  }, 30_000) // supabase-js relance un GET en échec 3 fois (1 + 2 + 4 s)

  it('Kim ne peut pas supprimer le moment de Greg ; Greg le supprime avec son fichier', async () => {
    const repoKim = creerStoriesDistant(clients.kim, { kv: kvMemoire() })
    await expect(repoKim.supprimer({ id: momentId, storage_path: chemin })).rejects.toThrow()
    expect((await repoKim.listerFil()).map((m) => m.id)).toContain(momentId)

    const repoGreg = creerStoriesDistant(clients.greg, { kv: kvMemoire() })
    await repoGreg.supprimer({ id: momentId, storage_path: chemin })
    expect((await repoGreg.listerFil()).map((m) => m.id)).not.toContain(momentId)
    const { data } = await admin.storage.from('stories').list(`${coupleId}/${ids.greg}`)
    expect(data).toEqual([])
  })

  it('partage de bout en bout par la file : 2 moments, renvoi idempotent, lot clos', async () => {
    const transport = creerTransportDistant(clients.greg)
    const file = creerFileEnvoi({ transport, kv: kvMemoire() })
    const termine = new Promise((ok) => file.ecouterEvenements((e) => e.type === 'termine' && ok(e)))
    const jpeg = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' })
    const batchId = crypto.randomUUID()
    const momentIds = [crypto.randomUUID(), crypto.randomUUID()]
    await file.ajouterLot({
      batchId, coupleId, authorId: ids.greg, localDay: '2026-12-07',
      photos: momentIds.map((id, i) => ({ id, blob: jpeg(), caption: i ? 'Deux 👨‍👩‍👧' : '', takenAt: new Date().toISOString(), largeur: 4, hauteur: 3 }))
    })
    expect((await termine).n).toBe(2)

    // Rejouer un envoi déjà fait (reprise après coupure) ne casse rien.
    await transport.envoyerMoment({ momentId: momentIds[0], batchId, coupleId, authorId: ids.greg, blob: jpeg(), takenAt: new Date().toISOString(), localDay: '2026-12-07', position: 0, width: 4, height: 3 })

    const { data: lot } = await admin.from('story_batches').select('status, expected_count, completed_at').eq('id', batchId).single()
    expect(lot).toMatchObject({ status: 'complete', expected_count: 2 })
    expect(lot.completed_at).not.toBeNull()
    const fil = await creerStoriesDistant(clients.kim, { kv: kvMemoire() }).listerFil()
    const story = momentsDe(fil, ids.greg).filter((m) => momentIds.includes(m.id))
    expect(story.map((m) => m.caption)).toEqual([null, 'Deux 👨‍👩‍👧'])
  })

  it('temps réel (ACCEPTANCE §4) : Greg voit la vue et le mot de Kim, Kim voit la suppression', async () => {
    const attendreEvt = (repo, filtre) => new Promise((ok, ko) => {
      const stop = repo.ecouter(coupleId, (e) => { if (filtre(e)) { stop(); ok(e) } })
      setTimeout(() => { stop(); ko(new Error('aucun évènement temps réel')) }, 8000)
    })
    const transport = creerTransportDistant(clients.greg)
    const id = crypto.randomUUID()
    const batchId = crypto.randomUUID()
    await transport.creerLot({ batchId, expected: 1 })
    await transport.envoyerMoment({
      momentId: id, batchId, coupleId, authorId: ids.greg, position: 0, width: 4, height: 3,
      blob: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }),
      takenAt: new Date().toISOString(), localDay: '2026-12-07'
    })
    const repoGreg = creerStoriesDistant(clients.greg, { kv: kvMemoire() })
    const repoKim = creerStoriesDistant(clients.kim, { kv: kvMemoire() })

    const vue = attendreEvt(repoGreg, (e) => e.table === 'story_views')
    await new Promise((r) => setTimeout(r, 3000)) // abonnement établi
    await repoKim.marquerVu(id)
    await vue
    const m = (await repoGreg.listerFil()).find((x) => x.id === id)
    expect(m.vues.map((v) => v.profil_id)).toEqual([ids.kim])

    const mot = attendreEvt(repoGreg, (e) => e.table === 'story_replies')
    await new Promise((r) => setTimeout(r, 3000))
    await repoKim.repondre({ id: crypto.randomUUID(), momentId: id, texte: 'Garde-m’en un !' })
    await mot
    expect((await repoGreg.listerFil()).find((x) => x.id === id).mots.map((x) => x.texte)).toEqual(['Garde-m’en un !'])

    const suppression = attendreEvt(repoKim, (e) => e.table === 'story_moments' && e.eventType === 'DELETE')
    await new Promise((r) => setTimeout(r, 3000))
    await repoGreg.supprimer({ id, storage_path: cheminStorage(coupleId, ids.greg, id) })
    await suppression
    expect((await repoKim.listerFil()).map((x) => x.id)).not.toContain(id)
  }, 30_000)

  it('story-notify (ACCEPTANCE §3) : un lot de 3 = exactement un appel ; un second lot juste après = anti-rafale', async (ctx) => {
    const joignable = await fetch(`${URL_}/functions/v1/story-notify`, { method: 'OPTIONS' }).then((r) => r.ok).catch(() => false)
    if (!joignable) ctx.skip() // lancer `npx supabase functions serve`

    // Repart d'une fenêtre vide (les tests précédents ont pu notifier).
    await admin.from('story_batches').update({ notified_at: null }).eq('author_id', ids.greg)

    const distant = creerTransportDistant(clients.greg)
    const reponses = []
    const transport = {
      ...distant,
      async notifierLot(l) {
        let r
        try { r = await distant.notifierLot(l) } catch (e) { r = { exception: e.message, detail: await e.context?.text?.() } }
        reponses.push(r)
        return r
      }
    }
    const file = creerFileEnvoi({ transport, kv: kvMemoire() })
    const jpeg = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' })
    const partager = async (n) => {
      const batchId = crypto.randomUUID()
      const fini = new Promise((ok) => { const stop = file.ecouterEvenements((e) => { if (e.type === 'termine' && e.batchId === batchId) { stop(); ok() } }) })
      await file.ajouterLot({
        batchId, coupleId, authorId: ids.greg, localDay: '2026-12-07',
        photos: Array.from({ length: n }, () => ({ id: crypto.randomUUID(), blob: jpeg(), caption: '', takenAt: new Date().toISOString(), largeur: 4, hauteur: 3 }))
      })
      await fini
      return batchId
    }

    const lotA = await partager(3)
    await expect.poll(() => reponses.length, { timeout: 10_000 }).toBe(1)
    // Décision « envoyer » : Kim n'a pas d'abonnement push en local.
    expect(reponses[0]).toEqual({ envoyees: 0, raison: 'aucun_abonnement' })
    const { data: a } = await admin.from('story_batches').select('notified_at').eq('id', lotA).single()
    expect(a.notified_at).not.toBeNull()

    const lotB = await partager(1)
    await expect.poll(() => reponses.length, { timeout: 10_000 }).toBe(2)
    expect(reponses[1]).toEqual({ envoyees: 0, raison: 'anti_rafale' })
    const { data: b } = await admin.from('story_batches').select('notified_at').eq('id', lotB).single()
    expect(b.notified_at).toBeNull()

    // Rappeler pour le lot A ne renvoie rien ; Kim ne peut pas notifier pour Greg.
    expect(await distant.notifierLot({ batchId: lotA })).toEqual({ envoyees: 0, raison: 'deja' })
    expect(await creerTransportDistant(clients.kim).notifierLot({ batchId: lotB })).toEqual({ envoyees: 0, raison: 'introuvable' })
  }, 40_000)
})
