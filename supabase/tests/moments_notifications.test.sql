-- Tests pgTAP : une notification par lot, anti-rafale de 30 min (SPEC §6,
-- ACCEPTANCE §3). `now()` est figé dans la transaction : les écarts de temps
-- sont simulés en déplaçant notified_at / completed_at (en tant que postgres).

begin;
create extension if not exists pgtap;

select plan(17);

insert into auth.users (id) values
  ('11111111-1111-1111-1111-111111111111'),
  ('22222222-2222-2222-2222-222222222222');
insert into couples (id, code_invitation) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'TESTNO');
insert into profils (id, prenom, couple_id) values
  ('11111111-1111-1111-1111-111111111111', 'Greg', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  ('22222222-2222-2222-2222-222222222222', 'Kim', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');

-- Greg publie des lots ; chaque lot complet reçoit un moment.
set local request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set local request.jwt.claim.role = 'authenticated';
set role authenticated;

insert into story_batches (id, expected_count, status, completed_at, notified_at) values
  ('ba000001-0000-0000-0000-000000000000', 2, 'uploading', null, now()),
  ('ba000002-0000-0000-0000-000000000000', 1, 'uploading', null, null),
  ('ba000003-0000-0000-0000-000000000000', 1, 'uploading', null, null),
  ('ba000004-0000-0000-0000-000000000000', 1, 'uploading', null, null),
  ('ba000005-0000-0000-0000-000000000000', 1, 'uploading', null, null),
  ('ba000006-0000-0000-0000-000000000000', 1, 'uploading', null, null);

select is((select notified_at from story_batches where id = 'ba000001-0000-0000-0000-000000000000'), null,
  'un client ne peut pas poser notified_at à la création');

insert into story_moments (id, batch_id, storage_path, width, height, taken_at, local_day)
select ('0e00000' || n || '-0000-0000-0000-000000000000')::uuid,
       ('ba00000' || b || '-0000-0000-0000-000000000000')::uuid,
       'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/11111111-1111-1111-1111-111111111111/0e00000' || n || '-0000-0000-0000-000000000000.jpg',
       10, 10, now(), current_date
from (values (1, 1), (2, 1), (3, 2), (4, 3), (5, 4), (6, 5)) v(n, b);

update story_batches set status = 'complete', completed_at = now() - interval '3 hours'
where id in ('ba000001-0000-0000-0000-000000000000', 'ba000002-0000-0000-0000-000000000000',
             'ba000003-0000-0000-0000-000000000000', 'ba000004-0000-0000-0000-000000000000',
             'ba000005-0000-0000-0000-000000000000');

select is((select completed_at from story_batches where id = 'ba000001-0000-0000-0000-000000000000'), now(),
  'completed_at vient de l’horloge du serveur, pas du téléphone');

select throws_ok(
  $$ select reserver_notification_moments('ba000001-0000-0000-0000-000000000000', '11111111-1111-1111-1111-111111111111') $$,
  '42501', null,
  'un client ne peut pas consommer la notification d’un lot'
);

-- ------------------------------------------------ côté Edge Function (service)
reset role;
set local request.jwt.claim.role = 'service_role';

select is(
  reserver_notification_moments('ba000001-0000-0000-0000-000000000000', '11111111-1111-1111-1111-111111111111'),
  jsonb_build_object('decision', 'envoyer', 'auteur_prenom', 'Greg', 'n', 2,
                     'destinataire', '22222222-2222-2222-2222-222222222222', 'langue', 'fr'),
  'lot de 2 complet : on envoie à Kim, en français par défaut'
);
select isnt((select notified_at from story_batches where id = 'ba000001-0000-0000-0000-000000000000'), null,
  'le lot est marqué notifié');
select is(
  reserver_notification_moments('ba000001-0000-0000-0000-000000000000', '11111111-1111-1111-1111-111111111111')->>'decision',
  'deja', 'un second appel pour le même lot n’envoie rien');

-- Second lot « 10 min plus tard ».
update story_batches set notified_at = now() - interval '10 minutes' where id = 'ba000001-0000-0000-0000-000000000000';
select is(
  reserver_notification_moments('ba000002-0000-0000-0000-000000000000', '11111111-1111-1111-1111-111111111111')->>'decision',
  'anti_rafale', 'un second lot 10 min plus tard n’envoie aucune notification');
select is((select notified_at from story_batches where id = 'ba000002-0000-0000-0000-000000000000'), null,
  'le lot regroupé n’est pas marqué : la fenêtre ne glisse pas (SPEC §6)');

-- Greg tente de rouvrir la notification de son lot.
set local request.jwt.claim.role = 'authenticated';
set role authenticated;
update story_batches set notified_at = null where id = 'ba000001-0000-0000-0000-000000000000';
reset role;
set local request.jwt.claim.role = 'service_role';
select isnt((select notified_at from story_batches where id = 'ba000001-0000-0000-0000-000000000000'), null,
  'un client ne peut pas remettre notified_at à zéro');

-- 31 min après la dernière notification : on renotifie.
update story_batches set notified_at = now() - interval '31 minutes' where id = 'ba000001-0000-0000-0000-000000000000';
select is(
  reserver_notification_moments('ba000003-0000-0000-0000-000000000000', '11111111-1111-1111-1111-111111111111')->>'decision',
  'envoyer', 'au-delà de 30 min, un nouveau lot notifie');

-- Lot clos depuis 40 min, jamais notifié (rattrapage tardif) : trop tard.
update story_batches set notified_at = now() - interval '2 hours' where id = 'ba000003-0000-0000-0000-000000000000';
update story_batches set completed_at = now() - interval '40 minutes' where id = 'ba000002-0000-0000-0000-000000000000';
select is(
  reserver_notification_moments('ba000002-0000-0000-0000-000000000000', '11111111-1111-1111-1111-111111111111')->>'decision',
  'trop_tard', 'un lot clos depuis plus de 30 min ne notifie plus');

select is(
  reserver_notification_moments('ba000006-0000-0000-0000-000000000000', '11111111-1111-1111-1111-111111111111')->>'decision',
  'incomplet', 'un lot encore en envoi ne notifie pas');
select is(
  reserver_notification_moments('ba000004-0000-0000-0000-000000000000', '22222222-2222-2222-2222-222222222222')->>'decision',
  'introuvable', 'le lot doit appartenir à l’auteur·e qui appelle');

-- Kim coupe les notifications de moments.
update profils set notif_moments = false where id = '22222222-2222-2222-2222-222222222222';
select is(
  reserver_notification_moments('ba000004-0000-0000-0000-000000000000', '11111111-1111-1111-1111-111111111111')->>'decision',
  'coupee', 'réglage coupé chez Kim : rien n’est envoyé');
select is((select notified_at from story_batches where id = 'ba000004-0000-0000-0000-000000000000'), null,
  'un lot non envoyé reste non marqué');

-- Kim réactive, en anglais.
update profils set notif_moments = true, langue = 'en' where id = '22222222-2222-2222-2222-222222222222';
select is(
  reserver_notification_moments('ba000005-0000-0000-0000-000000000000', '11111111-1111-1111-1111-111111111111')->>'langue',
  'en', 'la notification est rédigée dans la langue de Kim');

select throws_ok(
  $$ update profils set langue = 'de' where id = '22222222-2222-2222-2222-222222222222' $$,
  '23514', null, 'langue limitée à fr / en');

select * from finish();
rollback;
