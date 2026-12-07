import { useRef, useState } from 'react'
import { useLangue } from '../lib/i18n'
import { EMOJIS_REACTION, reactionDe } from '../lib/messagesJourLogic'
import { heureAffichee } from '../lib/storiesLogic'
import { formaterHeure } from './MomentsEntree'

const DELAI_DOUBLE_TAP = 320

// Rangée d'emojis de réaction, partagée par le message du jour (8) et la
// visionneuse des Moments (6, SPEC §7a). aria-pressed porte l'état.
export function ChoixReactions({ emojis = EMOJIS_REACTION, maReaction, onReagir, label, labelEmoji, className = '' }) {
  return (
    <div className={`reactions-choix ${className}`.trim()} role="group" aria-label={label}>
      {emojis.map((emoji) => (
        <button
          key={emoji}
          className={emoji === maReaction ? 'on' : ''}
          aria-pressed={emoji === maReaction}
          aria-label={labelEmoji(emoji)}
          onClick={() => onReagir(emoji)}
        >
          {emoji}
        </button>
      ))}
    </div>
  )
}

// Bulle du message du/de la partenaire, façon Instagram : double-tap = ❤️,
// la réaction posée s'affiche en pastille sur le coin de la bulle, et la
// barre dessous propose le cœur en un tap ou un autre emoji.
export function BulleMessage({ message, auteur, profilId, onReagir, texteVide }) {
  const { t } = useLangue()
  const [choixOuvert, setChoixOuvert] = useState(false)
  const [coeurAnime, setCoeurAnime] = useState(false)
  const dernierTap = useRef(0)

  const texte = message?.texte || ''
  const maReaction = reactionDe(message, profilId)
  const reactionsAutres = (message?.reactions || []).filter((r) => r.profil_id !== profilId)
  const peutReagir = !!texte && !!onReagir

  const reagir = (emoji) => {
    setChoixOuvert(false)
    onReagir(message, emoji)
  }

  // Double-tap : n'ajoute que le cœur (ne le retire jamais), comme sur Insta.
  const tap = () => {
    if (!peutReagir) return
    const maintenant = Date.now()
    if (maintenant - dernierTap.current < DELAI_DOUBLE_TAP) {
      dernierTap.current = 0
      setCoeurAnime(true)
      setTimeout(() => setCoeurAnime(false), 700)
      if (maReaction !== '❤️') onReagir(message, '❤️')
    } else {
      dernierTap.current = maintenant
    }
  }

  return (
    <div className="message-reagir">
      <div className="message-bulle">
        <span className="message-bulle__avatar">
          {auteur?.avatar_url ? <img src={auteur.avatar_url} alt="" /> : (auteur?.prenom || '?')[0]}
        </span>
        <p className={texte ? 'message-bulle__texte' : 'message-bulle__vide'} onClick={tap}>
          {texte || texteVide}
          {coeurAnime && <span className="message-bulle__coeur-anime" aria-hidden="true">❤️</span>}
          {(maReaction || reactionsAutres.length > 0) && (
            <span className="message-bulle__reactions">
              {[...reactionsAutres.map((r) => r.emoji), maReaction].filter(Boolean).join('')}
            </span>
          )}
        </p>
      </div>

      {peutReagir && (
        <div className="reactions-barre">
          <button
            className={`reactions-barre__coeur${maReaction === '❤️' ? ' on' : ''}`}
            aria-pressed={maReaction === '❤️'}
            aria-label={t('reaction_coeur_aria')}
            onClick={() => reagir('❤️')}
          >
            {maReaction === '❤️' ? '❤️' : '♡'}
          </button>
          <button
            className={`reactions-barre__plus${choixOuvert ? ' on' : ''}`}
            aria-expanded={choixOuvert}
            aria-label={t('reaction_plus_aria')}
            onClick={() => setChoixOuvert((o) => !o)}
          >
            {maReaction && maReaction !== '❤️' ? maReaction : '☺︎+'}
          </button>
          {choixOuvert && (
            <ChoixReactions
              maReaction={maReaction}
              onReagir={reagir}
              label={t('reaction_plus_aria')}
              labelEmoji={(emoji) => t('reaction_aria', { emoji })}
            />
          )}
        </div>
      )}
    </div>
  )
}

