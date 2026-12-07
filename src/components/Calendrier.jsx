import { Suspense, lazy, useCallback, useRef, useState } from 'react'
import { useLangue } from '../lib/i18n'
import { TYPES, isRemote } from '../lib/store'
import { BottomSheet as Panneau } from './BottomSheet'
import { useMessagesJour } from '../lib/useMessagesJour'
import { messagesParJour } from '../lib/messagesJourLogic'
import { MessageHistorique, MotMoment } from './MessageJour'
import { useStoryArchive } from '../lib/useStoryArchive'
import { storiesRepo } from '../lib/storiesRepo'
import { heureAffichee, motsSurMoments, vuParPartenaireLe } from '../lib/storiesLogic'
import { formaterHeure, masquerImage, useUrlsMoments } from './MomentsEntree'

const StoryViewer = lazy(() => import('./StoryViewer'))

const MAX_POINTS = 4

// Lundi en premier, comme le reste de l'Europe.
const JOURS_SEMAINE_FR = ['L', 'M', 'M', 'J', 'V', 'S', 'D']
const JOURS_SEMAINE_EN = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

// En heure locale, pas .toISOString() (UTC) : sinon un fuseau décalé fait
// glisser le point d'un jour sur la grille, qui elle est construite en local.
function clePourJour(date) {
  const p = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`
}

// `jourInitial` : ouvre directement sur un jour (ex. aujourd'hui depuis le
// Profil, pour relire les messages précédents).
// Moments archivés d'une personne pour un jour : grille 3 colonnes (SPEC §8).
function GrilleMoments({ titre, moments, urls, deMoi, partenaire, onOuvrir }) {
  const { t, langue } = useLangue()
  if (!moments.length) return null
  return (
    <>
      <span className="calendrier__sous-titre">{titre}</span>
      <div className="calendrier__moments">
        {moments.map((m, i) => {
          const heure = formaterHeure(heureAffichee(m), langue)
          const vu = deMoi && vuParPartenaireLe(m)
          const label = !deMoi ? t('moments.day.thumb', { time: heure })
            : vu ? t('moments.own.thumbSeen', { time: heure, name: partenaire?.prenom || '' })
              : t('moments.own.thumbNotSeen', { time: heure })
          return (
            <button key={m.id} className="calendrier__moment" onClick={() => onOuvrir(i)} aria-label={label}>
              {urls[m.storage_path] && <img src={urls[m.storage_path]} alt="" crossOrigin="anonymous" onError={masquerImage} />}
              <span className="calendrier__moment-heure" aria-hidden="true">{heure}</span>
              {deMoi && (
                <span className={`visionneuse__vignette-vu calendrier__moment-vu${vu ? ' visionneuse__vignette-vu--oui' : ''}`} aria-hidden="true">
                  {vu && <svg viewBox="0 0 24 24" width="13" height="13"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" fill="none" stroke="currentColor" strokeWidth="1.6" /><circle cx="12" cy="12" r="3" fill="currentColor" /></svg>}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </>
  )
}

export function PanneauCalendrier({ items, profil, partenaire, onFermer, onOuvrir, jourInitial = null, auDessus = false, repoMoments = storiesRepo }) {
  const { t, langue } = useLangue()
  const [mois, setMois] = useState(() => {
    const d = jourInitial || new Date()
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const [jourChoisi, setJourChoisi] = useState(jourInitial) // Date, ou null

  const parJour = {}
  items.filter((i) => i.date_prevue).forEach((i) => {
    const cle = clePourJour(new Date(i.date_prevue))
    if (!parJour[cle]) parJour[cle] = []
    parJour[cle].push(i)
  })

  const annee = mois.getFullYear()
  const moisIdx = mois.getMonth()

  // Messages du jour du mois affiché (le mode local n'a que les siens).
  const { messages, reagir } = useMessagesJour(
    clePourJour(mois), clePourJour(new Date(annee, moisIdx + 1, 0)),
    { actif: !!profil, profil, t }
  )
  const messagesDuMois = messagesParJour(messages)

  // Moments archivés du mois affiché (repère anneau, détail du jour).
  const archive = useStoryArchive(clePourJour(mois), clePourJour(new Date(annee, moisIdx + 1, 0)), {
    actif: !!profil, coupleId: profil?.couple_id, repo: repoMoments
  })
  // Visionneuse archive : { liste, depart, auteur }. Pendant qu'elle est
  // ouverte, Échap la ferme elle seule, pas la feuille. Fermeture stable :
  // la feuille ne doit pas reprendre le focus à chaque rendu.
  const [lecture, setLecture] = useState(null)
  const lectureRef = useRef(null)
  lectureRef.current = lecture
  const fermerRef = useRef(onFermer)
  fermerRef.current = onFermer
  const fermerPanneau = useCallback(() => { if (!lectureRef.current) fermerRef.current() }, [])
  const auteurDe = (id) => (id === profil?.id ? profil : id === partenaire?.id ? partenaire : null)
  const premierJourSemaine = (new Date(annee, moisIdx, 1).getDay() + 6) % 7 // lundi = 0
  const nbJours = new Date(annee, moisIdx + 1, 0).getDate()
  const cases = [
    ...Array(premierJourSemaine).fill(null),
    ...Array.from({ length: nbJours }, (_, i) => new Date(annee, moisIdx, i + 1))
  ]

  const aujourdhui = clePourJour(new Date())
  const joursSemaine = langue === 'fr' ? JOURS_SEMAINE_FR : JOURS_SEMAINE_EN
  const nomMois = mois.toLocaleDateString(langue === 'fr' ? 'fr-FR' : 'en-US', { month: 'long', year: 'numeric' })

  const cleJourChoisi = jourChoisi && clePourJour(jourChoisi)
  const enviesDuJour = cleJourChoisi ? parJour[cleJourChoisi] || [] : []
  // Le sien d'abord, puis celui du/de la partenaire.
  const messagesDuJour = cleJourChoisi
    ? [...(messagesDuMois[cleJourChoisi] || [])].sort((a, b) => (b.auteur === profil?.id) - (a.auteur === profil?.id))
    : []

  const momentsDuJour = cleJourChoisi ? archive.parJour[cleJourChoisi] || [] : []
  const momentsPartenaire = momentsDuJour.filter((m) => m.author_id === partenaire?.id)
  const mesMoments = momentsDuJour.filter((m) => m.author_id === profil?.id)
  // Mots échangés sur les moments du jour, parmi les Messages du jour (6b).
  const motsDuJour = motsSurMoments(momentsDuJour)
  const lireMoment = (moment) => {
    const deMoi = moment.author_id === profil?.id
    const liste = deMoi ? mesMoments : momentsPartenaire
    setLecture({ liste, depart: Math.max(0, liste.findIndex((m) => m.id === moment.id)), auteur: deMoi ? profil : partenaire })
  }
  // Majuscule à la première lettre seulement (« Samedi 5 décembre »).
  const dateJour = jourChoisi && jourChoisi.toLocaleDateString(langue === 'fr' ? 'fr-FR' : 'en-US', {
    weekday: 'long', day: 'numeric', month: 'long'
  })
  const titreJour = dateJour && dateJour[0].toUpperCase() + dateJour.slice(1)
  const rienCeJour = !messagesDuJour.length && !enviesDuJour.length && !momentsDuJour.length

  return (
    <Panneau onFermer={fermerPanneau} className={auDessus ? 'sheet-backdrop--au-dessus' : ''} labelAria={jourChoisi ? titreJour : nomMois[0].toUpperCase() + nomMois.slice(1)}>
      {!jourChoisi ? (
        <>
          <h2 style={{ textTransform: 'capitalize' }}>{nomMois}</h2>

          <div className="calendrier__nav">
            <button onClick={() => { setMois(new Date(annee, moisIdx - 1, 1)); setJourChoisi(null) }} aria-label={t('mois_precedent_aria')}>
              ‹
            </button>
            <button onClick={() => { setMois(new Date(annee, moisIdx, 1)); setJourChoisi(null) }}>
              {t('aujourdhui')}
            </button>
            <button onClick={() => { setMois(new Date(annee, moisIdx + 1, 1)); setJourChoisi(null) }} aria-label={t('mois_suivant_aria')}>
              ›
            </button>
          </div>

          <div className="calendrier__grille calendrier__grille--entete">
            {joursSemaine.map((j, i) => <span key={i}>{j}</span>)}
          </div>

          <div className="calendrier__grille">
            {cases.map((date, i) => {
              if (!date) return <span key={i} />
              const cle = clePourJour(date)
              const items = parJour[cle] || []
              const avecMessage = !!messagesDuMois[cle]
              const avecMoments = !!archive.parJour[cle]
              const reperes = [
                cle === aujourdhui && t('moments.calendar.legendToday'),
                avecMoments && t('moments.calendar.legendMoments'),
                avecMessage && t('moments.calendar.legendMessage'),
                items.length > 0 && t('calendrier_envies_titre')
              ].filter(Boolean)
              return (
                <button
                  key={i}
                  className={[
                    cle === aujourdhui ? 'auj' : '',
                    cle === cleJourChoisi ? 'choisi' : '',
                    items.length > 0 ? 'avec-envie' : '',
                    avecMessage ? 'avec-message' : '',
                    avecMoments ? 'avec-moments' : ''
                  ].filter(Boolean).join(' ')}
                  aria-label={[date.toLocaleDateString(langue === 'fr' ? 'fr-FR' : 'en-US', { day: 'numeric', month: 'long' }), ...reperes].join(', ')}
                  onClick={() => setJourChoisi(cle === cleJourChoisi ? null : date)}
                >
                  {date.getDate()}
                  {avecMessage && <span className="calendrier__message" aria-hidden="true" />}
                  {items.length > 0 && (
                    <span className="calendrier__points">
                      {items.slice(0, MAX_POINTS).map((it) => (
                        <span
                          key={it.id}
                          className={`calendrier__point ${(TYPES[it.type] || TYPES.activite).dot}`}
                        />
                      ))}
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          {/* Légende permanente : les 4 repères cumulables (arbitrage validé). */}
          <div className="calendrier__legende" aria-hidden="true">
            <span><span className="calendrier__legende-envie" />{t('calendrier_envies_titre')}</span>
            <span><span className="calendrier__legende-message" />{t('moments.calendar.legendMessage')}</span>
            <span><span className="calendrier__legende-moments" />{t('moments.calendar.legendMoments')}</span>
            <span><span className="calendrier__legende-auj">{new Date().getDate()}</span>{t('moments.calendar.legendToday')}</span>
          </div>
        </>
      ) : (
        <div className="calendrier__jour">
          <div className="calendrier__jour-entete">
            <button className="calendrier__retour" onClick={() => setJourChoisi(null)} aria-label={t('moments.day.back')}>
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
            <h2>{titreJour}</h2>
          </div>

          {(messagesDuJour.length > 0 || motsDuJour.length > 0) && (
            <div className="calendrier__messages">
              <span className="calendrier__sous-titre">{t('calendrier_messages_titre')}</span>
              {messagesDuJour.map((m) => (
                <MessageHistorique
                  key={m.id}
                  message={m}
                  auteur={auteurDe(m.auteur)}
                  profilId={profil?.id}
                  onReagir={isRemote ? reagir : null}
                />
              ))}
              {motsDuJour.map(({ mot, moment }) => (
                <MotMoment
                  key={mot.id}
                  mot={mot}
                  moment={moment}
                  auteur={auteurDe(mot.auteur)}
                  profilId={profil?.id}
                  partenaire={partenaire}
                  onOuvrir={lireMoment}
                />
              ))}
            </div>
          )}

          <MomentsDuJour
            partenaire={partenaire}
            profil={profil}
            momentsPartenaire={momentsPartenaire}
            mesMoments={mesMoments}
            urlsSignees={archive.urlsSignees}
            onLire={setLecture}
          />

          {enviesDuJour.length > 0 && (
            <>
              <span className="calendrier__sous-titre">{t('calendrier_envies_titre')}</span>
              {enviesDuJour.map((item) => (
                <button key={item.id} className="calendrier__envie" onClick={() => onOuvrir(item)}>
                  {item.titre}
                </button>
              ))}
            </>
          )}
          {rienCeJour && <p className="meta">{t('calendrier_rien_ce_jour')}</p>}
        </div>
      )}

      <button className="btn btn--ghost" onClick={onFermer}>{t('fermer')}</button>

      {lecture && (
        <Suspense fallback={null}>
          <StoryViewer
            mode="archive"
            moments={lecture.liste}
            depart={lecture.depart}
            auteur={lecture.auteur}
            partenaire={partenaire}
            profilId={profil?.id}
            urlsSignees={archive.urlsSignees}
            onFermer={() => setLecture(null)}
          />
        </Suspense>
      )}
    </Panneau>
  )
}

// Détail du jour : moments de l'autre, puis les siens (SPEC §8).
function MomentsDuJour({ partenaire, profil, momentsPartenaire, mesMoments, urlsSignees, onLire }) {
  const { t } = useLangue()
  const urls = useUrlsMoments(urlsSignees, [...momentsPartenaire, ...mesMoments].map((m) => m.storage_path))
  return (
    <>
      <GrilleMoments
        titre={t('moments.day.partner', { name: partenaire?.prenom || '', n: momentsPartenaire.length })}
        moments={momentsPartenaire}
        urls={urls}
        partenaire={partenaire}
        onOuvrir={(i) => onLire({ liste: momentsPartenaire, depart: i, auteur: partenaire })}
      />
      <GrilleMoments
        titre={t('moments.day.own', { n: mesMoments.length })}
        moments={mesMoments}
        urls={urls}
        deMoi
        partenaire={partenaire}
        onOuvrir={(i) => onLire({ liste: mesMoments, depart: i, auteur: profil })}
      />
    </>
  )
}
