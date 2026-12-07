// Visionneuse des Moments (SPEC §7, TECH §4). Chargée à la demande (import()).
//   mode="partner" : story de l'autre, avec réactions et petit mot (§7a)
//   mode="own"     : sa propre story, vues, réactions reçues, bande, suppression (§7b)
//   mode="archive" : lecture seule depuis le calendrier (étape 7)

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLangue } from '../lib/i18n'
import { prochaineReaction, reactionDe } from '../lib/messagesJourLogic'
import { EMOJIS_MOMENTS, heureAffichee, tronquerGraphemes, vuParPartenaireLe } from '../lib/storiesLogic'
import { BottomSheet } from './BottomSheet'
import { ChoixReactions } from './MessageJour'
import { formaterHeure, masquerImage, useUrlsMoments } from './MomentsEntree'

const DUREE_MS = 5000
const APPUI_LONG_MS = 250
const SEUIL_TAP_PX = 10
const SEUIL_FERMER_PX = 100
const VITESSE_FERMER = 0.5 // px/ms
const VU_APRES_MS = 1000
const MOT_MAX = 280
const DUREE_TOAST_MS = 1500

const reduireAnimations = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

function Visage({ personne }) {
  return (
    <span className="visionneuse__avatar" aria-hidden="true">
      {personne?.avatar_url ? <img src={personne.avatar_url} alt="" /> : (personne?.prenom || '?')[0]}
    </span>
  )
}

const IconeOeil = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" fill="none" stroke="currentColor" strokeWidth="1.6" /><circle cx="12" cy="12" r="3" fill="currentColor" /></svg>
)

