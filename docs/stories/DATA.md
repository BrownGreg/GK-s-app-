# Moments : données, sécurité, notifications

> Le SQL ci-dessous est une **base à adapter**. Les noms `public.couples`, `public.couple_members` et `public.is_couple_member(uuid)` sont des hypothèses : remplace-les par ce qui existe dans le repo (étape 0). Si aucun helper d'appartenance n'existe, crée `is_couple_member`, comme ci-dessous.

## 1. Tables

```sql
-- Helper d'appartenance (à créer seulement s'il n'existe pas déjà sous un autre nom)
create or replace function public.is_couple_member(cid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.couple_members m where m.couple_id = cid and m.user_id = auth.uid());
$$;

-- Un lot = un appui sur « Partager » ; il sert à n'envoyer qu'une notification
create table if not exists public.story_batches (
  id             uuid primary key,                 -- généré côté client (idempotence)
  couple_id      uuid not null references public.couples(id) on delete cascade,
  author_id      uuid not null references auth.users(id) on delete cascade,
  expected_count smallint not null check (expected_count between 1 and 10),
  status         text not null default 'uploading' check (status in ('uploading','complete','cancelled')),
  created_at     timestamptz not null default now(),
  completed_at   timestamptz,
  notified_at    timestamptz
);

create table if not exists public.story_moments (
  id            uuid primary key,                  -- généré côté client (idempotence des retentatives)
  couple_id     uuid not null references public.couples(id) on delete cascade,
  author_id     uuid not null references auth.users(id) on delete cascade,
  batch_id      uuid references public.story_batches(id) on delete set null,
  storage_path  text not null unique,              -- {couple_id}/{author_id}/{id}.jpg
  width         int not null,
  height        int not null,
  caption       text check (char_length(caption) <= 80),
  taken_at      timestamptz not null,
  posted_at     timestamptz not null default now(),
  local_day     date not null,                     -- jour local de l'auteur à la publication
  position      smallint not null default 0        -- ordre dans le lot
);
create index if not exists story_moments_feed_idx on public.story_moments (couple_id, posted_at desc);
create index if not exists story_moments_day_idx  on public.story_moments (couple_id, local_day);

create table if not exists public.story_views (
  moment_id uuid not null references public.story_moments(id) on delete cascade,
  viewer_id uuid not null references auth.users(id) on delete cascade,
  seen_at   timestamptz not null default now(),
  primary key (moment_id, viewer_id)
);

create table if not exists public.story_reactions (
  moment_id  uuid not null references public.story_moments(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  emoji      text not null,                        -- même liste que le message du jour (contrôle côté app)
  updated_at timestamptz not null default now(),
  primary key (moment_id, user_id)
);

create table if not exists public.story_replies (
  id         uuid primary key,
  moment_id  uuid not null references public.story_moments(id) on delete cascade,
  author_id  uuid not null references auth.users(id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 280),
  created_at timestamptz not null default now()
);
create index if not exists story_replies_moment_idx on public.story_replies (moment_id, created_at);
```

**Visibilité 24 h :** rien n'est supprimé. Le fil filtre sur `posted_at > now() - interval '24 hours'`, et l'archive interroge `local_day`. Les deux requêtes utilisent les index ci-dessus.

**Requête du fil** (un seul aller-retour, vues et réactions incluses) :

```sql
select m.*,
  exists (select 1 from story_views v where v.moment_id = m.id and v.viewer_id <> m.author_id) as seen_by_partner,
  (select v.seen_at from story_views v where v.moment_id = m.id and v.viewer_id <> m.author_id) as seen_at
from story_moments m
where m.couple_id = :couple and m.posted_at > now() - interval '24 hours'
order by m.author_id, m.posted_at, m.position;
```
Côté client, fais-la passer par le SDK (`select('*, story_views(*), story_reactions(*), story_replies(*)')`).

## 2. RLS

```sql
alter table public.story_batches   enable row level security;
alter table public.story_moments   enable row level security;
alter table public.story_views     enable row level security;
alter table public.story_reactions enable row level security;
alter table public.story_replies   enable row level security;

-- Lots : chacun gère les siens ; le couple les lit
create policy sb_select on public.story_batches for select using (public.is_couple_member(couple_id));
create policy sb_insert on public.story_batches for insert with check (author_id = auth.uid() and public.is_couple_member(couple_id));
create policy sb_update on public.story_batches for update using (author_id = auth.uid()) with check (author_id = auth.uid());

-- Moments : le couple lit ; seul l'auteur crée et supprime ; pas d'update hors légende
create policy sm_select on public.story_moments for select using (public.is_couple_member(couple_id));
create policy sm_insert on public.story_moments for insert with check (author_id = auth.uid() and public.is_couple_member(couple_id));
create policy sm_delete on public.story_moments for delete using (author_id = auth.uid());

-- Vues : seul le partenaire de l'auteur peut marquer « vu », pour lui-même
create policy sv_select on public.story_views for select using (
  exists (select 1 from story_moments m where m.id = moment_id and public.is_couple_member(m.couple_id)));
create policy sv_insert on public.story_views for insert with check (
  viewer_id = auth.uid() and exists (
    select 1 from story_moments m where m.id = moment_id and m.author_id <> auth.uid() and public.is_couple_member(m.couple_id)));

-- Réactions et mots : le partenaire uniquement, en son nom
create policy sr_select on public.story_reactions for select using (
  exists (select 1 from story_moments m where m.id = moment_id and public.is_couple_member(m.couple_id)));
create policy sr_write on public.story_reactions for all using (user_id = auth.uid()) with check (
  user_id = auth.uid() and exists (
    select 1 from story_moments m where m.id = moment_id and m.author_id <> auth.uid() and public.is_couple_member(m.couple_id)));

create policy sp_select on public.story_replies for select using (
  exists (select 1 from story_moments m where m.id = moment_id and public.is_couple_member(m.couple_id)));
create policy sp_insert on public.story_replies for insert with check (
  author_id = auth.uid() and exists (
    select 1 from story_moments m where m.id = moment_id and m.author_id <> auth.uid() and public.is_couple_member(m.couple_id)));
```

