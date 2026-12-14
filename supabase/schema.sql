-- Nos envies — schéma complet.
-- À coller dans l'éditeur SQL de Supabase, en une seule fois.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------- couples

create table if not exists couples (
  id              uuid primary key default gen_random_uuid(),
  code_invitation text unique not null,
  phrase_perso    text default '',
  cree_le         timestamptz default now()
);

-- ---------------------------------------------------------------- profils

create table if not exists profils (
  id                uuid primary key references auth.users on delete cascade,
  prenom            text not null,
  avatar_url        text,
  humeur            text, -- id d'une humeur (prédéfinie ou perso), visible par le/la partenaire.
  humeur_le         date,
  humeur_image_url  text, -- photo ou GIF facultatif associé à l'humeur du jour.
  message_jour      text, -- obsolète : remplacé par la table messages_jour (historique).
  message_jour_le   date,
  points            integer not null default 0, -- quêtes (requêtes) validées ; ce qu'ils débloquent reste à définir (V3).
  couple_id         uuid references couples on delete set null,
  cree_le           timestamptz default now()
);

-- Si la table existait déjà avant l'ajout de la photo de profil.
alter table profils add column if not exists avatar_url text;

-- Si la table existait déjà avant l'ajout de l'humeur du jour.
alter table profils add column if not exists humeur text;
alter table profils add column if not exists humeur_le date;

-- Si la table existait déjà avant l'ajout du message du jour.
alter table profils add column if not exists message_jour text;
alter table profils add column if not exists message_jour_le date;

-- Si la table existait déjà avant l'ajout de la photo/GIF sur l'humeur.
alter table profils add column if not exists humeur_image_url text;

-- Si la table existait déjà avant le système de points.
alter table profils add column if not exists points integer not null default 0;

-- ------------------------------------------------------------ humeurs perso
-- Humeurs personnalisées (libellé + couleur choisis par l'un des deux),
-- partagées entre les deux membres du couple au même titre que le reste.

create table if not exists humeurs_perso (
  id        uuid primary key default gen_random_uuid(),
  couple_id uuid not null references couples on delete cascade,
  label     text not null,
  couleur   text not null,
  cree_le   timestamptz default now()
);

create index if not exists humeurs_perso_couple_idx on humeurs_perso (couple_id);

-- ------------------------------------------------------------------ items

create table if not exists items (
  id           uuid primary key default gen_random_uuid(),
  couple_id    uuid not null references couples on delete cascade,
  cree_par     uuid references profils on delete set null,
  titre        text not null,
  description  text default '',
  type         text not null default 'activite'
               check (type in ('lieu', 'activite', 'resto', 'cafe', 'bar', 'nourriture', 'media', 'objet', 'autre')),
  -- Sortie à deux (avec lieu/planification) ou souhait personnel (nourriture,
  -- média, objet à acheter…) : deux onglets séparés dans l'app.
  wishlist     boolean not null default false,
  tags         text[] default '{}',
  fait         boolean not null default false,
  date_faite   date,
  date_prevue  timestamptz,
  date_fin     timestamptz, -- facultative : pour les envies sur plusieurs jours (ex. week-end).
  -- Avis par personne : { "<profil_id>": { "note": 1-5, "commentaire": "..." } }.
  -- Une seule colonne note/commentaire aurait été écrasée par le dernier qui la modifie.
  avis         jsonb not null default '{}'::jsonb,
  photos       text[] default '{}',
  -- Likes par photo : { "<url>": ["<profil_id>", ...] }.
  photo_likes  jsonb not null default '{}'::jsonb,
  -- Nullables : une envie peut se vivre à la maison, sans coordonnées.
  lat          double precision,
  lng          double precision,
  place_id     text,
  adresse      text,
  cree_le      timestamptz default now()
);

create index if not exists items_couple_idx on items (couple_id, fait, cree_le desc);

-- Si la table existait déjà avant l'ajout des types café/bar/wishlist.
alter table items drop constraint if exists items_type_check;
alter table items add constraint items_type_check
  check (type in ('lieu', 'activite', 'resto', 'cafe', 'bar', 'nourriture', 'media', 'objet', 'autre'));

-- Si la table existait déjà avant l'ajout de la planification.
alter table items add column if not exists date_prevue timestamptz;

-- Si la table existait déjà avant l'ajout de l'onglet wishlist.
alter table items add column if not exists wishlist boolean not null default false;

-- Si la table existait déjà avant l'ajout de la date de fin optionnelle.
alter table items add column if not exists date_fin timestamptz;

-- Si la table existait déjà avant les likes sur les photos.
alter table items add column if not exists photo_likes jsonb not null default '{}'::jsonb;

-- Si la table existait déjà avant le passage à l'avis par personne : on
-- migre note/commentaire (attribués à qui a créé l'envie, faute de mieux
-- puisqu'ils n'étaient pas suivis par personne) puis on supprime les
-- anciennes colonnes partagées.
alter table items add column if not exists avis jsonb not null default '{}'::jsonb;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_name = 'items' and column_name = 'note'
  ) then
    update items set avis = avis || jsonb_build_object(
      cree_par::text, jsonb_build_object('note', note, 'commentaire', commentaire)
    )
    where cree_par is not null and (note is not null or coalesce(commentaire, '') <> '');
    alter table items drop column note;
    alter table items drop column commentaire;
  end if;
