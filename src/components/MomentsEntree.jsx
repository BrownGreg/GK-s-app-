import { useEffect, useRef, useState } from 'react'
import { useLangue } from '../lib/i18n'
import { heureAffichee } from '../lib/storiesLogic'
import { BottomSheet } from './BottomSheet'
import { IconeProfil } from './Commun'
import { StoryRing } from './StoryRing'

// Arbitrage SPEC §2 (validé) : avec une story active, ton avatar ouvre ta
// story ; le Profil reste accessible depuis ta story et depuis le Profil.
// Tap sur son avatar : Profil (arbitrage du 2026-12-07, retour de recette :
// avec 'story', le Profil devenait introuvable). Sa story s'ouvre par un
// appui long, par la carte « Moments du jour » du Profil ou par « Voir ».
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
export function AvatarStory({ personne, anneau, variante = 'story', progression = null, echec = false, pastille = false, icone = false, label, onClick, onAppuiLong = null, taille = 44 }) {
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
    <button className={`avatar-story${onAppuiLong ? ' avatar-story--appui-long' : ''}`} onClick={cliquer} aria-label={label} title={label} {...gestes}>
      <span className="avatar-story__cadre" style={{ width: taille, height: taille }}>
        <StoryRing
          segments={anneau?.segments || []}
          plein={anneau?.plein}
          variante={variante}
          progression={progression}
          taille={taille}
        />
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

export function BarreMoments({
  profil, partenaire, anneauPartenaire, anneauMoi, pastilleProfil = false,
  progressionEnvoi = null, echecEnvoi = false,
  onAjouter, onVoirPartenaire, onRienAujourdhui, onVoirMoi, onOuvrirProfil, flottante = false
}) {
  const { t, tn } = useLangue()
  const maStoryActive = anneauMoi?.total > 0
  const ouvrirMaStory = OWN_AVATAR_TAP === 'story' && maStoryActive && onVoirMoi

  let labelPartenaire = null
  if (partenaire) {
    const name = partenaire.prenom
    labelPartenaire = !anneauPartenaire?.total ? t('moments.entry.partnerEmpty', { name })
      : anneauPartenaire.nonVus > 0 ? tn('moments.entry.viewPartner', anneauPartenaire.nonVus, { name })
        : t('moments.entry.viewPartnerSeen', { name })
  }

  return (
    <div className={`barre-moments${flottante ? ' barre-moments--flottante' : ''}`}>
      <button className="barre-moments__ajouter" onClick={onAjouter} aria-label={t('moments.entry.add')} title={t('moments.entry.add')}>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
          <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" />
        </svg>
      </button>
      {partenaire && (
        <AvatarStory
          personne={partenaire}
          anneau={anneauPartenaire}
          label={labelPartenaire}
          onClick={anneauPartenaire?.total ? onVoirPartenaire : onRienAujourdhui}
        />
      )}
      <AvatarStory
        personne={profil}
        icone
        variante={maStoryActive ? 'moi' : 'story'}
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
/* Profil : section « Moments du jour »                                 */
/* ------------------------------------------------------------------ */

function Couverture({ url, nonVu }) {
  return (
    <span className={`moments-carte__couverture${nonVu ? ' moments-carte__couverture--nonvu' : ''}`}>
      {url ? <img src={url} alt="" crossOrigin="anonymous" onError={masquerImage} /> : null}
    </span>
  )
}

export function SectionMomentsProfil({ profil, partenaire, moments, onAjouter, onVoirPartenaire, onRienAujourdhui, onVoirMoi }) {
  const { t, tn, langue } = useLangue()
  const { storyPartenaire, maStory, anneauPartenaire, anneauMoi, urlsSignees } = moments
  const dernierPartenaire = storyPartenaire[storyPartenaire.length - 1]
  const monDernier = maStory[maStory.length - 1]
  const urls = useUrlsMoments(urlsSignees, [dernierPartenaire?.storage_path, monDernier?.storage_path])

  let textePartenaire = null
  let labelPartenaire = null
  if (partenaire) {
    const name = partenaire.prenom
    if (dernierPartenaire) {
      const time = formaterHeure(heureAffichee(dernierPartenaire), langue)
      textePartenaire = anneauPartenaire.nonVus > 0
        ? tn('moments.profile.new', anneauPartenaire.nonVus, { time })
        : tn('moments.profile.count', anneauPartenaire.total, { time })
      labelPartenaire = anneauPartenaire.nonVus > 0
        ? tn('moments.entry.viewPartner', anneauPartenaire.nonVus, { name })
        : t('moments.entry.viewPartnerSeen', { name })
    } else {
      textePartenaire = t('moments.profile.none')
      labelPartenaire = t('moments.entry.partnerEmpty', { name })
    }
  }

  let monTexte = null
  if (monDernier) {
    const n = anneauMoi.total
    monTexte = anneauMoi.vus === n ? tn('moments.profile.ownSeen', n)
      : anneauMoi.vus === 0 ? tn('moments.profile.ownNotSeen', n)
        : t('moments.profile.ownPartial', { n, seen: anneauMoi.vus })
  }

  return (
    <section className="moments-profil" aria-labelledby="moments-profil-titre">
      <div className="profil-section__entete">
        <h3 id="moments-profil-titre">{t('moments.profile.section')}</h3>
        <span className="meta" style={{ margin: 0 }}>{t('moments.profile.visible24h')}</span>
      </div>
      <div className="aujourdhui-grille">
        {partenaire && (
          <button
            className={`moments-carte${dernierPartenaire ? '' : ' moments-carte--vide'}`}
            onClick={dernierPartenaire ? onVoirPartenaire : onRienAujourdhui}
            aria-label={labelPartenaire}
          >
            {dernierPartenaire && <Couverture url={urls[dernierPartenaire.storage_path]} nonVu={anneauPartenaire.nonVus > 0} />}
            <span className="moments-carte__nom">{partenaire.prenom}</span>
            <span className="moments-carte__texte">{textePartenaire}</span>
          </button>
        )}
        {monDernier ? (
          <button className="moments-carte" onClick={onVoirMoi} aria-label={t('moments.entry.viewOwn')}>
            <Couverture url={urls[monDernier.storage_path]} />
            <span className="moments-carte__nom">{t('profil_toi')}</span>
            <span className="moments-carte__texte">{monTexte}</span>
          </button>
        ) : (
          <button className="moments-carte moments-carte--ajouter" onClick={onAjouter}>
            <span className="moments-carte__plus" aria-hidden="true">+</span>
            <span className="moments-carte__nom">{t('profil_toi')}</span>
            <span className="moments-carte__texte">{t('moments.profile.share')}</span>
          </button>
        )}
      </div>
    </section>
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
