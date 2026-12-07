-- Tests pgTAP des Moments (stories) : RLS des tables story_*, bucket privé
-- `stories`, contraintes serveur. ACCEPTANCE §6, DATA.md §2-3.
-- Lancer avec `supabase test db --local`.
--
-- Même convention que capsules.test.sql : `request.jwt.claim.sub` simule
-- l'utilisateur, `set role authenticated` active la RLS.
-- Greg et Kim forment un couple ; Sam est dans un autre couple.

begin;
create extension if not exists pgtap;

select plan(30);

-- ------------------------------------------------------------- fixtures

insert into auth.users (id) values
  ('11111111-1111-1111-1111-111111111111'), -- Greg
  ('22222222-2222-2222-2222-222222222222'), -- Kim
  ('99999999-9999-9999-9999-999999999999'); -- Sam, couple différent

insert into couples (id, code_invitation) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'TESTAA'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'TESTBB');

insert into profils (id, prenom, couple_id) values
  ('11111111-1111-1111-1111-111111111111', 'Greg', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  ('22222222-2222-2222-2222-222222222222', 'Kim', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  ('99999999-9999-9999-9999-999999999999', 'Sam', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');

-- ------------------------------------------------- Greg publie un moment

set local request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;

select lives_ok(
  $$ insert into story_batches (id, expected_count)
     values ('ba000001-0000-0000-0000-000000000000', 2) $$,
  'Greg crée un lot (couple_id et author_id déduits côté serveur)'
);

select lives_ok(
  $$ insert into story_moments (id, batch_id, storage_path, width, height, caption, taken_at, local_day)
     values ('0e000001-0000-0000-0000-000000000000', 'ba000001-0000-0000-0000-000000000000',
             'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/11111111-1111-1111-1111-111111111111/0e000001-0000-0000-0000-000000000000.jpg',
             1200, 1600, 'Coucher de soleil', now(), current_date) $$,
  'Greg publie un moment dans son lot'
);

select is(
  (select couple_id from story_moments where id = '0e000001-0000-0000-0000-000000000000'),
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid,
  'le couple_id du moment est rempli par le serveur'
);

select throws_ok(
  $$ insert into story_moments (id, storage_path, width, height, taken_at, local_day)
     values ('0e000002-0000-0000-0000-000000000000',
             'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb/11111111-1111-1111-1111-111111111111/0e000002-0000-0000-0000-000000000000.jpg',
             10, 10, now(), current_date) $$,
  '23514',
  null,
  'le chemin Storage doit correspondre au couple, à l''auteur et à l''id'
);

select throws_ok(
  $$ insert into story_moments (id, storage_path, width, height, caption, taken_at, local_day)
     values ('0e000003-0000-0000-0000-000000000000',
             'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/11111111-1111-1111-1111-111111111111/0e000003-0000-0000-0000-000000000000.jpg',
             10, 10, repeat('x', 401), now(), current_date) $$,
  '23514',
  null,
  'la légende a un garde-fou serveur (400 points de code ; 80 graphèmes côté app)'
);

select throws_ok(
  $$ insert into story_moments (id, author_id, storage_path, width, height, taken_at, local_day)
     values ('0e000004-0000-0000-0000-000000000000', '22222222-2222-2222-2222-222222222222',
             'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/22222222-2222-2222-2222-222222222222/0e000004-0000-0000-0000-000000000000.jpg',
             10, 10, now(), current_date) $$,
  '42501',
  null,
  'Greg ne peut pas publier au nom de Kim'
);

select throws_ok(
  $$ insert into story_views (moment_id) values ('0e000001-0000-0000-0000-000000000000') $$,
  '42501',
  null,
  'Greg ne peut pas marquer son propre moment comme vu'
);

select throws_ok(
  $$ insert into story_reactions (moment_id, emoji) values ('0e000001-0000-0000-0000-000000000000', '❤️') $$,
  '42501',
  null,
  'Greg ne peut pas réagir à son propre moment'
);

select lives_ok(
  $$ update story_batches set status = 'complete', completed_at = now()
     where id = 'ba000001-0000-0000-0000-000000000000' $$,
  'Greg clôt son lot'
);

reset role;

-- ------------------------------------------------- Kim regarde et répond

set local request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
set role authenticated;

select is(
  (select count(*)::int from story_moments),
  1,
  'Kim voit le moment de Greg'
);

select lives_ok(
  $$ insert into story_views (moment_id) values ('0e000001-0000-0000-0000-000000000000') $$,
  'Kim marque le moment de Greg comme vu'
);

select lives_ok(
  $$ insert into story_reactions (moment_id, emoji) values ('0e000001-0000-0000-0000-000000000000', '❤️') $$,
  'Kim réagit au moment de Greg'
);

select lives_ok(
  $$ update story_reactions set emoji = '😂' where moment_id = '0e000001-0000-0000-0000-000000000000' $$,
  'Kim remplace sa réaction'
);

select lives_ok(
  $$ insert into story_replies (id, moment_id, body)
     values ('7e000001-0000-0000-0000-000000000000', '0e000001-0000-0000-0000-000000000000', 'Trop beau !') $$,
  'Kim écrit un mot sur le moment de Greg'
);

delete from story_moments where id = '0e000001-0000-0000-0000-000000000000';
select is(
  (select count(*)::int from story_moments where id = '0e000001-0000-0000-0000-000000000000'),
  1,
  'Kim ne peut pas supprimer un moment de Greg'
);

select lives_ok(
  $$ update story_batches set status = 'cancelled' where id = 'ba000001-0000-0000-0000-000000000000' $$,
  'une mise à jour du lot de Greg par Kim ne lève pas d''erreur…'
);
reset role;
select is(
  (select status from story_batches where id = 'ba000001-0000-0000-0000-000000000000'),
  'complete',
  '… mais ne modifie rien'
);

set local request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
set role authenticated;

select throws_ok(
  $$ insert into storage.objects (bucket_id, name)
     values ('stories', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/11111111-1111-1111-1111-111111111111/intrus.jpg') $$,
  '42501',
  null,
  'Kim ne peut pas téléverser dans le dossier de Greg'
);

select lives_ok(
  $$ insert into storage.objects (bucket_id, name)
     values ('stories', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/22222222-2222-2222-2222-222222222222/0e000009-0000-0000-0000-000000000000.jpg') $$,
  'Kim téléverse dans son propre dossier'
);

reset role;

-- ------------------------------------------------- Sam, hors du couple

set local request.jwt.claim.sub = '99999999-9999-9999-9999-999999999999';
set role authenticated;

select is(
  (select count(*)::int from story_moments) + (select count(*)::int from story_batches)
  + (select count(*)::int from story_views) + (select count(*)::int from story_reactions)
  + (select count(*)::int from story_replies),
  0,
  'Sam ne lit aucune ligne story_* du couple Greg-Kim'
);

select is(
  (select count(*)::int from storage.objects where bucket_id = 'stories'),
  0,
  'Sam ne lit aucun objet du bucket stories du couple Greg-Kim'
);

select throws_ok(
  $$ insert into story_replies (id, moment_id, body)
     values ('7e000002-0000-0000-0000-000000000000', '0e000001-0000-0000-0000-000000000000', 'Coucou') $$,
  '42501',
  null,
  'Sam ne peut pas écrire de mot sur un moment du couple Greg-Kim'
);

select throws_ok(
  $$ insert into story_views (moment_id) values ('0e000001-0000-0000-0000-000000000000') $$,
  '42501',
  null,
  'Sam ne peut pas marquer un moment du couple Greg-Kim comme vu'
);

select throws_ok(
  $$ insert into story_moments (id, batch_id, storage_path, width, height, taken_at, local_day)
     values ('0e00000a-0000-0000-0000-000000000000', 'ba000001-0000-0000-0000-000000000000',
             'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb/99999999-9999-9999-9999-999999999999/0e00000a-0000-0000-0000-000000000000.jpg',
             10, 10, now(), current_date) $$,
  '42501',
  null,
  'Sam ne peut pas rattacher un moment au lot de Greg'
);

reset role;

-- ------------------------------------------------- bucket et limites

select is(
  (select public from storage.buckets where id = 'stories'),
  false,
  'le bucket stories est privé'
);

-- 29 moments actifs de plus pour Greg (posés en superuser) : il en a 30.
insert into story_moments (id, couple_id, author_id, storage_path, width, height, taken_at, local_day)
select g.id, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111',
       'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/11111111-1111-1111-1111-111111111111/' || g.id || '.jpg',
       10, 10, now(), current_date
from (select gen_random_uuid() as id from generate_series(1, 29)) g;

set local request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;

select throws_ok(
  $$ insert into story_moments (id, storage_path, width, height, taken_at, local_day)
     values ('0e00000b-0000-0000-0000-000000000000',
             'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/11111111-1111-1111-1111-111111111111/0e00000b-0000-0000-0000-000000000000.jpg',
             10, 10, now(), current_date) $$,
  'P0001',
  'limite_moments_actifs',
  'au-delà de 30 moments actifs, la publication est refusée'
);

-- ------------------------------------------------- suppression par l'auteur

select lives_ok(
  $$ delete from story_moments where id = '0e000001-0000-0000-0000-000000000000' $$,
  'Greg supprime son moment'
);

reset role;

select is(
  (select count(*)::int from story_moments where id = '0e000001-0000-0000-0000-000000000000'),
  0,
  'le moment est supprimé'
);

select is(
  (select count(*)::int from story_views where moment_id = '0e000001-0000-0000-0000-000000000000')
  + (select count(*)::int from story_reactions where moment_id = '0e000001-0000-0000-0000-000000000000')
  + (select count(*)::int from story_replies where moment_id = '0e000001-0000-0000-0000-000000000000'),
  0,
  'vues, réactions et mots partent avec le moment (cascade)'
);

select is(
  (select count(*)::int from pg_publication_tables
   where pubname = 'supabase_realtime' and tablename in ('story_moments', 'story_views', 'story_reactions', 'story_replies')),
  4,
  'les 4 tables story_* sont publiées en temps réel'
);

select * from finish();
rollback;