end $$;

-- La wishlist est devenue une vraie liste de cadeaux (wishlist_articles,
-- ci-dessous) : les anciens souhaits stockés dans items rejoignent l'onglet
-- À faire, sans date précise. Rejouable sans risque : plus rien n'écrit
-- wishlist = true dans items.
update items set wishlist = false, date_prevue = null, date_fin = null where wishlist = true;

-- ------------------------------------------------------------- wishlist
-- Vraie liste de souhaits : chaque article appartient à qui l'a ajouté
-- (cree_par), avec une image, un prix et un lien facultatifs. L'autre peut
-- le réserver (reserve_par) pour l'offrir ; l'app ne montre jamais cette
-- réservation au/à la propriétaire (masquage côté client uniquement), qui
-- marque l'article « reçu » une fois offert.

create table if not exists wishlist_articles (
  id          uuid primary key default gen_random_uuid(),
  couple_id   uuid not null references couples on delete cascade,
  cree_par    uuid not null default auth.uid() references profils on delete cascade,
  titre       text not null,
  notes       text default '',
  lien        text,
  prix        numeric(10, 2) check (prix is null or prix >= 0),
  image_url   text,
  reserve_par uuid references profils on delete set null,
  recu        boolean not null default false,
  cree_le     timestamptz default now()
);

create index if not exists wishlist_articles_couple_idx on wishlist_articles (couple_id, cree_le desc);

-- ---------------------------------------------------------------- requêtes
-- Demandes texte libre adressées au/à la partenaire (« peux-tu... »), qui
-- peuvent ensuite être transformées en tâche dans l'onglet À faire.

create table if not exists requetes (
  id               uuid primary key default gen_random_uuid(),
  couple_id        uuid not null references couples on delete cascade,
  demande_par      uuid references profils on delete set null,
  texte            text not null,
  -- 'ajoutee' : différée en tâche dans À faire (peut quand même être validée
  -- ensuite). 'validee' : rendue, fait gagner `points` à qui valide — jamais
  -- le/la demandeur·euse lui/elle-même, voir valider_requete().
  statut           text not null default 'ouverte' check (statut in ('ouverte', 'ajoutee', 'validee')),
  valide_par       uuid references profils on delete set null,
  points           integer not null default 1 check (points > 0),
  relance_envoyee  boolean not null default false,
  cree_le          timestamptz default now()
);

create index if not exists requetes_couple_idx on requetes (couple_id, cree_le desc);

-- Si la table existait déjà avant le système de points.
alter table requetes drop constraint if exists requetes_statut_check;
alter table requetes add constraint requetes_statut_check
  check (statut in ('ouverte', 'ajoutee', 'validee'));
alter table requetes add column if not exists valide_par uuid references profils on delete set null;
alter table requetes add column if not exists points integer not null default 1;
alter table requetes drop constraint if exists requetes_points_check;
alter table requetes add constraint requetes_points_check check (points > 0);
alter table requetes add column if not exists relance_envoyee boolean not null default false;

-- ---------------------------------------------------------------- boutique
-- Chacun·e tient sa propre boutique de récompenses (prix en points, photo
-- facultative) ; le/la partenaire y puise avec les points gagnés en validant
-- des requêtes. L'achat est encore à sens unique : les points sont dépensés,
-- rien n'est automatiquement « livré » — c'est à la personne de tenir sa
-- promesse, l'app ne fait que suivre le compteur et l'historique.

