// Accès aux données des Moments. Même bascule que store.js :
//   * distant (Supabase) : tables story_*, bucket privé `stories` lu par URL signées ;
//   * local (IndexedDB via idb-keyval) : un seul appareil, solo. Le « vu »,
//     les réactions et les mots sont inactifs (personne d'autre ne regarde).
//
// Les deux repos exposent la même API :
//   listerFil()                       moments des dernières 24 h
//   listerArchive(debut, fin)         moments dont local_day ∈ [debut, fin]
//   marquerVu(momentId)               \
//   reagir(momentId, emoji | null)     > 'envoye' | 'file' (hors ligne : file
//   repondre({ id, momentId, texte }) /  IndexedDB, rejouée par rejouerActions)
//   supprimer(moment)
//   urlsSignees(chemins)              { chemin: url }
//   ecouter(coupleId, rappel)         renvoie la fonction de désabonnement
//
// L'envoi passe par la file (fileEnvoi.js) et un transport :
//   creerLot, envoyerMoment, finaliserLot, annulerLot (tous idempotents),
//   notifierLot (distant seulement ; le serveur dédoublonne).

import { get as idbGet, set as idbSet, del as idbDel } from 'idb-keyval'
import { supabase, isRemote } from './supabase'
import { cheminStorage, debutFenetre, filtrerActifs, normaliserMoment } from './storiesLogic'
import { urlHorsLigne } from './cacheImagesMoments'

const BUCKET = 'stories'
const DUREE_URL_S = 60 * 60 // 1 h (DATA §3)
const MARGE_URL_MS = 5 * 60 * 1000 // régénérée 5 min avant expiration (TECH §4)
const CLE_ORPHELINS = 'stories:orphelins'
const CLE_FIL = 'stories:fil:v1' // dernière réponse du fil (TECH §6)
const CLE_ACTIONS = 'stories:actions:v1' // vues, réactions, mots faits hors ligne

const enLigneNavigateur = () => typeof navigator === 'undefined' || navigator.onLine !== false

// Panne réseau (on garde pour plus tard) ou refus du serveur (on abandonne).
export function estErreurReseau(err, enLigne = enLigneNavigateur) {
  if (!enLigne()) return true
  const message = String(err?.message || err || '')
  return err instanceof TypeError || /failed to fetch|fetch failed|network|load failed/i.test(message)
}

const SELECTION = '*, story_views(viewer_id, seen_at), story_reactions(user_id, emoji), story_replies(id, author_id, body, created_at)'

/* ------------------------------------------------------------------ */
/* Distant                                                              */
/* ------------------------------------------------------------------ */

