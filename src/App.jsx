import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { store, isRemote, jourLocal } from './lib/store'
import { supabase } from './lib/supabase'
import { useLangue } from './lib/i18n'
import { BarreOnglets } from './components/Commun'
import { FicheEnvie, FormulaireEnvie } from './components/Panneaux'
import { FicheSouhait, FormulaireSouhait } from './components/Souhaits'
import ProfilEcran from './screens/ProfilEcran'
// MapLibre pèse lourd : on ne le charge qu'à l'ouverture de l'onglet Carte.
const CarteEcran = lazy(() => import('./screens/CarteEcran'))
import ListeEcran from './screens/ListeEcran'
import AFaireEcran from './screens/AFaireEcran'
import WishlistEcran from './screens/WishlistEcran'
import RequestsEcran from './screens/RequestsEcran'
import BoutiqueEcran from './screens/BoutiqueEcran'
import NouvelArticleEcran from './screens/NouvelArticleEcran'
import AssistantEcran from './screens/AssistantEcran'
import CapsulesEcran from './screens/CapsulesEcran'
import { compterAOuvrir, delaiProchaineOuverture } from './lib/capsulesLogic'
import ConnexionEcran from './screens/ConnexionEcran'
import { BarreMoments, FeuilleRienAujourdhui } from './components/MomentsEntree'
import { useStories } from './lib/useStories'
import { storiesRepo, transportEnvoi } from './lib/storiesRepo'
import { creerFileEnvoi } from './lib/fileEnvoi'
import { indexPremierNonVu } from './lib/storiesLogic'
import { useSigne } from './lib/useSigne'
import { useNotifications } from './lib/useNotifications'
import { FeuilleNotifications } from './components/ClocheNotifications'
import { creerDemoMoments, lireDemoMoments } from './lib/storiesDemo'
// La caméra n'est chargée qu'à l'ouverture (bundle initial léger).
const CameraMoments = lazy(() => import('./components/CameraMoments'))
const ApercuMoments = lazy(() => import('./components/ApercuMoments'))
const StoryViewer = lazy(() => import('./components/StoryViewer'))
// Moments : ce qui ne sert qu'après un geste (« + », un envoi) est chargé à la
// demande, pour tenir le budget de l'onglet initial (ACCEPTANCE §7).
// Ils sont préchargés au repos : partager doit marcher hors ligne, même
// sans service worker (premier lancement, Safari non installé).
const chargerSource = () => import('./components/FeuilleSource')
const chargerBandeau = () => import('./components/BandeauEnvoi')
const chargerPreparation = () => import('./lib/preparerImage')
const FeuilleSource = lazy(() => chargerSource().then((m) => ({ default: m.FeuilleSource })))
const BandeauEnvoi = lazy(() => chargerBandeau().then((m) => ({ default: m.BandeauEnvoi })))
function prechargerMoments() {
  const go = () => Promise.all([chargerSource(), chargerBandeau(), chargerPreparation()]).catch(() => {})
  if ('requestIdleCallback' in window) window.requestIdleCallback(go, { timeout: 3000 })
  else setTimeout(go, 1500)
}
// Calendrier (et archive des Moments) : chargé à l'ouverture.
const PanneauCalendrier = lazy(() => import('./components/Calendrier').then((m) => ({ default: m.PanneauCalendrier })))

