// Edge Function appelée par le client juste après qu'un utilisateur ajoute
// une envie, écrit un commentaire/une note, ajoute une photo, ou envoie une
// demande. Elle retrouve le/la partenaire du couple et lui envoie une vraie
// notification push (même app fermée), signée avec les clés VAPID.
//
// `{ test: true }` : envoie la notification à soi-même (tous ses appareils
// abonnés) et renvoie le détail de chaque envoi — c'est ce qu'utilise le
// bouton « Envoyer une notification test » du Profil pour diagnostiquer.
//
// Chaque notification (hors test) est aussi gardée dans la table
// `notifications`, que lit la cloche de l'en-tête.
//
// `tag` (facultatif) : les notifications de même tag se remplacent sur
// l'appareil au lieu de s'empiler (lot de photos, message modifié…).
//
// Déploiement : voir le README, section « Notifications push ».

import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders, enregistrerNotification, envoyerA, json, vapidPret } from '../_shared/push.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const authHeader = req.headers.get('Authorization') ?? ''
    const utilisateur = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } }
    })
    const { data: { user } } = await utilisateur.auth.getUser()
    if (!user) return json({ erreur: 'non_connecte' }, 401)

    const { titre, corps, test, tag } = await req.json()
    if (!titre) return json({ erreur: 'titre_manquant' }, 400)
    // Test : diagnostic immédiat. Sinon on continue, pour que la cloche
    // garde la notification même si le push ne peut pas partir.
    if (test && !vapidPret()) {
      return json({ erreur: 'vapid_manquant', detail: 'Secrets VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY absents de la fonction.' }, 500)
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY)

    let destinataire = user.id
    if (!test) {
      const { data: profil } = await admin
        .from('profils').select('couple_id').eq('id', user.id).maybeSingle()
      if (!profil?.couple_id) return json({ envoyees: 0, raison: 'pas_de_couple' })

      const { data: partenaire } = await admin
        .from('profils').select('id').eq('couple_id', profil.couple_id).neq('id', user.id).maybeSingle()
      if (!partenaire) return json({ envoyees: 0, raison: 'pas_de_partenaire' })
      destinataire = partenaire.id
    }

    const charge = { titre, corps, url: '/', tag }
    // La cloche garde la trace des vraies notifications, pas des tests.
    if (!test) await enregistrerNotification(admin, destinataire, user.id, charge)
    const resultat = await envoyerA(admin, destinataire, charge)
    return json(resultat, 'erreur' in resultat ? 500 : 200)
  } catch (err) {
    console.error('notifier-partenaire', err)
    return json({ erreur: 'exception', detail: String(err).slice(0, 300) }, 500)
  }
})