export function creerStoriesDistant(client, {
  kv = { get: idbGet, set: idbSet },
  maintenant = () => new Date(),
  enLigne = enLigneNavigateur,
  urlStorage = client.storageUrl || `${client.supabaseUrl}/storage/v1`
} = {}) {
  const cacheUrls = new Map() // chemin -> { url, expire }
  const reseau = (err) => estErreurReseau(err, enLigne)

  // Session locale d'abord : getUser() interroge le serveur, impossible hors ligne.
  const utilisateur = async () => {
    const { data: { session } } = await client.auth.getSession()
    if (session?.user) return session.user
    const { data: { user } } = await client.auth.getUser()
    return user
  }

  /* ---------- Actions (vues, réactions, mots) : envoi ou file ---------- */
  async function executer(action) {
    const user = await utilisateur()
    let reponse
    if (action.type === 'vue') {
      reponse = await client.from('story_views')
        .upsert({ moment_id: action.momentId, viewer_id: user.id }, { onConflict: 'moment_id,viewer_id', ignoreDuplicates: true })
    } else if (action.type === 'reaction') {
      reponse = action.emoji
        ? await client.from('story_reactions')
          .upsert({ moment_id: action.momentId, user_id: user.id, emoji: action.emoji }, { onConflict: 'moment_id,user_id' })
        : await client.from('story_reactions').delete().eq('moment_id', action.momentId).eq('user_id', user.id)
    } else {
      // id généré côté client : rejouer la file ne crée pas de doublon.
      reponse = await client.from('story_replies')
        .upsert({ id: action.id, moment_id: action.momentId, author_id: user.id, body: action.texte }, { onConflict: 'id', ignoreDuplicates: true })
    }
    if (reponse.error) throw reponse.error
  }

  // Une seule réaction en attente par moment (la dernière gagne), une vue
  // par moment, un mot par id.
  const memeCible = (a, b) => a.type === b.type && (a.type === 'mot' ? a.id === b.id : a.momentId === b.momentId)
  async function majFile(f) {
    const file = (await kv.get(CLE_ACTIONS)) || []
    await kv.set(CLE_ACTIONS, f(file))
  }

  async function agir(action) {
    try {
      if (!enLigne()) throw new TypeError('hors ligne')
      await executer(action)
      // Une action plus ancienne en file ne doit pas l'écraser au rejeu.
      if (action.type === 'reaction') await majFile((file) => file.filter((a) => !memeCible(a, action)))
      return 'envoye'
    } catch (err) {
      if (!reseau(err)) throw err
      await majFile((file) => [...file.filter((a) => !memeCible(a, action)), action])
      return 'file'
    }
  }

  // Rejoue la file au retour du réseau. Un refus du serveur (moment supprimé
  // entre-temps, par exemple) retire l'action ; une panne la garde.
  async function rejouerActions() {
    if (!enLigne()) return 0
    const file = (await kv.get(CLE_ACTIONS)) || []
    if (!file.length) return 0
    const gardees = []
    for (const action of file) {
      try { await executer(action) } catch (err) { if (reseau(err)) gardees.push(action) }
    }
    // Des actions ont pu s'ajouter pendant le rejeu : elles priment sur une
    // action gardée de même cible (plus récentes).
    const signature = (a) => JSON.stringify(a)
    const rejouees = new Set(file.map(signature))
    await majFile((courante) => {
      const nouvelles = courante.filter((a) => !rejouees.has(signature(a)))
      return [...gardees.filter((g) => !nouvelles.some((n) => memeCible(n, g))), ...nouvelles]
    })
    return file.length - gardees.length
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
    // Hors ligne : la dernière réponse gardée (sans les moments expirés).
    async listerFil() {
      try {
        // Hors ligne connu : pas d'appel (supabase-js relance les GET 3 fois,
        // soit ~7 s avant de rendre la main).
        if (!enLigne()) throw new TypeError('hors ligne')
        const { data, error } = await client
          .from('story_moments')
          .select(SELECTION)
          .gt('posted_at', debutFenetre(maintenant()))
          .order('posted_at', { ascending: true })
          .order('position', { ascending: true })
        if (error) throw error
        const fil = (data || []).map(normaliserMoment)
        await kv.set(CLE_FIL, fil)
        return fil
      } catch (err) {
        const garde = reseau(err) ? await kv.get(CLE_FIL) : null
        if (!garde) throw err
        return filtrerActifs(garde, maintenant())
      }
    },

    // Affichage instantané au démarrage, avant la réponse du serveur.
    async filEnCache() {
      const garde = await kv.get(CLE_FIL)
      return garde ? filtrerActifs(garde, maintenant()) : null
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
    marquerVu: (momentId) => agir({ type: 'vue', momentId }),
    reagir: (momentId, emoji) => agir({ type: 'reaction', momentId, emoji: emoji || null }),
    repondre: ({ id, momentId, texte }) => agir({ type: 'mot', id, momentId, texte }),
    rejouerActions,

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
        let data
        try {
          const reponse = await client.storage.from(BUCKET).createSignedUrls(manquants, DUREE_URL_S)
          if (reponse.error) throw reponse.error
          data = reponse.data
        } catch (err) {
          if (!reseau(err)) throw err
          // Hors ligne : URL sans jeton, servie par le cache du service
          // worker si l'image a déjà été vue (sinon, message « pas chargé »).
          for (const chemin of manquants) resultat[chemin] = urlHorsLigne(urlStorage, chemin)
          return resultat
        }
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
