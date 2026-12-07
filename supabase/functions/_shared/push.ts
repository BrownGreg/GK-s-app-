// Envoi Web Push partagé par `notifier-partenaire` et `story-notify`.
// Signé avec les clés VAPID ; les abonnements expirés (404/410) sont retirés.

import webpush from 'npm:web-push@3.6.7'

const VAPID_PUBLIC_KEY = Deno.env.get('VAPID_PUBLIC_KEY')
const VAPID_PRIVATE_KEY = Deno.env.get('VAPID_PRIVATE_KEY')
const VAPID_SUBJECT = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:contact@example.com'

// Le navigateur envoie une requête OPTIONS de préflight avant tout POST
// cross-origin portant des en-têtes custom (Authorization, apikey...) :
// sans ces en-têtes CORS sur chaque réponse (y compris les erreurs), le
// fetch est bloqué côté client avant même d'atteindre la fonction.
export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
}

export const json = (corps: unknown, status = 200) =>
  new Response(JSON.stringify(corps), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

// Vérifié à chaque appel plutôt qu'au démarrage : un secret manquant renvoie
// un message clair au lieu de faire planter le worker.
export function vapidPret(): boolean {
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return false
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY)
  return true
}

export type Charge = { titre: string, corps: string, url?: string, tag?: string }

// deno-lint-ignore no-explicit-any
export async function envoyerA(admin: any, destinataire: string, charge: Charge) {
  const { data: abonnements, error } = await admin
    .from('push_subscriptions').select('*').eq('profil_id', destinataire)
  if (error) return { erreur: 'lecture_abonnements', detail: error.message }
  if (!abonnements?.length) return { envoyees: 0, raison: 'aucun_abonnement' }
  if (!vapidPret()) {
    return { erreur: 'vapid_manquant', detail: 'Secrets VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY absents de la fonction.' }
  }

  // deno-lint-ignore no-explicit-any
  const resultats = await Promise.all(abonnements.map(async (sub: any) => {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify({
          titre: charge.titre,
          corps: charge.corps,
          url: charge.url ?? '/',
          tag: typeof charge.tag === 'string' ? charge.tag.slice(0, 64) : undefined
        }),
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

  return {
    envoyees: resultats.filter((r) => r.ok).length,
    echecs: resultats.filter((r) => !r.ok)
  }
}
