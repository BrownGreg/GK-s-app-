# Moments : plan de livraison

Une étape = une branche `feat/moments-<n>-<slug>` = un commit testé. **Arrête-toi après chaque étape** pour un récap (5 lignes) et attends le feu vert.

| # | Étape | Contenu | Fin de l'étape |
|---|---|---|---|
| 0 | Reconnaissance | État des lieux du repo (voir PROMPT), écarts avec DATA.md, plan ajusté | Validé par Grégory, **aucun code** |
| 1 | Données | Migration SQL (tables, index, RLS, bucket, policies Storage, publication Realtime), types TS, tests RLS | Migration appliquée en **local/dev** uniquement, tests RLS verts |
| 2 | Couche d'accès | `storiesRepo` (fil, archive, vues, réactions, mots, suppression), hooks `useStories`, `useStoryArchive`, abonnement Realtime, adaptateur mode local | Tests unitaires des requêtes et du filtre 24 h |
| 3 | Point d'entrée | `StoryRing`, bouton « + », avatars dans l'en-tête partagé des 6 onglets, section « Moments du jour » du Profil, feuille « Rien aujourd'hui » | Les états de l'anneau sont pilotés par des données de test |
| 4 | Capture | Feuille Source, caméra (`getUserMedia`, bascule, torche, lot), écran 4b, repli `capture`, préparation d'image | Lot en mémoire jusqu'à l'aperçu ; E2E caméra simulée |
| 5 | Aperçu et envoi | Aperçu (swipe, retirer/annuler, légende, vignettes, +), file IndexedDB, lots, bandeaux envoi/succès/échec, pastilles avatar | Partage réel de bout en bout en dev, reprise après rechargement |
| 6 | Visionneuse | `StoryViewer` partner/own/archive, gestes, minuterie, préchargement, vues, réactions, mots, suppression, a11y clavier, reduced motion | ACCEPTANCE §4 vert |
| 7 | Archive | Repère anneau dans le calendrier existant, légende, détail du jour, visionneuse archive | ACCEPTANCE §5 vert |
| 8 | Notifications | Réutiliser ou créer Web Push, Edge Function `story-notify`, webhook sur `story_batches`, réglage Profil, deep link `?moments=` | 1 notification par lot, anti-rafale de 30 min |
| 9 | Hors ligne et finitions | Cache Workbox des images (clé sans `token`), file réactions/mots, pastille hors ligne, revue i18n EN, axe-core, bundle à la demande | ACCEPTANCE §7 vert, checklist §8 prête pour la recette manuelle |

## Points à me soumettre (ne pas trancher seul)
- Tap sur son propre avatar : story ou Profil (`OWN_AVATAR_TAP`, SPEC §2).
- Le schéma réel diffère de DATA.md : présente la correspondance avant d'écrire la migration.
- Toute nouvelle dépendance, et toute migration à appliquer en production.
- Si les mots de réponse doivent aussi apparaître dans les « Messages du jour » (non prévu en v1).
