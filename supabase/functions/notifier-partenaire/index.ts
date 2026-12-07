// Edge Function appelée par le client juste après qu'un utilisateur ajoute
// une envie, écrit un commentaire/une note, ajoute une photo, ou envoie une
// demande. Elle retrouve le/la partenaire du couple et lui envoie une vraie
// notification push (même app fermée), signée avec les clés VAPID.
//
// `{ test: true }` : envoie la notification à soi-même (tous ses appareils
// abonnés) et renvoie le détail de chaque envoi — c'est ce qu'utilise le
// bouton « Envoyer une notification test » du Profil pour diagnostiquer.
//
// `tag` (facultatif) : les notifications de même tag se remplacent sur
// l'appareil au lieu de s'empiler (lot de photos, message modifié…).
//
// Déploiement : voir le README, section « Notifications push ».

import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const VAPID_PUBLIC_KEY = Deno.env.get('VAPID_PUBLIC_KEY')
const VAPID_PRIVATE_KEY = Deno.env.get('VAPID_PRIVATE_KEY')
const VAPID_SUBJECT = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:contact@example.com'

// Le navigateur envoie une requête OPTIONS de préflight avant tout POST
// cross-origin portant des en-têtes custom (Authorization, apikey...) :
// sans ces en-têtes CORS sur chaque réponse (y compris les erreurs), le
// fetch est bloqué côté client avant même d'atteindre cette fonction.
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
}

const json = (corps: unknown, status = 200) =>
  new Response(JSON.stringify(corps), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    // Vérifié à chaque appel plutôt qu'au démarrage : un secret manquant
    // renvoie un message clair au lieu de faire planter le worker.
    if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
      return json({ erreur: 'vapid_manquant', detail: 'Secrets VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY absents de la fonction.' }, 500)
    }
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY)

    const authHeader = req.headers.get('Authorization') ?? ''
    const utilisateur = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } }
    })
    const { data: { user } } = await utilisateur.auth.getUser()
    if (!user) return json({ erreur: 'non_connecte' }, 401)

    const { titre, corps, test, tag } = await req.json()
    if (!titre) return json({ erreur: 'titre_manquant' }, 400)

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

    const { data: abonnements, error } = await admin
      .from('push_subscriptions').select('*').eq('profil_id', destinataire)
    if (error) return json({ erreur: 'lecture_abonnements', detail: error.message }, 500)
    if (!abonnements?.length) return json({ envoyees: 0, raison: 'aucun_abonnement' })

    const resultats = await Promise.all(abonnements.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          JSON.stringify({ titre, corps, url: '/', tag: typeof tag === 'string' ? tag.slice(0, 64) : undefined }),
          { TTL: 60 * 60 * 24, urgency: 'high' }
        )
        return { ok: true }
      } catch (err) {
        // Abonnement expiré ou révoqué côté navigateur : on le retire.
        if (err?.statusCode === 404 || err?.statusCode === 410) {
          await admin.from('push_subscriptions').delete().eq('id', sub.id)
        }
        console.error('envoi push échoué', err?.statusCode, err?.body || String(err))
        return { ok: false, statut: err?.statusCode ?? null, detail: String(err?.body || err?.message || err).slice(0, 300) }
      }
    }))

    return json({
      envoyees: resultats.filter((r) => r.ok).length,
      echecs: resultats.filter((r) => !r.ok)
    })
  } catch (err) {
    console.error('notifier-partenaire', err)
    return json({ erreur: 'exception', detail: String(err).slice(0, 300) }, 500)
  }
})
