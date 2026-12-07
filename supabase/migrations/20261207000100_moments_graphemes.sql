-- Moments : légende (80) et mot (280) sont limités en GRAPHÈMES par l'app
-- (ACCEPTANCE §2 : compteur exact avec les emojis, via Intl.Segmenter).
-- char_length compte des points de code : un emoji « famille » en vaut 5.
-- La base garde un garde-fou large (×5) au lieu de refuser une saisie valide.
-- Rejouable.

alter table story_moments drop constraint if exists story_moments_caption_check;
alter table story_moments add constraint story_moments_caption_check
  check (char_length(caption) <= 400);

alter table story_replies drop constraint if exists story_replies_body_check;
alter table story_replies add constraint story_replies_body_check
  check (char_length(body) between 1 and 1400);
