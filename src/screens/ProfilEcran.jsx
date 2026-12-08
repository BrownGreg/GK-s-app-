import { useEffect, useState } from 'react'
import { store, isRemote, HUMEURS_BASE, resoudreHumeur, jourLocal } from '../lib/store'
import { useLangue } from '../lib/i18n'
import { BottomSheet as Panneau } from '../components/BottomSheet'
import { RogneurPhoto } from '../components/RogneurPhoto'
import { SelecteurHumeurImage } from '../components/SelecteurHumeurImage'
import { Switch } from '../components/ui'
import { compterAOuvrir } from '../lib/capsulesLogic'
import { useMessagesJour } from '../lib/useMessagesJour'
import { messageDe, reactionDe } from '../lib/messagesJourLogic'
import { motsSurMoments } from '../lib/storiesLogic'
import { BulleMessage, MotMoment } from '../components/MessageJour'
import { PhotosMoments } from '../components/MomentsEntree'

const PALETTE_COULEURS = [
  // chauds
  '#C89B3C', '#E8B931', '#F08A24', '#C17A4E', '#B5533C', '#E2574C', '#C2185B', '#D66FA0', '#F4A7B9',
  // froids
  '#8B5D8F', '#7E57C2', '#5C6BC0', '#6B7AA1', '#4A7FC1', '#29A3D6', '#26A69A', '#2E7D6F', '#5BAF7A', '#9CCC65',
  // neutres
  '#8D6E63', '#A1887F', '#78909C', '#455A64', '#2B2B2B'
]

// iPhone/iPad : le push n'existe que dans l'app installée sur l'écran d'accueil.
function iosNonInstalle() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const installe = window.navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches
  return ios && !installe
}

function formaterDateCourte(date, langue) {
  const locale = langue === 'fr' ? 'fr-FR' : 'en-US'
  return date.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' })
}

function AjoutHumeur({ onValider, onAnnuler }) {
  const { t } = useLangue()
  const [label, setLabel] = useState('')
  const [couleur, setCouleur] = useState(PALETTE_COULEURS[0])
  const [erreur, setErreur] = useState('')
  const [envoi, setEnvoi] = useState(false)

  const valider = async () => {
    if (!label.trim()) { setErreur(t('titre_manquant')); return }
    setEnvoi(true)
    try {
      await onValider(label.trim(), couleur)
    } catch (err) {
      setErreur(t(err.message) || t('erreur_generique'))
      setEnvoi(false)
    }
  }

  return (
    <Panneau onFermer={onAnnuler}>
      <h2>{t('humeur_ajouter')}</h2>

      <div className="field">
        <label>{t('humeur_nouvelle_label')}</label>
        <input
          autoFocus
          value={label}
          maxLength={20}
          placeholder={t('humeur_nouvelle_placeholder')}
          onChange={(e) => { setLabel(e.target.value); setErreur('') }}
        />
      </div>

      <div className="field">
        <label>{t('humeur_choisir_couleur')}</label>
        <div className="palette">
          {PALETTE_COULEURS.map((c) => (
            <button
              key={c}
              className={c === couleur ? 'on' : ''}
              style={{ background: c }}
              onClick={() => setCouleur(c)}
              aria-label={c}
            />
          ))}
          <input
            type="color"
            className="palette__perso"
            value={couleur}
            onChange={(e) => setCouleur(e.target.value)}
            aria-label={t('humeur_choisir_couleur')}
          />
        </div>
      </div>

      {erreur && <p className="erreur-texte">{erreur}</p>}

      <button className="btn" onClick={valider} disabled={envoi}>{t('valider')}</button>
      <button className="btn btn--ghost" onClick={onAnnuler}>{t('annuler')}</button>
    </Panneau>
  )
}

