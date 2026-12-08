# Moments : critères d'acceptation et plan de test

Chaque critère est formulé pour être vérifiable. Une case = un test automatisé quand c'est possible (U = unitaire, E = E2E Playwright, M = manuel sur iPhone).

## 1. Point d'entrée
- [ ] (E) Sans aucun moment actif chez le partenaire, son avatar n'a pas de halo ; un tap ouvre la feuille « Rien aujourd'hui ».
- [ ] (U) `StoryHalo` : `new` = trait 2,5 px `#D4AE5C` avec lueur ; `seen` = 2 px `#8A93A3` sans lueur ; `none` = rien ; variante crème `#A68026` / `#8A8F99` ; aucune animation.
- [ ] (U) `etatHalo` : 1 moment non vu sur 3 donne `new` ; tout vu donne `seen` ; aucun moment donne `none`.
- [ ] (E) Après avoir vu tous les moments, le halo passe à l'état « vu » sans rechargement.
- [ ] (E) L'en-tête de **chacun** des 6 onglets contient « + », l'avatar du partenaire et le sien, avec des zones tactiles ≥ 44 × 44 px.
- [ ] (E) Le Profil n'a plus de section « Moments du jour ». La carte du couple montre les deux photos (58 px, 28 px d'écart, sans chevauchement) avec halo, prénom et « nouveau » / « en ligne » ; un tap sur la photo du partenaire ouvre la visionneuse ; « + Moment » ouvre la feuille Source.
- [ ] (E) Caméra : le flash est « Non » (« Flash : désactivé », éclair barré) à chaque ouverture, même si « Oui » avait été choisi avant ; cycle Non → Oui → Auto ; masqué sans `torch`.

## 2. Ajout
- [ ] (E) Galerie : choisir 3 images ouvre l'aperçu avec « 1 / 3 » et 3 vignettes ; en choisir 12 en garde 10 et affiche le toast de limite.
- [ ] (E, caméra simulée par Chromium) : le déclencheur ajoute au lot, « Suivant » apparaît, la bascule avant/arrière rappelle `getUserMedia` avec l'autre `facingMode`.
- [ ] (E) Permission refusée (`--deny-permission-prompts` ou mock `NotAllowedError`) : l'écran 4b s'affiche et « Choisir dans la galerie » ouvre le sélecteur.
- [ ] (U) Sans `mediaDevices`, la feuille Source propose « Ouvrir l'appareil photo » (input avec `capture`).
- [ ] (U) Préparation d'image : sortie ≤ 1600 px sur le grand côté, JPEG, orientation corrigée, aucune donnée GPS dans le blob produit.
- [ ] (E) Aperçu : « Retirer » enlève la photo courante, « Annuler » la remet. Retirer la dernière photo ramène à la Source.
- [ ] (U) La légende est limitée à 80 caractères et le compteur reste exact avec des emojis (compter en graphèmes via `Intl.Segmenter`, avec un repli sur la longueur).

## 3. Envoi
- [ ] (E) Après « Partager », l'utilisateur est revenu à l'écran d'origine en moins de 300 ms, et le bandeau d'envoi est visible.
- [ ] (U) File d'envoi : un upload interrompu (rechargement de page) reprend au démarrage, sans doublon (même `id`).
- [ ] (U) Backoff : 4 échecs mènent à l'état `failed`, l'événement `online` relance l'envoi.
- [ ] (E) Échec réseau simulé : bandeau `role="alert"` et pastille « ! » ; [Réessayer] mène au succès.
- [ ] (Intégration) Un lot de 3 provoque **exactement un** appel à `story-notify`. Un second lot 10 min plus tard n'envoie aucune notification.

## 4. Visionnage
- [ ] (E) Un tap à x < 33 % passe au moment précédent, un tap ailleurs au suivant ; après le dernier moment, la visionneuse se ferme.
- [ ] (E) Un appui de 400 ms met en pause : la barre ne progresse plus pendant l'appui.
- [ ] (E) Glisser de 150 px vers le bas ferme la visionneuse, et le focus revient sur l'avatar d'origine.
- [ ] (E) Clavier : ← → Espace Échap fonctionnent.
- [ ] (E) Avec `prefers-reduced-motion: reduce` émulé, l'ouverture ne déclenche aucune animation de transformation.
- [ ] (E) Un moment affiché ≥ 1 s est enregistré dans `story_views`. L'auteur voit, en temps réel, un œil et « Kim » (lecteur d'écran : « Vu par Kim à HH:MM ») ; avant la vue, aucun texte « vu ». Seules les vignettes vues portent la pastille œil.
- [ ] (E) Un tap sur un emoji enregistre 1 réaction ; un tap sur un autre la remplace ; un tap sur le même la supprime.
- [ ] (E) Le focus sur le champ de réponse met la story en pause ; l'envoi crée une ligne `story_replies` visible chez l'auteur.
- [ ] (E) Supprimer son moment : la ligne et l'objet Storage disparaissent, et le partenaire ne le voit plus (temps réel).

## 5. Archive
- [ ] (U) Un moment publié à 23:50 le 5 (heure locale) a `local_day` = le 5, même si `posted_at` UTC tombe le 6.
- [ ] (E) Le calendrier montre l'anneau sur les jours avec moments et le point sur les jours avec message du jour ; les deux coexistent.
- [ ] (E) Le détail du jour montre les moments par personne, triés par heure. La visionneuse en mode archive n'a ni saisie ni suppression.
- [ ] (U) Un moment de plus de 24 h n'apparaît plus dans le fil mais reste dans l'archive.

## 6. Sécurité (tests SQL ou intégration avec 3 utilisateurs : A et B en couple, C extérieur)
- [ ] C ne lit aucune ligne `story_*` et aucun objet du bucket `stories` du couple A-B.
- [ ] A ne peut pas insérer `story_views` sur son propre moment.
- [ ] B ne peut pas supprimer un moment de A, ni téléverser dans le dossier `{couple}/{A}/`.
- [ ] Le bucket `stories` est privé (une URL publique directe renvoie une erreur).

## 7. Accessibilité, i18n, perf
- [ ] (E) axe-core sur l'aperçu, la visionneuse et le calendrier : 0 violation « serious » ou « critical ».
- [ ] (M) VoiceOver iPhone : on peut ouvrir une story, passer au moment suivant, réagir et fermer.
- [ ] (E) En EN, aucun libellé tronqué à 320 px de large ni à 130 % de zoom.
- [ ] (M) La visionneuse reste fluide (pas de saccade visible) sur un iPhone de 3 ans, avec 10 moments.
- [ ] Bundle : le code Moments est chargé à la demande (`import()` de la visionneuse et de la caméra), et l'onglet initial n'en grossit pas de plus de 15 Ko gzip.

## 8. Recette manuelle sur iPhone (app installée sur l'écran d'accueil)
1. Ouvrir l'app installée, puis « + » › Prendre une photo › 2 photos › Suivant › légende › Partager.
2. Verrouiller l'iPhone pendant l'envoi, le déverrouiller : l'envoi reprend ou se termine.
3. Sur le second téléphone : 1 notification, tap → la visionneuse s'ouvre sur les moments.
4. Réagir, écrire un mot, puis vérifier sur le premier téléphone : vu, réaction, mot.
5. Mode avion : ouvrir une story déjà vue (s'affiche), une nouvelle (message hors ligne), répondre (file d'attente). Réactiver le réseau : tout part.
6. Le lendemain : l'anneau a disparu et le jour apparaît dans le calendrier.
7. Refaire 1. dans Safari **non installé** et noter le comportement réel de la caméra.
