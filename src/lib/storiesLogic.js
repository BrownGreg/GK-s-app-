// Logique pure des Moments (sans React ni Supabase), testée à part.
//
// Forme d'un moment côté UI (produite par storiesRepo) :
//   { id, couple_id, author_id, batch_id, storage_path, width, height,
//     caption, taken_at, posted_at, local_day, position,
//     vues:      [{ profil_id, seen_at }],
//     reactions: [{ profil_id, emoji }],      // même forme que les messages du jour
//     mots:      [{ id, auteur, texte, cree_le }] }

import { jourLocal } from './store'
import { EMOJIS_REACTION } from './messagesJourLogic'

export const DUREE_VISIBLE_MS = 24 * 60 * 60 * 1000

// SPEC §7a : 6 emojis, le même jeu que le message du jour (ses 6 premiers).
// Les 6 de la maquette (StoryViewer), pris dans le jeu du message du jour.
export const EMOJIS_MOMENTS = ['❤️', '😂', '😮', '🥹', '🔥', '👏'].filter((e) => EMOJIS_REACTION.includes(e))

// Seuil à partir duquel l'anneau devient un cercle plein (SPEC §2).
export const SEGMENTS_MAX = 9

export function cheminStorage(coupleId, auteurId, momentId) {
  return `${coupleId}/${auteurId}/${momentId}.jpg`
}

// Début de la fenêtre de 24 h glissantes, en ISO (pour la requête du fil).
export function debutFenetre(maintenant = new Date()) {
  return new Date(maintenant.getTime() - DUREE_VISIBLE_MS).toISOString()
}

export function estActif(moment, maintenant = new Date()) {
  return new Date(moment.posted_at).getTime() > maintenant.getTime() - DUREE_VISIBLE_MS
}

export function filtrerActifs(moments, maintenant = new Date()) {
  return moments.filter((m) => estActif(m, maintenant))
}

// Délai (ms) avant que le prochain moment ne sorte du fil, ou null.
export function delaiProchaineExpiration(moments, maintenant = new Date()) {
  const delais = moments
    .map((m) => new Date(m.posted_at).getTime() + DUREE_VISIBLE_MS - maintenant.getTime())
    .filter((d) => d > 0)
  return delais.length ? Math.min(...delais) : null
}

// Ordre de lecture. Les photos d'un lot partent en parallèle : leur posted_at
// suit l'ordre d'arrivée, pas l'ordre choisi. Chaque lot est donc daté par
// son premier moment, puis trié par position dans le lot.
export function ordonnerMoments(moments) {
  const debutLot = new Map()
  for (const m of moments) {
    if (!m.batch_id) continue
    const t = new Date(m.posted_at).getTime()
    if (!debutLot.has(m.batch_id) || t < debutLot.get(m.batch_id)) debutLot.set(m.batch_id, t)
  }
  const cle = (m) => (m.batch_id ? debutLot.get(m.batch_id) : new Date(m.posted_at).getTime())
  return [...moments].sort((a, b) =>
    (cle(a) - cle(b)) || ((a.batch_id || '') < (b.batch_id || '') ? -1 : (a.batch_id || '') > (b.batch_id || '') ? 1 : 0)
    || (a.position - b.position) || (new Date(a.posted_at) - new Date(b.posted_at)) || (a.id < b.id ? -1 : 1))
}

export function momentsDe(moments, auteurId) {
  return ordonnerMoments(moments.filter((m) => m.author_id === auteurId))
}

export function vuLe(moment, profilId) {
  return moment.vues?.find((v) => v.profil_id === profilId)?.seen_at || null
}

// « Vu » signifie toujours « vu par l'autre » (SPEC §1).
export function vuParPartenaireLe(moment) {
  return moment.vues?.find((v) => v.profil_id !== moment.author_id)?.seen_at || null
}

// État de l'anneau d'une story, vue par `spectateurId`.
// segments : un booléen « vu » par moment, dans l'ordre chronologique.
// Halo autour d'une photo (SPEC §2) : 'new' s'il reste un moment actif non
// vu, 'seen' si tout est vu (ou s'il s'agit de ses propres moments), 'none'
// s'il n'y a rien en ligne.
export function etatHalo(anneau, { proprietaire = false } = {}) {
  if (!anneau?.total) return 'none'
  if (proprietaire) return 'seen'
  return anneau.nonVus > 0 ? 'new' : 'seen'
}

