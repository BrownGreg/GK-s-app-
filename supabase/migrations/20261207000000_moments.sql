-- Moments (stories à deux) — tables, RLS, bucket privé, temps réel.
-- Référence : docs/stories/DATA.md, adapté au schéma réel :
--   * appartenance au couple via mon_couple() (pas de couple_members) ;
--   * clés étrangères vers profils (comme le reste du schéma) ;
--   * couple_id rempli côté serveur par remplir_couple() ;
--   * couple_id dénormalisé sur vues, réactions et mots, pour filtrer le
--     temps réel par couple (comme messages_jour_reactions).
-- Rejouable : create … if not exists, drop policy/trigger if exists.

-- ------------------------------------------------------------------ lots
-- Un lot = un appui sur « Partager » ; sert à n'envoyer qu'une notification.

create table if not exists story_batches (
  id             uuid primary key,                -- généré côté client (idempotence)
  couple_id      uuid not null references couples on delete cascade,
  author_id      uuid not null default auth.uid() references profils on delete cascade,
  expected_count smallint not null check (expected_count between 1 and 10),
  status         text not null default 'uploading' check (status in ('uploading', 'complete', 'cancelled')),
  created_at     timestamptz not null default now(),
  completed_at   timestamptz,
  notified_at    timestamptz
);

create index if not exists story_batches_auteur_idx on story_batches (author_id, notified_at desc);

-- --------------------------------------------------------------- moments

create table if not exists story_moments (
  id           uuid primary key,                  -- généré côté client (retentatives idempotentes)
  couple_id    uuid not null references couples on delete cascade,
  author_id    uuid not null default auth.uid() references profils on delete cascade,
  batch_id     uuid references story_batches on delete set null,
  storage_path text not null unique,              -- {couple_id}/{author_id}/{id}.jpg
  width        int not null check (width > 0),
  height       int not null check (height > 0),
  caption      text check (char_length(caption) <= 80),
  taken_at     timestamptz not null,
  posted_at    timestamptz not null default now(),
  local_day    date not null,                     -- jour local de l'auteur·e à la publication
  position     smallint not null default 0 check (position between 0 and 9),
  -- Le chemin est imposé : une ligne ne peut pas pointer vers le fichier
  -- d'un autre couple ou d'une autre personne.
  constraint story_moments_chemin check (
    storage_path = couple_id::text || '/' || author_id::text || '/' || id::text || '.jpg'
  )
);

create index if not exists story_moments_feed_idx on story_moments (couple_id, posted_at desc);
create index if not exists story_moments_day_idx  on story_moments (couple_id, local_day);
create index if not exists story_moments_auteur_idx on story_moments (author_id, posted_at desc);

-- ------------------------------------------------------------------ vues

create table if not exists story_views (
  moment_id uuid not null references story_moments on delete cascade,
  viewer_id uuid not null default auth.uid() references profils on delete cascade,
  couple_id uuid not null references couples on delete cascade,
  seen_at   timestamptz not null default now(),
  primary key (moment_id, viewer_id)
);

-- ------------------------------------------------------------- réactions
-- Une par personne et par moment ; la liste d'emojis est contrôlée par l'app.

create table if not exists story_reactions (
  moment_id  uuid not null references story_moments on delete cascade,
  user_id    uuid not null default auth.uid() references profils on delete cascade,
  couple_id  uuid not null references couples on delete cascade,
  emoji      text not null check (char_length(emoji) between 1 and 16),
  updated_at timestamptz not null default now(),
  primary key (moment_id, user_id)
);

-- ------------------------------------------------------------------ mots

create table if not exists story_replies (
  id         uuid primary key,                    -- généré côté client (file hors ligne)
  moment_id  uuid not null references story_moments on delete cascade,
  author_id  uuid not null default auth.uid() references profils on delete cascade,
  couple_id  uuid not null references couples on delete cascade,
  body       text not null check (char_length(body) between 1 and 280),
  created_at timestamptz not null default now()
);

create index if not exists story_replies_moment_idx on story_replies (moment_id, created_at);

-- -------------------------------------------------------------- triggers

drop trigger if exists story_batches_remplir_couple on story_batches;
create trigger story_batches_remplir_couple before insert on story_batches
for each row execute function remplir_couple();

drop trigger if exists story_moments_remplir_couple on story_moments;
create trigger story_moments_remplir_couple before insert on story_moments
for each row execute function remplir_couple();

drop trigger if exists story_views_remplir_couple on story_views;
create trigger story_views_remplir_couple before insert on story_views
for each row execute function remplir_couple();

drop trigger if exists story_reactions_remplir_couple on story_reactions;
create trigger story_reactions_remplir_couple before insert on story_reactions
for each row execute function remplir_couple();

drop trigger if exists story_replies_remplir_couple on story_replies;
create trigger story_replies_remplir_couple before insert on story_replies
for each row execute function remplir_couple();

-- 30 moments actifs (24 h glissantes) par personne au maximum (SPEC §1).
-- Le verrou consultatif évite que deux envois parallèles dépassent la limite.
create or replace function limiter_moments_actifs()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtext('story_moments:' || new.author_id::text));
  if (select count(*) from story_moments
      where author_id = new.author_id and posted_at > now() - interval '24 hours') >= 30 then
    raise exception 'limite_moments_actifs';
  end if;
  return new;
end $$;

drop trigger if exists story_moments_limite on story_moments;
create trigger story_moments_limite before insert on story_moments
for each row execute function limiter_moments_actifs();

-- Réaction remplacée : on rafraîchit l'horodatage.
create or replace function horodater_story_reaction()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists story_reactions_horodater on story_reactions;
create trigger story_reactions_horodater before update on story_reactions
for each row execute function horodater_story_reaction();

