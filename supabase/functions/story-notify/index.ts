// Moments : une notification au/à la partenaire quand un lot est complet
// (SPEC §6, DATA.md §5). Appelée par le client à la fin du lot (arbitrage
// validé : pas de webhook). La décision et l'anti-rafale de 30 min sont
// prises en base, de façon atomique, par reserver_notification_moments().
//
// Corps : { batchId }. Réponse : { envoyees, raison? }.

import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders, enregistrerNotification, envoyerA, json } from '../_shared/push.ts'
import { texteNotification } from '../_shared/textesMoments.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const utilisateur = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }
    })
    const { data: { user } } = await utilisateur.auth.getUser()
    if (!user) return json({ erreur: 'non_connecte' }, 401)

    const { batchId } = await req.json().catch(() => ({}))
    if (typeof batchId !== 'string' || !UUID.test(batchId)) return json({ erreur: 'lot_invalide' }, 400)

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY)
    const { data: decision, error } = await admin.rpc('reserver_notification_moments', { p_lot: batchId, p_auteur: user.id })
    if (error) return json({ erreur: 'reservation', detail: error.message }, 500)
    if (decision?.decision !== 'envoyer') return json({ envoyees: 0, raison: decision?.decision })

    const charge = {
      titre: 'Nos envies',
      corps: texteNotification(decision.langue, decision.auteur_prenom, decision.n),
      url: `/?moments=${user.id}`,
      tag: `moments-${user.id}` // remplace une notification encore affichée
    }
    await enregistrerNotification(admin, decision.destinataire, user.id, charge)
    const resultat = await envoyerA(admin, decision.destinataire, charge)
    return json(resultat, 'erreur' in resultat ? 500 : 200)
  } catch (err) {
    console.error('story-notify', err)
    return json({ erreur: 'exception', detail: String(err).slice(0, 300) }, 500)
  }
})
