import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { storiesRepo } from './storiesRepo'
import { avecReaction, prochaineReaction } from './messagesJourLogic'
import { avecVue, delaiProchaineExpiration, etatAnneau, filtrerActifs, momentsDe, vuLe } from './storiesLogic'

const DELAI_RECHARGE_MS = 300 // regroupe les rafales d'évènements temps réel

// Fil des Moments (24 h glissantes) du couple, tenu à jour en temps réel.
// Les actions sont optimistes ; en cas d'échec, on recharge depuis le serveur.
export function useStories({ profil, partenaire, actif = true, repo = storiesRepo } = {}) {
  const [moments, setMoments] = useState([])
  const [charge, setCharge] = useState(false)
  const [erreur, setErreur] = useState(null)
  const [maintenant, setMaintenant] = useState(() => new Date())
  const minuteur = useRef(null)

  const recharger = useCallback(async () => {
    try {
      setMoments(await repo.listerFil())
      setErreur(null)
    } catch (e) {
      setErreur(e)
    } finally {
      setCharge(true)
      setMaintenant(new Date())
    }
  }, [repo])

  const rechargerBientot = useCallback(() => {
    clearTimeout(minuteur.current)
    minuteur.current = setTimeout(recharger, DELAI_RECHARGE_MS)
  }, [recharger])

  // Vues, réactions et mots mis en file hors ligne : rejoués au retour du
  // réseau (et à l'ouverture), puis on recharge pour voir l'état serveur.
  const rejouer = useCallback(async () => {
    if (!repo.rejouerActions) return
    try { if (await repo.rejouerActions()) rechargerBientot() } catch { /* on retentera */ }
  }, [repo, rechargerBientot])

  useEffect(() => {
    if (!actif || !profil?.couple_id) return
    let vivant = true
    // Affichage immédiat depuis le dernier fil connu (hors ligne, démarrage).
    repo.filEnCache?.().then((fil) => {
      if (vivant && fil?.length) setMoments((actuels) => (actuels.length ? actuels : fil))
    }).catch(() => {})
    recharger()
    rejouer()
    repo.retenterSuppressions().catch(() => {})
    const arreter = repo.ecouter(profil.couple_id, rechargerBientot)
    const auRetour = () => { if (document.visibilityState === 'visible') { recharger(); rejouer() } }
    const enLigne = () => { rejouer(); recharger(); repo.retenterSuppressions().catch(() => {}) }
    document.addEventListener('visibilitychange', auRetour)
    window.addEventListener('online', enLigne)
    return () => {
      vivant = false
      arreter()
      clearTimeout(minuteur.current)
      document.removeEventListener('visibilitychange', auRetour)
      window.removeEventListener('online', enLigne)
    }
  }, [actif, profil?.couple_id, repo, recharger, rechargerBientot, rejouer])

  // Un moment sort du fil à 24 h pile, même sans évènement serveur.
  useEffect(() => {
    const delai = delaiProchaineExpiration(moments, maintenant)
    if (delai == null) return
    const id = setTimeout(() => setMaintenant(new Date()), Math.min(delai + 50, 2 ** 31 - 1))
    return () => clearTimeout(id)
  }, [moments, maintenant])

  const actifs = useMemo(() => filtrerActifs(moments, maintenant), [moments, maintenant])
  const storyPartenaire = useMemo(() => (partenaire ? momentsDe(actifs, partenaire.id) : []), [actifs, partenaire])
  const maStory = useMemo(() => (profil ? momentsDe(actifs, profil.id) : []), [actifs, profil])
  const anneauPartenaire = useMemo(() => etatAnneau(storyPartenaire, profil?.id), [storyPartenaire, profil])
  // Sa propre story : « vu » = vu par l'autre.
  const anneauMoi = useMemo(() => etatAnneau(maStory, partenaire?.id), [maStory, partenaire])

  const marquerVu = useCallback(async (moment) => {
    if (!profil || moment.author_id === profil.id || vuLe(moment, profil.id)) return
    setMoments((liste) => avecVue(liste, moment.id, profil.id))
    try { await repo.marquerVu(moment.id, profil.id) } catch { rechargerBientot() }
  }, [profil, repo, rechargerBientot])

  const reagir = useCallback(async (moment, emoji) => {
    if (!profil || moment.author_id === profil.id) return
    const nouvelle = prochaineReaction(moment, profil.id, emoji)
    setMoments((liste) => liste.map((m) => (m.id === moment.id ? avecReaction(m, profil.id, nouvelle) : m)))
    let statut
    try { statut = await repo.reagir(moment.id, nouvelle, profil.id) } catch (e) { recharger(); throw e }
    return statut === 'file' ? 'file' : 'envoye'
  }, [profil, repo, recharger])

  const repondre = useCallback(async (moment, texte) => {
    if (!profil || moment.author_id === profil.id) return
    const mot = { id: crypto.randomUUID(), auteur: profil.id, texte, cree_le: new Date().toISOString() }
    setMoments((liste) => liste.map((m) => (m.id === moment.id ? { ...m, mots: [...(m.mots || []), mot] } : m)))
    let statut
    try { statut = await repo.repondre({ id: mot.id, momentId: moment.id, texte }, profil.id) } catch (e) { recharger(); throw e }
    return statut === 'file' ? 'file' : 'envoye'
  }, [profil, repo, recharger])

  const supprimer = useCallback(async (moment) => {
    setMoments((liste) => liste.filter((m) => m.id !== moment.id))
    try { await repo.supprimer(moment) } catch (e) { recharger(); throw e }
  }, [repo, recharger])

  return {
    charge, erreur, moments: actifs, storyPartenaire, maStory, anneauPartenaire, anneauMoi,
    recharger, marquerVu, reagir, repondre, supprimer, urlsSignees: repo.urlsSignees
  }
}
