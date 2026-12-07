// Accès aux données des Moments. Même bascule que store.js :
//   * distant (Supabase) : tables story_*, bucket privé `stories` lu par URL signées ;
//   * local (IndexedDB via idb-keyval) : un seul appareil, solo. Le « vu »,
//     les réactions et les mots sont inactifs (personne d'autre ne regarde).
//
// Les deux repos exposent la même API :
//   listerFil()                       moments des dernières 24 h
//   listerArchive(debut, fin)         moments dont local_day ∈ [debut, fin]
//   marquerVu(momentId)
//   reagir(momentId, emoji | null)    null retire la réaction
//   repondre({ id, momentId, texte })
//   supprimer(moment)
//   urlsSignees(chemins)              { chemin: url }
//   ecouter(coupleId, rappel)         renvoie la fonction de désabonnement
//
// L'envoi passe par la file (fileEnvoi.js) et un transport :
//   creerLot, envoyerMoment, finaliserLot, annulerLot (tous idempotents),
//   notifierLot (distant seulement ; le serveur dédoublonne).

import { get as idbGet, set as idbSet, del as idbDel } from 'idb-keyval'
import { supabase, isRemote } from './supabase'
import { cheminStorage, debutFenetre, normaliserMoment } from './storiesLogic'

const BUCKET = 'stories'
const DUREE_URL_S = 60 * 60 // 1 h (DATA §3)
const MARGE_URL_MS = 5 * 60 * 1000 // régénérée 5 min avant expiration (TECH §4)
const CLE_ORPHELINS = 'stories:orphelins'

const SELECTION = '*, story_views(viewer_id, seen_at), story_reactions(user_id, emoji), story_replies(id, author_id, body, created_at)'

/* ------------------------------------------------------------------ */
/* Distant                                                              */
/* ------------------------------------------------------------------ */

