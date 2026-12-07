// Données de démonstration des Moments, en DÉVELOPPEMENT uniquement
// (App.jsx ne l'appelle que sous import.meta.env.DEV, donc absent du build).
//
//   http://localhost:5173/?demo-moments=partielle,moi
//
// États du/de la partenaire : aucune | nonvue | partielle | vue | plein
// Ajouter « moi » donne aussi une story à soi (2 moments, 1 vu par l'autre).

import { creerStoriesLocal, creerTransportLocal } from './storiesRepo'
import { cheminStorage } from './storiesLogic'
import { jourLocal } from './store'

const PARTENAIRE = { id: 'demo-partenaire', prenom: 'Kim', avatar_url: null }
const COULEURS = ['#3C5A7A', '#7A4E3C', '#4E7A5C', '#6B4F7A', '#7A6B3C']

function image(i, texte) {
  const c = COULEURS[i % COULEURS.length]
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1600"><defs><linearGradient id="g" x2="0" y2="1"><stop offset="0" stop-color="${c}"/><stop offset="1" stop-color="#0B1628"/></linearGradient></defs><rect width="900" height="1600" fill="url(#g)"/><text x="450" y="800" font-family="Georgia" font-size="96" fill="#F4EFE6" text-anchor="middle">${texte}</text></svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

function kvMemoire() {
  const m = new Map()
  return { get: async (k) => m.get(k), set: async (k, v) => { m.set(k, v) }, del: async (k) => { m.delete(k) } }
}

export function lireDemoMoments() {
  const valeur = new URLSearchParams(window.location.search).get('demo-moments')
  return valeur ? valeur.split(',') : null
}

export function creerDemoMoments(etats, profil) {
  const repo = creerStoriesLocal({ kv: kvMemoire(), creerUrl: (dataUrl) => dataUrl })
  const coupleId = profil.couple_id || 'demo-couple'
  const maintenant = Date.now()
  const etatPartenaire = etats.find((e) => e !== 'moi') || 'aucune'
  const nb = { aucune: 0, nonvue: 3, partielle: 3, vue: 3, plein: 10 }[etatPartenaire] ?? 3
  const nbVus = { partielle: 1, vue: nb }[etatPartenaire] ?? 0

  const ajouter = (auteur, i, total, vuPar, vu) => {
    const id = `demo-${auteur}-${i}`
    const posted = new Date(maintenant - (total - i) * 40 * 60 * 1000).toISOString()
    return repo.ajouterLocal({
      id, couple_id: coupleId, author_id: auteur, batch_id: null,
      storage_path: cheminStorage(coupleId, auteur, id), width: 900, height: 1600,
      caption: i === 0 ? 'Premier moment' : null, taken_at: posted, posted_at: posted,
      local_day: jourLocal(new Date(posted)), position: 0,
      vues: vu ? [{ profil_id: vuPar, seen_at: new Date(maintenant - 5 * 60 * 1000).toISOString() }] : []
    }, image(i, `${auteur === profil.id ? profil.prenom : PARTENAIRE.prenom} ${i + 1}`))
  }

  const pret = (async () => {
    for (let i = 0; i < nb; i++) await ajouter(PARTENAIRE.id, i, nb, profil.id, i < nbVus)
    if (etats.includes('moi')) for (let i = 0; i < 2; i++) await ajouter(profil.id, i, 2, PARTENAIRE.id, i === 0)
  })()

  // Le hook charge après le remplissage.
  const attendre = (f) => async (...a) => { await pret; return f(...a) }
  // Transport de démo : `window.__momentsPanne = true` simule une coupure réseau
  // (tests E2E de l'échec d'envoi).
  const local = creerTransportLocal(repo)
  const transport = {
    ...local,
    async envoyerMoment(m) {
      if (window.__momentsPanne) throw new TypeError('Failed to fetch')
      return local.envoyerMoment(m)
    }
  }

  return {
    partenaire: PARTENAIRE,
    transport,
    repo: { ...repo, listerFil: attendre(repo.listerFil), listerArchive: attendre(repo.listerArchive), urlsSignees: attendre(repo.urlsSignees) }
  }
}
