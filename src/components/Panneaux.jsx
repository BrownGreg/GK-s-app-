import { useEffect, useRef, useState } from 'react'
import { TYPES, TAGS_SUGGERES, chercherLieu, compresserImage, telechargerEvenement, telechargerPhoto } from '../lib/store'
import { useLangue } from '../lib/i18n'
import { IconeLoupe, Etoiles } from './Commun'
import { BottomSheet as Panneau } from './BottomSheet'

/* ------------------------------------------------------------------ */
/* Fiche d'une envie : elle devient la fiche souvenir une fois faite.   */
/* ------------------------------------------------------------------ */

export function FicheEnvie({ item, profil, partenaire, onFermer, onModifier, onEditer, onSupprimer, onAjouterPhoto, onPhotosAjoutees, onSupprimerPhoto }) {
  const { t, langue } = useLangue()
  const [envoiPhoto, setEnvoiPhoto] = useState(false)
  const [erreur, setErreur] = useState('')
  const [photoOuverte, setPhotoOuverte] = useState(null) // index dans item.photos, ou null
  const type = TYPES[item.type] || TYPES.activite
  const photos = item.photos || []

  const basculer = () =>
    onModifier(item.id, {
      fait: !item.fait,
      date_faite: !item.fait ? new Date().toISOString().slice(0, 10) : null
    })

  const choisirPhotos = async (e) => {
    const fichiers = Array.from(e.target.files || [])
    e.target.value = ''
    if (fichiers.length === 0) return
    setErreur('')
    setEnvoiPhoto(true)
    // Envoi une photo à la fois : chaque envoi relit puis réécrit la liste
    // complète côté store, un envoi en parallèle ferait perdre des photos.
    let envoyees = 0
    for (const fichier of fichiers) {
      try {
        const compressee = await compresserImage(fichier)
        await onAjouterPhoto(item.id, compressee)
        envoyees += 1
      } catch (err) {
        setErreur(t(err.message) || t('photo_erreur'))
      }
    }
    setEnvoiPhoto(false)
    onPhotosAjoutees?.(item.id, envoyees)
  }

  const basculerLike = (url) => {
    const aime = item.photo_likes?.[url] || []
    const likes = aime.includes(profil.id) ? aime.filter((id) => id !== profil.id) : [...aime, profil.id]
    onModifier(item.id, { photo_likes: { ...item.photo_likes, [url]: likes } })
  }

  return (
    <Panneau onFermer={onFermer}>
      <div className="card__type" style={{ marginBottom: 8 }}>
        <span className={`dot ${type.dot}`} />
        {t(`type_${item.type}`)}
      </div>
      <h2>{item.titre}</h2>
      {item.cree_le && (
        <p className="meta" style={{ marginBottom: 10 }}>{t('cree_le_affichage', { date: formaterDate(item.cree_le, langue) })}</p>
      )}
      {item.description && <p className="meta">{item.description}</p>}

      {item.tags?.length > 0 && (
        <div className="card__tags" style={{ marginBottom: 16 }}>
          {item.tags.map((tag) => <span className="tag" key={tag}>{tag}</span>)}
        </div>
      )}

      {item.adresse && <p className="meta">📍 {item.adresse}</p>}

      {onEditer && (
        <button className="btn-modifier" onClick={() => onEditer(item)}>
          ✎ {t('modifier_envie')}
        </button>
      )}

      <button className={item.fait ? 'btn btn--gold' : 'btn'} onClick={basculer}>
        {item.fait ? t('remettre_envies') : t('cest_fait')}
      </button>

      {!item.fait && (
        <div className="field" style={{ marginTop: 16 }}>
          <label>{t('prevue_pour')}</label>
          <input
            type="datetime-local"
            value={versDatetimeLocal(item.date_prevue ? new Date(item.date_prevue) : new Date())}
            onChange={(e) =>
              onModifier(item.id, { date_prevue: e.target.value ? new Date(e.target.value).toISOString() : null })
            }
          />

          {item.date_fin ? (
            <>
              <label style={{ marginTop: 10 }}>{t('jusquau')}</label>
              <input
                type="datetime-local"
                value={versDatetimeLocal(new Date(item.date_fin))}
                onChange={(e) =>
                  onModifier(item.id, { date_fin: e.target.value ? new Date(e.target.value).toISOString() : null })
                }
              />
              <button
                className="btn btn--ghost"
                style={{ marginTop: 2 }}
                onClick={() => onModifier(item.id, { date_fin: null })}
              >
                {t('retirer_date_fin')}
              </button>
            </>
          ) : (
            <button
              className="btn btn--ghost"
              style={{ marginTop: 2 }}
              onClick={() => {
                const debut = item.date_prevue ? new Date(item.date_prevue) : new Date()
                const fin = new Date(debut.getTime() + 24 * 60 * 60 * 1000)
                onModifier(item.id, { date_fin: fin.toISOString() })
              }}
            >
              + {t('ajouter_date_fin')}
            </button>
          )}

          {item.date_prevue && (
            <button
              className="btn btn--ghost"
              style={{ marginTop: 2 }}
              onClick={() =>
                telechargerEvenement(item, new Date(item.date_prevue), item.date_fin ? new Date(item.date_fin) : null)
              }
            >
              {t('ajouter_calendrier')}
            </button>
          )}
        </div>
      )}

      {item.fait && (
        <>
          <div style={{ marginTop: 24 }}>
            <BlocAvis
              nom={profil.prenom}
              avatarUrl={profil.avatar_url}
              avis={item.avis?.[profil.id]}
              modifiable
              onNote={(n) =>
                onModifier(item.id, { avis: { ...item.avis, [profil.id]: { ...item.avis?.[profil.id], note: n } } })
              }
              onCommentaire={(texte) =>
                onModifier(item.id, {
                  avis: { ...item.avis, [profil.id]: { ...item.avis?.[profil.id], commentaire: texte } }
                })
              }
            />
          </div>

          {partenaire && (
            <BlocAvis
              nom={partenaire.prenom}
              avatarUrl={partenaire.avatar_url}
              avis={item.avis?.[partenaire.id]}
            />
          )}

          <div className="field">
            <label>{t('photos')}</label>
            <div className="photos">
              {photos.map((src, i) => {
                const likes = item.photo_likes?.[src] || []
                const aimee = likes.includes(profil.id)
                return (
                  <div className="photos__item" key={i}>
                    <button className="photos__voir" onClick={() => setPhotoOuverte(i)} aria-label={t('photo_agrandir_aria')}>
                      <img src={src} alt="" loading="lazy" />
                    </button>
                    <button
                      className="photos__suppr"
                      aria-label={t('supprimer_photo_aria')}
                      onClick={() => onSupprimerPhoto(item.id, src)}
                    >
                      ×
                    </button>
                    <button
                      className={`photos__like${aimee ? ' on' : ''}`}
                      aria-label={t('aimer_photo_aria')}
                      onClick={() => basculerLike(src)}
                    >
                      {aimee ? '♥' : '♡'}{likes.length > 0 && <span>{likes.length}</span>}
                    </button>
                  </div>
                )
              })}
              <label>
                {envoiPhoto ? '…' : '+'}
                <input
                  type="file"
                  accept="image/*,.heic,.heif"
                  multiple
                  onChange={choisirPhotos}
                  disabled={envoiPhoto}
                />
              </label>
            </div>
            {erreur && <p style={{ color: '#b3352c', fontSize: 13, marginTop: 8 }}>{erreur}</p>}
          </div>

          {photoOuverte !== null && (
            <PhotoLightbox
              photos={photos}
              index={photoOuverte}
              likes={item.photo_likes}
              profilId={profil.id}
              onFermer={() => setPhotoOuverte(null)}
              onNaviguer={setPhotoOuverte}
              onLiker={basculerLike}
            />
          )}

          {item.date_faite && <p className="meta">{t('fait_le', { date: formaterDate(item.date_faite, langue) })}</p>}
        </>
      )}

      <button className="btn btn--ghost" onClick={() => onSupprimer(item.id)}>
        {t('supprimer_envie')}
      </button>
    </Panneau>
  )
}

