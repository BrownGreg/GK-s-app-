-- Moments, étape 8 : une notification par lot, anti-rafale de 30 min.
-- Rejouable. Arbitrage validé : l'Edge Function `story-notify` est appelée
-- par le client à la fin d'un lot (pas de webhook ni de pg_net).

-- ------------------------------------------------------ préférences profil
-- notif_moments : le/la destinataire peut couper ces notifications (SPEC §6).
-- langue : langue de l'app, pour rédiger la notification dans la sienne.
alter table profils add column if not exists notif_moments boolean not null default true;
alter table profils add column if not exists langue text;
alter table profils drop constraint if exists profils_langue_check;
alter table profils add constraint profils_langue_check check (langue is null or langue in ('fr', 'en'));

-- ------------------------------------- horodatages des lots tenus par le serveur
-- La RLS laisse l'auteur·e modifier ses lots (statut). Sans ce garde-fou :
--   * remettre notified_at à null relancerait une notification à volonté ;
--   * completed_at viendrait de l'horloge du téléphone (règle « trop_tard »).
create or replace function horodater_story_batch() returns trigger
language plpgsql as $$
begin
  if coalesce(auth.role(), '') in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.notified_at := null;
      new.completed_at := case when new.status = 'complete' then now() end;
    else
      new.notified_at := old.notified_at;
      new.completed_at := case
        when new.status = 'complete' and old.status <> 'complete' then now()
        else old.completed_at
      end;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists story_batches_horodatage on story_batches;
create trigger story_batches_horodatage before insert or update on story_batches
  for each row execute function horodater_story_batch();

-- ------------------------------------------------- réservation atomique
-- Décide si le lot `p_lot` de `p_auteur` doit notifier le/la partenaire, et
-- le marque notifié dans la même transaction (deux lots terminés en même
-- temps ne notifient pas deux fois : verrou par auteur·e).
--
-- SPEC §6 : « Si l'auteur a déjà déclenché une notification dans les 30
-- dernières minutes, on n'en envoie pas de nouvelle. » La fenêtre part de la
-- dernière notification ENVOYÉE (fixe), pas du dernier lot (DATA.md §5
-- décrivait une fenêtre glissante : la SPEC prime). Un lot regroupé n'est
-- donc pas marqué ; il ne pourra plus notifier plus tard grâce à la règle
-- « trop_tard » (lot clos depuis plus de 30 min).
--
-- Renvoie { decision, auteur_prenom, n, destinataire, langue } où decision
-- vaut envoyer | introuvable | incomplet | deja | trop_tard | anti_rafale
-- | coupee | sans_partenaire.
create or replace function reserver_notification_moments(p_lot uuid, p_auteur uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  lot story_batches%rowtype;
  partenaire profils%rowtype;
  prenom text;
  nb int;
begin
  perform pg_advisory_xact_lock(hashtext('notif-moments:' || p_auteur::text));

  select * into lot from story_batches where id = p_lot and author_id = p_auteur for update;
  if not found then return jsonb_build_object('decision', 'introuvable'); end if;
  if lot.status <> 'complete' then return jsonb_build_object('decision', 'incomplet'); end if;
  if lot.notified_at is not null then return jsonb_build_object('decision', 'deja'); end if;
  if lot.completed_at < now() - interval '30 minutes' then return jsonb_build_object('decision', 'trop_tard'); end if;

  if exists (
    select 1 from story_batches
    where author_id = p_auteur and id <> p_lot and notified_at > now() - interval '30 minutes'
  ) then
    return jsonb_build_object('decision', 'anti_rafale');
  end if;

  select * into partenaire from profils
  where couple_id = lot.couple_id and id <> p_auteur
  limit 1;
  if not found then return jsonb_build_object('decision', 'sans_partenaire'); end if;
  if not partenaire.notif_moments then return jsonb_build_object('decision', 'coupee'); end if;

  select count(*) into nb from story_moments where batch_id = p_lot;
  if nb = 0 then return jsonb_build_object('decision', 'incomplet'); end if;

  update story_batches set notified_at = now() where id = p_lot;
  select p.prenom into prenom from profils p where p.id = p_auteur;

  return jsonb_build_object(
    'decision', 'envoyer',
    'auteur_prenom', prenom,
    'n', nb,
    'destinataire', partenaire.id,
    'langue', coalesce(partenaire.langue, 'fr')
  );
end $$;

-- Réservée à l'Edge Function (clé service) : un client ne doit pas pouvoir
-- consommer la notification d'un lot sans l'envoyer.
revoke all on function reserver_notification_moments(uuid, uuid) from public, anon, authenticated;
grant execute on function reserver_notification_moments(uuid, uuid) to service_role;
