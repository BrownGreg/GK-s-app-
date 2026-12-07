# Changelog

## 2026-12-07 — Messages du jour archivés, réactions, notifications groupées

- **Message du jour archivé** : chaque message est rangé à sa date dans le
  calendrier (petit point doré sur le jour). Toucher un jour affiche les
  messages des deux, et « N versions » déplie chaque modification avec son
  heure. L'historique est écrit par la base (trigger), pas par l'app : il
  ne peut pas être réécrit, et les jours passés ne sont plus modifiables.
  Accès direct depuis le Profil : « Messages précédents → ».
- **Réactions** : sur le message de l'autre, ♡ en un tap, double-tap sur la
  bulle pour un ❤️, ou « ☺︎+ » pour choisir un autre emoji. Une réaction par
  personne, remplaçable ; elle s'affiche en pastille sur la bulle, et
  l'auteur·e voit « {prénom} a réagi ❤️ » sous son message (+ notification).
- **Notifications moins envahissantes** :
  - un lot de photos ajoutées d'un coup = une seule notification
    (« 20 nouvelles photos ») au lieu d'une par photo ;
  - les notifications d'un même sujet (photos d'une envie, avis, message du
    jour modifié, réaction) se remplacent sur le téléphone au lieu de
    s'empiler, sans re-sonner si la précédente est encore affichée.

À faire : réexécuter `supabase/schema.sql` (nouvelles tables
`messages_jour`, `messages_jour_versions`, `messages_jour_reactions` ; les
messages existants sont repris) puis redéployer la fonction
(`npx supabase functions deploy notifier-partenaire`).

## 2026-11-28 — Humeur retirable, plus de couleurs, notifications diagnosticables

- **Humeur** : toucher l'humeur active la retire ; un bouton « × Retirer mon
  humeur » fait de même. Plus besoin d'en choisir une autre.
- **Couleurs** : la palette des humeurs perso passe de 10 à 24 teintes
  (chaudes, froides, neutres), en plus du sélecteur libre.
- **Notifications** :
  - le réglage est toujours visible ; s'il est indisponible, il dit
    pourquoi (iPhone : installer l'app sur l'écran d'accueil ; bloquées :
    les autoriser dans les réglages) ;
  - l'enregistrement de l'abonnement vérifie maintenant l'erreur (avant,
    l'interrupteur passait à « activé » même si rien n'était enregistré) ;
  - un abonnement créé avec une ancienne clé VAPID est renouvelé ;
  - nouveau bouton « Envoyer une notification test » (s'envoie à soi-même)
    qui affiche la cause exacte d'un échec : fonction non déployée, secrets
    VAPID absents, clés différentes, aucun appareil abonné… ;
  - `notifier-partenaire` renvoie le détail de chaque envoi et ne plante
    plus au démarrage si un secret manque.

À faire : redéployer la fonction (`npx supabase functions deploy
notifier-partenaire`).

## 2026-11-18 — Mot de passe depuis le Profil, édition des envies, vraie wishlist

- **Mot de passe** : dans Profil → Réglages, « Mot de passe · Créer / modifier ».
  Un compte créé par lien email (invitation, lien magique) n'a pas de mot de
  passe : il peut maintenant en choisir un, puis se connecter avec email +
  mot de passe. S'il en existe déjà un, il est remplacé.
- **Modifier une envie** : sur la fiche, bouton « ✎ Modifier » pour changer
  le nom, la description, le type, les étiquettes (ajout/retrait, y compris
  les perso) et l'adresse (nouvelle recherche, ou adresse tapée telle quelle).
- **Anciens souhaits → À faire** : les éléments de l'ancienne wishlist
  deviennent des envies sans date précise dans l'onglet À faire.
- **Nouvelle wishlist** : une vraie liste de souhaits, chacun·e la sienne.
  Chaque article a une photo, un prix, un lien et des précisions
  (facultatifs). Vues « Mes envies », « Pour {partenaire} » et « Reçus ».
  On peut réserver un article de l'autre (« Je l'offre ») sans qu'il/elle
  le voie, et marquer les siens comme reçus.

À appliquer en base : réexécuter `supabase/schema.sql` (nouvelle table
`wishlist_articles` + règles + temps réel, et déplacement des anciens
souhaits de `items`). La réservation n'est masquée au/à la propriétaire que
dans l'app, pas par la base.

