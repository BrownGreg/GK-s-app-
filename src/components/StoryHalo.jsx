// Halo autour d'une photo de profil (TECH §5) : une bordure continue, sans
// segments ni animation. Purement visuel : le libellé accessible est porté
// par le bouton parent.
//
//   etat        'new'  (au moins un moment actif non vu) : or + lueur
//               'seen' (tous vus, ou ses propres moments en ligne) : gris
//               'none' (rien en ligne) : aucun halo
//   progression 0..1 : arc doré d'envoi en cours, prioritaire sur le reste
//   fond        'navy' | 'creme' (couleurs adaptées au contraste, ≥ 3:1)

export const HALOS = {
  navy: {
    new: { border: '2.5px solid #D4AE5C', boxShadow: '0 0 12px 1px rgba(212, 174, 92, 0.55)' },
    seen: { border: '2px solid #8A93A3' },
    envoi: '#D4AE5C',
    piste: 'rgba(244, 239, 230, 0.18)'
  },
  creme: {
    new: { border: '2.5px solid #A68026', boxShadow: '0 0 12px 1px rgba(166, 128, 38, 0.45)' },
    seen: { border: '2px solid #8A8F99' },
    envoi: '#A68026',
    piste: 'rgba(14, 26, 46, 0.12)'
  }
}

export function StoryHalo({ etat = 'none', progression = null, fond = 'navy', taille = 44 }) {
  const c = HALOS[fond] || HALOS.navy

  if (progression != null) {
    const epaisseur = 2.5
    const r = (taille - epaisseur) / 2
    const p = Math.max(0, Math.min(1, progression)) * 100
    const commun = { cx: taille / 2, cy: taille / 2, r, fill: 'none', strokeWidth: epaisseur, pathLength: 100 }
    return (
      <svg
        className="story-halo story-halo--envoi"
        width={taille}
        height={taille}
        viewBox={`0 0 ${taille} ${taille}`}
        aria-hidden="true"
        focusable="false"
        style={{ transform: 'rotate(-90deg)' }}
      >
        <circle {...commun} stroke={c.piste} />
        <circle {...commun} stroke={c.envoi} strokeLinecap="round" strokeDasharray={`${p} 100`} data-arc="envoi" />
      </svg>
    )
  }

  if (etat !== 'new' && etat !== 'seen') return null
  return <span className={`story-halo story-halo--${etat}`} aria-hidden="true" data-halo={etat} style={c[etat]} />
}
