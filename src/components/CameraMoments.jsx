// Caméra en direct (SPEC §4, TECH §1). Chargée à la demande (import()).
// Le lot reste en mémoire jusqu'à l'aperçu ; les pistes sont coupées à la
// fermeture, en arrière-plan et au passage à l'aperçu.

import { useCallback, useEffect, useRef, useState } from 'react'
import { useLangue } from '../lib/i18n'
import { capturerVideo, libererLot, placesRestantes, preparerFichier } from '../lib/preparerImage'
import { BottomSheet } from './BottomSheet'

const CLE_FACING = 'moments.facingMode'
// Flash : « Non » à chaque ouverture (pas de mémorisation), puis Non → Oui → Auto.
const FLASHS = ['off', 'on', 'auto']

// SPEC §4b : cause → clé du texte d'aide.
export function causeErreurCamera(err) {
  switch (err?.name) {
    case 'NotAllowedError':
    case 'SecurityError': return 'denied'
    case 'NotFoundError':
    case 'OverconstrainedError': return 'none'
    case 'NotReadableError':
    case 'AbortError': return 'busy'
    default: return 'busy'
  }
}

// Le user-agent ne sert qu'à choisir un texte d'aide, jamais à décider si
// la caméra existe (règle du projet).
function aideIPhone() {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent)
  const installee = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone
  return ios && !installee
}