/* Plein écran au clic sur une photo, avec navigation, like et téléchargement. */
function PhotoLightbox({ photos, index, likes, profilId, onFermer, onNaviguer, onLiker }) {
  const { t } = useLangue()
  const src = photos[index]
  const aimee = (likes?.[src] || []).includes(profilId)
  const nbLikes = (likes?.[src] || []).length

  useEffect(() => {
    const clavier = (e) => {
      if (e.key === 'Escape') onFermer()
      if (e.key === 'ArrowRight' && index < photos.length - 1) onNaviguer(index + 1)
      if (e.key === 'ArrowLeft' && index > 0) onNaviguer(index - 1)
    }
    window.addEventListener('keydown', clavier)
    return () => window.removeEventListener('keydown', clavier)
  }, [index, photos.length, onFermer, onNaviguer])

  return (
    <div className="lightbox" onClick={onFermer}>
      <button className="lightbox__fermer" onClick={onFermer} aria-label={t('fermer')}>×</button>

      <img src={src} alt="" onClick={(e) => e.stopPropagation()} />

      {photos.length > 1 && index > 0 && (
        <button
          className="lightbox__nav lightbox__nav--prec"
          onClick={(e) => { e.stopPropagation(); onNaviguer(index - 1) }}
          aria-label={t('photo_precedente_aria')}
        >
          ‹
        </button>
      )}
      {photos.length > 1 && index < photos.length - 1 && (
        <button
          className="lightbox__nav lightbox__nav--suiv"
          onClick={(e) => { e.stopPropagation(); onNaviguer(index + 1) }}
          aria-label={t('photo_suivante_aria')}
        >
          ›
        </button>
      )}

      <div className="lightbox__barre" onClick={(e) => e.stopPropagation()}>
        <button className={`lightbox__like${aimee ? ' on' : ''}`} onClick={() => onLiker(src)} aria-label={t('aimer_photo_aria')}>
          {aimee ? '♥' : '♡'} {nbLikes > 0 && nbLikes}
        </button>
        <button className="lightbox__telecharger" onClick={() => telechargerPhoto(src, `photo-${index + 1}.jpg`)}>
          {t('telecharger')}
        </button>
      </div>
    </div>
  )
}