-- ------------------------------------------------------------------- RLS

alter table story_batches   enable row level security;
alter table story_moments   enable row level security;
alter table story_views     enable row level security;
alter table story_reactions enable row level security;
alter table story_replies   enable row level security;

-- Lots : chacun·e gère les siens ; le couple les lit.
drop policy if exists story_batches_lecture on story_batches;
create policy story_batches_lecture on story_batches for select
  using (couple_id = mon_couple());

drop policy if exists story_batches_creation on story_batches;
create policy story_batches_creation on story_batches for insert
  with check (author_id = auth.uid() and couple_id = mon_couple());

drop policy if exists story_batches_maj on story_batches;
create policy story_batches_maj on story_batches for update
  using (author_id = auth.uid())
  with check (author_id = auth.uid() and couple_id = mon_couple());

-- Moments : le couple lit ; seul·e l'auteur·e crée et supprime. Pas d'update.
drop policy if exists story_moments_lecture on story_moments;
create policy story_moments_lecture on story_moments for select
  using (couple_id = mon_couple());

drop policy if exists story_moments_creation on story_moments;
create policy story_moments_creation on story_moments for insert
  with check (
    author_id = auth.uid() and couple_id = mon_couple()
    and (batch_id is null or exists (
      select 1 from story_batches b where b.id = batch_id and b.author_id = auth.uid()
    ))
  );

drop policy if exists story_moments_suppression on story_moments;
create policy story_moments_suppression on story_moments for delete
  using (author_id = auth.uid());

-- Vues : seul·e le/la partenaire de l'auteur·e marque « vu », pour soi.
drop policy if exists story_views_lecture on story_views;
create policy story_views_lecture on story_views for select
  using (couple_id = mon_couple());

drop policy if exists story_views_creation on story_views;
create policy story_views_creation on story_views for insert
  with check (
    viewer_id = auth.uid() and couple_id = mon_couple()
    and exists (
      select 1 from story_moments m
      where m.id = moment_id and m.author_id <> auth.uid() and m.couple_id = mon_couple()
    )
  );

-- Réactions : le/la partenaire uniquement, en son nom.
drop policy if exists story_reactions_lecture on story_reactions;
create policy story_reactions_lecture on story_reactions for select
  using (couple_id = mon_couple());

drop policy if exists story_reactions_creation on story_reactions;
create policy story_reactions_creation on story_reactions for insert
  with check (
    user_id = auth.uid() and couple_id = mon_couple()
    and exists (
      select 1 from story_moments m
      where m.id = moment_id and m.author_id <> auth.uid() and m.couple_id = mon_couple()
    )
  );

drop policy if exists story_reactions_maj on story_reactions;
create policy story_reactions_maj on story_reactions for update
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and couple_id = mon_couple());

drop policy if exists story_reactions_suppression on story_reactions;
create policy story_reactions_suppression on story_reactions for delete
  using (user_id = auth.uid());

-- Mots : le/la partenaire uniquement. Ni modification ni suppression en v1
-- (ils disparaissent avec le moment, par cascade).
drop policy if exists story_replies_lecture on story_replies;
create policy story_replies_lecture on story_replies for select
  using (couple_id = mon_couple());

drop policy if exists story_replies_creation on story_replies;
create policy story_replies_creation on story_replies for insert
  with check (
    author_id = auth.uid() and couple_id = mon_couple()
    and exists (
      select 1 from story_moments m
      where m.id = moment_id and m.author_id <> auth.uid() and m.couple_id = mon_couple()
    )
  );

-- --------------------------------------------------------------- Storage
-- Bucket PRIVÉ : lecture par URL signées uniquement. Ne jamais le rendre public.
-- Chemin : {couple_id}/{author_id}/{moment_id}.jpg

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('stories', 'stories', false, 5 * 1024 * 1024, array['image/jpeg', 'image/webp'])
on conflict (id) do update set public = false;

-- Comparaison en texte (et non cast en uuid) : un nom de dossier mal formé
-- refuse l'accès au lieu de lever une erreur.
drop policy if exists stories_lecture on storage.objects;
create policy stories_lecture on storage.objects for select
  using (bucket_id = 'stories' and (storage.foldername(name))[1] = mon_couple()::text);

drop policy if exists stories_envoi on storage.objects;
create policy stories_envoi on storage.objects for insert
  with check (
    bucket_id = 'stories'
    and (storage.foldername(name))[1] = mon_couple()::text
    and (storage.foldername(name))[2] = auth.uid()::text
  );

-- Nécessaire pour l'upload avec upsert: true (retentatives idempotentes).
drop policy if exists stories_maj on storage.objects;
create policy stories_maj on storage.objects for update
  using (
    bucket_id = 'stories'
    and (storage.foldername(name))[1] = mon_couple()::text
    and (storage.foldername(name))[2] = auth.uid()::text
  )
  with check (
    bucket_id = 'stories'
    and (storage.foldername(name))[1] = mon_couple()::text
    and (storage.foldername(name))[2] = auth.uid()::text
  );

drop policy if exists stories_suppression on storage.objects;
create policy stories_suppression on storage.objects for delete
  using (
    bucket_id = 'stories'
    and (storage.foldername(name))[1] = mon_couple()::text
    and (storage.foldername(name))[2] = auth.uid()::text
  );

-- ------------------------------------------------------------ temps réel
-- Les DELETE ne transportent que la clé primaire (RLS) : le client filtre
-- sur les id connus.

do $$
declare
  t text;
begin
  foreach t in array array['story_moments', 'story_views', 'story_reactions', 'story_replies'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table %I', t);
    end if;
  end loop;
end $$;