const reduireAnimations = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export default function CameraMoments({ partenaire, actifs = 0, onSuivant, onFermer }) {
  const { t, tn } = useLangue()
  const video = useRef(null)
  const flux = useRef(null)
  const galerie = useRef(null)
  const [facing, setFacing] = useState(() => localStorage.getItem(CLE_FACING) === 'user' ? 'user' : 'environment')
  const [etat, setEtat] = useState('demarrage') // demarrage | pret | erreur
  const [cause, setCause] = useState(null)
  const [torche, setTorche] = useState(false)
  const [flash, setFlash] = useState('off')
  const [lot, setLot] = useState([])
  const [eclair, setEclair] = useState(false)
  const [occupe, setOccupe] = useState(false)
  const [confirmer, setConfirmer] = useState(false)
  const [toast, setToast] = useState('')
  const lotRef = useRef(lot)
  lotRef.current = lot
  const minuteurToast = useRef(null)

  const signaler = useCallback((texte) => {
    setToast(texte)
    clearTimeout(minuteurToast.current)
    minuteurToast.current = setTimeout(() => setToast(''), 4000)
  }, [])
  useEffect(() => () => clearTimeout(minuteurToast.current), [])

  const arreter = useCallback(() => {
    flux.current?.getTracks().forEach((piste) => piste.stop())
    flux.current = null
    if (video.current) video.current.srcObject = null
  }, [])

  const demarrer = useCallback(async (mode) => {
    arreter()
    if (!navigator.mediaDevices?.getUserMedia) { setCause('unsupported'); setEtat('erreur'); return }
    setEtat('demarrage')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: mode }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false
      })
      flux.current = stream
      const piste = stream.getVideoTracks()[0]
      setTorche(!!piste?.getCapabilities?.().torch)
      if (video.current) {
        video.current.srcObject = stream
        await video.current.play().catch(() => {})
        // Prêt seulement quand une image existe : sinon le déclencheur
        // serait actif mais sans effet (videoWidth = 0).
        if (!video.current.videoWidth) {
          await new Promise((ok) => {
            const v = video.current
            const fini = () => { v.removeEventListener('loadeddata', fini); ok() }
            v.addEventListener('loadeddata', fini)
            setTimeout(fini, 3000)
          })
        }
      }
      setEtat('pret')
    } catch (err) {
      setCause(causeErreurCamera(err))
      setEtat('erreur')
    }
  }, [arreter])

  useEffect(() => {
    demarrer(facing)
    return arreter
  }, [facing, demarrer, arreter])

  // Arrière-plan : on coupe ; au retour, on relance.
  useEffect(() => {
    const vis = () => {
      if (document.visibilityState === 'hidden') arreter()
      else if (etat !== 'erreur') demarrer(facing)
    }
    document.addEventListener('visibilitychange', vis)
    return () => document.removeEventListener('visibilitychange', vis)
  }, [arreter, demarrer, facing, etat])

  // Flash « Oui » : torche allumée en continu (caméra arrière seulement).
  const pisteVideo = () => flux.current?.getVideoTracks()[0]
  const appliquerTorche = async (allumee) => {
    try { await pisteVideo()?.applyConstraints({ advanced: [{ torch: allumee }] }) } catch { /* pas grave */ }
  }
  const flashVisible = torche && facing === 'environment'
  useEffect(() => {
    if (flashVisible && etat === 'pret') appliquerTorche(flash === 'on')
  }, [flash, flashVisible, etat])

  const places = placesRestantes({ dansLeLot: lot.length, actifs })
  const messageLimite = () => (lot.length >= 10 ? t('moments.limit.batch') : t('moments.limit.active'))

  const declencher = async () => {
    if (occupe || etat !== 'pret' || !video.current?.videoWidth) return
    if (places <= 0) { signaler(messageLimite()); return }
    setOccupe(true)
    try {
      const auto = flashVisible && flash === 'auto'
      if (auto) { await appliquerTorche(true); await new Promise((r) => setTimeout(r, 250)) }
      const photo = await capturerVideo(video.current, { miroir: facing === 'user' })
      if (auto) appliquerTorche(false)
      setLot((l) => [...l, photo])
      navigator.vibrate?.(10)
      if (!reduireAnimations()) { setEclair(true); setTimeout(() => setEclair(false), 120) }
    } catch {
      signaler(t('moments.error.unreadable'))
    } finally {
      setOccupe(false)
    }
  }

  const basculer = () => {
    const suivant = facing === 'environment' ? 'user' : 'environment'
    localStorage.setItem(CLE_FACING, suivant)
    setFacing(suivant)
  }

  // Renvoie le lot complété (utile depuis l'écran 4b, qui enchaîne sur l'aperçu).
  const ajouterDepuisGalerie = async (e) => {
    const fichiers = [...(e.target.files || [])]
    e.target.value = ''
    let complet = lotRef.current
    if (!fichiers.length) return complet
    const dispo = placesRestantes({ dansLeLot: complet.length, actifs })
    if (fichiers.length > dispo) signaler(messageLimite())
    setOccupe(true)
    for (const f of fichiers.slice(0, dispo)) {
      try {
        const photo = await preparerFichier(f)
        complet = [...complet, photo]
        setLot(complet)
      } catch { signaler(t('moments.error.unreadable')) }
    }
    setOccupe(false)
    return complet
  }

  const fermer = () => {
    if (lot.length) { setConfirmer(true); return }
    arreter()
    onFermer()
  }
  const abandonner = () => {
    libererLot(lot)
    arreter()
    onFermer()
  }
  const suivant = () => {
    arreter()
    onSuivant(lot)
  }

  useEffect(() => {
    const echap = (e) => { if (e.key === 'Escape' && !confirmer) fermer() }
    window.addEventListener('keydown', echap)
    return () => window.removeEventListener('keydown', echap)
  })

  const name = partenaire?.prenom

  const confirmation = confirmer && (
    <BottomSheet onFermer={() => setConfirmer(false)} labelAria={tn('moments.camera.discardTitle', lot.length)} className="sheet-backdrop--camera">
      <h2>{tn('moments.camera.discardTitle', lot.length)}</h2>
      <button className="btn btn--danger" onClick={abandonner}>{t('moments.camera.discard')}</button>
      <button className="btn btn--ghost" onClick={() => setConfirmer(false)}>{t('moments.camera.keep')}</button>
    </BottomSheet>
  )

  if (etat === 'erreur') {
    return (
      <>
        <CameraIndisponible
          cause={cause}
          onGalerie={() => galerie.current?.click()}
          onReessayer={cause === 'unsupported' ? null : () => demarrer(facing)}
          onFermer={fermer}
          onSuivant={lot.length > 0 ? suivant : null}
        />
        <input
          ref={galerie}
          type="file"
          accept="image/*"
          multiple
          hidden
          data-testid="camera-galerie"
          onChange={async (e) => {
            const complet = await ajouterDepuisGalerie(e)
            if (complet.length) onSuivant(complet)
          }}
        />
        {toast && <div className="camera__toast" role="status">{toast}</div>}
        {confirmation}
      </>
    )
  }

  return (
    <div className="camera" role="dialog" aria-modal="true" aria-label={t('moments.source.camera')}>
      <video
        ref={video}
        className={`camera__viseur${facing === 'user' ? ' camera__viseur--miroir' : ''}`}
        autoPlay
        playsInline
        muted
      />
      <div className="camera__degrade camera__degrade--haut" aria-hidden="true" />
      <div className="camera__degrade camera__degrade--bas" aria-hidden="true" />
      {eclair && <div className="camera__eclair" aria-hidden="true" />}

      <div className="camera__haut">
        <button className="camera__rond" onClick={fermer} aria-label={t('moments.camera.close')}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
        {name && <span className="camera__pastille">{t('moments.camera.for', { name })}</span>}
        {flashVisible ? (
          <button
            className="camera__rond camera__flash"
            onClick={() => setFlash((f) => FLASHS[(FLASHS.indexOf(f) + 1) % FLASHS.length])}
            aria-label={t('moments.camera.flashLabel', { mode: t(`moments.camera.flashState.${flash}`) })}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M13 3L6 13h5l-1 8 7-10h-5z" />
              {flash === 'off' && <path d="M3 3l18 18" />}
            </svg>
            {t(`moments.camera.flash.${flash}`)}
          </button>
        ) : <span className="camera__rond camera__rond--vide" aria-hidden="true" />}
      </div>

      {lot.length > 0 && (
        <div className="camera__lot">
          <div className="camera__vignettes">
            {lot.slice(-4).map((p) => <img key={p.id} src={p.miniature} alt="" />)}
            <span role="status">{tn('moments.camera.inBatch', lot.length)}</span>
          </div>
          <button className="camera__suivant" onClick={suivant} disabled={occupe}>
            {t('moments.camera.next')}
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
        </div>
      )}

      <div className="camera__bas">
        <button className="camera__galerie" onClick={() => galerie.current?.click()} aria-label={t('moments.source.gallery')}>
          {lot.length ? <img src={lot[lot.length - 1].miniature} alt="" /> : (
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="4" y="5" width="16" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M4 16l4.5-4.5 3.5 3.5 2.5-2.5L20 18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
          )}
        </button>
        <button className="camera__declencheur" onClick={declencher} disabled={etat !== 'pret' || occupe} aria-label={t('moments.camera.shutter')}>
          <span />
        </button>
        <button className="camera__rond camera__basculer" onClick={basculer} aria-label={t('moments.camera.flip')}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 9a8 8 0 0 1 14-3l2 2M20 15a8 8 0 0 1-14 3l-2-2M20 4v4h-4M4 20v-4h4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      </div>

      <input ref={galerie} type="file" accept="image/*" multiple hidden onChange={ajouterDepuisGalerie} data-testid="camera-galerie" />
      {toast && <div className="camera__toast" role="status">{toast}</div>}

      {confirmation}
    </div>
  )
}

