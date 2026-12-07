// File d'envoi des Moments (TECH §3) : fiable, persistée en IndexedDB, reprise
// après fermeture ou rechargement de l'app.
//
//   * un lot (story_batches) est créé avant le premier upload ;
//   * 2 envois en parallèle au plus, un seul worker à la fois ;
//   * échec : nouvel essai après 2 s, 4 s, 8 s ; au 4e échec → « failed »
//     (ACCEPTANCE §3, qui prime sur les 16 s de TECH §3) ;
//   * relance sur `online`, retour au premier plan et démarrage de l'app ;
//   * erreur définitive (fichier refusé, limite) : le moment est retiré du
//     lot, le reste part normalement.
//
// Le transport (Supabase ou local) est injecté : voir storiesRepo.js.

import { get as idbGet, set as idbSet, del as idbDel } from 'idb-keyval'

export const ESSAIS_MAX = 4
export const DELAI_BASE_MS = 2000
export const PARALLELE = 2

const CLE_FILE = 'moments:file:v1'
const cleBlob = (id) => `moments:envoi:${id}`

export const delaiApres = (essais) => DELAI_BASE_MS * 2 ** (essais - 1)

export function creerFileEnvoi({
  transport,
  kv = { get: idbGet, set: idbSet, del: idbDel },
  maintenant = () => Date.now(),
  enLigne = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
  planifier = (f, ms) => setTimeout(f, ms),
  annulerPlan = (id) => clearTimeout(id)
}) {
  let etat = { lots: [], items: [] } // persisté
  let succes = [] // lots terminés, affichés puis oubliés (non persistés)
  let charge = null
  let verrou = false
  let encore = false
  let minuteur = null
  const abonnes = new Set()
  const ecouteurs = new Set()

  const charger = () => (charge ||= kv.get(CLE_FILE).then((e) => { if (e) etat = e }))
  const sauver = () => kv.set(CLE_FILE, etat)
  const emettre = (evenement) => ecouteurs.forEach((f) => f(evenement))

  /* ---------------------------------------------------------------- vue */

  function instantane() {
    const horsLigne = !enLigne()
    const lots = etat.lots.map((lot) => {
      const items = etat.items.filter((i) => i.batchId === lot.batchId)
      const envoyes = items.filter((i) => i.state === 'done').length
      const enEchec = items.filter((i) => i.state === 'failed').length
      const enCours = items.filter((i) => i.state === 'pending' || i.state === 'uploading').length
      const statut = enEchec && !enCours ? 'echec' : horsLigne ? 'attente' : 'envoi'
      return {
        batchId: lot.batchId, total: items.length, envoyes, enEchec, statut,
        premier: items.sort((a, b) => a.position - b.position)[0]?.momentId,
        progression: items.length ? envoyes / items.length : 0
      }
    }).filter((l) => l.total > 0)
    return { lots: [...lots, ...succes] }
  }

  let dernier = instantane()
  const notifier = () => { dernier = instantane(); abonnes.forEach((f) => f()) }

  /* ------------------------------------------------------------ actions */

  async function ajouterLot({ batchId, coupleId, authorId, localDay, photos }) {
    await charger()
    for (const p of photos) await kv.set(cleBlob(p.id), p.blob)
    etat.lots.push({ batchId, coupleId, authorId, localDay, cree: false, creeLe: maintenant() })
    photos.forEach((p, position) => etat.items.push({
      batchId, momentId: p.id, caption: p.caption || null, takenAt: p.takenAt,
      width: p.largeur, height: p.hauteur, position, essais: 0, state: 'pending', prochainEssai: 0
    }))
    await sauver()
    notifier()
    traiter()
  }

  // `online`, retour au premier plan, démarrage, bouton « Réessayer ».
  async function relancer() {
    await charger()
    let change = false
    for (const i of etat.items) {
      // « uploading » sans worker actif = envoi interrompu par un rechargement.
      const interrompu = i.state === 'uploading' && !verrou
      if (i.state === 'failed' || interrompu) { i.state = 'pending'; i.essais = 0; i.prochainEssai = 0; change = true }
      else if (i.state === 'pending' && i.prochainEssai > maintenant()) { i.prochainEssai = 0; change = true }
    }
    if (change) await sauver()
    notifier()
    return traiter()
  }

  // × du bandeau : retire ce qui n'est pas parti. Lot vide → « cancelled » ;
  // sinon il sera clos avec le nombre réellement envoyé.
  async function annuler(batchId) {
    await charger()
    const retires = etat.items.filter((i) => i.batchId === batchId && (i.state === 'pending' || i.state === 'failed'))
    for (const i of retires) await kv.del(cleBlob(i.momentId))
    etat.items = etat.items.filter((i) => !retires.includes(i))
    const restants = etat.items.filter((i) => i.batchId === batchId)
    const lot = etat.lots.find((l) => l.batchId === batchId)
    if (lot && restants.length === 0) {
      etat.lots = etat.lots.filter((l) => l !== lot)
      if (lot.cree) { try { await transport.annulerLot(batchId) } catch { /* lot resté « uploading » : sans effet visible */ } }
    }
    await sauver()
    notifier()
    if (restants.length) traiter()
  }

  // Depuis l'aperçu d'un lot en échec : garde les photos listées (légendes à jour).
  async function majLot(batchId, photos) {
    await charger()
    const garder = new Map(photos.map((p, position) => [p.id, { ...p, position }]))
    const retires = etat.items.filter((i) => i.batchId === batchId && i.state !== 'done' && !garder.has(i.momentId))
    for (const i of retires) await kv.del(cleBlob(i.momentId))
    etat.items = etat.items.filter((i) => !retires.includes(i)).map((i) => {
      const p = garder.get(i.momentId)
      return p && i.state !== 'done' ? { ...i, caption: p.caption || null, position: p.position } : i
    })
    await sauver()
    if (!etat.items.some((i) => i.batchId === batchId)) await annuler(batchId)
    return relancer()
  }

  // Photos d'un lot non terminé, pour rouvrir l'aperçu.
  async function photosDuLot(batchId) {
    await charger()
    const items = etat.items.filter((i) => i.batchId === batchId && i.state !== 'done').sort((a, b) => a.position - b.position)
    const photos = []
    for (const i of items) {
      const blob = await kv.get(cleBlob(i.momentId))
      if (blob) photos.push({ id: i.momentId, blob, caption: i.caption || '', takenAt: i.takenAt, largeur: i.width, hauteur: i.height })
    }
    return photos
  }

  function oublierSucces(batchId) {
    succes = succes.filter((s) => s.batchId !== batchId)
    notifier()
  }

  /* ------------------------------------------------------------- worker */

  function traiter() {
    if (verrou) { encore = true; return Promise.resolve() }
    verrou = true
    const tourner = async () => {
      try {
        await charger()
        do { encore = false; await passe() } while (encore)
      } finally {
        verrou = false
      }
    }
    // Un seul worker même avec plusieurs onglets ouverts, si le navigateur le permet.
    const locks = typeof navigator !== 'undefined' ? navigator.locks : null
    return locks?.request ? locks.request('moments-file-envoi', tourner) : tourner()
  }

  async function echec(item, err) {
    item.essais += 1
    if (err?.definitif) {
      etat.items = etat.items.filter((i) => i !== item)
      await kv.del(cleBlob(item.momentId))
      emettre({ type: 'refuse', cle: err.cleMessage || 'moments.error.unreadable' })
    } else if (item.essais >= ESSAIS_MAX) {
      item.state = 'failed'
    } else {
      item.state = 'pending'
      item.prochainEssai = maintenant() + delaiApres(item.essais)
    }
  }

  async function envoyer(item) {
    const lot = etat.lots.find((l) => l.batchId === item.batchId)
    item.state = 'uploading'
    notifier()
    try {
      if (!lot.cree) {
        const attendus = etat.items.filter((i) => i.batchId === lot.batchId).length
        await transport.creerLot({ batchId: lot.batchId, expected: attendus })
        lot.cree = true
      }
      const blob = await kv.get(cleBlob(item.momentId))
      if (!blob) throw Object.assign(new Error('blob_perdu'), { definitif: true })
      await transport.envoyerMoment({
        momentId: item.momentId, batchId: lot.batchId, coupleId: lot.coupleId, authorId: lot.authorId,
        blob, caption: item.caption, takenAt: item.takenAt, localDay: lot.localDay,
        position: item.position, width: item.width, height: item.height
      })
      item.state = 'done'
      emettre({ type: 'moment', momentId: item.momentId })
    } catch (err) {
      await echec(item, err)
    }
    await sauver()
    notifier()
  }

  async function clore() {
    for (const lot of [...etat.lots]) {
      const items = etat.items.filter((i) => i.batchId === lot.batchId)
      if (items.some((i) => i.state !== 'done')) continue
      if (items.length && lot.cree) {
        try { await transport.finaliserLot({ batchId: lot.batchId, count: items.length }) } catch { continue } // retenté au prochain passage
        // Une notification par lot (SPEC §6) : le serveur décide (anti-rafale,
        // réglage coupé) et ignore un second appel pour le même lot.
        Promise.resolve(transport.notifierLot?.({ batchId: lot.batchId })).catch(() => {})
      }
      for (const i of items) await kv.del(cleBlob(i.momentId))
      etat.items = etat.items.filter((i) => i.batchId !== lot.batchId)
      etat.lots = etat.lots.filter((l) => l !== lot)
      if (items.length) {
        succes = [...succes, { batchId: lot.batchId, total: items.length, envoyes: items.length, statut: 'succes', premier: items[0].momentId, progression: 1, termineLe: maintenant() }]
        emettre({ type: 'termine', batchId: lot.batchId, n: items.length })
      }
      await sauver()
    }
  }

  async function passe() {
    if (minuteur) { annulerPlan(minuteur); minuteur = null }
    if (!enLigne()) { notifier(); return }
    for (;;) {
      const dus = etat.items.filter((i) => i.state === 'pending' && i.prochainEssai <= maintenant()).slice(0, PARALLELE)
      if (!dus.length) break
      await Promise.all(dus.map(envoyer))
    }
    await clore()
    const prochains = etat.items.filter((i) => i.state === 'pending').map((i) => i.prochainEssai)
    if (prochains.length) {
      minuteur = planifier(() => { minuteur = null; traiter() }, Math.max(0, Math.min(...prochains) - maintenant()))
    }
    notifier()
  }

  return {
    ajouterLot, relancer, annuler, majLot, photosDuLot, oublierSucces,
    demarrer: relancer,
    // useSyncExternalStore
    abonner(f) { abonnes.add(f); return () => abonnes.delete(f) },
    instantane: () => dernier,
    ecouterEvenements(f) { ecouteurs.add(f); return () => ecouteurs.delete(f) },
    // Tests
    _etat: () => etat
  }
}