function BlocAvis({ nom, avatarUrl, avis, modifiable, onNote, onCommentaire }) {
  const { t, tn } = useLangue()
  const [commentaire, setCommentaire] = useState(avis?.commentaire || '')
  useEffect(() => setCommentaire(avis?.commentaire || ''), [avis?.commentaire])

  return (
    <div className="avis">
      <div className="avis__avatar">
        {avatarUrl ? <img src={avatarUrl} alt="" /> : <span>{(nom || '?')[0]}</span>}
      </div>
      <div className="avis__corps">
        <p className="avis__nom">{nom}</p>

        {modifiable ? (
          <div className="stars-input">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                className={n <= (avis?.note || 0) ? 'on' : ''}
                aria-label={tn('etoile', n)}
                onClick={() => onNote(n)}
              >
                ★
              </button>
            ))}
          </div>
        ) : (
          <Etoiles note={avis?.note || 0} vide={!avis?.note} />
        )}

        {modifiable ? (
          <textarea
            value={commentaire}
            placeholder={t('souvenir_placeholder')}
            onChange={(e) => setCommentaire(e.target.value)}
            onBlur={() => commentaire !== (avis?.commentaire || '') && onCommentaire(commentaire)}
            style={{ marginTop: 10 }}
          />
        ) : (
          <p className="meta" style={{ marginTop: 8, marginBottom: 0 }}>
            {avis?.commentaire || t('pas_encore_avis')}
          </p>
        )}
      </div>
    </div>
  )
}

function formaterDate(iso, langue) {
  return new Date(iso).toLocaleDateString(langue === 'fr' ? 'fr-FR' : 'en-US', {
    day: 'numeric', month: 'long', year: 'numeric'
  })
}

