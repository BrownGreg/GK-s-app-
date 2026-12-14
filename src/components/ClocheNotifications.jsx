import { useLangue } from '../lib/i18n'
import { BottomSheet } from './BottomSheet'

// Bouton de l'en-tête (barre des Moments), avec le nombre de non lues.
export function BoutonCloche({ nonLues, onClick }) {
  const { t, tn } = useLangue()
  const label = nonLues > 0 ? tn('notifs.cloche_non_lues', nonLues) : t('notifs.cloche')
  return (
    <button className="cloche" onClick={onClick} aria-label={label} title={label}>
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
        <path
          d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 1.5h-15L6 16.5ZM10 20.5a2 2 0 0 0 4 0"
          stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" fill="none"
        />
      </svg>
      {nonLues > 0 && <span className="cloche__compteur" aria-hidden="true">{nonLues > 9 ? '9+' : nonLues}</span>}
    </button>
  )
}

// « il y a 5 min », « hier », puis la date au-delà d'une semaine.
export function quandRelatif(iso, langue, maintenant = Date.now()) {
  const locale = langue === 'fr' ? 'fr-FR' : 'en-US'
  const s = Math.round((new Date(iso).getTime() - maintenant) / 1000)
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  if (s > -60) return rtf.format(0, 'second')
  if (s > -3600) return rtf.format(Math.round(s / 60), 'minute')
  if (s > -86400) return rtf.format(Math.round(s / 3600), 'hour')
  if (s > -7 * 86400) return rtf.format(Math.round(s / 86400), 'day')
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(new Date(iso))
}

// Feuille des dernières notifications. Les non lues sont marquées à
// l'ouverture (le parent appelle toutMarquerLu) mais gardent leur point
// jusqu'à la fermeture, pour qu'on voie ce qui est nouveau.
export function FeuilleNotifications({ liste, nouvelles, onOuvrir, onFermer }) {
  const { t, langue } = useLangue()
  return (
    <BottomSheet onFermer={onFermer} labelAria={t('notifs.titre')} className="feuille-notifs">
      <h2>{t('notifs.titre')}</h2>
      {liste.length === 0 ? (
        <p className="feuille-notifs__vide">{t('notifs.vide')}</p>
      ) : (
        <ul className="feuille-notifs__liste">
          {liste.map((n) => {
            const contenu = (
              <>
                {nouvelles.has(n.id) && <span className="feuille-notifs__point"><span className="sr-only">{t('notifs.nouvelle')}</span></span>}
                <span className="feuille-notifs__texte">
                  <span className="feuille-notifs__titre">{n.titre}</span>
                  {n.corps && <span className="feuille-notifs__corps">{n.corps}</span>}
                </span>
                <time className="feuille-notifs__quand" dateTime={n.cree_le}>{quandRelatif(n.cree_le, langue)}</time>
              </>
            )
            const cliquable = n.url && n.url !== '/'
            return (
              <li key={n.id}>
                {cliquable
                  ? <button className="feuille-notifs__ligne" onClick={() => onOuvrir(n)}>{contenu}</button>
                  : <div className="feuille-notifs__ligne">{contenu}</div>}
              </li>
            )
          })}
        </ul>
      )}
    </BottomSheet>
  )
}
