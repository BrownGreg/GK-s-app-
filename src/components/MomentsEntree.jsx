import { useEffect, useRef, useState } from 'react'
import { useLangue } from '../lib/i18n'
import { etatHalo } from '../lib/storiesLogic'
import { BottomSheet } from './BottomSheet'
import { BoutonCloche } from './ClocheNotifications'
import { IconeProfil } from './Commun'
import { StoryHalo } from './StoryHalo'

// Arbitrage SPEC §2 (validé) : avec une story active, ton avatar ouvre ta
// story ; le Profil reste accessible depuis ta story et depuis le Profil.
// Tap sur son avatar : Profil (arbitrage du 2026-12-07, retour de recette :
// avec 'story', le Profil devenait introuvable). Sa story s'ouvre par un
// appui long, par sa photo dans la carte du couple du Profil ou par « Voir ».
export const OWN_AVATAR_TAP = 'profile' // 'story' | 'profile'
const APPUI_LONG_MS = 500

export function formaterHeure(iso, langue) {
  return new Intl.DateTimeFormat(langue === 'fr' ? 'fr-FR' : 'en-US', { hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
}

// URL (signées ou locales) des chemins demandés, rechargées quand la liste change.
// Vignette illisible (hors ligne, URL expirée) : on la masque plutôt que
// d'afficher l'icône d'image cassée ; le fond de la case reste visible.
export const masquerImage = (e) => { e.currentTarget.style.visibility = 'hidden' }

export function useUrlsMoments(urlsSignees, chemins) {
  const [urls, setUrls] = useState({})
  const cle = chemins.filter(Boolean).join('|')
  useEffect(() => {
    if (!cle || !urlsSignees) return
    let vivant = true
    urlsSignees(cle.split('|')).then((r) => { if (vivant) setUrls(r) }).catch(() => {})
    return () => { vivant = false }
  }, [cle, urlsSignees])
  return urls
}

/* ------------------------------------------------------------------ */
/* Avatar + anneau                                                      */
/* ------------------------------------------------------------------ */

function Visage({ personne, icone = false }) {
  if (personne?.avatar_url) return <img src={personne.avatar_url} alt="" />
  if (icone) return <IconeProfil />
  return <span className="avatar-story__initiale">{(personne?.prenom || '?')[0]}</span>
}

// 34 px visibles dans un anneau de 44, zone tactile de 48 (SPEC §2).
export function AvatarStory({ personne, halo = 'none', fond = 'navy', progression = null, echec = false, pastille = false, icone = false, label, onClick, onAppuiLong = null, taille = 44, className = '' }) {
  // Appui long (optionnel) : déclenche onAppuiLong et absorbe le clic qui suit.
  const appui = useRef({ minuteur: null, x: 0, y: 0, declenche: false })
  const annuler = () => clearTimeout(appui.current.minuteur)
  const gestes = onAppuiLong ? {
    onPointerDown: (e) => {
      if (e.button > 0) return
      annuler()
      appui.current = {
        x: e.clientX, y: e.clientY, declenche: false,
        minuteur: setTimeout(() => { appui.current.declenche = true; onAppuiLong() }, APPUI_LONG_MS)
      }
    },
    onPointerMove: (e) => {
      if (Math.hypot(e.clientX - appui.current.x, e.clientY - appui.current.y) > 10) annuler()
    },
    onPointerUp: annuler,
    onPointerCancel: annuler,
    onPointerLeave: annuler,
    onContextMenu: (e) => e.preventDefault() // pas de menu contextuel sur l'appui long
  } : {}
  const cliquer = (e) => {
    if (appui.current.declenche) { appui.current.declenche = false; e.preventDefault(); return }
    onClick?.(e)
  }
  useEffect(() => annuler, [])
  return (
    <button className={`avatar-story${onAppuiLong ? ' avatar-story--appui-long' : ''}${className ? ` ${className}` : ''}`} onClick={cliquer} aria-label={label} title={label} {...gestes}>
      <span className="avatar-story__cadre" style={{ width: taille, height: taille }}>
        <StoryHalo etat={halo} fond={fond} progression={progression} taille={taille} />
        <span className={`avatar-story__visage${personne?.avatar_url ? '' : ' avatar-story__visage--vide'}`}>
          <Visage personne={personne} icone={icone} />
        </span>
        {echec && <span className="avatar-story__echec" aria-hidden="true">!</span>}
        {!echec && pastille && <span className="avatar-story__pastille" aria-hidden="true" />}
      </span>
    </button>
  )
}

/* ------------------------------------------------------------------ */
/* Barre d'en-tête : « + », avatar du/de la partenaire, ton avatar      */
/* ------------------------------------------------------------------ */

// Libellé accessible de l'avatar de l'autre (en-tête et Profil).
export function libellePartenaire(t, tn, partenaire, anneau) {
  const name = partenaire.prenom
  return !anneau?.total ? t('moments.entry.partnerEmpty', { name })
    : anneau.nonVus > 0 ? tn('moments.entry.viewPartner', anneau.nonVus, { name })
      : t('moments.entry.viewPartnerSeen', { name })
}

export function BarreMoments({
  profil, partenaire, anneauPartenaire, anneauMoi, pastilleProfil = false,
  progressionEnvoi = null, echecEnvoi = false,
  onAjouter, onVoirPartenaire, onRienAujourdhui, onVoirMoi, onOuvrirProfil, flottante = false,
  cloche = null // { nonLues, onOuvrir } : cloche des notifications (mode connecté)
}) {
  const { t, tn } = useLangue()
  const maStoryActive = anneauMoi?.total > 0
  const ouvrirMaStory = OWN_AVATAR_TAP === 'story' && maStoryActive && onVoirMoi

  const labelPartenaire = partenaire ? libellePartenaire(t, tn, partenaire, anneauPartenaire) : null

  return (
    <div className={`barre-moments${flottante ? ' barre-moments--flottante' : ''}`}>
      {cloche && <BoutonCloche nonLues={cloche.nonLues} onClick={cloche.onOuvrir} />}
      <button className="barre-moments__ajouter" onClick={onAjouter} aria-label={t('moments.entry.add')} title={t('moments.entry.add')}>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
          <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" />
        </svg>
      </button>
      {partenaire && (
        <AvatarStory
          personne={partenaire}
          halo={etatHalo(anneauPartenaire)}
          label={labelPartenaire}
          onClick={anneauPartenaire?.total ? onVoirPartenaire : onRienAujourdhui}
        />
      )}
      <AvatarStory
        personne={profil}
        icone
        halo={etatHalo(anneauMoi, { proprietaire: true })}
        progression={progressionEnvoi}
        echec={echecEnvoi}
        pastille={pastilleProfil}
        label={ouvrirMaStory ? t('moments.entry.viewOwn') : t('votre_profil')}
        onClick={ouvrirMaStory ? onVoirMoi : onOuvrirProfil}
        onAppuiLong={!ouvrirMaStory && maStoryActive && onVoirMoi ? onVoirMoi : null}
      />
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Feuille « Rien aujourd'hui » (SPEC §9a)                              */
/* ------------------------------------------------------------------ */

export function FeuilleRienAujourdhui({ partenaire, signeEnvoye, onSigne, onPartager, onFermer }) {
  const { t } = useLangue()
  const name = partenaire.prenom
  return (
    <BottomSheet onFermer={onFermer} labelAria={t('moments.empty.title', { name })} className="feuille-rien">
      <div className="feuille-rien__avatar" aria-hidden="true">
        <span className="avatar-story__visage avatar-story__visage--grand">
          <Visage personne={partenaire} />
        </span>
      </div>
      <h2>{t('moments.empty.title', { name })}</h2>
      <p className="feuille-rien__texte">{t('moments.empty.body')}</p>
      <button className="btn btn--gold" onClick={onSigne} disabled={signeEnvoye} aria-live="polite">
        {signeEnvoye ? `✓ ${t('moments.empty.nudged')}` : t('moments.empty.nudge')}
      </button>
      <button className="btn btn--contour" onClick={onPartager}>{t('moments.empty.share')}</button>
    </BottomSheet>
  )
}

/* ------------------------------------------------------------------ */
/* Profil : les deux photos de la carte du couple (SPEC §2, 1B)         */
/* ------------------------------------------------------------------ */

// Photos côte à côte, chacune avec son halo (fond crème), son prénom et
// « nouveau » / « en ligne ». Tap → sa story ; sans moment : « Rien
// aujourd'hui » chez l'autre, la feuille Source chez soi.
// `surMaPhoto` : posé sur le coin de sa photo (la pastille ✎ du Profil).
export function PhotosMoments({ profil, partenaire, moments, surMaPhoto = null, onAjouter, onVoirPartenaire, onRienAujourdhui, onVoirMoi }) {
  const { t, tn } = useLangue()
  const { anneauPartenaire, anneauMoi } = moments
  const haloAutre = etatHalo(anneauPartenaire)
  const haloMoi = etatHalo(anneauMoi, { proprietaire: true })
  const sousTexte = (halo) => (halo === 'new' ? t('moments.profile.new') : halo === 'seen' ? t('moments.profile.online') : null)
  // Le prénom et le sous-texte restent hors du bouton : son nom accessible
  // (« Voir les moments de Kim, 2 non vus ») ne les contient pas (WCAG 2.5.3).
  const personne = (cle, p, halo, nom, label, onClick, extra = null) => (
    <span className={`couple-carte__personne couple-carte__${cle}`}>
      <AvatarStory className="avatar-story--carte" personne={p} halo={halo} fond="creme" taille={68} label={label} onClick={onClick} />
      {extra}
      <span className="avatar-story__nom" aria-hidden="true">{nom}</span>
      {sousTexte(halo) && <span className="avatar-story__sous" aria-hidden="true">{sousTexte(halo)}</span>}
    </span>
  )
  return (
    <div className="couple-carte__photos">
      {personne('moi', profil, haloMoi, t('profil_toi'),
        haloMoi === 'none' ? t('moments.entry.add') : t('moments.entry.viewOwn'),
        haloMoi === 'none' ? onAjouter : onVoirMoi, surMaPhoto)}
      {partenaire && personne('autre', partenaire, haloAutre, partenaire.prenom,
        libellePartenaire(t, tn, partenaire, anneauPartenaire),
        haloAutre === 'none' ? onRienAujourdhui : onVoirPartenaire)}
    </div>
  )
}
