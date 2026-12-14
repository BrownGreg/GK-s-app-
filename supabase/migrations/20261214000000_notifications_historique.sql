-- Historique des notifications (cloche de l'en-tête). Rejouable.
-- Les Edge Functions `notifier-partenaire` et `story-notify` y écrivent une
-- ligne à chaque notification destinée au/à la partenaire, qu'un push parte
-- ou non (aucun appareil abonné, push refusé…) : la cloche reste le moyen de
-- rattraper ce qu'on a manqué. Les notifications de test n'y vont pas.

create table if not exists notifications (
  id          uuid primary key default gen_random_uuid(),
  profil_id   uuid not null references profils on delete cascade, -- destinataire
  auteur_id   uuid references profils on delete set null,
  titre       text not null,
  corps       text not null default '',
  url         text not null default '/',
  tag         text, -- même tag = la nouvelle remplace l'ancienne, comme sur l'appareil
  lue_le      timestamptz,
  cree_le     timestamptz not null default now()
);

create index if not exists notifications_profil_cree on notifications (profil_id, cree_le desc);

alter table notifications enable row level security;

-- Lecture, « marquer comme lu » et suppression : ses propres notifications.
-- Pas d'insertion côté client : seules les Edge Functions (clé service) écrivent.
drop policy if exists notifications_lecture on notifications;
create policy notifications_lecture on notifications for select
  using (profil_id = auth.uid());

drop policy if exists notifications_maj on notifications;
create policy notifications_maj on notifications for update
  using (profil_id = auth.uid())
  with check (profil_id = auth.uid());

drop policy if exists notifications_suppression on notifications;
create policy notifications_suppression on notifications for delete
  using (profil_id = auth.uid());

-- Seule la colonne lue_le est modifiable par le client.
revoke update on notifications from anon, authenticated;
grant update (lue_le) on notifications to authenticated;

-- Temps réel : la pastille de la cloche s'allume sans recharger.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
  ) then
    alter publication supabase_realtime add table notifications;
  end if;
end $$;