## 2026-11-10 — Supprimer une humeur perso

Sur le Profil, chaque humeur ajoutée par le couple a maintenant une petite
croix pour la supprimer (après confirmation). Elle disparaît pour les deux ;
si c'était l'humeur du jour, celle-ci est retirée. Les humeurs de base ne
sont pas supprimables.

À appliquer en base : la nouvelle règle `humeurs_perso_suppression` dans
`supabase/schema.sql`.

## 2026-11-02 — Capsules temporelles

Depuis l'onglet **Demandes**, une nouvelle entrée « Capsules temporelles »
permet d'écrire un message au/à la partenaire qui ne pourra être lu qu'à
une date choisie (raccourcis 1 mois / 6 mois / 1 an, ou date et heure
précises).

- **Scellée** (par défaut) : le/la destinataire voit qu'une capsule
  l'attend et dans combien de temps elle s'ouvre, sans pouvoir la lire.
- **Surprise** : il/elle ne sait même pas qu'elle existe avant la date.
- Une fois la date passée, la capsule apparaît comme « Nouvelle » (badge
  sur l'onglet Demandes). L'auteur·e voit quand elle a été lue.
- Une capsule ne peut plus être modifiée une fois scellée ; l'auteur·e
  peut seulement la retirer tant qu'elle n'est pas ouverte.

Le verrou est tenu par la base (RLS + heure du serveur) : le texte d'une
capsule scellée n'est jamais envoyé au téléphone du/de la destinataire,
changer l'heure de l'appareil ne débloque rien. Couvert par
`supabase/tests/capsules.test.sql`.

Notifications : à la création (sauf surprise) et à la lecture. Pas encore
de notification push au moment exact de l'ouverture si l'app est fermée :
la capsule apparaît à la prochaine ouverture de l'app.

**Migration requise** : réexécuter `supabase/schema.sql` dans l'éditeur SQL
de Supabase (table `capsules`, fonctions `capsules_scellees` et
`ouvrir_capsule`).

## 2026-10-05 — Tri, date à la création, humeur du jour, outil de dev

### Tri dans l'onglet "À faire"

Un sélecteur **Date / Type** apparaît en haut de l'écran dès qu'il y a des
envies en attente.
- **Date** : garde les envies planifiées triées chronologiquement
  ("Prochainement"), puis celles sans date en dessous ("Sans date").
- **Type** : regroupe toutes les envies par catégorie (Lieu, Activité,
  Resto, Café, Bar), qu'elles aient une date ou non.

### Date dès la création d'une envie

Le champ "Prévue pour" est maintenant disponible directement dans le
formulaire d'ajout (pour les sorties, pas pour la wishlist). Plus besoin de
créer l'envie puis de rouvrir sa fiche juste pour lui donner une date — tout
se fait en une seule étape. La date de fin et la modification restent
accessibles depuis la fiche, comme avant.

### Humeur du jour

Nouvelle section dans le panneau Profil : 8 émojis au choix (😊 😍 😌 😴 🤒
😤 😢 🥳), enregistrés avec la date du jour. Une fois reliés, chacun voit
l'humeur de l'autre juste sous le statut d'appairage. Si elle date d'un jour
précédent, l'app affiche "Pas encore d'humeur aujourd'hui" plutôt qu'une
humeur périmée.

**Migration requise** : `supabase/schema.sql` doit être réexécuté (colonnes
`humeur` et `humeur_le` ajoutées à `profils`).

### Se connecter sans attendre l'email (outil de dev)

Le service email intégré de Supabase limite strictement le nombre de liens
de connexion envoyés par heure, ce qui devient vite gênant en phase de test.

Nouveau script `scripts/lien-dev.js`, lancé via :

```bash
npm run lien-dev -- vous@email.fr
```

Il utilise la clé `service_role` de Supabase (jamais exposée au client, à
ajouter soi-même dans `.env` sous `SUPABASE_SERVICE_ROLE_KEY`, jamais
préfixée `VITE_`) pour générer un lien de connexion valide sans envoyer
d'email — donc sans jamais déclencher la limite de débit. Ce script n'est
jamais importé par l'app ; aucun risque en production. Détails dans le
[README](README.md#se-connecter-sans-attendre-lemail-dev-uniquement).