Les **tests RLS** sont obligatoires (ACCEPTANCE §6). On vérifie au minimum :
- un utilisateur hors du couple ne lit rien ;
- l'auteur ne peut pas marquer son propre moment comme vu ;
- le partenaire ne peut pas supprimer un moment qui n'est pas le sien.

## 3. Storage

- Bucket **privé** `stories`. Chemin d'un fichier : `{couple_id}/{author_id}/{moment_id}.jpg`.
- Accès en lecture par **URL signées** (durée 1 h), régénérées au besoin. Ne mets jamais le bucket en public.

```sql
insert into storage.buckets (id, name, public) values ('stories', 'stories', false) on conflict do nothing;

create policy st_read on storage.objects for select using (
  bucket_id = 'stories' and public.is_couple_member(((storage.foldername(name))[1])::uuid));
create policy st_insert on storage.objects for insert with check (
  bucket_id = 'stories'
  and public.is_couple_member(((storage.foldername(name))[1])::uuid)
  and (storage.foldername(name))[2] = auth.uid()::text);
create policy st_delete on storage.objects for delete using (
  bucket_id = 'stories' and (storage.foldername(name))[2] = auth.uid()::text);
```

**Suppression d'un moment :** supprime d'abord la ligne (les vues, réactions et mots suivent par cascade), puis l'objet Storage. Si la suppression de l'objet échoue, on la retente plus tard. Un fichier orphelin reste invisible, puisque l'interface ne l'affiche pas sans sa ligne.

**Ordre d'envoi d'un moment** (idempotent) :
1. Upload de l'objet avec `upsert: true`, sur le chemin déterministe.
2. `insert` de la ligne `story_moments` avec `id` = id client. En cas de conflit sur la clé primaire, l'opération est considérée comme réussie.
3. Quand le nombre de moments du lot atteint `expected_count` (en ignorant les moments retirés après un échec définitif), passer le lot à `status = 'complete'` et `completed_at = now()`.

## 4. Realtime

Abonne-toi, filtré par `couple_id`, à `story_moments` (INSERT, DELETE) et à `story_views` (INSERT). `story_reactions` et `story_replies` n'ont pas de colonne `couple_id` : soit tu en ajoutes une (dénormalisation, recommandée), soit tu reçois tout et tu filtres côté client sur les `moment_id` connus. Ajoute les tables à la publication `supabase_realtime`.

## 5. Notifications (une par lot)

1. Si le repo a déjà une infrastructure Web Push (table d'abonnements, clés VAPID, Edge Function), **réutilise-la**. Sinon, crée :
   - une table `push_subscriptions (user_id, endpoint unique, p256dh, auth, created_at)` avec une RLS « chacun ses abonnements » ;
   - les clés VAPID dans les secrets Supabase ;
   - la demande de permission depuis un **geste utilisateur** (le réglage Notifications du Profil). Sur iPhone, Web Push ne marche que dans l'app installée sur l'écran d'accueil, à partir d'iOS 16.4.
2. **Déclencheur** : un Database Webhook (ou un trigger `pg_net`) sur `UPDATE story_batches` quand `status` passe à `complete` appelle l'Edge Function `story-notify`.
3. Dans `story-notify` :
   - Si `notified_at` d'un autre lot du même auteur date de moins de 30 min, mettre `notified_at` à jour sans envoyer, puis sortir.
   - Si le partenaire a coupé les notifications de moments, sortir.
   - Sinon, envoyer au partenaire `{ title: "Nos envies", body: "<Prénom> a partagé N moments", tag: "moments-<author_id>", data: { url: "/?moments=<author_id>" } }`. Le texte est dans la langue du destinataire (I18N `push.moments.*`). Le `tag` remplace une notification encore affichée au lieu de l'empiler.
   - Mettre `notified_at = now()`.
4. Service worker : `notificationclick` focalise l'app et ouvre la visionneuse sur la story de l'auteur (paramètre `moments`).

## 6. Mode local (sans Supabase)

Suis le motif existant de la couche de données. Recommandation : un adaptateur `IndexedDB` minimal (blobs + métadonnées), qui permet de développer et de tester l'interface sur un seul appareil sans Supabase. Le « vu », les réactions et les notifications y sont simulés ou inactifs. Si l'architecture actuelle rend cela coûteux, masque les points d'entrée en mode local et dis-le-moi.