export function creerStoriesDistant(client, { kv = { get: idbGet, set: idbSet }, maintenant = () => new Date() } = {}) {
  const cacheUrls = new Map() // chemin -> { url, expire }

  const utilisateur = async () => {
    const { data: { user } } = await client.auth.getUser()
    return user
  }

  // Un fichier dont la suppression a échoué est retenté plus tard ; sans sa
  // ligne, il reste de toute façon invisible (DATA §3).
  async function retenterSuppressions() {
    const chemins = (await kv.get(CLE_ORPHELINS)) || []
    if (!chemins.length) return
    const { error } = await client.storage.from(BUCKET).remove(chemins)
    if (!error) await kv.set(CLE_ORPHELINS, [])
  }

  return {
    async listerFil() {
      const { data, error } = await client
        .from('story_moments')
        .select(SELECTION)
        .gt('posted_at', debutFenetre(maintenant()))
        .order('posted_at', { ascending: true })
        .order('position', { ascending: true })
      if (error) throw error
      return (data || []).map(normaliserMoment)
    },

    async listerArchive(debut, fin) {
      const { data, error } = await client
        .from('story_moments')
        .select(SELECTION)
        .gte('local_day', debut)
        .lte('local_day', fin)
        .order('posted_at', { ascending: true })
        .order('position', { ascending: true })
      if (error) throw error
      return (data || []).map(normaliserMoment)
    },

    // Déjà vu : on ignore le doublon (clé primaire moment + spectateur).
    async marquerVu(momentId) {
      const user = await utilisateur()
      const { error } = await client
        .from('story_views')
        .upsert({ moment_id: momentId, viewer_id: user.id }, { onConflict: 'moment_id,viewer_id', ignoreDuplicates: true })
      if (error) throw error
    },

    async reagir(momentId, emoji) {
      const user = await utilisateur()
      const { error } = emoji
        ? await client.from('story_reactions')
          .upsert({ moment_id: momentId, user_id: user.id, emoji }, { onConflict: 'moment_id,user_id' })
        : await client.from('story_reactions').delete().eq('moment_id', momentId).eq('user_id', user.id)
      if (error) throw error
    },

    // id généré côté client : rejouer la file hors ligne ne crée pas de doublon.
    async repondre({ id, momentId, texte }) {
      const user = await utilisateur()
      const { error } = await client
        .from('story_replies')
        .upsert({ id, moment_id: momentId, author_id: user.id, body: texte }, { onConflict: 'id', ignoreDuplicates: true })
      if (error) throw error
    },

    // La ligne d'abord (vues, réactions et mots suivent par cascade), puis le fichier.
    async supprimer(moment) {
      const { data, error } = await client.from('story_moments').delete().eq('id', moment.id).select('id')
      if (error) throw error
      // La RLS ne lève pas d'erreur : elle ne supprime simplement rien.
      if (!data?.length) throw new Error('moments.error.deleteRefused')
      cacheUrls.delete(moment.storage_path)
      const { error: erreurFichier } = await client.storage.from(BUCKET).remove([moment.storage_path])
      if (erreurFichier) {
        const chemins = (await kv.get(CLE_ORPHELINS)) || []
        await kv.set(CLE_ORPHELINS, [...new Set([...chemins, moment.storage_path])])
      }
    },

    retenterSuppressions,

    async urlsSignees(chemins) {
      const now = maintenant().getTime()
      const resultat = {}
      const manquants = []
      for (const chemin of new Set(chemins)) {
        const enCache = cacheUrls.get(chemin)
        if (enCache && enCache.expire - MARGE_URL_MS > now) resultat[chemin] = enCache.url
        else manquants.push(chemin)
      }
      if (manquants.length) {
        const { data, error } = await client.storage.from(BUCKET).createSignedUrls(manquants, DUREE_URL_S)
        if (error) throw error
        for (const { path, signedUrl } of data || []) {
          if (!signedUrl) continue
          cacheUrls.set(path, { url: signedUrl, expire: now + DUREE_URL_S * 1000 })
          resultat[path] = signedUrl
        }
      }
      return resultat
    },

    // Filtré par couple quand la table a la colonne. Realtime ne sait pas
    // filtrer les DELETE (ils ne portent que la clé primaire) : on les écoute
    // sans filtre et le rappel recharge.
    ecouter(coupleId, rappel) {
      const filtre = `couple_id=eq.${coupleId}`
      const canal = client
        .channel(`moments-${coupleId}-${Math.random().toString(36).slice(2)}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'story_moments', filter: filtre }, rappel)
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'story_moments' }, rappel)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'story_views', filter: filtre }, rappel)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'story_reactions', filter: filtre }, rappel)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'story_reactions', filter: filtre }, rappel)
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'story_reactions' }, rappel)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'story_replies', filter: filtre }, rappel)
        .subscribe()
      return () => client.removeChannel(canal)
    }
  }
}

/* ------------------------------------------------------------------ */
/* Transport d'envoi (Supabase)                                         */
/* ------------------------------------------------------------------ */

// Erreur sans espoir de succès en réessayant : le moment est retiré du lot.
function definitive(err, cleMessage = 'moments.error.unreadable') {
  return Object.assign(err instanceof Error ? err : new Error(err?.message || 'envoi'), { definitif: true, cleMessage, cause: err })
}

export function classerErreurEnvoi(err) {
  const statut = Number(err?.statusCode ?? err?.status)
  if ([400, 413, 415].includes(statut)) return definitive(err)
  if (err?.code === 'P0001' && /limite_moments_actifs/.test(err?.message || '')) return definitive(err, 'moments.limit.active')
  if (err?.code === '23514' || err?.code === '42501') return definitive(err)
  return err
}

export function creerTransportDistant(client) {
  return {
    async creerLot({ batchId, expected }) {
      const { error } = await client.from('story_batches')
        .upsert({ id: batchId, expected_count: expected }, { onConflict: 'id', ignoreDuplicates: true })
      if (error) throw classerErreurEnvoi(error)
    },

    // 1. upload sur le chemin déterministe (upsert) ; 2. ligne avec l'id client ;
    // un doublon de clé primaire veut dire « déjà envoyé » (DATA §3).
    async envoyerMoment(m) {
      const chemin = cheminStorage(m.coupleId, m.authorId, m.momentId)
      const { error: e1 } = await client.storage.from(BUCKET)
        .upload(chemin, m.blob, { upsert: true, contentType: m.blob.type || 'image/jpeg' })
      if (e1) throw classerErreurEnvoi(e1)
      const { error: e2 } = await client.from('story_moments').insert({
        id: m.momentId, batch_id: m.batchId, storage_path: chemin, width: m.width, height: m.height,
        caption: m.caption || null, taken_at: m.takenAt, local_day: m.localDay, position: m.position
      })
      if (e2 && e2.code !== '23505') throw classerErreurEnvoi(e2)
    },

    async finaliserLot({ batchId, count }) {
      const { error } = await client.from('story_batches')
        .update({ status: 'complete', completed_at: new Date().toISOString(), expected_count: count })
        .eq('id', batchId)
      if (error) throw error
    },

    async annulerLot(batchId) {
      const { error } = await client.from('story_batches').update({ status: 'cancelled' }).eq('id', batchId)
      if (error) throw error
    },

    // Edge Function story-notify : { envoyees, raison? } (raison : anti_rafale,
    // coupee, deja, aucun_abonnement…). Jamais bloquant pour l'envoi.
    async notifierLot({ batchId }) {
      const { data, error } = await client.functions.invoke('story-notify', { body: { batchId } })
      if (error) throw error
      return data
    }
  }
}

// Mode local (et démo) : le moment est rangé directement dans IndexedDB.
export function creerTransportLocal(repoLocal, maintenant = () => new Date()) {
  return {
    async creerLot() {},
    async envoyerMoment(m) {
      await repoLocal.ajouterLocal({
        id: m.momentId, couple_id: m.coupleId, author_id: m.authorId, batch_id: m.batchId,
        storage_path: cheminStorage(m.coupleId, m.authorId, m.momentId), width: m.width, height: m.height,
        caption: m.caption || null, taken_at: m.takenAt, posted_at: maintenant().toISOString(),
        local_day: m.localDay, position: m.position
      }, m.blob)
    },
    async finaliserLot() {},
    async annulerLot() {}
  }
}

/* ------------------------------------------------------------------ */
/* Local (IndexedDB)                                                    */
/* ------------------------------------------------------------------ */

const CLE_MOMENTS = 'stories:moments'
const cleBlob = (id) => `stories:blob:${id}`

export function creerStoriesLocal({
  kv = { get: idbGet, set: idbSet, del: idbDel },
  maintenant = () => new Date(),
  creerUrl = (blob) => URL.createObjectURL(blob)
} = {}) {
  const urls = new Map() // chemin -> object URL (valide tant que la page vit)
  const lire = async () => (await kv.get(CLE_MOMENTS)) || []
  const modifier = async (id, f) => kv.set(CLE_MOMENTS, (await lire()).map((m) => (m.id === id ? f({ vues: [], reactions: [], mots: [], ...m }) : m)))

  return {
    async listerFil() {
      const debut = debutFenetre(maintenant())
      return (await lire()).filter((m) => m.posted_at > debut)
    },

    async listerArchive(debut, fin) {
      return (await lire()).filter((m) => m.local_day >= debut && m.local_day <= fin)
    },

    // En solo personne d'autre ne regarde ; la démo et les E2E, si. Le
    // dernier argument (profil courant) n'est utile qu'ici : le distant
    // prend l'utilisateur de la session.
    async marquerVu(momentId, profilId) {
      await modifier(momentId, (m) => (m.vues.some((v) => v.profil_id === profilId) ? m
        : { ...m, vues: [...m.vues, { profil_id: profilId, seen_at: maintenant().toISOString() }] }))
    },
    async reagir(momentId, emoji, profilId) {
      await modifier(momentId, (m) => ({
        ...m,
        reactions: [...m.reactions.filter((r) => r.profil_id !== profilId), ...(emoji ? [{ profil_id: profilId, emoji }] : [])]
      }))
    },
    async repondre({ id, momentId, texte }, profilId) {
      await modifier(momentId, (m) => (m.mots.some((x) => x.id === id) ? m
        : { ...m, mots: [...m.mots, { id, auteur: profilId, texte, cree_le: maintenant().toISOString() }] }))
    },

    async supprimer(moment) {
      await kv.set(CLE_MOMENTS, (await lire()).filter((m) => m.id !== moment.id))
      await kv.del(cleBlob(moment.id))
      urls.delete(moment.storage_path)
    },

    async retenterSuppressions() {},

    async urlsSignees(chemins) {
      const parChemin = new Map((await lire()).map((m) => [m.storage_path, m.id]))
      const resultat = {}
      for (const chemin of chemins) {
        if (!urls.has(chemin)) {
          const blob = parChemin.has(chemin) ? await kv.get(cleBlob(parChemin.get(chemin))) : null
          if (blob) urls.set(chemin, creerUrl(blob))
        }
        if (urls.has(chemin)) resultat[chemin] = urls.get(chemin)
      }
      return resultat
    },

    ecouter() { return () => {} },

    // Réservé au mode local (la file d'envoi de l'étape 5 passera par ici,
    // et les tests/démos s'en servent pour remplir le fil).
    async ajouterLocal(moment, blob) {
      await kv.set(cleBlob(moment.id), blob)
      const liste = (await lire()).filter((m) => m.id !== moment.id)
      await kv.set(CLE_MOMENTS, [...liste, { vues: [], reactions: [], mots: [], ...moment }])
    }
  }
}

export const storiesRepo = isRemote ? creerStoriesDistant(supabase) : creerStoriesLocal()
export const transportEnvoi = isRemote ? creerTransportDistant(supabase) : creerTransportLocal(storiesRepo)