// Écran 4b : un seul écran, texte d'aide selon la cause détectée.
function CameraIndisponible({ cause, onGalerie, onReessayer, onFermer, onSuivant }) {
  const { t } = useLangue()
  const corps = { denied: 'denied', none: 'none', busy: 'busy', unsupported: 'unsupported' }[cause] || 'busy'
  return (
    <div className="camera camera--erreur" role="dialog" aria-modal="true" aria-labelledby="camera-erreur-titre">
      <div className="camera__haut">
        <button className="camera__rond camera__rond--transparent" onClick={onFermer} aria-label={t('moments.viewer.close')}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
      </div>
      <div className="camera-erreur__corps">
        <span className="camera-erreur__icone" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="30" height="30"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /><path d="M3 3l18 18" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
        </span>
        <h1 id="camera-erreur-titre">{t('moments.cameraError.title')}</h1>
        <p>{t(`moments.cameraError.${corps}`)}</p>
        {cause === 'unsupported' && aideIPhone() && (
          <p className="camera-erreur__aide">{t('moments.cameraError.iosHint')}</p>
        )}
      </div>
      <div className="camera-erreur__actions">
        {onSuivant && <button className="btn btn--gold camera-erreur__principal" onClick={onSuivant}>{t('moments.camera.next')}</button>}
        <button className={`btn ${onSuivant ? 'btn--contour-clair' : 'btn--gold camera-erreur__principal'}`} onClick={onGalerie}>{t('moments.cameraError.gallery')}</button>
        {onReessayer && <button className="btn btn--contour-clair" onClick={onReessayer}>{t('moments.cameraError.retry')}</button>}
      </div>
    </div>
  )
}