// L'input datetime-local attend l'heure locale, sans fuseau — toISOString() donnerait l'heure UTC.
function versDatetimeLocal(date) {
  const p = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}`
}

/* ------------------------------------------------------------------ */
/* Formulaire d'ajout — et d'édition quand `item` est fourni.           */
/* ------------------------------------------------------------------ */

// Lieu déjà enregistré → même forme que les résultats de recherche, pour
// que l'adresse d'origine soit conservée telle quelle si on n'y touche pas.
function lieuDepuisItem(item) {
  if (!item?.adresse && item?.lat == null) return null
  return { nom: item.adresse || '', detail: '', lat: item.lat ?? null, lng: item.lng ?? null }
}

export function FormulaireEnvie({ item = null, lieuInitial, onFermer, onCreer, onEnregistrer }) {
  const { t } = useLangue()
  const estEdition = !!item
  const cles = Object.keys(TYPES)
  const [titre, setTitre] = useState(item?.titre || '')
  const [description, setDescription] = useState(item?.description || '')
  const [type, setType] = useState(item?.type || cles[0])
  const [tags, setTags] = useState(item?.tags || [])
  const [ajoutEtiquette, setAjoutEtiquette] = useState(false)
  const [nouvelleEtiquette, setNouvelleEtiquette] = useState('')
  const [lieu, setLieu] = useState(estEdition ? lieuDepuisItem(item) : lieuInitial || null)
  const [requete, setRequete] = useState('')
  const [resultats, setResultats] = useState([])
  const [datePrevue, setDatePrevue] = useState('')
  const [erreur, setErreur] = useState('')

  useEffect(() => {
    if (requete.trim().length < 3) { setResultats([]); return }
    const delai = setTimeout(async () => {
      try { setResultats(await chercherLieu(requete)) } catch { setResultats([]) }
    }, 350)
    return () => clearTimeout(delai)
  }, [requete])

  const basculerTag = (tag) => setTags(tags.includes(tag) ? tags.filter((x) => x !== tag) : [...tags, tag])

  const confirmerNouvelleEtiquette = () => {
    const tag = nouvelleEtiquette.trim().toLowerCase()
    if (tag && !tags.includes(tag)) setTags([...tags, tag])
    setNouvelleEtiquette('')
    setAjoutEtiquette(false)
  }

  // Adresse tapée sans choisir de résultat : on la garde quand même, sans
  // coordonnées (l'envie n'apparaîtra simplement pas sur la carte).
  const adresseLibre = requete.trim()

  const valider = () => {
    if (!titre.trim()) { setErreur(t('titre_manquant')); return }
    const lieuFinal = lieu || (adresseLibre ? { nom: adresseLibre, detail: '', lat: null, lng: null } : null)
    const champs = {
      titre: titre.trim(),
      description: description.trim(),
      type,
      tags,
      lat: lieuFinal?.lat ?? null,
      lng: lieuFinal?.lng ?? null,
      adresse: lieuFinal ? [lieuFinal.nom, lieuFinal.detail].filter(Boolean).join(' — ') : null
    }
    if (estEdition) {
      onEnregistrer(item.id, champs)
      return
    }
    onCreer({
      ...champs,
      wishlist: false,
      fait: false,
      avis: {},
      photos: [],
      date_faite: null,
      date_prevue: datePrevue ? new Date(datePrevue).toISOString() : null,
      date_fin: null
    })
  }

  // Étiquettes perso (hors suggestions) d'abord, pour que celles de l'envie
  // éditée soient visibles tout de suite.
  const tagsPerso = tags.filter((tag) => !TAGS_SUGGERES.includes(tag))

  return (
    <Panneau onFermer={onFermer}>
      <h2>{estEdition ? t('modifier_envie') : t('nouvelle_envie')}</h2>

      <div className="field">
        <label>{t('titre_champ')}</label>
        <input
          value={titre}
          placeholder={t('titre_placeholder')}
          onChange={(e) => { setTitre(e.target.value); setErreur('') }}
          autoFocus={!estEdition}
        />
      </div>

      <div className="field">
        <label>{t('deux_mots')}</label>
        <input
          value={description}
          placeholder={t('deux_mots_placeholder')}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>

      <div className="field">
        <label>{t('type_champ')}</label>
        <div className="choice">
          {cles.map((cle) => (
            <button key={cle} aria-pressed={type === cle} onClick={() => setType(cle)}>
              <span className={`dot ${TYPES[cle].dot}`} />
              {t(`type_${cle}`)}
            </button>
          ))}
        </div>
      </div>

      {!estEdition && (
        <div className="field">
          <label>{t('prevue_pour')}</label>
          <input
            type="datetime-local"
            value={datePrevue}
            onChange={(e) => setDatePrevue(e.target.value)}
          />
        </div>
      )}

      <div className="field">
        <label>{t('etiquettes')}</label>
        <div className="card__tags">
          {tagsPerso.map((tag) => (
            <button
              key={tag}
              className="tag"
              onClick={() => basculerTag(tag)}
              style={{ background: '#16233d', color: '#F5F0E6' }}
              aria-label={t('retirer_etiquette_aria', { tag })}
            >
              {tag} ×
            </button>
          ))}
          {TAGS_SUGGERES.map((tag) => (
            <button
              key={tag}
              className="tag"
              onClick={() => basculerTag(tag)}
              style={tags.includes(tag) ? { background: '#16233d', color: '#F5F0E6' } : undefined}
            >
              {tag}
            </button>
          ))}
          {ajoutEtiquette ? (
            <input
              className="tag-input"
              autoFocus
              value={nouvelleEtiquette}
              placeholder={t('nouvelle_etiquette_placeholder')}
              onChange={(e) => setNouvelleEtiquette(e.target.value)}
              onBlur={confirmerNouvelleEtiquette}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); confirmerNouvelleEtiquette() }
                if (e.key === 'Escape') { setNouvelleEtiquette(''); setAjoutEtiquette(false) }
              }}
            />
          ) : (
            <button
              type="button"
              className="tag tag--ajouter"
              onClick={() => setAjoutEtiquette(true)}
              aria-label={t('ajouter_etiquette_aria')}
            >
              +
            </button>
          )}
        </div>
      </div>

      <div className="field">
        <label>{t('lieu_champ')}</label>
        {lieu ? (
          <div className="card" style={{ marginBottom: 0 }}>
            <div className="card__body">
              <strong style={{ fontWeight: 500 }}>{lieu.nom}</strong>
              {lieu.detail && <p className="card__desc">{lieu.detail}</p>}
            </div>
            <button className="status status--todo" onClick={() => setLieu(null)}>
              {estEdition ? t('changer') : t('retirer')}
            </button>
          </div>
        ) : (
          <>
            <input
              value={requete}
              placeholder={t('chercher_adresse')}
              onChange={(e) => setRequete(e.target.value)}
            />
            {resultats.length > 0 && (
              <div className="map-results" style={{ position: 'static' }}>
                {resultats.map((r, i) => (
                  <button key={i} onClick={() => { setLieu(r); setRequete(''); setResultats([]) }}>
                    {r.nom}
                    <small>{r.detail}</small>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {erreur && <p style={{ color: '#b3352c', fontSize: 13 }}>{erreur}</p>}

      <button className="btn" onClick={valider}>{estEdition ? t('enregistrer') : t('ajouter_envies')}</button>
      <button className="btn btn--ghost" onClick={onFermer}>{t('annuler')}</button>
    </Panneau>
  )
}

/* ------------------------------------------------------------------ */
/* Requests : demande texte libre adressée au/à la partenaire.          */
/* ------------------------------------------------------------------ */

export function PanneauRequete({ onFermer, onCreer, prenomPartenaire }) {
  const { t } = useLangue()
  const [texte, setTexte] = useState('')
  const [points, setPoints] = useState(1)

  const VALEURS_POINTS = [
    { n: 1, cle: 'requete_effort_petit' },
    { n: 2, cle: 'requete_effort_moyen' },
    { n: 3, cle: 'requete_effort_gros' }
  ]

  const peutEnvoyer = texte.trim().length > 0

  const valider = () => {
    if (!peutEnvoyer) return
    onCreer(texte.trim(), points)
  }

  return (
    <Panneau onFermer={onFermer} labelAria={t('nouvelle_requete')}>
      <h2>{prenomPartenaire ? t('demander_a', { prenom: prenomPartenaire }) : t('nouvelle_requete')}</h2>

      <div className="field">
        <label>{t('requete_label')}</label>
        <textarea
          autoFocus
          rows={2}
          maxLength={120}
          value={texte}
          placeholder={t('requete_placeholder')}
          onChange={(e) => setTexte(e.target.value)}
        />
      </div>

      <div className="field">
        <label>{t('requete_points_label')}</label>
        <div className="points-options" role="radiogroup" aria-label={t('requete_points_label')}>
          {VALEURS_POINTS.map((o) => (
            <button
              key={o.n}
              role="radio"
              aria-checked={points === o.n}
              className={points === o.n ? 'on' : ''}
              onClick={() => setPoints(o.n)}
            >
              <span className="points-options__valeur">+{o.n}</span>
              <span className="points-options__hint">{t(o.cle)}</span>
            </button>
          ))}
        </div>
      </div>

      <button className="btn--navy" disabled={!peutEnvoyer} onClick={valider}>{t('envoyer_requete')}</button>
    </Panneau>
  )
}

export { IconeLoupe }