// Comptes créés par lien email : pas de mot de passe tant qu'on n'en a
// pas choisi un ici. Supabase ne dit pas si un mot de passe existe déjà,
// d'où un seul formulaire qui sert à la création comme au changement.
function PanneauMotDePasse({ onFermer, onEnregistre }) {
  const { t } = useLangue()
  const [motDePasse, setMotDePasse] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [visible, setVisible] = useState(false)
  const [erreur, setErreur] = useState('')
  const [envoi, setEnvoi] = useState(false)

  const valider = async () => {
    if (motDePasse.length < 6) { setErreur(t('mot_de_passe_court')); return }
    if (motDePasse !== confirmation) { setErreur(t('mdp_differents')); return }
    setEnvoi(true)
    setErreur('')
    try {
      await store.definirMotDePasse(motDePasse)
      onEnregistre()
    } catch (err) {
      setErreur(t(err.message) || t('mdp_erreur'))
      setEnvoi(false)
    }
  }

  return (
    <Panneau onFermer={onFermer} labelAria={t('mdp_panneau_titre')}>
      <h2>{t('mdp_panneau_titre')}</h2>
      <p className="meta" style={{ marginBottom: 16 }}>{t('mdp_panneau_intro')}</p>

      <div className="field">
        <label>{t('mdp_nouveau')}</label>
        <div className="mdp-champ">
          <input
            type={visible ? 'text' : 'password'}
            autoComplete="new-password"
            autoFocus
            value={motDePasse}
            onChange={(e) => { setMotDePasse(e.target.value); setErreur('') }}
          />
          <button type="button" onClick={() => setVisible((v) => !v)}>
            {visible ? t('mdp_masquer') : t('mdp_afficher')}
          </button>
        </div>
      </div>

      <div className="field">
        <label>{t('mdp_confirmer')}</label>
        <input
          type={visible ? 'text' : 'password'}
          autoComplete="new-password"
          value={confirmation}
          onChange={(e) => { setConfirmation(e.target.value); setErreur('') }}
          onKeyDown={(e) => e.key === 'Enter' && valider()}
        />
      </div>

      {erreur && <p className="erreur-texte">{erreur}</p>}

      <button className="btn" onClick={valider} disabled={envoi}>{envoi ? '…' : t('enregistrer')}</button>
      <button className="btn btn--ghost" onClick={onFermer}>{t('annuler')}</button>
    </Panneau>
  )
}

