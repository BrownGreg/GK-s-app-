// Anneau segmenté autour d'un avatar (TECH §5). Purement visuel : le libellé
// accessible est porté par le bouton parent.
//
//   segments    un booléen « vu » par moment, dans l'ordre chronologique
//   plein       un seul cercle (n ≥ 9) ; sa couleur suit le dernier état
//   variante    'story' (segments) | 'moi' (anneau crème plein : ta story active)
//   progression 0..1 : arc doré d'envoi en cours, prioritaire sur le reste
//   fond        'navy' | 'creme' (couleurs adaptées au contraste)

const COULEURS = {
  navy: { nonVu: '#D4AE5C', vu: 'rgba(244, 239, 230, 0.38)', moi: '#F4EFE6', envoi: '#D4AE5C', piste: 'rgba(244, 239, 230, 0.18)' },
  creme: { nonVu: '#8E6A22', vu: 'rgba(14, 26, 46, 0.3)', moi: '#0E1A2E', envoi: '#8E6A22', piste: 'rgba(14, 26, 46, 0.12)' }
}

const arrondi = (x) => Math.round(x * 1000) / 1000

export function StoryRing({ segments = [], plein = false, variante = 'story', progression = null, fond = 'navy', taille = 44, epaisseur = 2.5 }) {
  const c = COULEURS[fond] || COULEURS.navy
  const r = (taille - epaisseur) / 2
  const centre = taille / 2
  const n = segments.length
  const commun = { cx: centre, cy: centre, r, fill: 'none', strokeWidth: epaisseur, pathLength: 100 }

  let cercles
  if (progression != null) {
    const p = Math.max(0, Math.min(1, progression)) * 100
    cercles = [
      <circle key="piste" {...commun} stroke={c.piste} />,
      <circle key="arc" {...commun} stroke={c.envoi} strokeLinecap="round" strokeDasharray={`${p} 100`} data-arc="envoi" />
    ]
  } else if (variante === 'moi') {
    cercles = [<circle key="moi" {...commun} stroke={c.moi} />]
  } else if (n === 0) {
    return null
  } else if (plein || n === 1) {
    const toutVu = segments.every(Boolean)
    cercles = [<circle key="plein" {...commun} stroke={toutVu ? c.vu : c.nonVu} data-vu={toutVu} />]
  } else {
    const part = 100 / n
    cercles = segments.map((vu, i) => (
      <circle
        key={i}
        {...commun}
        stroke={vu ? c.vu : c.nonVu}
        strokeDasharray={`${arrondi(part - 4)} 100`}
        strokeDashoffset={arrondi(-(i * part) - 2)}
        data-vu={vu}
      />
    ))
  }

  return (
    <svg
      className="story-ring"
      width={taille}
      height={taille}
      viewBox={`0 0 ${taille} ${taille}`}
      aria-hidden="true"
      focusable="false"
      style={{ transform: 'rotate(-90deg)' }}
    >
      {cercles}
    </svg>
  )
}
