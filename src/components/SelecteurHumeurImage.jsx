import { useEffect, useState } from 'react'
import { compresserImage } from '../lib/store'
import { useLangue } from '../lib/i18n'
import { BottomSheet as Panneau } from './BottomSheet'

const CLE_GIPHY = import.meta.env.VITE_GIPHY_API_KEY
const CLE_KLIPY = import.meta.env.VITE_KLIPY_API_KEY

// KLIPY demande un identifiant par utilisateur (customer_id) : un id
// aléatoire propre à l'appareil, sans rien de personnel.
function idClientKlipy() {
  try {
    let id = localStorage.getItem('envies:klipy_client')
    if (!id) {
      id = crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random())
      localStorage.setItem('envies:klipy_client', id)
    }
    return id
  } catch {
    return 'anonyme'
  }
}

// Chaque fournisseur renvoie la même forme : [{ id, apercu, url }].
const FOURNISSEURS = {
  klipy: {
    nom: 'KLIPY',
    cle: CLE_KLIPY,
    async chercher(recherche, langue) {
      const base = `https://api.klipy.com/api/v1/${CLE_KLIPY}/gifs`
      const params = new URLSearchParams({ per_page: '24', customer_id: idClientKlipy(), locale: langue })
      if (recherche) params.set('q', recherche)
      const reponse = await fetch(`${base}/${recherche ? 'search' : 'trending'}?${params}`)
      const json = await reponse.json()
      return (json?.data?.data || [])
        .filter((g) => g.file)
        .map((g) => ({
          id: g.id,
          apercu: g.file.sm?.gif?.url || g.file.xs?.gif?.url,
          url: g.file.md?.gif?.url || g.file.hd?.gif?.url || g.file.sm?.gif?.url
        }))
        .filter((g) => g.apercu && g.url)
    }
  },
  giphy: {
    nom: 'Giphy',
    cle: CLE_GIPHY,
    async chercher(recherche) {
      const url = recherche
        ? `https://api.giphy.com/v1/gifs/search?api_key=${CLE_GIPHY}&q=${encodeURIComponent(recherche)}&limit=20&rating=pg-13`
        : `https://api.giphy.com/v1/gifs/trending?api_key=${CLE_GIPHY}&limit=20&rating=pg-13`
      const json = await (await fetch(url)).json()
      return (json.data || []).map((g) => ({ id: g.id, apercu: g.images.fixed_width_small.url, url: g.images.fixed_width.url }))
    }
  }
}
const FOURNISSEURS_DISPOS = Object.keys(FOURNISSEURS).filter((cle) => FOURNISSEURS[cle].cle)

// Choix d'une photo perso (compressée, comme pour les envies) ou d'un GIF
// cherché via KLIPY ou Giphy (selon les clés configurées) — tout aboutit au
// même résultat, une URL (ou data URL) passée à onChoisir.
export function SelecteurHumeurImage({ onChoisir, onAnnuler }) {
  const { t, langue } = useLangue()
  const [onglet, setOnglet] = useState('photo')
  const [fournisseur, setFournisseur] = useState(FOURNISSEURS_DISPOS[0] || null)
  const [erreur, setErreur] = useState('')
  const [envoi, setEnvoi] = useState(false)

  const [recherche, setRecherche] = useState('')
  const [gifs, setGifs] = useState([])
  const [chargementGifs, setChargementGifs] = useState(false)

  useEffect(() => {
    if (onglet !== 'gif' || !fournisseur) return
    let actuel = true
    const identifiant = setTimeout(async () => {
      setChargementGifs(true)
      try {
        const resultats = await FOURNISSEURS[fournisseur].chercher(recherche.trim(), langue)
        if (actuel) setGifs(resultats)
      } catch {
        if (actuel) setGifs([])
      } finally {
        if (actuel) setChargementGifs(false)
      }
    }, 350)
    return () => { actuel = false; clearTimeout(identifiant) }
  }, [onglet, recherche, fournisseur, langue])

  const choisirPhoto = async (e) => {
    const fichier = e.target.files?.[0]
    e.target.value = ''
    if (!fichier) return
    setErreur('')
    setEnvoi(true)
    try {
      const compressee = await compresserImage(fichier, 640, 0.8)
      onChoisir(compressee)
    } catch (err) {
      setErreur(t(err.message) || t('photo_erreur_profil'))
    } finally {
      setEnvoi(false)
    }
  }

  return (
    <Panneau onFermer={onAnnuler}>
      <h2>{t('humeur_photo_titre')}</h2>

      <div className="choice" style={{ marginBottom: 16 }}>
        <button aria-pressed={onglet === 'photo'} onClick={() => setOnglet('photo')}>
          {t('humeur_onglet_photo')}
        </button>
        <button aria-pressed={onglet === 'gif'} onClick={() => setOnglet('gif')}>
          {t('humeur_onglet_gif')}
        </button>
      </div>

      {erreur && <p style={{ color: '#b3352c', fontSize: 13, textAlign: 'center' }}>{erreur}</p>}

      {onglet === 'photo' && (
        <label className="btn" style={{ textAlign: 'center', cursor: 'pointer' }}>
          {envoi ? '…' : t('humeur_ajouter_photo')}
          <input type="file" accept="image/*" onChange={choisirPhoto} disabled={envoi} style={{ display: 'none' }} />
        </label>
      )}

      {onglet === 'gif' && (
        !fournisseur ? (
          <p className="meta">{t('gif_non_configure')}</p>
        ) : (
          <>
            {FOURNISSEURS_DISPOS.length > 1 && (
              <div className="segmented segmented--petit gif-fournisseurs" role="group" aria-label={t('gif_fournisseur_aria')}>
                {FOURNISSEURS_DISPOS.map((cle) => (
                  <button key={cle} aria-pressed={fournisseur === cle} onClick={() => setFournisseur(cle)}>
                    {FOURNISSEURS[cle].nom}
                  </button>
                ))}
              </div>
            )}
            <div className="field">
              <input
                value={recherche}
                placeholder={t('gif_rechercher_placeholder')}
                onChange={(e) => setRecherche(e.target.value)}
              />
            </div>
            {chargementGifs ? (
              <p className="meta">{t('un_instant')}</p>
            ) : gifs.length === 0 ? (
              <p className="meta">{t('gif_aucun_resultat')}</p>
            ) : (
              <div className="gif-grille">
                {gifs.map((g) => (
                  <button key={g.id} onClick={() => onChoisir(g.url)}>
                    <img src={g.apercu} alt="" loading="lazy" />
                  </button>
                ))}
              </div>
            )}
            <p className="gif-credit">{t('gif_via', { fournisseur: FOURNISSEURS[fournisseur].nom })}</p>
          </>
        )
      )}

      <button className="btn btn--ghost" onClick={onAnnuler}>{t('annuler')}</button>
    </Panneau>
  )
}
