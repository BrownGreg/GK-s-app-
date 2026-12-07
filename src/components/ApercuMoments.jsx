// Aperçu avant publication (SPEC §5). Chargé à la demande (import()).
// Aussi rouvert depuis le bandeau d'échec pour retirer une photo d'un lot.

import { useEffect, useRef, useState } from 'react'
import { useLangue } from '../lib/i18n'
import { placesRestantes, preparerFichier } from '../lib/preparerImage'
import { compterGraphemes, tronquerGraphemes } from '../lib/storiesLogic'
import { BottomSheet } from './BottomSheet'

const LEGENDE_MAX = 80
const SEUIL_GLISSER = 50
const RATIO_PLEIN_ECRAN = 19.5 / 9

export default function ApercuMoments({ photos: initiales, partenaire, actifs = 0, libelleEnvoi, onPartager, onAbandonner, onVide }) {
  const { t, tn } = useLangue()
  const [photos, setPhotos] = useState(initiales)
  const [index, setIndex] = useState(0)
  const [retiree, setRetiree] = useState(null) // { photo, index }
  const [toast, setToast] = useState('')
  const [confirmer, setConfirmer] = useState(false)
  const [clavier, setClavier] = useState(false)
  const galerie = useRef(null)
  const glisser = useRef(null)
  const racine = useRef(null)

  // URL d'affichage créées dans un effet (et non au rendu) : en StrictMode,
  // le nettoyage les révoque puis l'effet les recrée, l'image reste valide.
  const [urls, setUrls] = useState({})
  const cleBlobs = photos.map((p) => p.id).join(',')
  const photosCourantes = useRef(photos)
  photosCourantes.current = photos
  useEffect(() => {
    const m = Object.fromEntries(photosCourantes.current.map((p) => [p.id, URL.createObjectURL(p.blob)]))
    setUrls(m)
    return () => Object.values(m).forEach((u) => URL.revokeObjectURL(u))
  }, [cleBlobs])
  const urlDe = (p) => urls[p.id] || p.miniature

  // Clavier ouvert : la légende remonte au-dessus (visualViewport).
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const maj = () => racine.current?.style.setProperty('--clavier', `${Math.max(0, window.innerHeight - vv.height - vv.offsetTop)}px`)
    vv.addEventListener('resize', maj)
    vv.addEventListener('scroll', maj)
    return () => { vv.removeEventListener('resize', maj); vv.removeEventListener('scroll', maj) }
  }, [])

  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => { setToast(''); setRetiree(null) }, 4000)
    return () => clearTimeout(id)
  }, [toast])

  const n = photos.length
  const courante = photos[Math.min(index, n - 1)]
  const aller = (i) => setIndex(Math.max(0, Math.min(n - 1, i)))

  const retirer = () => {
    const reste = photos.filter((_, i) => i !== index)
    if (!reste.length) { onVide(); return }
    setRetiree({ photo: courante, index })
    setPhotos(reste)
    setIndex(Math.min(index, reste.length - 1))
    setToast(t('moments.preview.removed'))
  }
  const annulerRetrait = () => {
    if (!retiree) return
    setPhotos((ps) => [...ps.slice(0, retiree.index), retiree.photo, ...ps.slice(retiree.index)])
    setIndex(retiree.index)
    setRetiree(null)
    setToast('')
  }

  const legende = (valeur) => {
    const v = tronquerGraphemes(valeur.replace(/\n/g, ' '), LEGENDE_MAX)
    setPhotos((ps) => ps.map((p, i) => (i === index ? { ...p, caption: v } : p)))
  }

  const ajouter = async (e) => {
    const fichiers = [...(e.target.files || [])]
    e.target.value = ''
    const dispo = placesRestantes({ dansLeLot: photos.length, actifs })
    if (fichiers.length > dispo) setToast(photos.length + dispo >= 10 ? t('moments.limit.batch') : t('moments.limit.active'))
    const nouvelles = []
    for (const f of fichiers.slice(0, dispo)) {
      try { nouvelles.push(await preparerFichier(f)) } catch { setToast(t('moments.error.unreadable')) }
    }
    if (nouvelles.length) {
      setPhotos((ps) => [...ps, ...nouvelles])
      setIndex(photos.length)
    }
  }

  const abandonner = () => (n > 1 ? setConfirmer(true) : onAbandonner())

  // Glisser gauche/droite (Pointer Events natifs).
  const debut = (e) => { glisser.current = { x: e.clientX, y: e.clientY } }
  const fin = (e) => {
    if (!glisser.current) return
    const dx = e.clientX - glisser.current.x
    const dy = e.clientY - glisser.current.y
    glisser.current = null
    if (Math.abs(dx) > SEUIL_GLISSER && Math.abs(dx) > Math.abs(dy)) aller(index + (dx < 0 ? 1 : -1))
  }

  useEffect(() => {
    const touches = (e) => {
      if (confirmer || e.target.tagName === 'INPUT') return
      if (e.key === 'ArrowRight') aller(index + 1)
      else if (e.key === 'ArrowLeft') aller(index - 1)
      else if (e.key === 'Escape') abandonner()
    }
    window.addEventListener('keydown', touches)
    return () => window.removeEventListener('keydown', touches)
  })

  if (!courante) return null
  const ratio = courante.hauteur / courante.largeur
  const pleinEcran = Math.abs(ratio - RATIO_PLEIN_ECRAN) < 0.15
  const nbCar = compterGraphemes(courante.caption || '')

  return (
    <div ref={racine} className={`apercu${clavier ? ' apercu--clavier' : ''}`} role="dialog" aria-modal="true" aria-label={t('moments.source.title')}>
      <div className="apercu__scene" onPointerDown={debut} onPointerUp={fin} onPointerCancel={() => { glisser.current = null }}>
        {urlDe(courante) && <img
          className={`apercu__photo${pleinEcran ? ' apercu__photo--cover' : ''}`}
          src={urlDe(courante)}
          alt={t('moments.preview.counter', { i: index + 1, n })}
          draggable={false}
        />}
      </div>
      <div className="camera__degrade camera__degrade--haut" aria-hidden="true" />
      <div className="camera__degrade camera__degrade--bas" aria-hidden="true" />

      <div className="camera__haut">
        <button className="camera__rond" onClick={abandonner} aria-label={t('moments.preview.abandon')}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
        <span className="camera__pastille" aria-live="polite">{t('moments.preview.counter', { i: index + 1, n })}</span>
        <button className="camera__rond" onClick={retirer} aria-label={t('moments.preview.remove')}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          {t('moments.preview.remove')}
        </button>
      </div>

      <div className="apercu__bas">
        <div className="apercu__legende">
          <label htmlFor="apercu-legende" className="apercu__legende-label">{t('moments.preview.captionLabel')}</label>
          <div className="apercu__legende-champ">
            <input
              id="apercu-legende"
              type="text"
              enterKeyHint="done"
              value={courante.caption || ''}
              placeholder={t('moments.preview.captionPlaceholder')}
              onChange={(e) => legende(e.target.value)}
              onFocus={() => setClavier(true)}
              onBlur={() => setClavier(false)}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              aria-describedby="apercu-compteur"
            />
            <span id="apercu-compteur" className="apercu__compteur">{nbCar}/{LEGENDE_MAX}</span>
          </div>
        </div>

        <div className="apercu__vignettes" role="group" aria-label={t('moments.preview.counter', { i: index + 1, n })}>
          {photos.map((p, i) => (
            <button
              key={p.id}
              className={`apercu__vignette${i === index ? ' apercu__vignette--active' : ''}`}
              onClick={() => aller(i)}
              aria-label={t('moments.preview.counter', { i: i + 1, n })}
              aria-current={i === index ? 'true' : undefined}
            >
              <img src={p.miniature || urlDe(p)} alt="" />
            </button>
          ))}
          {placesRestantes({ dansLeLot: n, actifs }) > 0 && (
            <button className="apercu__vignette apercu__vignette--plus" onClick={() => galerie.current?.click()} aria-label={t('moments.preview.addPhotos')}>+</button>
          )}
        </div>

        <div className="apercu__pied">
          {partenaire && <span className="apercu__pour">{t('moments.preview.footer', { name: partenaire.prenom })}</span>}
          <button className="apercu__partager" onClick={() => onPartager(photos)}>
            {libelleEnvoi || tn('moments.preview.share', n)}
          </button>
        </div>
      </div>

      <input ref={galerie} type="file" accept="image/*" multiple hidden onChange={ajouter} data-testid="apercu-galerie" />

      {toast && (
        <div className="camera__toast apercu__toast" role="status">
          <span>{toast}</span>
          {retiree && <button className="apercu__annuler" onClick={annulerRetrait}>{t('moments.preview.undo')}</button>}
        </div>
      )}

      {confirmer && (
        <BottomSheet onFermer={() => setConfirmer(false)} labelAria={tn('moments.camera.discardTitle', n)} className="sheet-backdrop--camera">
          <h2>{tn('moments.camera.discardTitle', n)}</h2>
          <button className="btn btn--danger" onClick={onAbandonner}>{t('moments.camera.discard')}</button>
          <button className="btn btn--ghost" onClick={() => setConfirmer(false)}>{t('moments.camera.keep')}</button>
        </BottomSheet>
      )}
    </div>
  )
}
