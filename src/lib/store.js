import { supabase, isRemote } from './supabase'

// Les fonctions Postgres (valider_requete, acheter_article, ...) renvoient
// leur message d'exception brut (en français) via error.message : on le
// traduit vers une clé i18n pour que l'appelant garde son t(err.message).
const MESSAGES_FONCTIONS = {
  'article introuvable': 'article_introuvable',
  'article hors de votre couple': 'article_introuvable',
  'achat de son propre article interdit': 'achat_propre_article',
  'points insuffisants': 'points_insuffisants',
  'requête introuvable': 'requete_introuvable',
  'requête hors de votre couple': 'requete_introuvable',
  'requête déjà traitée': 'requete_deja_traitee',
  'validation de sa propre demande interdite': 'validation_propre_demande',
  'achat introuvable': 'achat_introuvable',
  'achat déjà réclamé': 'achat_deja_reclame',
  'achat pas encore réclamé': 'achat_pas_reclame',
  'capsule introuvable': 'capsule_introuvable',
  'capsule encore scellée': 'capsule_encore_scellee'
}
// Erreurs Supabase Auth au changement de mot de passe → clés i18n.
const ERREURS_MOT_DE_PASSE = {
  same_password: 'mdp_identique',
  weak_password: 'mot_de_passe_court',
  reauthentication_needed: 'mdp_reconnexion_requise'
}

function traduireErreurFonction(error) {
  const cle = Object.entries(MESSAGES_FONCTIONS).find(([msg]) => error.message?.includes(msg))?.[1]
  return new Error(cle || 'erreur_generique')
}

// Les libellés vivent dans le dictionnaire i18n (clé "type_<id>") : ce qui est
// stocké sur l'item (item.type) est l'id, indépendant de la langue affichée.
export const TYPES = {
  lieu: { dot: 'dot--lieu' },
  activite: { dot: 'dot--activite' },
  resto: { dot: 'dot--resto' },
  cafe: { dot: 'dot--cafe' },
  bar: { dot: 'dot--bar' },
  nourriture: { dot: 'dot--nourriture' },
  media: { dot: 'dot--media' },
  objet: { dot: 'dot--objet' },
  autre: { dot: 'dot--autre' }
}

// Sorties à deux (avec lieu/carte) vs souhaits persos (nourriture, média,
// objet à acheter…) : deux sous-ensembles de types, un onglet chacun.
export const TYPES_SORTIE = ['lieu', 'activite', 'resto', 'cafe', 'bar']
export const TYPES_SOUHAIT = ['nourriture', 'media', 'objet', 'autre']

// Moyenne des notes laissées par chacun — non arrondie, pour trier correctement
// (arrondir seulement à l'affichage des étoiles).
export function moyenneNote(item) {
  const notes = Object.values(item.avis || {}).map((a) => a.note).filter(Boolean)
  return notes.length ? notes.reduce((a, b) => a + b, 0) / notes.length : 0
}

export const TAGS_SUGGERES = [
  'musée', 'bar', 'café', 'balade', 'cuisine maison', 'soirée maison', 'concert',
  'cinéma', 'sport', 'brunch', 'week-end', 'voyage', 'exposition',
  'food', 'restaurant', 'festival', 'soirée'
]

// Humeurs prédéfinies : un id stable (stocké tel quel sur le profil), un
// libellé traduit (clé i18n) et une couleur. Les humeurs perso ajoutées par
// le couple (table humeurs_perso) viennent s'ajouter à cette liste de base.
export const HUMEURS_BASE = [
  { id: 'bien', labelKey: 'humeur_bien', couleur: '#C89B3C' },
  { id: 'amoureux', labelKey: 'humeur_amoureux', couleur: '#E2574C' },
  { id: 'serein', labelKey: 'humeur_serein', couleur: '#2E7D6F' },
  { id: 'fatigue', labelKey: 'humeur_fatigue', couleur: '#6B7AA1' },
  { id: 'pensif', labelKey: 'humeur_pensif', couleur: '#8B5D8F' },
  { id: 'agace', labelKey: 'humeur_agace', couleur: '#C17A4E' },
  { id: 'triste', labelKey: 'humeur_triste', couleur: '#4A7FC1' },
  { id: 'festif', labelKey: 'humeur_festif', couleur: '#D66FA0' }
]

// Résout un id d'humeur (prédéfinie ou perso) vers { label, couleur }, ou
// null si l'id ne correspond à rien (humeur supprimée depuis, par ex.).
export function resoudreHumeur(id, t, humeursPerso = []) {
  if (!id) return null
  const base = HUMEURS_BASE.find((h) => h.id === id)
  if (base) return { label: t(base.labelKey), couleur: base.couleur }
  const perso = humeursPerso.find((h) => h.id === id)
  return perso ? { label: perso.label, couleur: perso.couleur } : null
}

