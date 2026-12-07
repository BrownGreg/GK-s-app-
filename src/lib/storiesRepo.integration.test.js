// Test d'intégration du repo distant contre Supabase LOCAL (jamais la prod).
// Ignoré par défaut. Pour le lancer :
//   npx supabase start
//   npm run test:moments-local
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createClient } from '@supabase/supabase-js'
import { creerStoriesDistant } from './storiesRepo'
import { cheminStorage } from './storiesLogic'

const actif = process.env.MOMENTS_IT === '1'
const URL_ = process.env.SUPABASE_URL || 'http://127.0.0.1:54321'
const ANON = process.env.SUPABASE_ANON_KEY
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY

function kvMemoire() {
  const m = new Map()
  return { get: async (k) => m.get(k), set: async (k, v) => { m.set(k, v) } }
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
})