export function etatAnneau(moments, spectateurId) {
  const segments = ordonnerMoments(moments).map((m) => !!vuLe(m, spectateurId))
  const vus = segments.filter(Boolean).length
  const etat = segments.length === 0 ? 'aucune'
    : vus === segments.length ? 'vue'
      : vus === 0 ? 'nonvue'
        : 'partielle'
  return { etat, total: segments.length, vus, nonVus: segments.length - vus, segments, plein: segments.length >= SEGMENTS_MAX }
}

// La visionneuse s'ouvre sur le premier moment non vu, sinon le premier.
export function indexPremierNonVu(moments, spectateurId) {
  const i = moments.findIndex((m) => !vuLe(m, spectateurId))
  return i === -1 ? 0 : i
}

// SPEC §1 : taken_at si la photo a été prise le jour local de la publication,
// sinon posted_at (une vieille photo de la galerie n'affiche pas une heure
// trompeuse). Le jour de prise est calculé dans le fuseau de l'appareil.
export function heureAffichee(moment) {
  if (moment.taken_at && jourLocal(new Date(moment.taken_at)) === moment.local_day) return moment.taken_at
  return moment.posted_at
}

// Archive : { 'AAAA-MM-JJ': [moments du jour, triés] }
export function momentsParJour(moments) {
  const parJour = {}
  for (const m of moments) (parJour[m.local_day] ||= []).push(m)
  for (const jour of Object.keys(parJour)) parJour[jour] = ordonnerMoments(parJour[jour])
  return parJour
}

// Mise à jour optimiste : marque `momentId` comme vu par `profilId`.
export function avecVue(moments, momentId, profilId, seenAt = new Date().toISOString()) {
  return moments.map((m) => {
    if (m.id !== momentId || vuLe(m, profilId)) return m
    return { ...m, vues: [...(m.vues || []), { profil_id: profilId, seen_at: seenAt }] }
  })
}

// Normalise une ligne du SDK (relations imbriquées) vers la forme UI.
// Mots laissés sur des moments, à montrer aussi dans les « Messages du jour »
// (wireframe 6b). `auteurId` : ne garder que les mots de cette personne ;
// `jour` : ne garder que ceux écrits ce jour-là (date locale). Ordre
// chronologique, chaque entrée garde son moment pour pouvoir l'ouvrir.
export function motsSurMoments(moments, { auteurId = null, jour = null } = {}) {
  return moments
    .flatMap((moment) => (moment.mots || []).map((mot) => ({ mot, moment })))
    .filter(({ mot }) => (!auteurId || mot.auteur === auteurId) && (!jour || jourLocal(new Date(mot.cree_le)) === jour))
    .sort((a, b) => a.mot.cree_le.localeCompare(b.mot.cree_le))
}

export function normaliserMoment({ story_views: vues, story_reactions: reactions, story_replies: mots, ...m }) {
  return {
    ...m,
    vues: (vues || []).map((v) => ({ profil_id: v.viewer_id, seen_at: v.seen_at })),
    reactions: (reactions || []).map((r) => ({ profil_id: r.user_id, emoji: r.emoji })),
    mots: (mots || [])
      .map((r) => ({ id: r.id, auteur: r.author_id, texte: r.body, cree_le: r.created_at }))
      .sort((a, b) => new Date(a.cree_le) - new Date(b.cree_le))
  }
}

// Légendes et mots se comptent en graphèmes (un emoji composé = 1),
// avec repli sur les points de code sans Intl.Segmenter (ACCEPTANCE §2).
const segmenteur = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null

function graphemes(texte) {
  return segmenteur ? [...segmenteur.segment(texte)].map((s) => s.segment) : [...texte]
}

export function compterGraphemes(texte = '') {
  return graphemes(texte).length
}

export function tronquerGraphemes(texte = '', max) {
  const g = graphemes(texte)
  return g.length <= max ? texte : g.slice(0, max).join('')
}
