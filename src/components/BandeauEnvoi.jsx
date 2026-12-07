import { useEffect, useRef, useState } from 'react'
import { useLangue } from '../lib/i18n'
import { formaterHeure } from './MomentsEntree'

const DUREE_SUCCES_MS = 4000

// Bandeau sous l'en-tête pendant et après un envoi (SPEC §6, §9b, §9c).
//   envoi   : role="status", vignette, « 2 sur 3 », barre, × annule le reste
//   attente : hors ligne, « Sera envoyé à ton retour »
//   succes  : se ferme seul après 4 s, ou en le glissant vers le haut
//   echec   : role="alert", reste jusqu'à résolution, [Voir] [Réessayer]
export function BandeauEnvoi({ lot, partenaire, miniature, onAnnuler, onVoir, onVoirStory, onReessayer, onFermer }) {
  const { t, tn, langue } = useLangue()
  const [decalage, setDecalage] = useState(0)
  const depart = useRef(null)
  const name = partenaire?.prenom || ''
  const fermer = useRef(onFermer)
  fermer.current = onFermer

  useEffect(() => {
    if (lot.statut !== 'succes') return
    const id = setTimeout(() => fermer.current(), DUREE_SUCCES_MS)
    return () => clearTimeout(id)
  }, [lot.statut, lot.batchId])

  const glisser = lot.statut === 'succes' ? {
    onPointerDown: (e) => { depart.current = e.clientY },
    onPointerMove: (e) => { if (depart.current != null) setDecalage(Math.min(0, e.clientY - depart.current)) },
    onPointerUp: () => { if (decalage < -30) onFermer(); else setDecalage(0); depart.current = null },
    onPointerCancel: () => { setDecalage(0); depart.current = null },
    style: { transform: decalage ? `translateY(${decalage}px)` : undefined }
  } : {}

  const vignette = miniature ? <img className="bandeau-envoi__vignette" src={miniature} alt="" /> : <span className="bandeau-envoi__vignette" aria-hidden="true" />

  if (lot.statut === 'echec') {
    const n = lot.enEchec
    return (
      <div className="bandeau-envoi bandeau-envoi--echec" role="alert">
        <span className="bandeau-envoi__alerte" aria-hidden="true">!</span>
        <div className="bandeau-envoi__textes">
          <strong>{tn('moments.upload.failed', n)}</strong>
          <span>{t('moments.upload.failedBody')}</span>
        </div>
        <div className="bandeau-envoi__actions">
          <button onClick={onVoir}>{t('moments.upload.view')}</button>
          <button className="bandeau-envoi__principal" onClick={onReessayer}>{t('moments.upload.retry')}</button>
        </div>
      </div>
    )
  }

  if (lot.statut === 'succes') {
    const jusqua = formaterHeure(new Date(lot.termineLe + 24 * 60 * 60 * 1000).toISOString(), langue)
    return (
      <div className="bandeau-envoi bandeau-envoi--succes" role="status" {...glisser}>
        {vignette}
        <div className="bandeau-envoi__textes">
          <strong>{tn('moments.upload.done', lot.total, { name })}</strong>
          <span>{t('moments.upload.until', { time: jusqua })}</span>
        </div>
        {onVoirStory && <div className="bandeau-envoi__actions"><button onClick={onVoirStory}>{t('moments.upload.view')}</button></div>}
      </div>
    )
  }

  return (
    <div className="bandeau-envoi" role="status">
      {vignette}
      <div className="bandeau-envoi__textes">
        <strong>{t('moments.upload.sending')}</strong>
        <span>{lot.statut === 'attente' ? t('moments.upload.queuedOffline') : t('moments.upload.progress', { done: lot.envoyes, n: lot.total })}</span>
        <span className="bandeau-envoi__barre" aria-hidden="true"><span style={{ width: `${Math.round(lot.progression * 100)}%` }} /></span>
      </div>
      <button className="bandeau-envoi__annuler" onClick={onAnnuler} aria-label={t('moments.upload.cancel')}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
      </button>
    </div>
  )
}