// Entrée de calendrier : le message tel qu'il est resté ce jour-là, ses
// réactions, et ses versions successives (dépliables) s'il a été modifié.
export function MessageHistorique({ message, auteur, profilId, onReagir }) {
  const { t, langue } = useLangue()
  const [versionsOuvertes, setVersionsOuvertes] = useState(false)
  const heure = (iso) => new Date(iso).toLocaleTimeString(langue === 'fr' ? 'fr-FR' : 'en-US', { hour: '2-digit', minute: '2-digit' })

  const versions = message.versions || []
  const estDuPartenaire = message.auteur !== profilId
  const maReaction = reactionDe(message, profilId)

  return (
    <div className="message-historique">
      <div className="message-historique__entete">
        <span className="message-bulle__avatar">
          {auteur?.avatar_url ? <img src={auteur.avatar_url} alt="" /> : (auteur?.prenom || '?')[0]}
        </span>
        <strong>{auteur?.prenom || '…'}</strong>
        <span className="meta" style={{ margin: 0 }}>{heure(message.maj_le)}</span>
      </div>
      <p className={message.texte ? 'message-historique__texte' : 'message-historique__texte message-bulle__vide'}>
        {message.texte || t('calendrier_message_retire')}
      </p>

      <div className="message-historique__pied">
        {(message.reactions || []).map((r) => (
          <span key={r.profil_id} className="message-historique__reaction">{r.emoji}</span>
        ))}
        {estDuPartenaire && message.texte && onReagir && (
          <button
            className={`message-historique__aimer${maReaction === '❤️' ? ' on' : ''}`}
            aria-pressed={maReaction === '❤️'}
            aria-label={t('reaction_coeur_aria')}
            onClick={() => onReagir(message, '❤️')}
          >
            {maReaction === '❤️' ? '❤️' : '♡'}
          </button>
        )}
        {versions.length > 1 && (
          <button className="message-historique__versions-bouton" onClick={() => setVersionsOuvertes((o) => !o)}>
            {versionsOuvertes ? t('calendrier_versions_masquer') : t('calendrier_versions', { n: versions.length })}
          </button>
        )}
      </div>

      {versionsOuvertes && (
        <ol className="message-historique__versions">
          {versions.map((v, i) => (
            <li key={i}>
              <span className="meta" style={{ margin: 0 }}>{heure(v.cree_le)}</span>
              <span className={v.texte ? '' : 'message-bulle__vide'}>{v.texte || t('calendrier_message_retire')}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

// Mot laissé sur un moment, montré aussi parmi les Messages du jour
// (wireframe 6b) ; le lien rouvre le moment concerné dans la visionneuse.
export function MotMoment({ mot, moment, auteur, profilId, partenaire, onOuvrir }) {
  const { t, langue } = useLangue()
  const heureMoment = formaterHeure(heureAffichee(moment), langue)
  const lien = moment.author_id === profilId
    ? t('moments.replies.onYours', { time: heureMoment })
    : t('moments.replies.onPartner', { name: partenaire?.prenom || '', time: heureMoment })
  return (
    <div className="message-historique mot-moment">
      <div className="message-historique__entete">
        <span className="message-bulle__avatar">
          {auteur?.avatar_url ? <img src={auteur.avatar_url} alt="" /> : (auteur?.prenom || '?')[0]}
        </span>
        <strong>{auteur?.id === profilId ? t('moments.viewer.you') : auteur?.prenom || '…'}</strong>
        <span className="meta" style={{ margin: 0 }}>{formaterHeure(mot.cree_le, langue)}</span>
      </div>
      <p className="message-historique__texte">{mot.texte}</p>
      {onOuvrir && (
        <button className="mot-moment__lien" onClick={() => onOuvrir(moment)}>
          {lien}
        </button>
      )}
    </div>
  )
}
