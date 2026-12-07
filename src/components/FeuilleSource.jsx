import { useRef } from 'react'
import { useLangue } from '../lib/i18n'
import { modeCamera } from '../lib/preparerImage'
import { BottomSheet } from './BottomSheet'

// Feuille « Partager un moment » (SPEC §3) : caméra en direct si le navigateur
// la permet, sinon l'appareil photo natif (<input capture>, une photo à la
// fois), et la galerie (plusieurs photos). Détection à l'exécution.
export function FeuilleSource({ partenaire, mode = modeCamera(), onCamera, onFichiers, onFermer }) {
  const { t } = useLangue()
  const galerie = useRef(null)
  const natif = useRef(null)

  const choisis = (e) => {
    const fichiers = [...(e.target.files || [])]
    e.target.value = '' // pour pouvoir rechoisir les mêmes fichiers
    if (fichiers.length) onFichiers(fichiers)
  }

  const ligneCamera = mode === 'direct'
    ? { titre: t('moments.source.camera'), sous: t('moments.source.cameraSub'), action: onCamera }
    : mode === 'natif'
      ? { titre: t('moments.source.cameraNative'), sous: t('moments.source.cameraSub'), action: () => natif.current?.click() }
      : { titre: t('moments.source.camera'), sous: t('moments.cameraError.unsupported'), action: null }

  return (
    <BottomSheet onFermer={onFermer} labelAria={t('moments.source.title')} className="feuille-source">
      <h2>{t('moments.source.title')}</h2>
      {partenaire && <p className="feuille-source__sous-titre">{t('moments.source.subtitle', { name: partenaire.prenom })}</p>}

      <div className="feuille-source__lignes">
        <button className="feuille-source__ligne" onClick={ligneCamera.action || undefined} disabled={!ligneCamera.action}>
          <span className="feuille-source__icone" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /><circle cx="12" cy="13" r="3.6" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
          </span>
          <span className="feuille-source__textes">
            <span className="feuille-source__titre">{ligneCamera.titre}</span>
            <span className="feuille-source__sous">{ligneCamera.sous}</span>
          </span>
        </button>

        <button className="feuille-source__ligne" onClick={() => galerie.current?.click()}>
          <span className="feuille-source__icone" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22"><rect x="4" y="5" width="16" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M4 16l4.5-4.5 3.5 3.5 2.5-2.5L20 18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
          </span>
          <span className="feuille-source__textes">
            <span className="feuille-source__titre">{t('moments.source.gallery')}</span>
            <span className="feuille-source__sous">{t('moments.source.gallerySub')}</span>
          </span>
        </button>
      </div>

      <input ref={galerie} type="file" accept="image/*" multiple hidden onChange={choisis} data-testid="moments-galerie" />
      <input ref={natif} type="file" accept="image/*" capture="environment" hidden onChange={choisis} data-testid="moments-natif" />

      <button className="btn btn--ghost" onClick={onFermer}>{t('moments.source.cancel')}</button>
    </BottomSheet>
  )
}
