# Recette manuelle « Moments » (ACCEPTANCE §7 et §8)

Il faut deux iPhone, chacun avec un compte du couple, et l'app installée sur l'écran d'accueil (Partager › Sur l'écran d'accueil).
Coche chaque ligne, et note sous la ligne ce que tu observes si ça diffère.

## 0. Prérequis en production

Rien de ceci n'a été fait. Chaque point attend ton accord explicite.

- [ ] **Migrations** à appliquer, dans l'ordre, après une sauvegarde de la base :
  - `20261207000000_moments.sql` : tables, RLS, bucket privé `stories`, purge.
  - `20261207000100_moments_graphemes.sql` : légende de 80 graphèmes.
  - `20261207000200_moments_notifications.sql` : `notif_moments`, `langue` et l'anti-rafale.
- [ ] **Bucket `stories`** : il doit être privé (créé par la première migration). Vérifie-le dans Storage.
- [ ] **Fonction** : `npx supabase functions deploy story-notify`.
- [ ] **Secrets VAPID** : ce sont les mêmes que pour `notifier-partenaire`. Vérifie-les avec `npx supabase secrets list`.
- [ ] **Temps réel** : la première migration ajoute les tables Moments à la publication `supabase_realtime`. Vérifie-le dans Database › Publications.
- [ ] **Déploiement Vercel** de la branche, puis sur chaque iPhone : fermer et rouvrir l'app installée pour charger le nouveau service worker.
- [ ] **Notifications** : sur les deux téléphones, les notifications de l'app sont autorisées, et Profil › « Nouveaux moments de … » est activé.

## 1. Partager (§8.1 et §8.2), sur le téléphone A

- [ ] **1.1** Toucher « + » › Prendre une photo › 2 photos › Suivant › écrire une légende › « Partager les 2 ».
  Attendu : retour immédiat à l'écran, puis le bandeau « Envoi des moments… » avec « 1 sur 2 », puis « 2 moments partagés avec … ». Ton avatar prend un halo gris.
- [ ] **1.1 bis** Avec la caméra avant, prendre un selfie. Attendu : dans l'aperçu puis dans la story, la photo est dans le même sens que dans le viseur (le texte d'un t-shirt apparaît à l'envers, comme dans un miroir).
- [ ] **1.2** Refaire un partage de 3 photos, et verrouiller l'iPhone pendant le bandeau d'envoi. Le déverrouiller.
  Attendu : l'envoi reprend ou est terminé. Aucun moment en double, aucun moment perdu.

## 2. Recevoir (§8.3 et §8.4), sur le téléphone B

- [ ] **2.1** Après 1.1, B reçoit **une seule** notification « … a partagé 2 moments ».
  Après 1.2, si moins de 30 minutes se sont écoulées : **aucune** nouvelle notification.
- [ ] **2.2** Toucher la notification. Attendu : la visionneuse s'ouvre sur les moments de A, au premier moment non vu.
- [ ] **2.3** Réagir 🔥, puis écrire un petit mot et l'envoyer.
  Attendu : un toast confirme chaque action.
- [ ] **2.4** Sur A, ouvrir sa story. Attendu, sans recharger :
  - un œil et le prénom de B (rien avant que B ait vu) ;
  - « 🔥 … a réagi » ;
  - le mot reçu.
- [ ] **2.5** Sur A, ouvrir Profil › Message du jour. Attendu : le mot de B apparaît sous son message du jour, avec « Sur ton moment de hh:mm ». Toucher ce lien ouvre ta story sur ce moment.
- [ ] **2.6** Sur A, avec une story active : un tap sur ton avatar ouvre le Profil (humeur, GIF, message du jour). Un appui long d'une demi-seconde ouvre ta story, sans menu ni loupe iOS.

## 3. Hors ligne (§8.5), sur le téléphone B

- [ ] **3.1** Activer le mode avion.
  Ouvrir la story déjà vue en 2.2. Attendu : les photos s'affichent (cache), et la pastille « Hors ligne » est visible.
- [ ] **3.2** Toujours en mode avion, ouvrir un moment jamais affiché sur B (que A a partagé juste avant le mode avion).
  Attendu : « Ce moment n’est pas encore chargé » et « Il s’affichera dès que tu seras en ligne. »
- [ ] **3.3** Réagir, puis écrire un mot. Attendu : « Ta réponse partira à ton retour en ligne ».
- [ ] **3.4** Désactiver le mode avion et revenir dans l'app.
  Attendu : la réaction et le mot arrivent sur A en quelques secondes, sans doublon.
- [ ] **3.5** Sur A, en mode avion : partager une photo. Attendu : « Sera envoyé à ton retour en ligne ».
  Réactiver le réseau : l'envoi part seul.

## 4. Le lendemain (§8.6)

- [ ] **4.1** 24 h après le partage, le halo a disparu des deux côtés.
- [ ] **4.2** Ouvrir To-do › Calendrier : le jour porte un anneau doré.
  Toucher ce jour. Attendu : les moments de chacun, triés par heure. Les réactions et les mots sont visibles en lecture seule.

## 5. Safari non installé (§8.7)

- [ ] Refaire 1.1 dans Safari, sans l'icône de l'écran d'accueil. Note le comportement réel de la caméra : caméra en direct, caméra native ou message d'erreur, et le texte affiché.

  > Observation :

## 6. Accessibilité et fluidité (§7, contrôles manuels)

- [ ] **VoiceOver** (Réglages › Accessibilité) : ouvrir la story de l'autre, passer au moment suivant (balayage, ou le bouton « Suivant » du rotor), réagir, puis fermer.
- [ ] **Fluidité** : sur l'iPhone le plus ancien, une story de 10 moments défile sans saccade visible.
- [ ] **Anglais** : l'app en anglais (Profil › Langue), avec la taille de texte agrandie. Les libellés des écrans Moments ne sont pas coupés.

## Déjà vérifié automatiquement (étape 9)

- axe-core : aucune violation « serious » ni « critical » sur l'aperçu, la visionneuse (les deux modes) et le calendrier (mois et jour).
- En anglais, à 320 px et à 246 px (320 px zoomés à 130 %) : aucun libellé Moments tronqué. Écrans vérifiés :
  - barre d'entrée ;
  - « Rien aujourd'hui » ;
  - Source ;
  - aperçu ;
  - bandeaux ;
  - visionneuse ;
  - calendrier.
- Bundle : l’onglet initial grossit de 13,6 Ko gzip, pour une limite de 15 Ko. La visionneuse, la caméra, l'aperçu, le calendrier, la feuille Source, le bandeau d'envoi et la préparation d'image se chargent à la demande (les trois derniers sont préchargés au repos, pour partager hors ligne).
- Contre Supabase local : la file d'actions hors ligne est rejouée au retour du réseau, et les URL signées sont servies en CORS (condition pour la mise en cache des photos).