export default function ProfilEcran({ profil, partenaire, onFermer, onAvatar, onPrenom, onHumeur, onOuvrirCalendrier, capsules = [], onOuvrirCapsules, moments, partenaireMoments, actionsMoments, signe }) {
  const { t, langue, changerLangue } = useLangue()

  const [erreur, setErreur] = useState('')
  const [envoiAvatar, setEnvoiAvatar] = useState(false)
  const [fichierARogner, setFichierARogner] = useState(null)

  const [humeursPerso, setHumeursPerso] = useState([])
  const [ajoutHumeurOuvert, setAjoutHumeurOuvert] = useState(false)
  const [selecteurImageOuvert, setSelecteurImageOuvert] = useState(false)

  const [statutNotif, setStatutNotif] = useState('indisponible')
  const [erreurNotif, setErreurNotif] = useState('')
  const [testNotif, setTestNotif] = useState(null) // null | 'envoi' | { ok, cle, detail }
  const [bascNotifEnCours, setBascNotifEnCours] = useState(false)

  const [messageJour, setMessageJour] = useState('')
  const [envoiMessage, setEnvoiMessage] = useState(null) // null | 'envoi' | 'ok' | 'erreur'
  const [copie, setCopie] = useState(false)
  const [mdpOuvert, setMdpOuvert] = useState(false)
  const [imageAgrandie, setImageAgrandie] = useState(null)

  useEffect(() => {
    if (!imageAgrandie) return
    const echap = (e) => e.key === 'Escape' && setImageAgrandie(null)
    window.addEventListener('keydown', echap)
    return () => window.removeEventListener('keydown', echap)
  }, [imageAgrandie])
  const [mdpEnregistre, setMdpEnregistre] = useState(false)

  const aujourdhui = new Date().toISOString().slice(0, 10)
  const monHumeurId = profil.humeur_le === aujourdhui ? profil.humeur : null
  const monHumeurImage = profil.humeur_le === aujourdhui ? profil.humeur_image_url : null
  const humeurPartenaireId = partenaire?.humeur_le === aujourdhui ? partenaire.humeur : null
  const humeurPartenaireImage = partenaire?.humeur_le === aujourdhui ? partenaire.humeur_image_url : null

  // Messages du jour : date locale (et non UTC comme l'humeur), pour coller
  // au calendrier où ils sont archivés.
  const jourMessage = jourLocal()
  const { messages, recharger: rechargerMessages, reagir } = useMessagesJour(jourMessage, jourMessage, {
    actif: isRemote && !!partenaire, profil, t
  })
  // L'autre côté Moments (en démo locale, le/la partenaire simulé·e).
  const autre = partenaireMoments || partenaire
  const monMessage = messageDe(messages, profil.id, jourMessage)
  // Mots reçus aujourd'hui sur mes moments : aussi dans les Messages du jour (6b).
  const motsRecus = moments && partenaire
    ? motsSurMoments(moments.maStory, { auteurId: partenaire.id, jour: jourMessage })
    : []
  const messagePartenaire = partenaire ? messageDe(messages, partenaire.id, jourMessage) : null
  const reactionPartenaire = partenaire && monMessage?.texte ? reactionDe(monMessage, partenaire.id) : null

  const monHumeur = resoudreHumeur(monHumeurId, t, humeursPerso)
  const humeurPartenaire = resoudreHumeur(humeurPartenaireId, t, humeursPerso)

  // Ne change que quand le message enregistré change (chargement, envoi) :
  // le temps réel des réactions n'écrase pas une saisie en cours.
  useEffect(() => {
    setMessageJour(monMessage?.texte || '')
  }, [monMessage?.texte])

  useEffect(() => {
    if (isRemote) store.statutNotifications().then(setStatutNotif)
  }, [])

  // Moments : le/la destinataire peut couper « Nouveaux moments de Kim »
  // (SPEC §6). Masqué tant que la préférence n'est pas lisible.
  const [notifMoments, setNotifMoments] = useState(null)
  useEffect(() => {
    if (isRemote && partenaire) store.preferencesMoments().then((p) => setNotifMoments(p ? p.notif_moments : null)).catch(() => {})
  }, [partenaire])
  const basculerNotifMoments = async () => {
    const valeur = !notifMoments
    setNotifMoments(valeur)
    try { await store.majPreferencesMoments({ notif_moments: valeur }) } catch {
      setNotifMoments(!valeur)
      setErreurNotif(t('moments.settings.error'))
    }
  }

  useEffect(() => {
    store.humeursPerso().then(setHumeursPerso).catch(() => {})
  }, [])

  const editerPrenom = () => {
    const prenom = window.prompt(t('votre_prenom'), profil.prenom || '')
    if (prenom === null || !prenom.trim()) return
    onPrenom(prenom.trim())
  }

  const choisirPhoto = (e) => {
    const fichier = e.target.files?.[0]
    e.target.value = ''
    if (!fichier) return
    setErreur('')
    setFichierARogner(fichier)
  }

  const validerRognage = async (imageRognee) => {
    setFichierARogner(null)
    setEnvoiAvatar(true)
    try {
      await onAvatar(imageRognee)
    } catch (err) {
      setErreur(t(err.message) || t('photo_erreur_profil'))
    } finally {
      setEnvoiAvatar(false)
    }
  }

  const basculerNotifications = async () => {
    if (bascNotifEnCours) return
    setErreurNotif('')
    setTestNotif(null)
    setBascNotifEnCours(true)
    try {
      if (statutNotif === 'active') {
        await store.desactiverNotifications()
        setStatutNotif('inactive')
      } else {
        await store.activerNotifications()
        setStatutNotif('active')
      }
    } catch (err) {
      setErreurNotif(t(err.message) || t('notifications_erreur'))
      store.statutNotifications().then(setStatutNotif)
    } finally {
      setBascNotifEnCours(false)
    }
  }

  const testerNotification = async () => {
    setTestNotif('envoi')
    try {
      setTestNotif(await store.testerNotification(t('notif_test_titre'), t('notif_test_corps')))
    } catch (err) {
      setTestNotif({ ok: false, cle: 'notif_test_erreur_serveur', detail: String(err?.message || err) })
    }
  }

  const descriptionNotif =
    statutNotif === 'indisponible' ? (iosNonInstalle() ? t('notifications_ios_installer') : t('notifications_indisponibles_appareil'))
      : statutNotif === 'refusee' ? t('notifications_refusees_aide')
        : partenaire ? t('notifications_description', { prenom: partenaire.prenom }) : ''

  const copierCode = async () => {
    try {
      await navigator.clipboard.writeText(profil.code_invitation)
      setCopie(true)
      setTimeout(() => setCopie(false), 1800)
    } catch { /* presse-papier indisponible : le code reste affichable à l'œil */ }
  }

  // Une fois par jour, partagé avec la feuille « Rien aujourd'hui » des Moments.
  const { signeEnvoye, envoyerSigne } = signe

  // Chaque envoi est une nouvelle version, archivée côté base. Une seule
  // notification visible à la fois : les modifications remplacent la
  // précédente sur le téléphone du/de la partenaire (même tag).
  const envoyerMessage = async () => {
    const texte = messageJour.trim()
    if (envoiMessage === 'envoi' || texte === (monMessage?.texte || '')) return
    const modification = !!monMessage?.texte
    setEnvoiMessage('envoi')
    try {
      await store.ecrireMessageJour(texte, jourMessage)
      await rechargerMessages()
      if (texte) {
        store.envoyerNotification(t(modification ? 'notif_message_modifie' : 'notif_nouveau_message'), texte, `message-jour-${jourMessage}`)
      }
      setEnvoiMessage('ok')
      setTimeout(() => setEnvoiMessage(null), 1800)
    } catch {
      setEnvoiMessage('erreur')
    }
  }

  const ajouterHumeur = async (label, couleur) => {
    const nouvelle = await store.ajouterHumeurPerso(label, couleur)
    setHumeursPerso((liste) => [...liste, nouvelle])
    setAjoutHumeurOuvert(false)
    onHumeur(nouvelle.id, null)
  }

  const supprimerHumeur = async (humeur) => {
    if (!window.confirm(t('humeur_supprimer_confirmer', { label: humeur.label }))) return
    try {
      await store.supprimerHumeurPerso(humeur.id)
      setHumeursPerso((liste) => liste.filter((h) => h.id !== humeur.id))
      if (humeur.id === monHumeurId) onHumeur(null, null)
    } catch {
      setErreur(t('erreur_generique'))
    }
  }

  // Toucher l'humeur déjà active la retire, sans devoir en choisir une autre.
  const choisirHumeur = (id) => onHumeur(id === monHumeurId ? null : id, null)

  const choisirImageHumeur = (image) => {
    setSelecteurImageOuvert(false)
    onHumeur(monHumeurId, image)
  }

  return (
    <div className="profil-ecran">
      <header className="profil-ecran__entete">
        <button className="profil-ecran__rond" onClick={onFermer} aria-label={t('retour_aria')}>‹</button>
        <h1>{t('profil_page_titre')}</h1>
        <div className="profil-ecran__actions">
          {onOuvrirCapsules && (
            <button
              className={`profil-ecran__rond${compterAOuvrir(capsules, profil.id) > 0 ? ' profil-ecran__rond--nouveau' : ''}`}
              onClick={onOuvrirCapsules}
              aria-label={t('capsules_entree_titre')}
              title={t('capsules_entree_titre')}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></svg>
            </button>
          )}
          <button className="profil-ecran__rond" onClick={editerPrenom} aria-label={t('votre_prenom')}>✎</button>
        </div>
      </header>

      <div className="profil-ecran__corps">
        <div className={`couple-carte${moments ? ' couple-carte--moments' : ''}`}>
          {moments ? (
            <>
              <PhotosMoments
                profil={profil}
                partenaire={autre}
                moments={moments}
                {...actionsMoments}
                surMaPhoto={
                  // Changer sa photo de profil : la pastille ✎ (le tap sur la photo ouvre sa story).
                  <label className="couple-carte__changer" title={t('profil_changer_photo')}>
                    <span className="couple-carte__badge" aria-hidden="true">{envoiAvatar ? '…' : '✎'}</span>
                    <input type="file" accept="image/*" onChange={choisirPhoto} disabled={envoiAvatar} aria-label={t('profil_changer_photo')} />
                  </label>
                }
              />
              <div className="couple-carte__pied">
                <div className="couple-carte__texte">
                  <h2>{profil.prenom}{autre ? ` & ${autre.prenom}` : ''}</h2>
                  <p>
                    <span className={`couple-carte__puce${partenaire ? ' on' : ''}`} />
                    {partenaire ? t('profil_relies') : t('en_attente_moitie')}
                  </p>
                </div>
                <button className="couple-carte__moment" onClick={actionsMoments?.onAjouter}>
                  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" /></svg>
                  {t('moments.profile.addMoment')}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="couple-carte__avatars">
                <label className="couple-carte__avatar couple-carte__avatar--moi">
                  {profil.avatar_url ? <img src={profil.avatar_url} alt="" /> : <span>{(profil.prenom || '?')[0]}</span>}
                  <span className="couple-carte__badge">{envoiAvatar ? '…' : '✎'}</span>
                  <input type="file" accept="image/*" onChange={choisirPhoto} disabled={envoiAvatar} />
                </label>
                {partenaire && (
                  <div className="couple-carte__avatar couple-carte__avatar--partenaire">
                    {partenaire.avatar_url ? <img src={partenaire.avatar_url} alt="" /> : <span>{(partenaire.prenom || '?')[0]}</span>}
                  </div>
                )}
              </div>
              <div className="couple-carte__texte">
                <h2>{profil.prenom}{partenaire ? ` & ${partenaire.prenom}` : ''}</h2>
                <p>
                  <span className={`couple-carte__puce${partenaire ? ' on' : ''}`} />
                  {partenaire ? t('profil_relies') : t('en_attente_moitie')}
                </p>
              </div>
            </>
          )}
        </div>

        {erreur && <p className="erreur-texte">{erreur}</p>}

        {isRemote && partenaire && (
          <>
            <div className="profil-section__entete">
              <h3>{t('profil_aujourdhui')}</h3>
              <span className="meta" style={{ margin: 0, textTransform: 'capitalize' }}>
                {formaterDateCourte(new Date(), langue)}
              </span>
            </div>
            <div className="aujourdhui-grille">
              <div className="aujourdhui-carte">
                <span className="aujourdhui-carte__label">{t('profil_toi')}</span>
                <p>{monHumeur ? monHumeur.label : t('profil_pas_partage')}</p>
                {monHumeurImage && (
                  <button className="aujourdhui-carte__voir" onClick={() => setImageAgrandie(monHumeurImage)} aria-label={t('photo_agrandir_aria')}>
                    <img className="aujourdhui-carte__image" src={monHumeurImage} alt="" />
                  </button>
                )}
              </div>
              <div className={`aujourdhui-carte${humeurPartenaire ? '' : ' aujourdhui-carte--vide'}`}>
                <span className="aujourdhui-carte__label">{partenaire.prenom}</span>
                {humeurPartenaire ? (
                  <>
                    <p>{humeurPartenaire.label}</p>
                    {humeurPartenaireImage && (
                      <button className="aujourdhui-carte__voir" onClick={() => setImageAgrandie(humeurPartenaireImage)} aria-label={t('photo_agrandir_aria')}>
                        <img className="aujourdhui-carte__image" src={humeurPartenaireImage} alt="" />
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <p className="meta" style={{ margin: '2px 0 8px' }}>{t('profil_pas_partage')}</p>
                    <button className="btn btn--ghost" style={{ margin: 0, padding: '8px 10px', fontSize: 13 }} onClick={envoyerSigne} disabled={signeEnvoye}>
                      {signeEnvoye ? `✓ ${t('moments.empty.nudged')}` : t('profil_lui_faire_signe')}
                    </button>
                  </>
                )}
              </div>
            </div>
          </>
        )}

        <h3 className="profil-section__titre">{t('humeur_titre')}</h3>
        <div className="humeur-grille">
          {HUMEURS_BASE.map((h) => (
            <button
              key={h.id}
              className={`humeur-carte${h.id === monHumeurId ? ' on' : ''}`}
              aria-pressed={h.id === monHumeurId}
              onClick={() => choisirHumeur(h.id)}
            >
              <span className="humeur-carte__dot" style={{ background: h.couleur }} />
              {t(h.labelKey)}
            </button>
          ))}
          {humeursPerso.map((h) => (
            <div key={h.id} className="humeur-carte-perso">
              <button
                className={`humeur-carte${h.id === monHumeurId ? ' on' : ''}`}
                aria-pressed={h.id === monHumeurId}
                onClick={() => choisirHumeur(h.id)}
              >
                <span className="humeur-carte__dot" style={{ background: h.couleur }} />
                {h.label}
              </button>
              <button
                className="humeur-carte__supprimer"
                onClick={() => supprimerHumeur(h)}
                aria-label={t('humeur_supprimer', { label: h.label })}
              >
                ×
              </button>
            </div>
          ))}
          <button className="humeur-carte humeur-carte--ajouter" onClick={() => setAjoutHumeurOuvert(true)}>
            + {t('humeur_ajouter')}
          </button>
        </div>

        {monHumeurId && (
          monHumeurImage ? (
            <div className="humeur-image">
              <img src={monHumeurImage} alt="" />
              <div className="humeur-image__actions">
                <button className="btn btn--ghost-clair" onClick={() => setSelecteurImageOuvert(true)}>
                  {t('humeur_changer_photo')}
                </button>
                <button className="btn btn--ghost-clair" onClick={() => onHumeur(monHumeurId, null)}>
                  {t('humeur_supprimer_photo')}
                </button>
              </div>
            </div>
          ) : (
            <button className="btn btn--ghost-clair" style={{ marginTop: -8, marginBottom: 20 }} onClick={() => setSelecteurImageOuvert(true)}>
              {t('humeur_ajouter_photo')}
            </button>
          )
        )}

        {monHumeurId && (
          <button className="humeur-retirer" onClick={() => onHumeur(null, null)}>
            × {t('humeur_retirer')}
          </button>
        )}

        {isRemote && partenaire && (
          <>
            <div className="profil-section__entete">
              <h3>{t('message_jour_titre')}</h3>
              {onOuvrirCalendrier && (
                <button className="lien-discret" onClick={onOuvrirCalendrier}>
                  {t('message_jour_historique')} →
                </button>
              )}
            </div>
            <BulleMessage
              message={messagePartenaire}
              auteur={partenaire}
              profilId={profil.id}
              onReagir={reagir}
              texteVide={t('message_jour_aucun')}
            />
            {motsRecus.map(({ mot, moment }) => (
              <MotMoment
                key={mot.id}
                mot={mot}
                moment={moment}
                auteur={partenaire}
                profilId={profil.id}
                partenaire={partenaire}
                onOuvrir={actionsMoments?.onVoirMoment}
              />
            ))}
            <div className="message-saisie">
              <label>{t('message_jour_label', { prenom: partenaire.prenom })}</label>
              <textarea
                value={messageJour}
                maxLength={280}
                placeholder={t('message_jour_placeholder')}
                onChange={(e) => setMessageJour(e.target.value)}
              />
              <div className="message-saisie__barre">
                <span className="meta" style={{ margin: 0 }}>
                  {envoiMessage === 'ok' ? t('message_jour_envoye')
                    : envoiMessage === 'erreur' ? <span className="erreur-texte">{t('message_jour_erreur')}</span>
                      : `${messageJour.length}/280`}
                </span>
                <button
                  className={`message-saisie__envoyer${messageJour.trim() !== (monMessage?.texte || '') ? ' actif' : ''}`}
                  onClick={envoyerMessage}
                  disabled={envoiMessage === 'envoi'}
                  aria-label={t('envoyer_requete')}
                >
                  {envoiMessage === 'envoi' ? '…' : '→'}
                </button>
              </div>
              {reactionPartenaire && (
                <p className="message-saisie__reaction">
                  {t('message_jour_reaction_recue', { prenom: partenaire.prenom, emoji: reactionPartenaire })}
                </p>
              )}
            </div>
          </>
        )}

        <h3 className="profil-section__titre">{t('reglages_titre')}</h3>

        {isRemote && (
          <div className="reglage-ligne reglage-ligne--bloc">
            <div className="reglage-ligne__haut">
              <div>
                <p className="reglage-ligne__label">{t('notifications_titre')}</p>
                {descriptionNotif && <p className="reglage-ligne__desc">{descriptionNotif}</p>}
              </div>
              <Switch
                actif={statutNotif === 'active'}
                onChange={basculerNotifications}
                label={t('notifications_titre')}
                taille="normal"
                disabled={statutNotif === 'refusee' || statutNotif === 'indisponible' || bascNotifEnCours}
              />
            </div>
            {statutNotif === 'active' && (
              <>
                <button className="btn--contour-petit notif-test" onClick={testerNotification} disabled={testNotif === 'envoi'}>
                  {testNotif === 'envoi' ? '…' : t('notif_test_bouton')}
                </button>
                {testNotif && testNotif !== 'envoi' && (
                  <p className={`notif-test__resultat${testNotif.ok ? ' ok' : ''}`}>
                    {testNotif.ok ? `✓ ${t('notif_test_ok')}` : t(testNotif.cle)}
                    {!testNotif.ok && testNotif.detail && <small>{testNotif.detail}</small>}
                  </p>
                )}
              </>
            )}
          </div>
        )}
        {isRemote && partenaire && notifMoments !== null && (
          <div className="reglage-ligne">
            <p className="reglage-ligne__label">{t('moments.settings.notif', { name: partenaire.prenom })}</p>
            <Switch
              actif={notifMoments}
              onChange={basculerNotifMoments}
              label={t('moments.settings.notif', { name: partenaire.prenom })}
              taille="normal"
            />
          </div>
        )}
        {erreurNotif && <p className="erreur-texte">{erreurNotif}</p>}

        {isRemote && (
          <div className="reglage-ligne">
            <div>
              <p className="reglage-ligne__label">{t('mdp_titre')}</p>
              <p className="reglage-ligne__desc">
                {mdpEnregistre
                  ? `✓ ${t('mdp_enregistre')}`
                  : profil.email ? t('mdp_description', { email: profil.email }) : t('mdp_description_sans_email')}
              </p>
            </div>
            <button className="btn--contour-petit" onClick={() => setMdpOuvert(true)}>{t('mdp_bouton')}</button>
          </div>
        )}

        <div className="reglage-ligne">
          <p className="reglage-ligne__label">{t('langue_titre')}</p>
          <div className="langue-switch" style={{ margin: 0 }}>
            <button aria-pressed={langue === 'fr'} onClick={() => changerLangue('fr')}>FR</button>
            <span>/</span>
            <button aria-pressed={langue === 'en'} onClick={() => changerLangue('en')}>EN</button>
          </div>
        </div>

        {isRemote && !partenaire && (
          <div className="reglage-ligne reglage-ligne--colonne">
            <p className="reglage-ligne__label">{t('en_attente_moitie')}</p>
            <p className="code" style={{ margin: '10px 0' }}>{profil.code_invitation}</p>
            <button className="btn" onClick={copierCode}>{copie ? t('copie') : t('copier_code')}</button>
          </div>
        )}

        {!isRemote && <p className="meta">{t('partage_non_actif')}</p>}
      </div>

      {fichierARogner && (
        <RogneurPhoto
          fichier={fichierARogner}
          onValider={validerRognage}
          onAnnuler={() => setFichierARogner(null)}
        />
      )}

      {imageAgrandie && (
        <div className="lightbox" onClick={() => setImageAgrandie(null)}>
          <button className="lightbox__fermer" onClick={() => setImageAgrandie(null)} aria-label={t('fermer')}>×</button>
          <img src={imageAgrandie} alt="" />
        </div>
      )}

      {mdpOuvert && (
        <PanneauMotDePasse
          onFermer={() => setMdpOuvert(false)}
          onEnregistre={() => { setMdpOuvert(false); setMdpEnregistre(true) }}
        />
      )}

      {ajoutHumeurOuvert && (
        <AjoutHumeur onValider={ajouterHumeur} onAnnuler={() => setAjoutHumeurOuvert(false)} />
      )}

      {selecteurImageOuvert && (
        <SelecteurHumeurImage onChoisir={choisirImageHumeur} onAnnuler={() => setSelecteurImageOuvert(false)} />
      )}
    </div>
  )
}