// Date du jour en heure locale (AAAA-MM-JJ), pas .toISOString() (UTC) : sinon
// un message écrit après minuit en été atterrit la veille dans le calendrier.
export function jourLocal(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`
}

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()))
const codeAleatoire = () => Math.random().toString(36).slice(2, 8).toUpperCase()

// L'API Push attend la clé VAPID en Uint8Array, pas en base64url brut.
// navigator.serviceWorker.ready ne se résout jamais s'il n'y a pas de
// service worker (dev, navigateur privé…) : on borne l'attente.
async function swPret(delai = 4000) {
  if (!('serviceWorker' in navigator)) return null
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise((resoudre) => setTimeout(() => resoudre(null), delai))
  ])
}

// Même clé ? Un abonnement créé avec une ancienne clé VAPID est refusé par
// le service push (403) : il faut alors se réabonner.
function memeCle(abonnement, cle) {
  const actuelle = abonnement.options?.applicationServerKey
  if (!actuelle) return true // info indisponible (vieux navigateurs) : on fait confiance
  const a = new Uint8Array(actuelle)
  return a.length === cle.length && a.every((octet, i) => octet === cle[i])
}

// Lit le corps JSON d'une erreur renvoyée par une Edge Function.
async function detailErreurFonction(error) {
  try { return await error.context?.json?.() } catch { /* corps non-JSON */ }
  try { return { detail: await error.context?.text?.() } } catch { return null }
}

function versUint8Array(base64url) {
  const padding = '='.repeat((4 - (base64url.length % 4)) % 4)
  const base64 = (base64url + padding).replace(/-/g, '+').replace(/_/g, '/')
  const brut = atob(base64)
  return Uint8Array.from([...brut].map((c) => c.charCodeAt(0)))
}

/* ------------------------------------------------------------------ */
/* Mode local : une seule personne, un seul appareil, aucun partage.    */
/* ------------------------------------------------------------------ */

const LS = {
  read(cle, defaut) {
    try { return JSON.parse(localStorage.getItem(cle)) ?? defaut } catch { return defaut }
  },
  write(cle, valeur) { localStorage.setItem(cle, JSON.stringify(valeur)) }
}

const localStore = {
  async profil() {
    return LS.read('envies:profil', null)
  },
  async connecter(prenom) {
    const profil = { id: uid(), prenom, couple_id: uid(), code_invitation: codeAleatoire(), phrase_perso: '', avatar_url: '' }
    LS.write('envies:profil', profil)
    return profil
  },
  async deconnecter() { localStorage.removeItem('envies:profil') },
  // Mode local : pas de compte, donc pas de mot de passe.
  async definirMotDePasse() { throw new Error('mdp_non_disponible') },
  async majPhrase(phrase) {
    const profil = LS.read('envies:profil', null)
    if (profil) { profil.phrase_perso = phrase; LS.write('envies:profil', profil) }
  },
  async majAvatar(dataUrl) {
    const profil = LS.read('envies:profil', null)
    if (profil) { profil.avatar_url = dataUrl; LS.write('envies:profil', profil) }
    return dataUrl
  },
  async majPrenom(prenom) {
    const profil = LS.read('envies:profil', null)
    if (profil) { profil.prenom = prenom; LS.write('envies:profil', profil) }
  },
  // Moments : préférences (notifications) et langue, distantes seulement.
  async preferencesMoments() { return null },
  async majPreferencesMoments() {},
  async majLangue() {},

  async majHumeur(humeur, image) {
    const profil = LS.read('envies:profil', null)
    if (profil) {
      profil.humeur = humeur
      profil.humeur_le = new Date().toISOString().slice(0, 10)
      profil.humeur_image_url = image || null
      LS.write('envies:profil', profil)
    }
  },
  async humeursPerso() {
    return LS.read('envies:humeurs_perso', [])
  },
  async ajouterHumeurPerso(label, couleur) {
    const liste = LS.read('envies:humeurs_perso', [])
    const humeur = { id: uid(), label, couleur }
    liste.push(humeur)
    LS.write('envies:humeurs_perso', liste)
    return humeur
  },
  async supprimerHumeurPerso(id) {
    const liste = LS.read('envies:humeurs_perso', [])
    LS.write('envies:humeurs_perso', liste.filter((h) => h.id !== id))
  },
  async listerMessagesJour(debut, fin) {
    return LS.read('envies:messages_jour', []).filter((m) => m.jour >= debut && m.jour <= fin)
  },
  async ecrireMessageJour(texte, jour = jourLocal()) {
    const profil = LS.read('envies:profil', null)
    const liste = LS.read('envies:messages_jour', [])
    const maintenant = new Date().toISOString()
    const existant = liste.find((m) => m.auteur === profil?.id && m.jour === jour)
    if (existant) {
      if (existant.texte !== texte) existant.versions.push({ texte, cree_le: maintenant })
      Object.assign(existant, { texte, maj_le: maintenant })
    } else {
      liste.push({
        id: uid(), auteur: profil?.id, jour, texte, maj_le: maintenant,
        versions: [{ texte, cree_le: maintenant }], reactions: []
      })
    }
    LS.write('envies:messages_jour', liste)
    return existant || liste[liste.length - 1]
  },
  async reagirMessageJour(messageId, emoji) {
    const profil = LS.read('envies:profil', null)
    LS.write('envies:messages_jour', LS.read('envies:messages_jour', []).map((m) => {
      if (m.id !== messageId) return m
      const autres = m.reactions.filter((r) => r.profil_id !== profil?.id)
      return { ...m, reactions: emoji ? [...autres, { profil_id: profil?.id, emoji }] : autres }
    }))
  },
  ecouterMessagesJour() { return () => {} },
  async partenaire() { return null },
  // Mode local : un seul appareil, personne à notifier.
  async envoyerNotification() {},
  async listerNotifications() { return [] },
  async marquerNotificationsLues() {},
  ecouterNotifications() { return () => {} },
  async demanderAssistant() { throw new Error('assistant_indisponible') },
  async activerNotifications() { throw new Error('notifications_non_disponibles') },
  async testerNotification() { throw new Error('notifications_non_disponibles') },
  async desactiverNotifications() {},
  async statutNotifications() { return 'indisponible' },
  async lister() {
    // Les anciens souhaits (items.wishlist) deviennent des tâches sans date :
    // la wishlist a désormais sa propre liste (envies:souhaits).
    const items = LS.read('envies:items', [])
    if (items.some((i) => i.wishlist)) {
      LS.write('envies:items', items.map((i) => (i.wishlist ? { ...i, wishlist: false, date_prevue: null, date_fin: null } : i)))
    }
    return LS.read('envies:items', []).sort(trierItems)
  },
  async creer(item) {
    const items = LS.read('envies:items', [])
    const nouveau = { ...item, id: uid(), cree_le: new Date().toISOString() }
    LS.write('envies:items', [nouveau, ...items])
    return nouveau
  },
  async modifier(id, patch) {
    const items = LS.read('envies:items', []).map((i) => (i.id === id ? { ...i, ...patch } : i))
    LS.write('envies:items', items)
    return items.find((i) => i.id === id)
  },
  async supprimer(id) {
    LS.write('envies:items', LS.read('envies:items', []).filter((i) => i.id !== id))
  },
  async ajouterPhoto(itemId, dataUrl) {
    const items = LS.read('envies:items', []).map((i) =>
      i.id === itemId ? { ...i, photos: [...(i.photos || []), dataUrl] } : i
    )
    LS.write('envies:items', items)
    return dataUrl
  },
  async supprimerPhoto(itemId, url) {
    const items = LS.read('envies:items', []).map((i) =>
      i.id === itemId ? { ...i, photos: (i.photos || []).filter((p) => p !== url) } : i
    )
    LS.write('envies:items', items)
  },
  async listerRequetes() {
    return LS.read('envies:requetes', []).sort((a, b) => new Date(b.cree_le) - new Date(a.cree_le))
  },
  async creerRequete(texte, points = 1) {
    const profil = LS.read('envies:profil', null)
    const requetes = LS.read('envies:requetes', [])
    const nouvelle = {
      id: uid(),
      texte,
      points,
      demande_par: profil?.id,
      statut: 'ouverte',
      cree_le: new Date().toISOString()
    }
    LS.write('envies:requetes', [nouvelle, ...requetes])
    return nouvelle
  },
  async marquerRequeteAjoutee(id) {
    const requetes = LS.read('envies:requetes', []).map((r) => (r.id === id ? { ...r, statut: 'ajoutee' } : r))
    LS.write('envies:requetes', requetes)
  },
  // Mode local : solo, pas de partenaire — la règle « jamais sa propre
  // demande » n'a de sens qu'à deux, elle n'est donc appliquée que côté
  // remoteStore (via valider_requete côté serveur).
  async validerRequete(id) {
    const profil = LS.read('envies:profil', null)
    const requetes = LS.read('envies:requetes', [])
    const requete = requetes.find((r) => r.id === id)
    LS.write(
      'envies:requetes',
      requetes.map((r) => (r.id === id ? { ...r, statut: 'validee', valide_par: profil?.id } : r))
    )
    if (profil) { profil.points = (profil.points || 0) + (requete?.points || 1); LS.write('envies:profil', profil) }
  },
  async relancerRequete(id) {
    const requetes = LS.read('envies:requetes', [])
    const deja = requetes.find((r) => r.id === id)?.relance_envoyee
    if (deja) return false
    LS.write('envies:requetes', requetes.map((r) => (r.id === id ? { ...r, relance_envoyee: true } : r)))
    return true
  },
  async supprimerRequete(id) {
    LS.write('envies:requetes', LS.read('envies:requetes', []).filter((r) => r.id !== id))
  },
  ecouterRequetes() { return () => {} },

  async listerBoutique() {
    return LS.read('envies:boutique', [])
  },
  async creerArticleBoutique({ titre, description, prix, visuelType, visuelCouleur, image, repetable }) {
    const profil = LS.read('envies:profil', null)
    const articles = LS.read('envies:boutique', [])
    const nouveau = {
      id: uid(),
      titre,
      description: description || '',
      prix,
      visuel_type: visuelType || 'aucun',
      visuel_couleur: visuelCouleur || null,
      image_url: image || null,
      repetable: repetable !== false,
      proprietaire: profil?.id,
      actif: true,
      cree_le: new Date().toISOString()
    }
    LS.write('envies:boutique', [nouveau, ...articles])
    return nouveau
  },
  async majArticleBoutique(id, patch) {
    const articles = LS.read('envies:boutique', [])
    LS.write('envies:boutique', articles.map((a) => {
      if (a.id !== id) return a
      const { image, visuelType, visuelCouleur, ...reste } = patch
      return {
        ...a, ...reste,
        ...(visuelType !== undefined ? { visuel_type: visuelType } : {}),
        ...(visuelCouleur !== undefined ? { visuel_couleur: visuelCouleur } : {}),
        ...(image !== undefined ? { image_url: image } : {})
      }
    }))
  },
  async supprimerArticleBoutique(id) {
    LS.write('envies:boutique', LS.read('envies:boutique', []).filter((a) => a.id !== id))
  },
  async acheterArticle(id) {
    const profil = LS.read('envies:profil', null)
    const articles = LS.read('envies:boutique', [])
    const article = articles.find((a) => a.id === id && a.actif)
    if (!article) throw new Error('article_introuvable')
    if (article.proprietaire === profil?.id) throw new Error('achat_propre_article')
    if ((profil?.points || 0) < article.prix) throw new Error('points_insuffisants')
    profil.points -= article.prix
    LS.write('envies:profil', profil)
    const achats = LS.read('envies:achats', [])
    LS.write('envies:achats', [{
      id: uid(), article_id: article.id, acheteur: profil?.id, vendeur: article.proprietaire,
      titre: article.titre, prix: article.prix, visuel_type: article.visuel_type,
      visuel_couleur: article.visuel_couleur, image_url: article.image_url,
      statut: 'ready', cree_le: new Date().toISOString()
    }, ...achats])
    if (!article.repetable) {
      LS.write('envies:boutique', articles.map((a) => (a.id === id ? { ...a, actif: false } : a)))
    }
  },
  async listerAchats() {
    return LS.read('envies:achats', [])
  },
  async reclamerAchat(id) {
    LS.write('envies:achats', LS.read('envies:achats', []).map((a) =>
      a.id === id && a.statut === 'ready' ? { ...a, statut: 'claimed', reclame_le: new Date().toISOString() } : a
    ))
  },
  async honorerAchat(id) {
    LS.write('envies:achats', LS.read('envies:achats', []).map((a) =>
      a.id === id && a.statut === 'claimed' ? { ...a, statut: 'honored', honore_le: new Date().toISOString() } : a
    ))
  },

  // Mode local : solo, donc la capsule s'adresse à soi-même. Le verrou n'est
  // ici qu'un masquage côté client (pas de serveur pour le garantir).
  async listerCapsules() {
    const maintenant = Date.now()
    return LS.read('envies:capsules', []).map((c) =>
      new Date(c.ouvre_le).getTime() > maintenant ? { ...c, texte: null, scellee: true } : { ...c, scellee: false }
    )
  },
  async creerCapsule({ texte, ouvreLe, surprise }) {
    const profil = LS.read('envies:profil', null)
    const nouvelle = {
      id: uid(),
      auteur: profil?.id,
      destinataire: profil?.id,
      texte,
      ouvre_le: ouvreLe,
      surprise: !!surprise,
      lue_le: null,
      cree_le: new Date().toISOString()
    }
    LS.write('envies:capsules', [nouvelle, ...LS.read('envies:capsules', [])])
  },
  async ouvrirCapsule(id) {
    LS.write('envies:capsules', LS.read('envies:capsules', []).map((c) =>
      c.id === id && !c.lue_le && new Date(c.ouvre_le) <= new Date() ? { ...c, lue_le: new Date().toISOString() } : c
    ))
  },
  async supprimerCapsule(id) {
    LS.write('envies:capsules', LS.read('envies:capsules', []).filter((c) => c.id !== id))
  },
  ecouterCapsules() { return () => {} },

  async listerSouhaits() {
    return LS.read('envies:souhaits', [])
  },
  async creerSouhait({ titre, notes, lien, prix, image }) {
    const profil = LS.read('envies:profil', null)
    const nouveau = {
      id: uid(),
      cree_par: profil?.id,
      titre,
      notes: notes || '',
      lien: lien || null,
      prix: prix ?? null,
      image_url: image || null,
      reserve_par: null,
      recu: false,
      cree_le: new Date().toISOString()
    }
    LS.write('envies:souhaits', [nouveau, ...LS.read('envies:souhaits', [])])
    return nouveau
  },
  // `image` : data URL (nouvelle image), null (retirer), undefined (inchangée).
  async majSouhait(id, { image, ...patch }) {
    LS.write('envies:souhaits', LS.read('envies:souhaits', []).map((s) => {
      if (s.id !== id) return s
      return { ...s, ...patch, ...(image !== undefined ? { image_url: image } : {}) }
    }))
  },
  async supprimerSouhait(id) {
    LS.write('envies:souhaits', LS.read('envies:souhaits', []).filter((s) => s.id !== id))
  },
  ecouterSouhaits() { return () => {} },

  ecouter() { return () => {} }
}

/* ------------------------------------------------------------------ */
/* Mode partagé : Supabase.                                            */
/* ------------------------------------------------------------------ */

// Même chemin qu'avant, écrasé à chaque changement (cache-bust via ?v=) :
// comme pour l'avatar, un seul fichier par article, pas d'accumulation.
async function televerserImageArticle(articleId, dataUrl) {
  return televerserImage(`boutique/${articleId}.jpg`, dataUrl)
}

async function televerserImage(chemin, dataUrl) {
  const blob = await (await fetch(dataUrl)).blob()
  const { error } = await supabase.storage
    .from('photos')
    .upload(chemin, blob, { contentType: 'image/jpeg', upsert: true })
  if (error) return null
  const { data } = supabase.storage.from('photos').getPublicUrl(chemin)
  return `${data.publicUrl}?v=${Date.now()}`
}

const remoteStore = {
  async profil() {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return null
    const { data, error } = await supabase
      .from('profils')
      .select('id, prenom, avatar_url, humeur, humeur_le, humeur_image_url, points, couple_id, couples(code_invitation, phrase_perso)')
      .eq('id', user.id)
      .maybeSingle()
    if (error) throw error
    if (!data) return { id: user.id, prenom: '', couple_id: null }
    return {
      id: data.id,
      prenom: data.prenom,
      avatar_url: data.avatar_url || '',
      humeur: data.humeur || '',
      humeur_le: data.humeur_le,
      humeur_image_url: data.humeur_image_url || '',
      points: data.points || 0,
      couple_id: data.couple_id,
      email: user.email || '',
      code_invitation: data.couples?.code_invitation,
      phrase_perso: data.couples?.phrase_perso || ''
    }
  },

  async partenaire(coupleId) {
    const { data: { user } } = await supabase.auth.getUser()
    const { data } = await supabase
      .from('profils')
      .select('id, prenom, avatar_url, humeur, humeur_le, humeur_image_url, points')
      .eq('couple_id', coupleId)
      .neq('id', user.id)
      .maybeSingle()
    return data || null
  },

  async humeursPerso() {
    const { data, error } = await supabase
      .from('humeurs_perso')
      .select('id, label, couleur')
      .order('cree_le', { ascending: true })
    if (error) throw error
    return data || []
  },

  async ajouterHumeurPerso(label, couleur) {
    const { data, error } = await supabase
      .from('humeurs_perso')
      .insert({ label, couleur })
      .select('id, label, couleur')
      .single()
    if (error) throw error
    return data
  },

  async supprimerHumeurPerso(id) {
    const { error } = await supabase.from('humeurs_perso').delete().eq('id', id)
    if (error) throw error
  },

  async envoyerLienConnexion(email) {
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.origin }
    })
    if (error) throw error
  },

  async inscrireMotDePasse(email, motDePasse) {
    const { error } = await supabase.auth.signUp({
      email,
      password: motDePasse,
      options: { emailRedirectTo: window.location.origin }
    })
    if (error) throw error
  },

  async connecterMotDePasse(email, motDePasse) {
    const { error } = await supabase.auth.signInWithPassword({ email, password: motDePasse })
    if (error) throw error
  },

  async connecterGoogle() {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin }
    })
    if (error) throw error
  },

  // Compte créé par lien email (invitation, lien magique) : aucun mot de
  // passe n'existe encore. updateUser le crée, ou le remplace s'il existe.
  async definirMotDePasse(motDePasse) {
    const { error } = await supabase.auth.updateUser({ password: motDePasse })
    if (error) throw new Error(ERREURS_MOT_DE_PASSE[error.code] || 'mdp_erreur')
  },

  async deconnecter() { await supabase.auth.signOut() },

  async creerCouple(prenom) {
    const { data: { user } } = await supabase.auth.getUser()
    const code = codeAleatoire()
    const { data: couple, error } = await supabase
      .from('couples')
      .insert({ code_invitation: code })
      .select()
      .single()
    if (error) throw error
    await supabase.from('profils').upsert({ id: user.id, prenom, couple_id: couple.id })
    return couple
  },

  async rejoindreCouple(prenom, code) {
    const { data: { user } } = await supabase.auth.getUser()
    const { data: couple } = await supabase
      .from('couples')
      .select('id')
      .eq('code_invitation', code.trim().toUpperCase())
      .maybeSingle()
    if (!couple) throw new Error('code_invalide')
    await supabase.from('profils').upsert({ id: user.id, prenom, couple_id: couple.id })
    return couple
  },

  async majPhrase(phrase, coupleId) {
    await supabase.from('couples').update({ phrase_perso: phrase }).eq('id', coupleId)
  },

  async majAvatar(dataUrl) {
    const { data: { user } } = await supabase.auth.getUser()
    const blob = await (await fetch(dataUrl)).blob()
    const chemin = `avatars/${user.id}.jpg`
    const { error } = await supabase.storage
      .from('photos')
      .upload(chemin, blob, { contentType: 'image/jpeg', upsert: true })
    if (error) throw error
    const { data } = supabase.storage.from('photos').getPublicUrl(chemin)
    // Cache-bust : même chemin qu'avant, sinon le navigateur garde l'ancienne photo.
    const url = `${data.publicUrl}?v=${Date.now()}`
    await supabase.from('profils').update({ avatar_url: url }).eq('id', user.id)
    return url
  },

  async majPrenom(prenom) {
    const { data: { user } } = await supabase.auth.getUser()
    await supabase.from('profils').update({ prenom }).eq('id', user.id)
  },
  // Lu à part (et non dans profil()) : si la migration Moments manque, le
  // profil se charge quand même ; le réglage est simplement masqué.
  async preferencesMoments() {
    const { data: { user } } = await supabase.auth.getUser()
    const { data, error } = await supabase.from('profils').select('notif_moments').eq('id', user.id).maybeSingle()
    return error || !data ? null : data
  },
  async majPreferencesMoments(patch) {
    const { data: { user } } = await supabase.auth.getUser()
    const { error } = await supabase.from('profils').update(patch).eq('id', user.id)
    if (error) throw error
  },
  // Langue de l'app : story-notify rédige la notification dans celle-ci.
  async majLangue(langue) {
    const { data: { user } } = await supabase.auth.getUser()
    if (user) await supabase.from('profils').update({ langue }).eq('id', user.id)
  },


  async majHumeur(humeur, image) {
    const { data: { user } } = await supabase.auth.getUser()
    let humeur_image_url = null
    if (image?.startsWith('data:')) {
      // Photo perso : on l'héberge nous-mêmes, comme l'avatar.
      const blob = await (await fetch(image)).blob()
      const chemin = `humeurs/${user.id}.jpg`
      const { error } = await supabase.storage
        .from('photos')
        .upload(chemin, blob, { contentType: 'image/jpeg', upsert: true })
      if (error) throw error
      const { data } = supabase.storage.from('photos').getPublicUrl(chemin)
      humeur_image_url = `${data.publicUrl}?v=${Date.now()}`
    } else if (image) {
      // GIF : déjà hébergé par Giphy, pas besoin de le dupliquer.
      humeur_image_url = image
    }
    await supabase
      .from('profils')
      .update({ humeur, humeur_le: new Date().toISOString().slice(0, 10), humeur_image_url })
      .eq('id', user.id)
  },

  // Messages du jour entre deux dates (AAAA-MM-JJ incluses), avec leur
  // historique de versions et les réactions, normalisés pour l'UI.
  async listerMessagesJour(debut, fin) {
    const { data, error } = await supabase
      .from('messages_jour')
      .select('id, auteur, jour, texte, maj_le, messages_jour_versions(texte, cree_le), messages_jour_reactions(profil_id, emoji)')
      .gte('jour', debut)
      .lte('jour', fin)
      .order('jour', { ascending: true })
    if (error) throw error
    return (data || []).map(({ messages_jour_versions: versions, messages_jour_reactions: reactions, ...m }) => ({
      ...m,
      versions: (versions || []).sort((a, b) => new Date(a.cree_le) - new Date(b.cree_le)),
      reactions: reactions || []
    }))
  },

  // Upsert sur (auteur, jour) : le trigger côté base archive chaque version.
  async ecrireMessageJour(texte, jour = jourLocal()) {
    const { data: { user } } = await supabase.auth.getUser()
    const { data, error } = await supabase
      .from('messages_jour')
      .upsert({ auteur: user.id, jour, texte }, { onConflict: 'auteur,jour' })
      .select('id, auteur, jour, texte, maj_le')
      .single()
    if (error) throw error
    return data
  },

  // emoji null : retire sa réaction.
  async reagirMessageJour(messageId, emoji) {
    const { data: { user } } = await supabase.auth.getUser()
    const requete = emoji
      ? supabase.from('messages_jour_reactions')
        .upsert({ message_id: messageId, profil_id: user.id, emoji }, { onConflict: 'message_id,profil_id' })
      : supabase.from('messages_jour_reactions').delete().eq('message_id', messageId).eq('profil_id', user.id)
    const { error } = await requete
    if (error) throw error
  },

  ecouterMessagesJour(rappel) {
    const canal = supabase
      // Nom unique : le Profil et le calendrier peuvent écouter en même temps.
      .channel(`messages-jour-${uid()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages_jour' }, rappel)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages_jour_reactions' }, rappel)
      .subscribe()
    return () => supabase.removeChannel(canal)
  },

  // Best-effort : une notification qui échoue ne doit jamais faire échouer
  // l'action principale (ajout d'envie, commentaire...).
  // `tag` : les notifications de même tag se remplacent sur l'appareil au
  // lieu de s'empiler (ex. message du jour modifié plusieurs fois).
  async envoyerNotification(titre, corps, tag) {
    try {
      const { data, error } = await supabase.functions.invoke('notifier-partenaire', { body: { titre, corps, tag } })
      if (error) console.error('notifier-partenaire a échoué :', error.message, await detailErreurFonction(error))
      else if (data?.echecs?.length) console.warn('notification non délivrée :', data.echecs)
    } catch (e) { console.error('notifier-partenaire injoignable :', e) }
  },

  // Cloche : les dernières notifications reçues (écrites par les Edge Functions).
  async listerNotifications(limite = 30) {
    const { data, error } = await supabase
      .from('notifications')
      .select('id, auteur_id, titre, corps, url, lue_le, cree_le')
      .order('cree_le', { ascending: false })
      .limit(limite)
    if (error) throw error
    return data || []
  },

  async marquerNotificationsLues() {
    const { data: { user } } = await supabase.auth.getUser()
    const { error } = await supabase
      .from('notifications')
      .update({ lue_le: new Date().toISOString() })
      .eq('profil_id', user.id)
      .is('lue_le', null)
    if (error) throw error
  },

  ecouterNotifications(rappel) {
    const canal = supabase
      .channel(`notifications-${uid()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, rappel)
      .subscribe()
    return () => supabase.removeChannel(canal)
  },

  // Envoie une notification à soi-même et renvoie un diagnostic lisible :
  // { ok: true } ou { ok: false, cle, detail } (cle = clé i18n).
  async testerNotification(titre, corps) {
    const { data, error } = await supabase.functions.invoke('notifier-partenaire', { body: { titre, corps, test: true } })
    if (error) {
      const info = await detailErreurFonction(error)
      if (info?.erreur === 'vapid_manquant') return { ok: false, cle: 'notif_test_vapid_manquant' }
      if (error.name === 'FunctionsFetchError' || error.name === 'FunctionsRelayError' || error.context?.status === 404) {
        return { ok: false, cle: 'notif_test_fonction_absente', detail: info?.detail || error.message }
      }
      return { ok: false, cle: 'notif_test_erreur_serveur', detail: info?.detail || info?.erreur || error.message }
    }
    if (data?.raison === 'aucun_abonnement') return { ok: false, cle: 'notif_test_aucun_abonnement' }
    if (data?.envoyees > 0) return { ok: true }
    const echec = data?.echecs?.[0]
    if (echec?.statut === 403) return { ok: false, cle: 'notif_test_cle_differente', detail: echec.detail }
    return { ok: false, cle: 'notif_test_refuse', detail: echec ? `${echec.statut ?? ''} ${echec.detail}`.trim() : '' }
  },

  async demanderAssistant(messages, langue) {
    const { data, error } = await supabase.functions.invoke('assistant-sorties', { body: { messages, langue } })
    if (error) {
      // Le détail (texte renvoyé par la Function, souvent l'erreur brute de
      // l'API Kimi) atterrit dans error.context : précieux pour déboguer,
      // jamais affiché tel quel à l'utilisateur.
      const detail = await error.context?.text?.().catch(() => null)
      console.error('assistant-sorties a échoué :', error.message, detail)
      throw new Error('assistant_erreur')
    }
    return data.contenu
  },

  async statutNotifications() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'indisponible'
    if (Notification.permission === 'denied') return 'refusee'
    const registration = await swPret()
    if (!registration) return 'indisponible'
    const abonnement = await registration.pushManager.getSubscription()
    return abonnement && Notification.permission === 'granted' ? 'active' : 'inactive'
  },

  async activerNotifications() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      throw new Error('notifications_non_disponibles')
    }
    if (!import.meta.env.VITE_VAPID_PUBLIC_KEY) {
      throw new Error('notifications_non_configurees')
    }
    const permission = await Notification.requestPermission()
    if (permission !== 'granted') throw new Error('notifications_refusees')

    const registration = await swPret(8000)
    if (!registration) throw new Error('notifications_sw_absent')
    const cle = versUint8Array(import.meta.env.VITE_VAPID_PUBLIC_KEY)
    let abonnement = await registration.pushManager.getSubscription()
    if (abonnement && !memeCle(abonnement, cle)) {
      await abonnement.unsubscribe()
      abonnement = null
    }
    if (!abonnement) {
      abonnement = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: cle })
    }

    const { data: { user } } = await supabase.auth.getUser()
    const json = abonnement.toJSON()
    // Avant, l'erreur était ignorée : l'interrupteur passait à « activé »
    // même si rien n'était enregistré (table absente, RLS…).
    const { error } = await supabase.from('push_subscriptions').upsert(
      { profil_id: user.id, endpoint: json.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth },
      { onConflict: 'endpoint' }
    )
    if (error) {
      console.error('enregistrement de l’abonnement push échoué :', error)
      throw new Error('notifications_enregistrement')
    }
  },

  async desactiverNotifications() {
    const registration = await swPret()
    const abonnement = await registration?.pushManager.getSubscription()
    if (abonnement) {
      await supabase.from('push_subscriptions').delete().eq('endpoint', abonnement.endpoint)
      await abonnement.unsubscribe()
    }
  },

  async lister() {
    const { data, error } = await supabase
      .from('items')
      .select('*')
      .order('cree_le', { ascending: false })
    if (error) throw error
    return (data || []).sort(trierItems)
  },

  async creer(item) {
    const { data: { user } } = await supabase.auth.getUser()
    const { data, error } = await supabase
      .from('items')
      .insert({ ...item, cree_par: user.id })
      .select()
      .single()
    if (error) throw error
    return data
  },

  async modifier(id, patch) {
    const { data, error } = await supabase.from('items').update(patch).eq('id', id).select().single()
    if (error) throw error
    return data
  },

  async supprimer(id) {
    await supabase.from('items').delete().eq('id', id)
  },

  async ajouterPhoto(itemId, dataUrl) {
    const blob = await (await fetch(dataUrl)).blob()
    const chemin = `${itemId}/${uid()}.jpg`
    const { error } = await supabase.storage.from('photos').upload(chemin, blob, { contentType: 'image/jpeg' })
    if (error) throw error
    const { data } = supabase.storage.from('photos').getPublicUrl(chemin)
    const { data: item } = await supabase.from('items').select('photos').eq('id', itemId).single()
    const photos = [...(item?.photos || []), data.publicUrl]
    await supabase.from('items').update({ photos }).eq('id', itemId)
    return data.publicUrl
  },

  async supprimerPhoto(itemId, url) {
    const { data: item } = await supabase.from('items').select('photos').eq('id', itemId).single()
    const photos = (item?.photos || []).filter((p) => p !== url)
    await supabase.from('items').update({ photos }).eq('id', itemId)
    const chemin = url.split('/photos/')[1]
    if (chemin) await supabase.storage.from('photos').remove([chemin])
  },

  ecouter(rappel) {
    const canal = supabase
      .channel('items-partages')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'items' }, rappel)
      .subscribe()
    return () => supabase.removeChannel(canal)
  },

  async listerRequetes() {
    const { data, error } = await supabase
      .from('requetes')
      .select('*')
      .order('cree_le', { ascending: false })
    if (error) throw error
    return data || []
  },

  async creerRequete(texte, points = 1) {
    const { data: { user } } = await supabase.auth.getUser()
    const { data, error } = await supabase
      .from('requetes')
      .insert({ texte, points, demande_par: user.id })
      .select()
      .single()
    if (error) throw error
    return data
  },

  async marquerRequeteAjoutee(id) {
    await supabase.from('requetes').update({ statut: 'ajoutee' }).eq('id', id)
  },

  async validerRequete(id) {
    const { error } = await supabase.rpc('valider_requete', { id_requete: id })
    if (error) throw traduireErreurFonction(error)
  },

  // Une seule relance : l'update ne touche une ligne que si elle n'a pas déjà
  // été envoyée — .select() après coup dit si ça a vraiment eu lieu, sans
  // avoir besoin d'une fonction dédiée pour un cas aussi simple.
  async relancerRequete(id) {
    const { data, error } = await supabase
      .from('requetes')
      .update({ relance_envoyee: true })
      .eq('id', id)
      .eq('relance_envoyee', false)
      .select()
    if (error) throw error
    return (data || []).length > 0
  },

  async supprimerRequete(id) {
    await supabase.from('requetes').delete().eq('id', id)
  },

  // Tous les articles du couple, actifs ou non : le carrousel/la grille ne
  // montrent que ceux du/de la partenaire avec actif=true, mais « Ma
  // boutique » doit aussi voir ses propres articles masqués pour pouvoir
  // les remettre en vente.
  async listerBoutique() {
    const { data, error } = await supabase
      .from('boutique_articles')
      .select('*')
      .order('cree_le', { ascending: false })
    if (error) throw error
    return data || []
  },

  async creerArticleBoutique({ titre, description, prix, visuelType, visuelCouleur, image, repetable }) {
    const { data: { user } } = await supabase.auth.getUser()
    const { data, error } = await supabase
      .from('boutique_articles')
      .insert({
        titre, description, prix, proprietaire: user.id,
        visuel_type: visuelType || 'aucun',
        visuel_couleur: visuelType === 'couleur' ? visuelCouleur : null,
        repetable: repetable !== false
      })
      .select()
      .single()
    if (error) throw error

    if (visuelType === 'photo' && image) {
      const image_url = await televerserImageArticle(data.id, image)
      if (image_url) data.image_url = image_url
    }
    return data
  },

  async majArticleBoutique(id, { titre, description, prix, visuelType, visuelCouleur, image, repetable, actif }) {
    const patch = {}
    if (titre !== undefined) patch.titre = titre
    if (description !== undefined) patch.description = description
    if (prix !== undefined) patch.prix = prix
    if (repetable !== undefined) patch.repetable = repetable
    if (actif !== undefined) patch.actif = actif
    if (visuelType !== undefined) {
      patch.visuel_type = visuelType
      patch.visuel_couleur = visuelType === 'couleur' ? visuelCouleur : null
      if (visuelType !== 'photo') patch.image_url = null
    }
    if (Object.keys(patch).length) {
      const { error } = await supabase.from('boutique_articles').update(patch).eq('id', id)
      if (error) throw error
    }
    if (visuelType === 'photo' && image) {
      const image_url = await televerserImageArticle(id, image)
      if (image_url) await supabase.from('boutique_articles').update({ image_url }).eq('id', id)
    }
  },

  // Un article déjà acheté garde son historique : on le masque (actif =
  // false) plutôt que de le supprimer pour de vrai.
  async supprimerArticleBoutique(id) {
    const { count } = await supabase
      .from('boutique_achats')
      .select('id', { count: 'exact', head: true })
      .eq('article_id', id)
    if (count > 0) {
      await supabase.from('boutique_articles').update({ actif: false }).eq('id', id)
    } else {
      await supabase.from('boutique_articles').delete().eq('id', id)
    }
  },

  async acheterArticle(id) {
    const { error } = await supabase.rpc('acheter_article', { id_article: id })
    if (error) throw traduireErreurFonction(error)
  },

  async listerAchats() {
    const { data, error } = await supabase
      .from('boutique_achats')
      .select('*')
      .order('cree_le', { ascending: false })
    if (error) throw error
    return data || []
  },

  async reclamerAchat(id) {
    const { error } = await supabase.rpc('reclamer_achat', { id_achat: id })
    if (error) throw traduireErreurFonction(error)
  },

  async honorerAchat(id) {
    const { error } = await supabase.rpc('honorer_achat', { id_achat: id })
    if (error) throw traduireErreurFonction(error)
  },

  // Deux sources : la table (mes capsules, et celles reçues déjà ouvertes)
  // et capsules_scellees() (celles reçues encore scellées, sans le texte —
  // la RLS ne le laisse jamais sortir avant la date).
  async listerCapsules() {
    const [lisibles, scellees] = await Promise.all([
      supabase.from('capsules').select('*').order('ouvre_le', { ascending: true }),
      supabase.rpc('capsules_scellees')
    ])
    if (lisibles.error) throw lisibles.error
    if (scellees.error) throw scellees.error
    const maintenant = Date.now()
    return [
      ...(lisibles.data || []).map((c) => ({ ...c, scellee: new Date(c.ouvre_le).getTime() > maintenant })),
      ...(scellees.data || []).map((c) => ({ ...c, texte: null, surprise: false, lue_le: null, scellee: true }))
    ]
  },

  async creerCapsule({ texte, ouvreLe, surprise }) {
    const { error } = await supabase
      .from('capsules')
      .insert({ texte, ouvre_le: ouvreLe, surprise: !!surprise })
    if (error) throw error
  },

  async ouvrirCapsule(id) {
    const { error } = await supabase.rpc('ouvrir_capsule', { id_capsule: id })
    if (error) throw traduireErreurFonction(error)
  },

  async supprimerCapsule(id) {
    const { error } = await supabase.from('capsules').delete().eq('id', id)
    if (error) throw error
  },

  ecouterCapsules(rappel) {
    const canal = supabase
      .channel('capsules-partagees')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'capsules' }, rappel)
      .subscribe()
    return () => supabase.removeChannel(canal)
  },

  async listerSouhaits() {
    const { data, error } = await supabase
      .from('wishlist_articles')
      .select('*')
      .order('cree_le', { ascending: false })
    if (error) throw error
    return data || []
  },

  async creerSouhait({ titre, notes, lien, prix, image }) {
    const { data, error } = await supabase
      .from('wishlist_articles')
      .insert({ titre, notes: notes || '', lien: lien || null, prix: prix ?? null })
      .select()
      .single()
    if (error) throw error
    if (image) {
      const image_url = await televerserImage(`wishlist/${data.id}.jpg`, image)
      if (image_url) {
        await supabase.from('wishlist_articles').update({ image_url }).eq('id', data.id)
        data.image_url = image_url
      }
    }
    return data
  },

  // `image` : data URL (nouvelle image), null (retirer), undefined (inchangée).
  async majSouhait(id, { image, ...patch }) {
    if (image === null) patch.image_url = null
    if (image) {
      const image_url = await televerserImage(`wishlist/${id}.jpg`, image)
      if (!image_url) throw new Error('photo_erreur')
      patch.image_url = image_url
    }
    if (!Object.keys(patch).length) return
    const { error } = await supabase.from('wishlist_articles').update(patch).eq('id', id)
    if (error) throw error
  },

  async supprimerSouhait(id) {
    const { error } = await supabase.from('wishlist_articles').delete().eq('id', id)
    if (error) throw error
    // Best-effort : l'image orpheline n'empêche rien de fonctionner.
    try { await supabase.storage.from('photos').remove([`wishlist/${id}.jpg`]) } catch { /* pas grave */ }
  },

  ecouterSouhaits(rappel) {
    const canal = supabase
      .channel('wishlist-partagee')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wishlist_articles' }, rappel)
      .subscribe()
    return () => supabase.removeChannel(canal)
  },

  ecouterRequetes(rappel) {
    const canal = supabase
      .channel('requetes-partagees')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'requetes' }, rappel)
      .subscribe()
    return () => supabase.removeChannel(canal)
  }
}

/* ------------------------------------------------------------------ */

function trierItems(a, b) {
  if (a.fait !== b.fait) return a.fait ? 1 : -1
  return new Date(b.cree_le) - new Date(a.cree_le)
}

export const store = isRemote ? remoteStore : localStore
export { isRemote }

// HEIC/HEIF (format par défaut des iPhone) n'est décodable ni par <img>/<canvas>
// ni par la plupart des navigateurs non-Safari : on le convertit d'abord en JPEG.
// Import différé : la librairie (wasm) ne pèse que pour qui envoie vraiment du HEIC.
export async function versJPEGSiHEIC(fichier) {
  const estHEIC = fichier.type === 'image/heic' || fichier.type === 'image/heif' || /\.hei[cf]$/i.test(fichier.name)
  if (!estHEIC) return fichier
  const { default: heic2any } = await import('heic2any')
  const converti = await heic2any({ blob: fichier, toType: 'image/jpeg', quality: 0.9 })
  const blob = Array.isArray(converti) ? converti[0] : converti
  return new File([blob], fichier.name.replace(/\.hei[cf]$/i, '.jpg'), { type: 'image/jpeg' })
}

/* Compression avant envoi : sans ça, quelques photos suffisent à saturer
   le palier gratuit de stockage. */
export async function compresserImage(fichier, maxCote = 1400, qualite = 0.82) {
  try {
    fichier = await versJPEGSiHEIC(fichier)
  } catch {
    throw new Error('heic_illisible')
  }
  return new Promise((resoudre, rejeter) => {
    const lecteur = new FileReader()
    lecteur.onerror = () => rejeter(new Error('Lecture du fichier impossible.'))
    lecteur.onload = () => {
      const img = new Image()
      img.onerror = () => rejeter(new Error('Image illisible.'))
      img.onload = () => {
        const ratio = Math.min(1, maxCote / Math.max(img.width, img.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(img.width * ratio)
        canvas.height = Math.round(img.height * ratio)
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
        resoudre(canvas.toDataURL('image/jpeg', qualite))
      }
      img.src = lecteur.result
    }
    lecteur.readAsDataURL(fichier)
  })
}

/* Recherche de lieu — Photon (OpenStreetMap), gratuit et sans clé. */
export async function chercherLieu(requete, centre) {
  const params = new URLSearchParams({ q: requete, lang: 'fr', limit: '6' })
  if (centre) { params.set('lat', centre[1]); params.set('lon', centre[0]) }
  const reponse = await fetch(`https://photon.komoot.io/api/?${params}`)
  if (!reponse.ok) throw new Error('recherche_indisponible')
  const json = await reponse.json()
  return (json.features || []).map((f) => ({
    nom: f.properties.name || f.properties.street || 'Sans nom',
    detail: [f.properties.street, f.properties.city, f.properties.country].filter(Boolean).join(', '),
    lng: f.geometry.coordinates[0],
    lat: f.geometry.coordinates[1]
  }))
}

/* Export calendrier — fichier .ics standard, ouvert nativement par le
   calendrier du téléphone (iPhone et Android) : pas de compte ni d'API. */

function versICS(date) {
  const p = (n) => String(n).padStart(2, '0')
  return `${date.getUTCFullYear()}${p(date.getUTCMonth() + 1)}${p(date.getUTCDate())}`
    + `T${p(date.getUTCHours())}${p(date.getUTCMinutes())}00Z`
}

function echapperICS(texte = '') {
  return texte.replace(/\\/g, '\\\\').replace(/,/g, '\\,').replace(/;/g, '\\;').replace(/\n/g, '\\n')
}

export function telechargerEvenement(item, debut, fin) {
  fin = fin || new Date(debut.getTime() + 60 * 60 * 1000)
  const lignes = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Nos envies//FR',
    'BEGIN:VEVENT',
    `UID:${item.id}@nos-envies`,
    `DTSTAMP:${versICS(new Date())}`,
    `DTSTART:${versICS(debut)}`,
    `DTEND:${versICS(fin)}`,
    `SUMMARY:${echapperICS(item.titre)}`,
    item.description ? `DESCRIPTION:${echapperICS(item.description)}` : null,
    item.adresse ? `LOCATION:${echapperICS(item.adresse)}` : null,
    'END:VEVENT',
    'END:VCALENDAR'
  ].filter(Boolean)

  const blob = new Blob([lignes.join('\r\n')], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const lien = document.createElement('a')
  lien.href = url
  lien.download = `${item.titre.replace(/[^\w-]+/g, '_')}.ics`
  document.body.appendChild(lien)
  lien.click()
  document.body.removeChild(lien)
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

// Passe par un blob local : l'attribut `download` d'un <a> est ignoré par les
// navigateurs sur une URL cross-origin (le bucket Supabase), il faut donc
// rapatrier l'image nous-mêmes avant de déclencher le téléchargement.
export async function telechargerPhoto(url, nomFichier = 'photo.jpg') {
  const reponse = await fetch(url)
  const blob = await reponse.blob()
  const objetUrl = URL.createObjectURL(blob)
  const lien = document.createElement('a')
  lien.href = objetUrl
  lien.download = nomFichier
  document.body.appendChild(lien)
  lien.click()
  document.body.removeChild(lien)
  setTimeout(() => URL.revokeObjectURL(objetUrl), 4000)
}