create table if not exists boutique_articles (
  id           uuid primary key default gen_random_uuid(),
  couple_id    uuid not null references couples on delete cascade,
  proprietaire uuid not null references profils on delete cascade,
  titre        text not null,
  description  text default '',
  prix         integer not null check (prix > 0 and prix <= 99),
  -- Visuel facultatif : une photo (image_url), une couleur de vignette
  -- (visuel_couleur), ou aucun des deux (vignette neutre + initiale).
  visuel_type    text not null default 'aucun' check (visuel_type in ('photo', 'couleur', 'aucun')),
  visuel_couleur text,
  image_url      text,
  -- Répétable : achetable plusieurs fois. Sinon, démis de la vente après
  -- un seul achat (actif passe à false automatiquement, voir acheter_article).
  repetable    boolean not null default true,
  actif        boolean not null default true,
  cree_le      timestamptz default now()
);

create index if not exists boutique_articles_couple_idx on boutique_articles (couple_id);

-- Si la table existait déjà avant le cycle de vie complet des achats.
alter table boutique_articles add column if not exists visuel_type text not null default 'aucun';
alter table boutique_articles drop constraint if exists boutique_articles_visuel_type_check;
alter table boutique_articles add constraint boutique_articles_visuel_type_check
  check (visuel_type in ('photo', 'couleur', 'aucun'));
alter table boutique_articles add column if not exists visuel_couleur text;
alter table boutique_articles add column if not exists repetable boolean not null default true;
alter table boutique_articles drop constraint if exists boutique_articles_prix_check;
alter table boutique_articles add constraint boutique_articles_prix_check check (prix > 0 and prix <= 99);

create table if not exists boutique_achats (
  id         uuid primary key default gen_random_uuid(),
  couple_id  uuid not null references couples on delete cascade,
  article_id uuid references boutique_articles on delete set null,
  acheteur   uuid not null references profils on delete cascade,
  -- Snapshot complet au moment de l'achat : l'article peut être modifié,
  -- masqué ou retiré ensuite sans que l'historique ne change de sens.
  vendeur        uuid references profils on delete set null,
  titre          text not null,
  prix           integer not null,
  visuel_type    text not null default 'aucun',
  visuel_couleur text,
  image_url      text,
  -- Cycle de vie : ready (achetée) → claimed (réclamée par qui a acheté)
  -- → honored (confirmée par qui vend). Voir reclamer_achat/honorer_achat.
  statut     text not null default 'ready' check (statut in ('ready', 'claimed', 'honored')),
  reclame_le timestamptz,
  honore_le  timestamptz,
  cree_le    timestamptz default now()
);

create index if not exists boutique_achats_couple_idx on boutique_achats (couple_id, cree_le desc);

-- Si la table existait déjà avant le cycle de vie complet des achats.
alter table boutique_achats add column if not exists vendeur uuid references profils on delete set null;
alter table boutique_achats add column if not exists visuel_type text not null default 'aucun';
alter table boutique_achats add column if not exists visuel_couleur text;
alter table boutique_achats add column if not exists statut text not null default 'ready';
alter table boutique_achats drop constraint if exists boutique_achats_statut_check;
alter table boutique_achats add constraint boutique_achats_statut_check
  check (statut in ('ready', 'claimed', 'honored'));
alter table boutique_achats add column if not exists reclame_le timestamptz;
alter table boutique_achats add column if not exists honore_le timestamptz;

-- ------------------------------------------------------- journal de points

create table if not exists points_transactions (
  id        uuid primary key default gen_random_uuid(),
  couple_id uuid not null references couples on delete cascade,
  profil_id uuid not null references profils on delete cascade,
  delta     integer not null,
  raison    text not null check (raison in ('demande_faite', 'achat', 'remboursement')),
  ref_id    uuid,
  cree_le   timestamptz default now()
);

create index if not exists points_transactions_profil_idx on points_transactions (profil_id, cree_le desc);

-- Le couple_id est déduit du profil : le client n'a pas à l'envoyer.
create or replace function mon_couple()
returns uuid
language sql
stable
security definer
set search_path = public
as $$ select couple_id from profils where id = auth.uid() $$;

create or replace function remplir_couple()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.couple_id is null then new.couple_id := mon_couple(); end if;
  return new;
end $$;