export default function App() {
  const { t, langue } = useLangue()
  const [profil, setProfil] = useState(null)
  const [chargement, setChargement] = useState(true)
  const [items, setItems] = useState(() => lireCache())
  const [requetes, setRequetes] = useState([])
  const [boutique, setBoutique] = useState([])
  const [achats, setAchats] = useState([])
  const [capsules, setCapsules] = useState([])
  const [capsulesOuvertes, setCapsulesOuvertes] = useState(false)
  const [boutiqueOuverte, setBoutiqueOuverte] = useState(null) // null | 'partenaire' | 'mine' | 'achats'
  const [articleOuvert, setArticleOuvert] = useState(null) // null | 'nouveau' | article existant à éditer
  const [onglet, setOnglet] = useState('liste')
  const [fiche, setFiche] = useState(null)
  const [formulaire, setFormulaire] = useState(null) // null | { lieu }
  const [edition, setEdition] = useState(null) // envie en cours d'édition
  const [souhaits, setSouhaits] = useState([])
  const [ficheSouhait, setFicheSouhait] = useState(null) // id du souhait ouvert
  const [formulaireSouhait, setFormulaireSouhait] = useState(null) // null | 'nouveau' | souhait à éditer
  const [message, setMessage] = useState('')
  const [profilOuvert, setProfilOuvert] = useState(false)
  const [calendrierOuvert, setCalendrierOuvert] = useState(null) // null | { depuisProfil }
  const [partenaire, setPartenaire] = useState(null)

  /* ---------- Session ---------- */

  useEffect(() => {
    let vivant = true
    store.profil()
      .then((p) => { if (vivant) setProfil(p) })
      .catch((e) => { if (vivant) signaler(t(e.message) || t('profil_introuvable')) })
      .finally(() => { if (vivant) setChargement(false) })
    if (isRemote) {
      const { data } = supabase.auth.onAuthStateChange(async () => {
        try {
          const p = await store.profil()
          if (vivant) setProfil(p)
        } catch (e) {
          if (vivant) signaler(t(e.message) || t('profil_introuvable'))
        }
      })
      return () => { vivant = false; data.subscription.unsubscribe() }
    }
    return () => { vivant = false }
  }, [])

  /* ---------- Données ---------- */

  const rafraichir = useCallback(async () => {
    try {
      const liste = await store.lister()
      setItems(liste)
      ecrireCache(liste)
    } catch {
      signaler(t('synchro_impossible'))
    }
  }, [t])

  useEffect(() => {
    if (!profil?.couple_id) return
    rafraichir()
    return store.ecouter(rafraichir)
  }, [profil?.couple_id, rafraichir])

  const rafraichirRequetes = useCallback(async () => {
    try { setRequetes(await store.listerRequetes()) } catch { /* pas critique, on retentera plus tard */ }
  }, [])

  useEffect(() => {
    if (!profil?.couple_id) return
    rafraichirRequetes()
    return store.ecouterRequetes(rafraichirRequetes)
  }, [profil?.couple_id, rafraichirRequetes])

  const rafraichirBoutique = useCallback(async () => {
    try { setBoutique(await store.listerBoutique()) } catch { /* pas critique, on retentera plus tard */ }
  }, [])

  const rafraichirAchats = useCallback(async () => {
    try { setAchats(await store.listerAchats()) } catch { /* pas critique, on retentera plus tard */ }
  }, [])

  useEffect(() => {
    if (!profil?.couple_id) return
    rafraichirBoutique()
    rafraichirAchats()
  }, [profil?.couple_id, rafraichirBoutique, rafraichirAchats])

  const rafraichirCapsules = useCallback(async () => {
    try { setCapsules(await store.listerCapsules()) } catch { /* pas critique, on retentera plus tard */ }
  }, [])

  useEffect(() => {
    if (!profil?.couple_id) return
    rafraichirCapsules()
    // Retour sur l'app (téléphone déverrouillé, onglet rouvert) : une
    // capsule a pu s'ouvrir entre-temps, aucun événement temps réel ne le dit.
    const auRetour = () => { if (document.visibilityState === 'visible') rafraichirCapsules() }
    document.addEventListener('visibilitychange', auRetour)
    const arreter = store.ecouterCapsules(rafraichirCapsules)
    return () => { document.removeEventListener('visibilitychange', auRetour); arreter() }
  }, [profil?.couple_id, rafraichirCapsules])

  // App restée ouverte : on rafraîchit pile au moment où la prochaine
  // capsule s'ouvre (plafonné à un jour, setTimeout ne tient pas au-delà de ~24 j).
  useEffect(() => {
    const delai = delaiProchaineOuverture(capsules)
    if (delai === null) return
    const minuterie = setTimeout(rafraichirCapsules, Math.min(delai + 1000, 24 * 3600e3))
    return () => clearTimeout(minuterie)
  }, [capsules, rafraichirCapsules])

  const rafraichirSouhaits = useCallback(async () => {
    try { setSouhaits(await store.listerSouhaits()) } catch { /* pas critique, on retentera plus tard */ }
  }, [])

  useEffect(() => {
    if (!profil?.couple_id) return
    rafraichirSouhaits()
    return store.ecouterSouhaits(rafraichirSouhaits)
  }, [profil?.couple_id, rafraichirSouhaits])

  useEffect(() => {
    if (!isRemote || !profil?.couple_id) { setPartenaire(null); return }
    store.partenaire(profil.couple_id).then(setPartenaire).catch(() => setPartenaire(null))
  }, [profil?.couple_id, profilOuvert])

  /* ---------- Moments (stories) ---------- */

  // Démo des états de l'anneau, en développement seulement (?demo-moments=…).
  const demoMoments = useMemo(() => {
    if (!import.meta.env.DEV || !profil?.id) return null
    const etats = lireDemoMoments()
    return etats ? creerDemoMoments(etats, profil) : null
  }, [profil?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const partenaireMoments = demoMoments?.partenaire ?? partenaire
  const moments = useStories({
    profil, partenaire: partenaireMoments, actif: !!profil?.couple_id, repo: demoMoments?.repo ?? storiesRepo
  })
  const signe = useSigne(profil, t)
  const [rienOuvert, setRienOuvert] = useState(false)
  const [capture, setCapture] = useState(null) // null | 'source' | 'camera'
  // Aperçu ouvert : { photos, batchId? } (batchId = lot en échec rouvert).
  const [lotMoments, setLotMoments] = useState(null)

  // File d'envoi persistée (IndexedDB) ; en démo, elle range dans la démo.
  const fileEnvoi = useMemo(() => creerFileEnvoi({
    transport: demoMoments ? demoMoments.transport : transportEnvoi
  }), [demoMoments])
  const envoi = useSyncExternalStore(fileEnvoi.abonner, fileEnvoi.instantane)
  const miniaturesLots = useRef(new Map()) // batchId -> URL de la 1re photo
  const { recharger: rechargerMoments } = moments
  useEffect(() => {
    if (!profil?.couple_id) return
    fileEnvoi.demarrer()
    const relancer = () => fileEnvoi.relancer()
    const auRetour = () => document.visibilityState === 'visible' && relancer()
    window.addEventListener('online', relancer)
    window.addEventListener('offline', relancer) // met à jour l'état « hors ligne »
    document.addEventListener('visibilitychange', auRetour)
    const arreter = fileEnvoi.ecouterEvenements((e) => {
      if (e.type === 'moment' || e.type === 'termine') rechargerMoments()
      if (e.type === 'refuse') signaler(t(e.cle))
    })
    return () => {
      arreter()
      window.removeEventListener('online', relancer)
      window.removeEventListener('offline', relancer)
      document.removeEventListener('visibilitychange', auRetour)
    }
  }, [fileEnvoi, profil?.couple_id, rechargerMoments]) // eslint-disable-line react-hooks/exhaustive-deps
  const ouvrirSource = useCallback(() => setCapture('source'), [])
  // Visionneuse : { auteurId, depart } ; s'ouvre sur le premier non vu.
  const [story, setStory] = useState(null)
  const voirStory = (auteurId, momentId = null) => {
    const deMoi = auteurId === profil.id
    const liste = deMoi ? moments.maStory : moments.storyPartenaire
    if (!liste.length) return
    const cible = momentId ? liste.findIndex((m) => m.id === momentId) : -1
    if (cible >= 0) { setStory({ auteurId, depart: cible, ouverture: Date.now() }); return }
    // `ouverture` : clé de montage ; rouvrir pendant l'animation de sortie
    // donne une nouvelle visionneuse que l'ancienne ne referme pas.
    setStory({ auteurId, depart: deMoi ? 0 : indexPremierNonVu(liste, profil.id), ouverture: Date.now() })
  }

  // Lien profond `?moments=<auteur>` (notification) ou message du service
  // worker : ouvre la story de l'auteur dès que le fil est chargé. Story
  // expirée entre-temps : on ne fait rien.
  const [lienMoments, setLienMoments] = useState(() => new URLSearchParams(window.location.search).get('moments'))
  useEffect(() => {
    const sw = navigator.serviceWorker
    if (!sw) return
    const recevoir = (e) => { if (e.data?.type === 'moments:ouvrir') setLienMoments(e.data.auteur) }
    sw.addEventListener('message', recevoir)
    return () => sw.removeEventListener('message', recevoir)
  }, [])
  useEffect(() => {
    if (!lienMoments || !moments.charge || !profil) return
    setLienMoments(null)
    const url = new URL(window.location.href)
    if (url.searchParams.has('moments')) {
      url.searchParams.delete('moments')
      window.history.replaceState(window.history.state, '', url)
    }
    if (lienMoments === profil.id || lienMoments === partenaireMoments?.id) voirStory(lienMoments)
  }, [lienMoments, moments.charge, profil, partenaireMoments]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (profil?.id) prechargerMoments() }, [profil?.id])

  /* ---------- Cloche des notifications ---------- */

  const notifications = useNotifications(isRemote && !!profil?.couple_id)
  // Feuille ouverte : ids des notifications non lues à l'ouverture, qui
  // gardent leur point « nouveau » jusqu'à la fermeture.
  const [notifsOuvertes, setNotifsOuvertes] = useState(null)
  const ouvrirNotifications = () => {
    setNotifsOuvertes(new Set(notifications.liste.filter((n) => !n.lue_le).map((n) => n.id)))
    notifications.toutMarquerLu()
  }
  const ouvrirNotification = (n) => {
    setNotifsOuvertes(null)
    const auteur = new URL(n.url, window.location.origin).searchParams.get('moments')
    if (auteur) setLienMoments(auteur)
  }

  // Langue de l'app enregistrée au profil : story-notify écrit dans celle-ci.
  useEffect(() => {
    if (isRemote && profil?.id) store.majLangue(langue).catch(() => {})
  }, [langue, profil?.id])

  // Galerie ou appareil photo natif : préparation, puis aperçu.
  const preparerLot = async (fichiers) => {
    setCapture(null)
    const { placesRestantes, preparerFichier } = await chargerPreparation()
    const actifs = moments.maStory.length
    const dispo = placesRestantes({ dansLeLot: 0, actifs })
    if (fichiers.length > dispo) signaler(dispo < 10 ? t('moments.limit.active') : t('moments.limit.batch'))
    const lot = []
    for (const f of fichiers.slice(0, dispo)) {
      try { lot.push(await preparerFichier(f)) } catch { signaler(t('moments.error.unreadable')) }
    }
    if (lot.length) setLotMoments({ photos: lot })
  }

  // « Partager » : le lot part dans la file, retour immédiat à l'écran d'origine.
  const partagerLot = (photos) => {
    const enEchec = lotMoments?.batchId
    setLotMoments(null)
    if (enEchec) { fileEnvoi.majLot(enEchec, photos); return }
    const batchId = crypto.randomUUID()
    if (photos[0]?.miniature) miniaturesLots.current.set(batchId, photos[0].miniature)
    fileEnvoi.ajouterLot({ batchId, coupleId: profil.couple_id, authorId: profil.id, localDay: jourLocal(), photos })
  }
  const rouvrirLotEnEchec = async (batchId) => {
    const photos = await fileEnvoi.photosDuLot(batchId)
    if (photos.length) setLotMoments({ photos, batchId })
  }
  // Un seul bandeau : l'échec d'abord, puis l'envoi en cours, puis le succès.
  const lotAffiche = ['echec', 'envoi', 'attente', 'succes'].map((st) => envoi.lots.find((l) => l.statut === st)).find(Boolean)
  const lotEnCours = envoi.lots.find((l) => l.statut === 'envoi' || l.statut === 'attente')

  function signaler(texte) {
    setMessage(texte)
    setTimeout(() => setMessage(''), 3600)
  }

  /* ---------- Actions ---------- */

  const creer = async (donnees) => {
    setFormulaire(null)
    const provisoire = { ...donnees, id: `temp-${Date.now()}`, cree_le: new Date().toISOString() }
    setItems((liste) => [provisoire, ...liste])
    try {
      await store.creer(donnees)
      await rafraichir()
      signaler(t('envie_ajoutee'))
      store.envoyerNotification(t('notif_nouvelle_envie'), donnees.titre)
    } catch (e) {
      setItems((liste) => liste.filter((i) => i.id !== provisoire.id))
      signaler(t(e.message) || t('envie_erreur'))
    }
  }

  const modifier = async (id, patch) => {
    setItems((liste) => liste.map((i) => (i.id === id ? { ...i, ...patch } : i)))
    setFiche((f) => (f && f.id === id ? { ...f, ...patch } : f))
    try {
      await store.modifier(id, patch)
      if (patch.avis) {
        const titre = items.find((i) => i.id === id)?.titre || ''
        store.envoyerNotification(t('notif_nouveau_commentaire'), titre, `avis-${id}`)
      }
    } catch {
      signaler(t('modif_non_enregistree'))
      rafraichir()
    }
  }

  const enregistrerEdition = (id, champs) => {
    setEdition(null)
    modifier(id, champs)
  }

  const basculer = (item) =>
    modifier(item.id, {
      fait: !item.fait,
      date_faite: !item.fait ? new Date().toISOString().slice(0, 10) : null
    })

  const supprimer = async (id) => {
    setFiche(null)
    setItems((liste) => liste.filter((i) => i.id !== id))
    try { await store.supprimer(id) } catch { signaler(t('suppr_non_enregistree')); rafraichir() }
  }

  // `store.ajouterPhoto` persiste déjà la photo côté serveur/local (lecture-fusion-écriture
  // sur la liste actuelle). On ne fait ici que répercuter l'ajout dans l'état React, via des
  // mises à jour fonctionnelles : lire `items`/`fiche` depuis leur closure serait périmé dès
  // qu'on ajoute plusieurs photos à la suite (sélection multiple), puisque React n'a pas
  // forcément re-rendu entre deux appels. Pas de notification ici : voir notifierPhotos.
  const ajouterPhoto = async (id, dataUrl) => {
    const url = await store.ajouterPhoto(id, dataUrl)
    setItems((liste) => liste.map((i) => (i.id === id ? { ...i, photos: [...(i.photos || []), url] } : i)))
    setFiche((f) => (f && f.id === id ? { ...f, photos: [...(f.photos || []), url] } : f))
  }

  // Une seule notification par lot de photos (sélection multiple), pas une
  // par photo ; et un même tag par envie, pour qu'un second lot remplace la
  // notification précédente au lieu de s'empiler.
  const notifierPhotos = (id, nombre) => {
    if (nombre < 1) return
    const titre = items.find((i) => i.id === id)?.titre || ''
    store.envoyerNotification(
      nombre === 1 ? t('notif_nouvelle_photo') : t('notif_nouvelles_photos', { n: nombre }),
      titre,
      `photos-${id}`
    )
  }

  const supprimerPhoto = async (id, url) => {
    const retirer = (photos) => (photos || []).filter((p) => p !== url)
    setItems((liste) => liste.map((i) => (i.id === id ? { ...i, photos: retirer(i.photos) } : i)))
    setFiche((f) => (f && f.id === id ? { ...f, photos: retirer(f.photos) } : f))
    try { await store.supprimerPhoto(id, url) } catch { signaler(t('suppr_photo_non_enregistree')); rafraichir() }
  }

  const creerSouhait = async (donnees) => {
    await store.creerSouhait(donnees)
    setFormulaireSouhait(null)
    await rafraichirSouhaits()
    signaler(t('souhait_ajoute'))
    store.envoyerNotification(t('notif_nouveau_souhait'), donnees.titre)
  }

  // Avec une nouvelle image, on attend l'envoi (le formulaire affiche
  // l'erreur s'il échoue) ; sinon mise à jour optimiste.
  const modifierSouhait = async (id, patch) => {
    const { image, ...champs } = patch
    setSouhaits((liste) => liste.map((s) => (s.id === id ? { ...s, ...champs, ...(image === null ? { image_url: null } : {}) } : s)))
    try {
      await store.majSouhait(id, patch)
      if (image) await rafraichirSouhaits()
    } catch (e) {
      rafraichirSouhaits()
      if (image) throw e
      signaler(t('souhait_erreur'))
    }
  }

  const enregistrerSouhait = async (id, patch) => {
    await modifierSouhait(id, patch)
    setFormulaireSouhait(null)
  }

  const supprimerSouhait = async (id) => {
    setFicheSouhait(null)
    setSouhaits((liste) => liste.filter((s) => s.id !== id))
    try { await store.supprimerSouhait(id) } catch { signaler(t('suppr_non_enregistree')); rafraichirSouhaits() }
  }

  const creerRequete = async (texte, points) => {
    await store.creerRequete(texte, points)
    await rafraichirRequetes()
    store.envoyerNotification(t('notif_nouvelle_demande'), texte)
  }

  const ajouterRequeteATodo = async (requete) => {
    try {
      await store.creer({
        titre: requete.texte,
        description: '',
        type: 'activite',
        wishlist: false,
        tags: [],
        fait: false,
        avis: {},
        photos: [],
        date_faite: null,
        date_prevue: null,
        date_fin: null,
        lat: null,
        lng: null,
        adresse: null
      })
      await store.marquerRequeteAjoutee(requete.id)
      await Promise.all([rafraichir(), rafraichirRequetes()])
      signaler(t('envie_ajoutee'))
    } catch (e) {
      signaler(t(e.message) || t('envie_erreur'))
    }
  }

  const supprimerRequete = async (id) => {
    setRequetes((liste) => liste.filter((r) => r.id !== id))
    try { await store.supprimerRequete(id) } catch { signaler(t('suppr_non_enregistree')); rafraichirRequetes() }
  }

  const validerRequete = async (requete) => {
    try {
      await store.validerRequete(requete.id)
      setProfil((p) => ({ ...p, points: (p.points || 0) + (requete.points || 1) }))
      await rafraichirRequetes()
      signaler(t('requete_validee'))
    } catch (e) {
      signaler(t(e.message) || t('erreur_generique'))
      rafraichirRequetes()
    }
  }

  const relancerRequete = async (requete) => {
    try {
      const envoyee = await store.relancerRequete(requete.id)
      if (envoyee) {
        setRequetes((liste) => liste.map((r) => (r.id === requete.id ? { ...r, relance_envoyee: true } : r)))
        store.envoyerNotification(t('notif_relance_titre'), t('notif_relance_corps', { texte: requete.texte }))
      }
    } catch { /* pas critique, on retentera au prochain rafraîchissement */ }
  }

  const creerArticleBoutique = async (article) => {
    await store.creerArticleBoutique(article)
    await rafraichirBoutique()
  }

  const majArticleBoutique = async (id, patch) => {
    await store.majArticleBoutique(id, patch)
    await rafraichirBoutique()
  }

  const basculerVisibiliteArticle = async (article) => {
    setBoutique((liste) => liste.map((a) => (a.id === article.id ? { ...a, actif: !a.actif } : a)))
    try { await store.majArticleBoutique(article.id, { actif: !article.actif }) } catch { rafraichirBoutique() }
  }

  const supprimerArticleBoutique = async (id) => {
    setBoutique((liste) => liste.filter((a) => a.id !== id))
    try { await store.supprimerArticleBoutique(id) } catch { rafraichirBoutique() }
  }

  const acheterArticle = async (article) => {
    try {
      await store.acheterArticle(article.id)
      setProfil((p) => ({ ...p, points: (p.points || 0) - article.prix }))
      store.envoyerNotification(t('notif_achat_titre'), t('notif_achat_corps', { titre: article.titre, prenom: profil.prenom }))
      signaler(t('article_achete', { titre: article.titre }))
      await Promise.all([rafraichirBoutique(), rafraichirAchats()])
    } catch (e) {
      signaler(t(e.message) || t('erreur_generique'))
    }
  }

  const reclamerAchat = async (achat) => {
    try {
      await store.reclamerAchat(achat.id)
      setAchats((liste) => liste.map((a) => (a.id === achat.id ? { ...a, statut: 'claimed' } : a)))
      store.envoyerNotification(t('notif_reclame_titre'), t('notif_reclame_corps', { titre: achat.titre, prenom: profil.prenom }))
      signaler(t('achat_reclame'))
    } catch (e) {
      signaler(t(e.message) || t('erreur_generique'))
      rafraichirAchats()
    }
  }

  const honorerAchat = async (achat) => {
    try {
      await store.honorerAchat(achat.id)
      setAchats((liste) => liste.map((a) => (a.id === achat.id ? { ...a, statut: 'honored' } : a)))
      store.envoyerNotification(t('notif_honore_titre'), t('notif_honore_corps', { titre: achat.titre, prenom: profil.prenom }))
      signaler(t('achat_honore'))
    } catch (e) {
      signaler(t(e.message) || t('erreur_generique'))
      rafraichirAchats()
    }
  }

  const dateCourte = (iso) => new Date(iso).toLocaleDateString(langue === 'fr' ? 'fr-FR' : 'en-US', { day: 'numeric', month: 'long', year: 'numeric' })

  const creerCapsule = async (donnees) => {
    await store.creerCapsule(donnees)
    await rafraichirCapsules()
    signaler(t('capsule_scellee_toast'))
    // Surprise : rien ne doit trahir son existence avant la date.
    if (!donnees.surprise) {
      store.envoyerNotification(
        t('notif_capsule_titre', { prenom: profil.prenom }),
        t('notif_capsule_corps', { date: dateCourte(donnees.ouvreLe) })
      )
    }
  }

  const ouvrirCapsule = async (capsule) => {
    const lue_le = new Date().toISOString()
    setCapsules((liste) => liste.map((c) => (c.id === capsule.id ? { ...c, lue_le } : c)))
    try {
      await store.ouvrirCapsule(capsule.id)
      if (capsule.auteur !== profil.id) {
        store.envoyerNotification(
          t('notif_capsule_lue_titre', { prenom: profil.prenom }),
          t('notif_capsule_lue_corps', { date: dateCourte(capsule.cree_le) })
        )
      }
    } catch (e) {
      signaler(t(e.message) || t('erreur_generique'))
      rafraichirCapsules()
    }
  }

  const supprimerCapsule = async (id) => {
    setCapsules((liste) => liste.filter((c) => c.id !== id))
    try { await store.supprimerCapsule(id) } catch { signaler(t('suppr_non_enregistree')); rafraichirCapsules() }
  }

  const editerPhrase = async () => {
    const phrase = window.prompt(t('phrase_prompt'), profil.phrase_perso || '')
    if (phrase === null) return
    setProfil({ ...profil, phrase_perso: phrase })
    try { await store.majPhrase(phrase, profil.couple_id) } catch { signaler(t('phrase_non_enregistree')) }
  }

  const editerAvatar = async (dataUrl) => {
    const url = await store.majAvatar(dataUrl)
    setProfil((p) => ({ ...p, avatar_url: url }))
  }

  const editerPrenom = async (prenom) => {
    setProfil((p) => ({ ...p, prenom }))
    try { await store.majPrenom(prenom) } catch { signaler(t('prenom_non_enregistre')) }
  }

  const editerHumeur = async (humeur, image) => {
    const humeur_le = new Date().toISOString().slice(0, 10)
    setProfil((p) => ({ ...p, humeur, humeur_le, humeur_image_url: image || null }))
    try { await store.majHumeur(humeur, image) } catch { /* pas critique, on retentera au prochain changement */ }
  }

  /* ---------- Rendu ---------- */

  if (chargement) return <div className="gate"><p>{t('un_instant')}</p></div>
  const capsulesAOuvrir = profil ? compterAOuvrir(capsules, profil.id) : 0

  if (!profil || !profil.couple_id) return <ConnexionEcran profil={profil} onPret={setProfil} />

  // Les anciens souhaits (items.wishlist) sont désormais des tâches comme
  // les autres : la wishlist vit dans sa propre table.
  const sorties = items
  const souhaitOuvert = ficheSouhait ? souhaits.find((s) => s.id === ficheSouhait) : null
  const restants = sorties.filter((i) => !i.fait).length

  const actionsMoments = {
    onAjouter: ouvrirSource,
    onVoirPartenaire: () => voirStory(partenaireMoments.id),
    onVoirMoi: () => voirStory(profil.id),
    onVoirMoment: (moment) => voirStory(moment.author_id, moment.id),
    onRienAujourdhui: () => setRienOuvert(true)
  }
  const barreMoments = (flottante = false) => (
    <BarreMoments
      profil={profil}
      partenaire={partenaireMoments}
      anneauPartenaire={moments.anneauPartenaire}
      anneauMoi={moments.anneauMoi}
      progressionEnvoi={lotEnCours ? Math.max(0.04, lotEnCours.progression) : null}
      echecEnvoi={envoi.lots.some((l) => l.statut === 'echec')}
      pastilleProfil={capsulesAOuvrir > 0}
      onOuvrirProfil={() => setProfilOuvert(true)}
      flottante={flottante}
      cloche={isRemote ? { nonLues: notifications.nonLues, onOuvrir: ouvrirNotifications } : null}
      {...actionsMoments}
    />
  )

  return (
    <div className="app">
      {onglet === 'carte' && (
        <Suspense fallback={<div className="screen"><p style={{ textAlign: 'center' }}>{t('chargement_carte')}</p></div>}>
          <CarteEcran
            items={sorties}
            onOuvrir={setFiche}
            onAjouterIci={(lieu) => setFormulaire({ lieu })}
            barreMoments={barreMoments(true)}
          />
        </Suspense>
      )}
      {onglet === 'liste' && (
        <ListeEcran
          items={sorties}
          phrase={profil.phrase_perso}
          onEditPhrase={editerPhrase}
          barreMoments={barreMoments()}
          onOuvrir={setFiche}
          onBasculer={basculer}
        />
      )}
      {onglet === 'afaire' && (
        <AFaireEcran
          items={sorties}
          onOuvrir={setFiche}
          onBasculer={basculer}
          barreMoments={barreMoments()}
          onOuvrirCalendrier={() => setCalendrierOuvert({ depuisProfil: false })}
        />
      )}
      {onglet === 'wishlist' && (
        <WishlistEcran
          souhaits={souhaits}
          profil={profil}
          partenaire={partenaire}
          onOuvrir={(s) => setFicheSouhait(s.id)}
          barreMoments={barreMoments()}
        />
      )}
      {onglet === 'requests' && (
        <RequestsEcran
          requetes={requetes}
          boutique={boutique}
          profil={profil}
          partenaire={partenaire}
          onAjouterTodo={ajouterRequeteATodo}
          onValider={validerRequete}
          onRelancer={relancerRequete}
          onSupprimer={supprimerRequete}
          onCreerRequete={creerRequete}
          onAcheter={acheterArticle}
          onOuvrirBoutique={() => setBoutiqueOuverte('partenaire')}
          barreMoments={barreMoments()}
        />
      )}
      {onglet === 'assistant' && (
        <AssistantEcran
          barreMoments={barreMoments()}
        />
      )}

      {message && <div className="toast">{message}</div>}

      <BarreOnglets
        actif={onglet}
        onChange={setOnglet}
        aFaire={restants}
        requetes={requetes.filter((r) => r.statut === 'ouverte').length}
      />

      {fiche && !edition && (
        <FicheEnvie
          item={items.find((i) => i.id === fiche.id) || fiche}
          profil={profil}
          partenaire={partenaire}
          onFermer={() => setFiche(null)}
          onModifier={modifier}
          onEditer={setEdition}
          onSupprimer={supprimer}
          onAjouterPhoto={ajouterPhoto}
          onPhotosAjoutees={notifierPhotos}
          onSupprimerPhoto={supprimerPhoto}
        />
      )}

      {formulaire && (
        <FormulaireEnvie
          lieuInitial={formulaire.lieu}
          onFermer={() => setFormulaire(null)}
          onCreer={creer}
        />
      )}

      {edition && (
        <FormulaireEnvie
          item={items.find((i) => i.id === edition.id) || edition}
          onFermer={() => setEdition(null)}
          onEnregistrer={enregistrerEdition}
        />
      )}

      {souhaitOuvert && !formulaireSouhait && (
        <FicheSouhait
          souhait={souhaitOuvert}
          profil={profil}
          partenaire={partenaire}
          onFermer={() => setFicheSouhait(null)}
          onEditer={setFormulaireSouhait}
          onModifier={modifierSouhait}
          onSupprimer={supprimerSouhait}
        />
      )}

      {formulaireSouhait && (
        <FormulaireSouhait
          souhait={formulaireSouhait === 'nouveau' ? null : formulaireSouhait}
          onFermer={() => setFormulaireSouhait(null)}
          onCreer={creerSouhait}
          onEnregistrer={enregistrerSouhait}
        />
      )}

      {profilOuvert && (
        <ProfilEcran
          profil={profil}
          partenaire={partenaire}
          onFermer={() => setProfilOuvert(false)}
          onAvatar={editerAvatar}
          onPrenom={editerPrenom}
          onHumeur={editerHumeur}
          onOuvrirCalendrier={() => setCalendrierOuvert({ depuisProfil: true })}
          capsules={capsules}
          onOuvrirCapsules={() => setCapsulesOuvertes(true)}
          moments={moments}
          partenaireMoments={partenaireMoments}
          actionsMoments={actionsMoments}
          signe={signe}
        />
      )}

      {boutiqueOuverte && (
        <BoutiqueEcran
          ongletInitial={boutiqueOuverte}
          profil={profil}
          partenaire={partenaire}
          boutique={boutique}
          achats={achats}
          onFermer={() => setBoutiqueOuverte(null)}
          onAcheter={acheterArticle}
          onReclamer={reclamerAchat}
          onHonorer={honorerAchat}
          onToggleVisibilite={basculerVisibiliteArticle}
          onSupprimerArticle={supprimerArticleBoutique}
          onNouvelArticle={() => setArticleOuvert('nouveau')}
          onEditerArticle={(article) => setArticleOuvert(article)}
        />
      )}

      {capsulesOuvertes && (
        <CapsulesEcran
          capsules={capsules}
          profil={profil}
          partenaire={partenaire}
          // À deux il faut un·e partenaire à qui écrire ; seul·e (mode local), on s'écrit à soi-même.
          peutEcrire={!isRemote || !!partenaire}
          onFermer={() => setCapsulesOuvertes(false)}
          onCreer={creerCapsule}
          onOuvrir={ouvrirCapsule}
          onSupprimer={supprimerCapsule}
        />
      )}

      {articleOuvert && (
        <NouvelArticleEcran
          article={articleOuvert === 'nouveau' ? null : articleOuvert}
          partenaire={partenaire}
          onFermer={() => setArticleOuvert(null)}
          onCreer={creerArticleBoutique}
          onModifier={majArticleBoutique}
          onSupprimer={async (id) => { await supprimerArticleBoutique(id); setArticleOuvert(null) }}
        />
      )}


      {calendrierOuvert && (
        <Suspense fallback={null}>
          <PanneauCalendrier
            items={sorties}
            profil={profil}
            // Depuis le Profil : ouvert sur aujourd'hui, par-dessus l'écran Profil.
            jourInitial={calendrierOuvert.depuisProfil ? new Date() : null}
            auDessus={calendrierOuvert.depuisProfil}
            onFermer={() => setCalendrierOuvert(null)}
            onOuvrir={(item) => { setCalendrierOuvert(null); setProfilOuvert(false); setFiche(item) }}
            partenaire={partenaireMoments}
            repoMoments={demoMoments ? demoMoments.repo : storiesRepo}
          />
        </Suspense>
      )}

      {capture === 'source' && (
        <Suspense fallback={null}>
          <FeuilleSource
            partenaire={partenaireMoments}
            onCamera={() => setCapture('camera')}
            onFichiers={preparerLot}
            onFermer={() => setCapture(null)}
          />
        </Suspense>
      )}

      {capture === 'camera' && (
        <Suspense fallback={null}>
          <CameraMoments
            partenaire={partenaireMoments}
            actifs={moments.maStory.length}
            onSuivant={(lot) => { setCapture(null); if (lot.length) setLotMoments({ photos: lot }) }}
            onFermer={() => setCapture(null)}
          />
        </Suspense>
      )}

      {lotMoments && (
        <Suspense fallback={null}>
          <ApercuMoments
            key={lotMoments.batchId || 'nouveau'}
            photos={lotMoments.photos}
            partenaire={partenaireMoments}
            actifs={moments.maStory.length}
            libelleEnvoi={lotMoments.batchId ? t('moments.upload.retry') : null}
            onPartager={partagerLot}
            onAbandonner={() => {
              if (lotMoments.batchId) fileEnvoi.annuler(lotMoments.batchId)
              setLotMoments(null)
            }}
            onVide={() => {
              if (lotMoments.batchId) fileEnvoi.annuler(lotMoments.batchId)
              setLotMoments(null)
              setCapture('source')
            }}
          />
        </Suspense>
      )}

      {story && (
        <Suspense fallback={null}>
          <StoryViewer
            key={story.ouverture}
            mode={story.auteurId === profil.id ? 'own' : 'partner'}
            moments={story.auteurId === profil.id ? moments.maStory : moments.storyPartenaire}
            depart={story.depart}
            auteur={story.auteurId === profil.id ? profil : partenaireMoments}
            partenaire={partenaireMoments}
            profilId={profil.id}
            urlsSignees={moments.urlsSignees}
            onMarquerVu={moments.marquerVu}
            onReagir={moments.reagir}
            onRepondre={moments.repondre}
            onSupprimer={moments.supprimer}
            onAjouter={() => { setStory(null); ouvrirSource() }}
            onOuvrirProfil={() => { setStory(null); setProfilOuvert(true) }}
            onFermer={() => setStory((s) => (s?.ouverture === story.ouverture ? null : s))}
          />
        </Suspense>
      )}

      {lotAffiche && !lotMoments && capture !== 'camera' && (
        <Suspense fallback={null}>
          <BandeauEnvoi
            key={lotAffiche.batchId + lotAffiche.statut}
            lot={lotAffiche}
            partenaire={partenaireMoments}
            miniature={miniaturesLots.current.get(lotAffiche.batchId)}
            onAnnuler={() => fileEnvoi.annuler(lotAffiche.batchId)}
            onReessayer={() => fileEnvoi.relancer()}
            onVoir={() => rouvrirLotEnEchec(lotAffiche.batchId)}
            onVoirStory={actionsMoments.onVoirMoi}
            onFermer={() => fileEnvoi.oublierSucces(lotAffiche.batchId)}
          />
        </Suspense>
      )}

      {notifsOuvertes && (
        <FeuilleNotifications
          liste={notifications.liste}
          nouvelles={notifsOuvertes}
          onOuvrir={ouvrirNotification}
          onFermer={() => setNotifsOuvertes(null)}
        />
      )}

      {rienOuvert && partenaireMoments && (
        <FeuilleRienAujourdhui
          partenaire={partenaireMoments}
          signeEnvoye={signe.signeEnvoye}
          onSigne={signe.envoyerSigne}
          onPartager={() => { setRienOuvert(false); ouvrirSource() }}
          onFermer={() => setRienOuvert(false)}
        />
      )}

      {onglet !== 'carte' && onglet !== 'assistant' && onglet !== 'requests' && (
        <button
          className="fab"
          onClick={() => (onglet === 'wishlist' ? setFormulaireSouhait('nouveau') : setFormulaire({ lieu: null }))}
          aria-label={t('ajouter_envie_aria')}
        >
          +
        </button>
      )}
    </div>
  )
}

/* Cache local : l'app s'ouvre immédiatement, même sans réseau. */
function lireCache() {
  try { return JSON.parse(localStorage.getItem('envies:cache')) || [] } catch { return [] }
}
function ecrireCache(liste) {
  try { localStorage.setItem('envies:cache', JSON.stringify(liste)) } catch { /* quota */ }
}