export default function StoryViewer({
  mode = 'partner', moments, depart = 0, auteur, partenaire, profilId, urlsSignees,
  onMarquerVu, onReagir, onRepondre, onSupprimer, onAjouter, onOuvrirProfil, onFermer
}) {
  const { t, langue } = useLangue()
  const moi = mode === 'own'
  const deMoi = moi || auteur?.id === profilId // l'archive peut montrer les deux

  // Ordre figé à l'ouverture : les nouveaux moments s'ajoutent à la fin,
  // les moments supprimés disparaissent (SPEC §10).
  const [ordre, setOrdre] = useState(() => moments.map((m) => m.id))
  useEffect(() => {
    setOrdre((o) => {
      const presents = new Set(moments.map((m) => m.id))
      const gardes = o.filter((id) => presents.has(id))
      const nouveaux = moments.map((m) => m.id).filter((id) => !o.includes(id))
      return !nouveaux.length && gardes.length === o.length ? o : [...gardes, ...nouveaux]
    })
  }, [moments])
  const parId = useMemo(() => new Map(moments.map((m) => [m.id, m])), [moments])
  const liste = ordre.map((id) => parId.get(id)).filter(Boolean)

  const [courantId, setCourantId] = useState(() => moments[Math.min(depart, moments.length - 1)]?.id)
  const dernierIndex = useRef(Math.max(0, depart))
  const indexTrouve = liste.findIndex((m) => m.id === courantId)
  const index = indexTrouve === -1 ? Math.min(dernierIndex.current, liste.length - 1) : indexTrouve
  const courant = liste[index]

  // États qui mettent la lecture en pause.
  const [appui, setAppui] = useState(false)
  const [pauseClavier, setPauseClavier] = useState(false)
  const [champActif, setChampActif] = useState(false)
  const [feuille, setFeuille] = useState(false)
  const [cache, setCache] = useState(() => document.visibilityState === 'hidden')
  const [charge, setCharge] = useState({}) // id -> 'ok' | 'erreur'
  const [decalage, setDecalage] = useState(0)
  const [sortie, setSortie] = useState(false)
  const [toast, setToast] = useState('')
  const [mot, setMot] = useState('')
  const [enLigne, setEnLigne] = useState(() => navigator.onLine !== false)

  const urls = useUrlsMoments(urlsSignees, liste.map((m) => m.storage_path))
  const url = courant ? urls[courant.storage_path] : null
  // Hors ligne sans URL (pas en cache) : on le dit au lieu d'attendre.
  const etatImage = courant ? (charge[courant.id] || (!url && !enLigne ? 'erreur' : undefined)) : null
  const enPause = appui || pauseClavier || champActif || feuille || cache || decalage > 0 || sortie || !etatImage
  const reduit = useMemo(reduireAnimations, [])

  const racine = useRef(null)
  const fermerBouton = useRef(null)
  const barre = useRef(null)
  const champ = useRef(null)
  const ecoule = useRef(0)
  const vuEnvoye = useRef(false)
  const pause = useRef(enPause)
  pause.current = enPause

  // Fermeture : glissement vers le bas (ou fondu), puis on rend la main.
  const fermerRef = useRef(null)
  fermerRef.current = () => {
    if (sortie) return
    setSortie(true)
    setTimeout(onFermer, reduit ? 120 : 200)
  }
  const fermer = () => fermerRef.current()

  const marquer = (m) => {
    if (!m || vuEnvoye.current || mode !== 'partner') return
    vuEnvoye.current = true
    onMarquerVu?.(m)
  }

  const aller = (i) => {
    const cible = liste[i]
    if (!cible) return
    dernierIndex.current = i
    setCourantId(cible.id)
  }
  // Volontaire = l'utilisateur passe au suivant : vu tout de suite.
  const suivantRef = useRef(null)
  suivantRef.current = (volontaire) => {
    if (volontaire) marquer(courant)
    if (index >= liste.length - 1) fermer()
    else aller(index + 1)
  }
  const suivant = (volontaire = true) => suivantRef.current(volontaire)
  const precedent = () => {
    if (index === 0) { ecoule.current = 0; return } // le premier redémarre
    aller(index - 1)
  }

  // Changement de moment : minuterie remise à zéro.
  useEffect(() => {
    ecoule.current = 0
    vuEnvoye.current = false
    if (courant) dernierIndex.current = index
  }, [courant?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Le moment affiché a disparu (supprimé, expiré) : le suivant prend sa
  // place, ou on ferme s'il n'en reste aucun.
  useEffect(() => {
    if (indexTrouve !== -1) return
    if (!liste.length) fermerRef.current()
    else setCourantId(liste[Math.min(dernierIndex.current, liste.length - 1)].id)
  }, [indexTrouve, liste])

  // Minuterie requestAnimationFrame : la progression vient du temps écoulé.
  const courantRef = useRef(courant)
  courantRef.current = courant
  useEffect(() => {
    let id
    let avant = performance.now()
    const boucle = (maintenant) => {
      const dt = Math.min(100, maintenant - avant) // onglet repris : pas de saut
      avant = maintenant
      if (!pause.current) {
        ecoule.current += dt
        if (ecoule.current >= VU_APRES_MS) marquerRef.current(courantRef.current)
        if (ecoule.current >= DUREE_MS) { ecoule.current = 0; suivantRef.current(false) }
      }
      if (barre.current) barre.current.style.width = `${reduit ? 100 : Math.min(100, (ecoule.current / DUREE_MS) * 100)}%`
      id = requestAnimationFrame(boucle)
    }
    id = requestAnimationFrame(boucle)
    return () => cancelAnimationFrame(id)
  }, [reduit])
  const marquerRef = useRef(marquer)
  marquerRef.current = marquer

  // Onglet caché : pause.
  useEffect(() => {
    const vis = () => setCache(document.visibilityState === 'hidden')
    document.addEventListener('visibilitychange', vis)
    return () => document.removeEventListener('visibilitychange', vis)
  }, [])

  // Préchargement du moment suivant.
  useEffect(() => {
    const prochain = liste[index + 1]
    const u = prochain && urls[prochain.storage_path]
    if (!u) return
    const img = new Image()
    img.crossOrigin = 'anonymous' // réponse CORS : le service worker peut la garder
    img.src = u
  }, [index, liste, urls])

  // Focus : sur Fermer à l'ouverture, rendu à l'élément d'origine (l'avatar).
  useEffect(() => {
    const origine = document.activeElement
    fermerBouton.current?.focus({ preventScroll: true })
    return () => { if (origine?.isConnected) origine.focus({ preventScroll: true }) }
  }, [])

  // Clavier : ← → Espace Échap (SPEC §7). Espace met en pause partout, sauf
  // dans le champ ; il n'active donc jamais le bouton qui a le focus.
  useEffect(() => {
    const dansChamp = (e) => e.target?.tagName === 'INPUT' || e.target?.tagName === 'TEXTAREA'
    const bas = (e) => {
      if (feuille) return // la feuille gère Échap
      if (e.key === 'Escape') {
        e.preventDefault()
        if (dansChamp(e)) e.target.blur()
        else fermer()
        return
      }
      if (dansChamp(e)) return
      if (e.key === 'ArrowRight') { e.preventDefault(); suivant(true) }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); precedent() }
      else if (e.key === ' ') { e.preventDefault(); setPauseClavier((p) => !p) }
    }
    const haut = (e) => { if (e.key === ' ' && !feuille && !dansChamp(e)) e.preventDefault() }
    window.addEventListener('keydown', bas)
    window.addEventListener('keyup', haut)
    return () => { window.removeEventListener('keydown', bas); window.removeEventListener('keyup', haut) }
  })

  // Piège à focus (Tab / Maj+Tab restent dans la visionneuse).
  const pieger = (e) => {
    if (e.key !== 'Tab' || !racine.current) return
    const focusables = [...racine.current.querySelectorAll('button:not([disabled]), input, [tabindex="0"]')]
      .filter((el) => el.offsetParent !== null)
    if (!focusables.length) return
    const premier = focusables[0]
    const dernier = focusables[focusables.length - 1]
    if (e.shiftKey && document.activeElement === premier) { e.preventDefault(); dernier.focus() }
    else if (!e.shiftKey && document.activeElement === dernier) { e.preventDefault(); premier.focus() }
  }

  // Pastille « Hors ligne » (détection à l'exécution).
  useEffect(() => {
    const maj = () => setEnLigne(navigator.onLine !== false)
    window.addEventListener('online', maj)
    window.addEventListener('offline', maj)
    return () => { window.removeEventListener('online', maj); window.removeEventListener('offline', maj) }
  }, [])

  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(''), DUREE_TOAST_MS)
    return () => clearTimeout(id)
  }, [toast])

  /* ---------- Gestes (Pointer Events natifs) ---------- */
  const geste = useRef(null)
  const minuteurAppui = useRef(null)
  const debut = (e) => {
    if (e.button > 0) return
    geste.current = { x: e.clientX, y: e.clientY, t: performance.now(), long: false, glisse: false }
    e.currentTarget.setPointerCapture?.(e.pointerId)
    clearTimeout(minuteurAppui.current)
    minuteurAppui.current = setTimeout(() => {
      if (!geste.current || geste.current.glisse) return
      geste.current.long = true
      setAppui(true)
    }, APPUI_LONG_MS)
  }
  const bouger = (e) => {
    const g = geste.current
    if (!g) return
    const dx = e.clientX - g.x
    const dy = e.clientY - g.y
    if (!g.long && Math.hypot(dx, dy) > SEUIL_TAP_PX) clearTimeout(minuteurAppui.current)
    if (dy > SEUIL_TAP_PX && Math.abs(dy) > Math.abs(dx)) g.glisse = true
    if (g.glisse) setDecalage(Math.max(0, dy))
  }
  const fin = (e) => {
    const g = geste.current
    geste.current = null
    clearTimeout(minuteurAppui.current)
    if (!g) return
    const dx = e.clientX - g.x
    const dy = e.clientY - g.y
    const dt = Math.max(1, performance.now() - g.t)
    if (g.glisse) {
      if (dy > SEUIL_FERMER_PX || dy / dt > VITESSE_FERMER) fermer()
      else setDecalage(0)
      setAppui(false)
      return
    }
    if (g.long) { setAppui(false); return }
    if (Math.hypot(dx, dy) < SEUIL_TAP_PX && dt < APPUI_LONG_MS) {
      const zone = e.currentTarget.getBoundingClientRect()
      if (e.clientX - zone.left < zone.width / 3) precedent()
      else suivant(true)
    }
  }
  const annulerGeste = () => {
    geste.current = null
    clearTimeout(minuteurAppui.current)
    setAppui(false)
    setDecalage(0)
  }

  /* ---------- Réagir et répondre (story de l'autre) ---------- */
  const reagir = async (emoji) => {
    if (!courant) return
    const nouvelle = prochaineReaction(courant, profilId, emoji)
    if (nouvelle) setToast(`${nouvelle} ${t('moments.viewer.reacted')}`)
    try {
      const statut = await onReagir?.(courant, emoji)
      if (nouvelle && (statut === 'file' || !navigator.onLine)) setToast(`${nouvelle} ${t('moments.viewer.replyQueued')}`)
    } catch { /* le hook recharge */ }
  }
  const envoyerMot = async (e) => {
    e.preventDefault()
    const texte = mot.trim()
    if (!texte) { reagir('❤️'); return }
    try {
      const statut = await onRepondre?.(courant, texte)
      setMot('')
      setToast(t(statut === 'file' || !navigator.onLine ? 'moments.viewer.replyQueued' : 'moments.viewer.replySent'))
      champ.current?.blur()
    } catch { /* le texte reste dans le champ */ }
  }

  /* ---------- Supprimer (sa story) ---------- */
  const supprimer = async () => {
    const m = courant
    setFeuille(false)
    try { await onSupprimer?.(m) } catch (err) { setToast(t(err.message) || t('moments.error.deleteRefused')) }
  }

  if (!courant) return null

  const heure = formaterHeure(heureAffichee(courant), langue)
  const position = t('moments.viewer.position', { i: index + 1, n: liste.length, time: heure })
  const nom = partenaire?.prenom || ''
  const maReaction = reactionDe(courant, profilId)
  const vuLe = deMoi ? vuParPartenaireLe(courant) : null
  const reactionRecue = moi ? (courant.reactions || []).find((r) => r.profil_id !== profilId) : null
  const motsRecus = moi ? (courant.mots || []).filter((x) => x.auteur !== profilId) : []
  const labelDialogue = deMoi ? t('moments.viewer.labelOwn') : t('moments.viewer.labelPartner', { name: auteur?.prenom || '' })
  // Archive : réactions et mots des deux, en lecture seule (SPEC §8).
  const nomDe = (id) => (id === profilId ? t('moments.viewer.you') : nom)
  const reactionsArchive = mode === 'archive' ? (courant.reactions || []).filter((r) => r.profil_id !== courant.author_id) : []
  const motsArchive = mode === 'archive' ? (courant.mots || []) : []

  const classes = [
    'visionneuse',
    reduit ? 'visionneuse--reduit' : '',
    appui ? 'visionneuse--appui' : '',
    sortie ? 'visionneuse--sortie' : '',
    champActif ? 'visionneuse--champ' : ''
  ].filter(Boolean).join(' ')

  const identite = (
    <>
      <Visage personne={auteur} />
      <span className="visionneuse__qui">
        <span className="visionneuse__nom">{deMoi ? t('moments.viewer.you') : auteur?.prenom}</span>
        <span className="visionneuse__heure">
          {heure}{enPause && etatImage && !sortie ? ` · ${t('moments.viewer.paused')}` : ''}
        </span>
      </span>
    </>
  )

  return createPortal(
    <div
      ref={racine}
      className={classes}
      role="dialog"
      aria-modal="true"
      aria-label={labelDialogue}
      onKeyDown={pieger}
      style={decalage ? { transform: `translateY(${decalage}px)`, transition: 'none' } : undefined}
    >
      <div
        className="visionneuse__scene"
        onPointerDown={debut}
        onPointerMove={bouger}
        onPointerUp={fin}
        onPointerCancel={annulerGeste}
        data-testid="visionneuse-scene"
      >
        {url && etatImage !== 'erreur' && (
          <img
            key={courant.id}
            className="visionneuse__photo"
            src={url}
            crossOrigin="anonymous"
            alt={courant.caption || ''}
            draggable={false}
            onLoad={() => setCharge((c) => ({ ...c, [courant.id]: 'ok' }))}
            onError={() => setCharge((c) => ({ ...c, [courant.id]: 'erreur' }))}
          />
        )}
        {etatImage === 'erreur' && (
          <div className="visionneuse__absent">
            <strong>{t('moments.viewer.notLoadedTitle')}</strong>
            <span>{t('moments.viewer.notLoadedBody')}</span>
          </div>
        )}
      </div>
      <div className="visionneuse__degrade visionneuse__degrade--haut" aria-hidden="true" />
      <div className="visionneuse__degrade visionneuse__degrade--bas" aria-hidden="true" />

      <div className="visionneuse__chrome">
        <div className="visionneuse__barres" aria-hidden="true">
          {liste.map((m, i) => (
            <span key={m.id} className="visionneuse__barre">
              <span
                ref={i === index ? barre : null}
                data-testid={i === index ? 'barre-courante' : undefined}
                style={{ width: i < index ? '100%' : i > index ? '0%' : undefined }}
              />
            </span>
          ))}
        </div>

        <div className="visionneuse__entete">
          {moi && onOuvrirProfil
            ? <button className="visionneuse__identite" onClick={onOuvrirProfil}>{identite}<span className="sr-only">, {t('votre_profil')}</span></button>
            : <div className="visionneuse__identite">{identite}</div>}
          <div className="visionneuse__actions">
            {moi && (
              <button className="visionneuse__rond" onClick={() => setFeuille(true)} aria-label={t('moments.own.delete')}>
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>
            )}
            <button ref={fermerBouton} className="visionneuse__rond" onClick={fermer} aria-label={t('moments.viewer.close')}>
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
            </button>
          </div>
        </div>
      </div>

      {!enLigne && <div className="visionneuse__hors-ligne" role="status">{t('moments.viewer.offline')}</div>}
      {toast && <div className="visionneuse__toast" role="status">{toast}</div>}

      <div className="visionneuse__bas">
        {courant.caption && <p className="visionneuse__legende">{courant.caption}</p>}

        {mode === 'partner' && (
          <div className="visionneuse__reagir">
            <ChoixReactions
              emojis={EMOJIS_MOMENTS}
              maReaction={maReaction}
              onReagir={reagir}
              label={t('reaction_plus_aria')}
              labelEmoji={(emoji) => t('moments.viewer.react', { emoji })}
              className="visionneuse__emojis"
            />
            <form className="visionneuse__mot" onSubmit={envoyerMot}>
              <input
                ref={champ}
                type="text"
                value={mot}
                enterKeyHint="send"
                aria-label={t('moments.viewer.replyLabel', { name: auteur?.prenom || '' })}
                placeholder={t('moments.viewer.replyPlaceholder', { name: auteur?.prenom || '' })}
                onChange={(e) => setMot(tronquerGraphemes(e.target.value, MOT_MAX))}
                onFocus={() => setChampActif(true)}
                onBlur={() => setChampActif(false)}
              />
              <button
                type="submit"
                className={`visionneuse__envoyer${mot.trim() ? ' visionneuse__envoyer--mot' : ''}`}
                aria-label={mot.trim() ? t('moments.viewer.sendReply') : t('moments.viewer.sendHeart')}
                onMouseDown={(e) => e.preventDefault()} /* garde le focus (et la pause) dans le champ */
              >
                {mot.trim()
                  ? <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 12l16-8-6 16-2-6-8-2z" fill="currentColor" /></svg>
                  : <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" /></svg>}
              </button>
            </form>
          </div>
        )}

        {mode === 'archive' && (
          <div className="visionneuse__moi">
            {(reactionsArchive.length > 0 || motsArchive.length > 0) && (
              <div className="visionneuse__recus">
                {reactionsArchive.map((r) => (
                  <span key={r.profil_id} className="visionneuse__reaction-recue">
                    {r.profil_id === profilId ? t('moments.archive.youReacted', { emoji: r.emoji }) : t('moments.own.reacted', { emoji: r.emoji, name: nom })}
                  </span>
                ))}
                {motsArchive.map((x) => (
                  <span key={x.id} className="visionneuse__bulle">
                    {x.texte}
                    <span className="visionneuse__bulle-meta">{nomDe(x.auteur)} · {formaterHeure(x.cree_le, langue)}</span>
                  </span>
                ))}
              </div>
            )}
            {deMoi && (
              <p className="visionneuse__statut">
                {vuLe
                  ? <><IconeOeil />{t('moments.own.seenAt', { name: nom, time: formaterHeure(vuLe, langue) })}</>
                  : <><span className="visionneuse__rond-vide" aria-hidden="true" />{t('moments.own.notSeen')}</>}
              </p>
            )}
          </div>
        )}

        {moi && (
          <div className="visionneuse__moi">
            {(reactionRecue || motsRecus.length > 0) && (
              <div className="visionneuse__recus">
                {reactionRecue && <span className="visionneuse__reaction-recue">{t('moments.own.reacted', { emoji: reactionRecue.emoji, name: nom })}</span>}
                {motsRecus.map((x) => (
                  <span key={x.id} className="visionneuse__bulle">
                    {x.texte}
                    <span className="visionneuse__bulle-meta">{nom} · {formaterHeure(x.cree_le, langue)}</span>
                  </span>
                ))}
              </div>
            )}
            <p className="visionneuse__statut">
              {vuLe
                ? <><IconeOeil />{t('moments.own.seenAt', { name: nom, time: formaterHeure(vuLe, langue) })}</>
                : <><span className="visionneuse__rond-vide" aria-hidden="true" />{t('moments.own.notSeen')}</>}
            </p>
            <div className="visionneuse__bande">
              {liste.map((m, i) => {
                const h = formaterHeure(heureAffichee(m), langue)
                const vu = vuParPartenaireLe(m)
                return (
                  <button
                    key={m.id}
                    className={`visionneuse__vignette${i === index ? ' visionneuse__vignette--active' : ''}`}
                    onClick={() => aller(i)}
                    aria-current={i === index ? 'true' : undefined}
                    aria-label={vu ? t('moments.own.thumbSeen', { time: h, name: nom }) : t('moments.own.thumbNotSeen', { time: h })}
                  >
                    <span className="visionneuse__vignette-image">
                      {urls[m.storage_path] && <img src={urls[m.storage_path]} alt="" crossOrigin="anonymous" onError={masquerImage} />}
                      <span className={`visionneuse__vignette-vu${vu ? ' visionneuse__vignette-vu--oui' : ''}`} aria-hidden="true">{vu && <IconeOeil />}</span>
                    </span>
                    <span className="visionneuse__vignette-heure" aria-hidden="true">{h}</span>
                  </button>
                )
              })}
              {onAjouter && (
                <button className="visionneuse__vignette visionneuse__vignette--plus" onClick={onAjouter} aria-label={t('moments.entry.add')}>
                  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <p className="sr-only" aria-live="polite">
        {position}{courant.caption ? `. ${courant.caption}` : ''}
      </p>

      {feuille && (
        <BottomSheet onFermer={() => setFeuille(false)} labelAria={t('moments.delete.title')} className="sheet-backdrop--camera">
          <h2>{t('moments.delete.title')}</h2>
          <p>{t('moments.delete.body', { name: nom })}</p>
          <button className="btn btn--danger" onClick={supprimer}>{t('moments.delete.confirm')}</button>
          <button className="btn btn--ghost" onClick={() => setFeuille(false)}>{t('moments.delete.cancel')}</button>
        </BottomSheet>
      )}
    </div>,
    document.body
  )
}