-- Seul le/la destinataire d'une requête peut la valider (jamais soi-même) :
-- crédite ses points et journalise, atomiquement.
create or replace function valider_requete(id_requete uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_requete requetes%rowtype;
begin
  select * into v_requete from requetes where id = id_requete;
  if not found then
    raise exception 'requête introuvable';
  end if;
  if v_requete.couple_id <> mon_couple() then
    raise exception 'requête hors de votre couple';
  end if;
  if v_requete.statut <> 'ouverte' then
    raise exception 'requête déjà traitée';
  end if;
  if v_requete.demande_par = auth.uid() then
    raise exception 'validation de sa propre demande interdite';
  end if;

  update requetes set statut = 'validee', valide_par = auth.uid() where id = id_requete;
  update profils set points = points + v_requete.points where id = auth.uid();
  insert into points_transactions (couple_id, profil_id, delta, raison, ref_id)
  values (v_requete.couple_id, auth.uid(), v_requete.points, 'demande_faite', v_requete.id);
end $$;

-- Achat atomique : vérifie l'article, verrouille la ligne de solde de
-- l'acheteur (select ... for update — bloque un second appel concurrent le
-- temps que le premier commit, donc un double-tap ne débite jamais deux
-- fois), décrémente, journalise et snapshote l'article, le tout dans la
-- même transaction. security definer parce que le solde (toujours le sien,
-- jamais celui d'un tiers) et boutique_achats ne doivent être modifiables
-- que par ce chemin contrôlé.
create or replace function acheter_article(id_article uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_article boutique_articles%rowtype;
  v_points  integer;
begin
  select * into v_article from boutique_articles where id = id_article and actif = true;
  if not found then
    raise exception 'article introuvable';
  end if;
  if v_article.couple_id <> mon_couple() then
    raise exception 'article hors de votre couple';
  end if;
  if v_article.proprietaire = auth.uid() then
    raise exception 'achat de son propre article interdit';
  end if;

  select points into v_points from profils where id = auth.uid() for update;
  if v_points < v_article.prix then
    raise exception 'points insuffisants';
  end if;

  update profils set points = points - v_article.prix where id = auth.uid();
  insert into points_transactions (couple_id, profil_id, delta, raison, ref_id)
  values (v_article.couple_id, auth.uid(), -v_article.prix, 'achat', v_article.id);

  insert into boutique_achats (
    couple_id, article_id, acheteur, vendeur, titre, prix, visuel_type, visuel_couleur, image_url
  )
  values (
    v_article.couple_id, v_article.id, auth.uid(), v_article.proprietaire,
    v_article.titre, v_article.prix, v_article.visuel_type, v_article.visuel_couleur, v_article.image_url
  );

  if not v_article.repetable then
    update boutique_articles set actif = false where id = v_article.id;
  end if;
end $$;

-- Seul·e l'acheteur·euse peut réclamer son bon, et seulement s'il est prêt.
create or replace function reclamer_achat(id_achat uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_achat boutique_achats%rowtype;
begin
  select * into v_achat from boutique_achats where id = id_achat;
  if not found or v_achat.acheteur <> auth.uid() then
    raise exception 'achat introuvable';
  end if;
  if v_achat.statut <> 'ready' then
    raise exception 'achat déjà réclamé';
  end if;
  update boutique_achats set statut = 'claimed', reclame_le = now() where id = id_achat;
end $$;

-- Seul·e qui vend peut confirmer avoir honoré le bon, et seulement une fois réclamé.
create or replace function honorer_achat(id_achat uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_achat boutique_achats%rowtype;
begin
  select * into v_achat from boutique_achats where id = id_achat;
  if not found or v_achat.vendeur <> auth.uid() then
    raise exception 'achat introuvable';
  end if;
  if v_achat.statut <> 'claimed' then
    raise exception 'achat pas encore réclamé';
  end if;
  update boutique_achats set statut = 'honored', honore_le = now() where id = id_achat;
end $$;

drop trigger if exists items_remplir_couple on items;
create trigger items_remplir_couple before insert on items
for each row execute function remplir_couple();

drop trigger if exists requetes_remplir_couple on requetes;
create trigger requetes_remplir_couple before insert on requetes
for each row execute function remplir_couple();

drop trigger if exists humeurs_perso_remplir_couple on humeurs_perso;
create trigger humeurs_perso_remplir_couple before insert on humeurs_perso
for each row execute function remplir_couple();

drop trigger if exists wishlist_articles_remplir_couple on wishlist_articles;
create trigger wishlist_articles_remplir_couple before insert on wishlist_articles
for each row execute function remplir_couple();

drop trigger if exists boutique_articles_remplir_couple on boutique_articles;
create trigger boutique_articles_remplir_couple before insert on boutique_articles
for each row execute function remplir_couple();

-- ------------------------------------------------------- règles de partage

alter table couples           enable row level security;
alter table profils           enable row level security;
alter table items             enable row level security;
alter table requetes          enable row level security;
alter table boutique_articles enable row level security;
alter table boutique_achats   enable row level security;
alter table points_transactions enable row level security;
alter table humeurs_perso     enable row level security;
alter table wishlist_articles enable row level security;

drop policy if exists couples_lecture on couples;
create policy couples_lecture on couples for select
  using (true);  -- lecture nécessaire pour retrouver un couple par son code

drop policy if exists couples_creation on couples;
create policy couples_creation on couples for insert
  with check (auth.uid() is not null);

drop policy if exists couples_maj on couples;
create policy couples_maj on couples for update
  using (id = mon_couple());

drop policy if exists profils_lecture on profils;
create policy profils_lecture on profils for select
  using (id = auth.uid() or couple_id = mon_couple());

drop policy if exists profils_ecriture on profils;
create policy profils_ecriture on profils for insert
  with check (id = auth.uid());

drop policy if exists profils_maj on profils;
create policy profils_maj on profils for update
  using (id = auth.uid());

-- Toute la logique de partage tient dans ces quatre règles.
drop policy if exists items_lecture on items;
create policy items_lecture on items for select using (couple_id = mon_couple());

drop policy if exists items_creation on items;
create policy items_creation on items for insert with check (couple_id = mon_couple());

drop policy if exists items_maj on items;
create policy items_maj on items for update using (couple_id = mon_couple());

drop policy if exists items_suppression on items;
create policy items_suppression on items for delete using (couple_id = mon_couple());

drop policy if exists requetes_lecture on requetes;
create policy requetes_lecture on requetes for select using (couple_id = mon_couple());

drop policy if exists requetes_creation on requetes;
create policy requetes_creation on requetes for insert with check (couple_id = mon_couple());

-- La validation (statut -> 'validee', crédit de points) ne passe que par
-- valider_requete() (security definer, donc hors RLS) : un update direct
-- du client ne peut jamais poser ce statut, ce qui empêche de valider sa
-- propre demande en contournant la fonction.
drop policy if exists requetes_maj on requetes;
create policy requetes_maj on requetes for update
  using (couple_id = mon_couple())
  with check (couple_id = mon_couple() and statut <> 'validee');

drop policy if exists requetes_suppression on requetes;
create policy requetes_suppression on requetes for delete using (couple_id = mon_couple());

drop policy if exists humeurs_perso_lecture on humeurs_perso;
create policy humeurs_perso_lecture on humeurs_perso for select using (couple_id = mon_couple());

drop policy if exists humeurs_perso_creation on humeurs_perso;
create policy humeurs_perso_creation on humeurs_perso for insert with check (couple_id = mon_couple());

drop policy if exists humeurs_perso_suppression on humeurs_perso;
create policy humeurs_perso_suppression on humeurs_perso for delete using (couple_id = mon_couple());

drop policy if exists wishlist_articles_lecture on wishlist_articles;
create policy wishlist_articles_lecture on wishlist_articles for select using (couple_id = mon_couple());

drop policy if exists wishlist_articles_creation on wishlist_articles;
create policy wishlist_articles_creation on wishlist_articles for insert
  with check (couple_id = mon_couple() and cree_par = auth.uid());

-- Les deux peuvent modifier : la/le propriétaire édite son article, l'autre
-- pose ou retire sa réservation.
drop policy if exists wishlist_articles_maj on wishlist_articles;
create policy wishlist_articles_maj on wishlist_articles for update
  using (couple_id = mon_couple())
  with check (couple_id = mon_couple());

drop policy if exists wishlist_articles_suppression on wishlist_articles;
create policy wishlist_articles_suppression on wishlist_articles for delete
  using (couple_id = mon_couple() and cree_par = auth.uid());

drop policy if exists boutique_articles_lecture on boutique_articles;
create policy boutique_articles_lecture on boutique_articles for select using (couple_id = mon_couple());

drop policy if exists boutique_articles_creation on boutique_articles;
create policy boutique_articles_creation on boutique_articles for insert
  with check (couple_id = mon_couple() and proprietaire = auth.uid());

drop policy if exists boutique_articles_maj on boutique_articles;
create policy boutique_articles_maj on boutique_articles for update using (proprietaire = auth.uid());

drop policy if exists boutique_articles_suppression on boutique_articles;
create policy boutique_articles_suppression on boutique_articles for delete using (proprietaire = auth.uid());

-- Pas de policy insert/update : seules les fonctions acheter_article/
-- reclamer_achat/honorer_achat (security definer) écrivent ici.
drop policy if exists boutique_achats_lecture on boutique_achats;
create policy boutique_achats_lecture on boutique_achats for select using (couple_id = mon_couple());

-- Pas de policy insert : seule valider_requete (security definer) écrit ici.
drop policy if exists points_transactions_lecture on points_transactions;
create policy points_transactions_lecture on points_transactions for select using (couple_id = mon_couple());

-- --------------------------------------------------------------- capsules
-- Capsule temporelle : un message adressé au/à la partenaire, illisible
-- avant `ouvre_le`. Le verrou est tenu ici, côté serveur (RLS + now() de la
-- base) : changer l'heure du téléphone ne débloque rien, et le texte d'une
-- capsule scellée ne quitte jamais la base pour le/la destinataire.
--
-- Deux modes :
--  - scellée (surprise = false) : le/la destinataire voit qu'une capsule
--    l'attend et sa date d'ouverture, mais pas le texte (capsules_scellees()) ;
--  - surprise (surprise = true) : il/elle ne sait même pas qu'elle existe
--    avant la date.

create table if not exists capsules (
  id            uuid primary key default gen_random_uuid(),
  couple_id     uuid not null references couples on delete cascade,
  auteur        uuid not null default auth.uid() references profils on delete cascade,
  destinataire  uuid not null references profils on delete cascade,
  texte         text not null check (char_length(texte) between 1 and 2000),
  ouvre_le      timestamptz not null,
  surprise      boolean not null default false,
  lue_le        timestamptz,
  cree_le       timestamptz default now()
);

create index if not exists capsules_couple_idx on capsules (couple_id, ouvre_le);

-- Couple et destinataire déduits côté serveur : le client n'envoie que le
-- texte, la date et le mode.
create or replace function preparer_capsule()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.couple_id is null then new.couple_id := mon_couple(); end if;
  if new.destinataire is null then
    select id into new.destinataire from profils
    where couple_id = new.couple_id and id <> auth.uid()
    limit 1;
  end if;
  return new;
end $$;

drop trigger if exists capsules_preparer on capsules;
create trigger capsules_preparer before insert on capsules
for each row execute function preparer_capsule();

-- Ce que le/la destinataire peut savoir d'une capsule encore scellée : qui,
-- quand — jamais le texte. Les capsules surprise n'y figurent pas.
create or replace function capsules_scellees()
returns table (id uuid, auteur uuid, destinataire uuid, ouvre_le timestamptz, cree_le timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select c.id, c.auteur, c.destinataire, c.ouvre_le, c.cree_le
  from capsules c
  where c.destinataire = auth.uid() and c.ouvre_le > now() and not c.surprise
  order by c.ouvre_le
$$;

-- Le/la destinataire marque la capsule comme lue (une seule fois), ce qui
-- permet à l'auteur·e de savoir qu'elle a été ouverte.
create or replace function ouvrir_capsule(id_capsule uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_capsule capsules%rowtype;
begin
  select * into v_capsule from capsules where id = id_capsule;
  if not found or v_capsule.destinataire <> auth.uid() then
    raise exception 'capsule introuvable';
  end if;
  if v_capsule.ouvre_le > now() then
    raise exception 'capsule encore scellée';
  end if;
  update capsules set lue_le = now() where id = id_capsule and lue_le is null;
end $$;

alter table capsules enable row level security;

-- Lecture complète : l'auteur·e toujours, le/la destinataire seulement une
-- fois la date passée.
drop policy if exists capsules_lecture on capsules;
create policy capsules_lecture on capsules for select
  using (
    couple_id = mon_couple()
    and (auteur = auth.uid() or (destinataire = auth.uid() and ouvre_le <= now()))
  );

drop policy if exists capsules_creation on capsules;
create policy capsules_creation on capsules for insert
  with check (
    couple_id = mon_couple()
    and auteur = auth.uid()
    and destinataire <> auth.uid()
    and destinataire in (select id from profils where couple_id = mon_couple())
    and ouvre_le > now()
    and lue_le is null
  );

-- Pas de policy update : le texte et la date sont figés une fois scellés
-- (seule ouvrir_capsule() touche à lue_le). L'auteur·e peut encore retirer
-- sa capsule tant qu'elle n'est pas ouverte, plus après.
drop policy if exists capsules_suppression on capsules;
create policy capsules_suppression on capsules for delete
  using (auteur = auth.uid() and ouvre_le > now());

-- -------------------------------------------------------- messages du jour
-- Un message par personne et par jour (`jour` = date locale de l'auteur·e,
-- envoyée par le client). Chaque écriture du texte est archivée dans
-- messages_jour_versions par un trigger : l'historique ne dépend pas du
-- client et ne peut pas être réécrit (aucune policy d'écriture dessus).
-- On ne peut écrire que le message d'aujourd'hui (± 1 jour pour les
-- fuseaux) : les jours passés restent figés, lisibles depuis le calendrier.

create table if not exists messages_jour (
  id        uuid primary key default gen_random_uuid(),
  couple_id uuid not null references couples on delete cascade,
  auteur    uuid not null default auth.uid() references profils on delete cascade,
  jour      date not null,
  texte     text not null default '' check (char_length(texte) <= 280), -- '' = message retiré
  maj_le    timestamptz not null default now(),
  cree_le   timestamptz default now(),
  unique (auteur, jour)
);

create index if not exists messages_jour_couple_idx on messages_jour (couple_id, jour desc);

create table if not exists messages_jour_versions (
  id         uuid primary key default gen_random_uuid(),
  message_id uuid not null references messages_jour on delete cascade,
  couple_id  uuid not null references couples on delete cascade,
  texte      text not null,
  cree_le    timestamptz not null default now()
);

create index if not exists messages_jour_versions_message_idx on messages_jour_versions (message_id, cree_le);

-- Réaction façon Instagram : une seule par personne et par message (❤️ ou
-- un autre emoji), remplacée si on en choisit une autre.
create table if not exists messages_jour_reactions (
  message_id uuid not null references messages_jour on delete cascade,
  profil_id  uuid not null default auth.uid() references profils on delete cascade,
  couple_id  uuid not null references couples on delete cascade,
  emoji      text not null check (char_length(emoji) between 1 and 16),
  cree_le    timestamptz not null default now(),
  primary key (message_id, profil_id)
);

create or replace function horodater_message_jour()
returns trigger
language plpgsql
as $$
begin
  new.maj_le := now();
  return new;
end $$;

-- security definer : messages_jour_versions n'a aucune policy d'écriture.
create or replace function archiver_message_jour()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' or new.texte is distinct from old.texte then
    insert into messages_jour_versions (message_id, couple_id, texte, cree_le)
    values (new.id, new.couple_id, new.texte, new.maj_le);
  end if;
  return null;
end $$;

drop trigger if exists messages_jour_remplir_couple on messages_jour;
create trigger messages_jour_remplir_couple before insert on messages_jour
for each row execute function remplir_couple();

drop trigger if exists messages_jour_horodater on messages_jour;
create trigger messages_jour_horodater before update on messages_jour
for each row execute function horodater_message_jour();

drop trigger if exists messages_jour_archiver on messages_jour;
create trigger messages_jour_archiver after insert or update on messages_jour
for each row execute function archiver_message_jour();

drop trigger if exists messages_jour_reactions_remplir_couple on messages_jour_reactions;
create trigger messages_jour_reactions_remplir_couple before insert on messages_jour_reactions
for each row execute function remplir_couple();

alter table messages_jour           enable row level security;
alter table messages_jour_versions  enable row level security;
alter table messages_jour_reactions enable row level security;

drop policy if exists messages_jour_lecture on messages_jour;
create policy messages_jour_lecture on messages_jour for select using (couple_id = mon_couple());

drop policy if exists messages_jour_creation on messages_jour;
create policy messages_jour_creation on messages_jour for insert
  with check (
    couple_id = mon_couple() and auteur = auth.uid()
    and jour between current_date - 1 and current_date + 1
  );

drop policy if exists messages_jour_maj on messages_jour;
create policy messages_jour_maj on messages_jour for update
  using (auteur = auth.uid() and jour between current_date - 1 and current_date + 1)
  with check (couple_id = mon_couple() and auteur = auth.uid());

-- Pas de policy delete : retirer son message = texte vide, l'historique reste.

drop policy if exists messages_jour_versions_lecture on messages_jour_versions;
create policy messages_jour_versions_lecture on messages_jour_versions for select using (couple_id = mon_couple());

drop policy if exists messages_jour_reactions_lecture on messages_jour_reactions;
create policy messages_jour_reactions_lecture on messages_jour_reactions for select using (couple_id = mon_couple());

drop policy if exists messages_jour_reactions_creation on messages_jour_reactions;
create policy messages_jour_reactions_creation on messages_jour_reactions for insert
  with check (
    couple_id = mon_couple() and profil_id = auth.uid()
    and message_id in (select id from messages_jour where couple_id = mon_couple())
  );

drop policy if exists messages_jour_reactions_maj on messages_jour_reactions;
create policy messages_jour_reactions_maj on messages_jour_reactions for update
  using (profil_id = auth.uid())
  with check (profil_id = auth.uid() and couple_id = mon_couple());

drop policy if exists messages_jour_reactions_suppression on messages_jour_reactions;
create policy messages_jour_reactions_suppression on messages_jour_reactions for delete
  using (profil_id = auth.uid());

-- Reprise des messages écrits avant l'historique (colonnes profils.message_jour,
-- désormais inutilisées par l'app). Rejouable : ne réécrit rien d'existant.
insert into messages_jour (couple_id, auteur, jour, texte)
select couple_id, id, message_jour_le, message_jour
from profils
where couple_id is not null and message_jour_le is not null and coalesce(message_jour, '') <> ''
on conflict (auteur, jour) do nothing;

-- --------------------------------------------------------------- temps réel

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'items'
  ) then
    alter publication supabase_realtime add table items;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'requetes'
  ) then
    alter publication supabase_realtime add table requetes;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'capsules'
  ) then
    alter publication supabase_realtime add table capsules;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'wishlist_articles'
  ) then
    alter publication supabase_realtime add table wishlist_articles;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages_jour'
  ) then
    alter publication supabase_realtime add table messages_jour;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages_jour_reactions'
  ) then
    alter publication supabase_realtime add table messages_jour_reactions;
  end if;
end $$;

-- ------------------------------------------------------ notifications push
-- L'app appelle l'Edge Function `notifier-partenaire` juste après chaque
-- action (pas de déclencheur SQL ici : plus simple, et le client sait déjà
-- précisément qui a fait quoi, pas besoin de deviner depuis un diff de ligne).

create table if not exists push_subscriptions (
  id        uuid primary key default gen_random_uuid(),
  profil_id uuid not null references profils on delete cascade,
  endpoint  text not null unique,
  p256dh    text not null,
  auth      text not null,
  cree_le   timestamptz default now()
);

alter table push_subscriptions enable row level security;

drop policy if exists push_subscriptions_lecture on push_subscriptions;
create policy push_subscriptions_lecture on push_subscriptions for select
  using (profil_id = auth.uid());

drop policy if exists push_subscriptions_ecriture on push_subscriptions;
create policy push_subscriptions_ecriture on push_subscriptions for insert
  with check (profil_id = auth.uid());

drop policy if exists push_subscriptions_maj on push_subscriptions;
create policy push_subscriptions_maj on push_subscriptions for update
  using (profil_id = auth.uid());

drop policy if exists push_subscriptions_suppression on push_subscriptions;
create policy push_subscriptions_suppression on push_subscriptions for delete
  using (profil_id = auth.uid());

-- ------------------------------------------------------------------ photos
-- Créer ensuite un bucket public nommé « photos » dans Storage,
-- puis appliquer ces deux règles :

insert into storage.buckets (id, name, public)
values ('photos', 'photos', true)
on conflict (id) do nothing;

drop policy if exists photos_lecture on storage.objects;
create policy photos_lecture on storage.objects for select
  using (bucket_id = 'photos');

drop policy if exists photos_envoi on storage.objects;
create policy photos_envoi on storage.objects for insert
  with check (bucket_id = 'photos' and auth.uid() is not null);

-- Nécessaire pour l'avatar : même chemin réécrit à chaque changement de photo.
drop policy if exists photos_maj on storage.objects;
create policy photos_maj on storage.objects for update
  using (bucket_id = 'photos' and auth.uid() is not null);

-- ================================================================ moments
-- Identique à migrations/20261207000000_moments.sql (stories à deux).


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

-- Identique à migrations/20261207000100_moments_graphemes.sql

alter table story_moments drop constraint if exists story_moments_caption_check;
alter table story_moments add constraint story_moments_caption_check
  check (char_length(caption) <= 400);

alter table story_replies drop constraint if exists story_replies_body_check;
alter table story_replies add constraint story_replies_body_check
  check (char_length(body) between 1 and 1400);

-- ============================================================ Moments : notifications
-- (migration 20261207000200_moments_notifications.sql)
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

-- ================================================ notifications (historique)
-- Cloche de l'en-tête : écrite par les Edge Functions, lue par le/la destinataire.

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
