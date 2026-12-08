# Moments : spécification fonctionnelle

Nom produit : **Moments** (EN : *Moments*). « Story » reste le terme technique, utilisé dans le code et dans ces documents.

## 1. Principes

- **Deux personnes, jamais plus.** Pas d'abonnés, pas de liste de vues, pas de découverte. « Vu » signifie toujours « vu par l'autre ».
- **Intime, pas réseau social.** Pas de compteur public, pas de « like count », et une seule notification par lot publié.
- Un **moment** est une photo, avec une légende facultative de 80 caractères maximum.
- Une **story** est l'ensemble des moments qu'une personne a publiés pendant les dernières 24 h glissantes.
- Chaque moment est visible dans le fil pendant **24 h** à compter de sa publication (`posted_at`). Il reste ensuite **archivé** dans le calendrier, au jour local de sa publication (`local_day`, fuseau de l'appareil de l'auteur).
- Heure affichée sur un moment : `taken_at` si la photo a été prise le même jour local que la publication, sinon `posted_at`. Une vieille photo de la galerie ne doit pas afficher une heure trompeuse.
- Limite : 10 moments par lot, 30 moments actifs par personne. Au-delà, on affiche un message d'erreur doux (`I18N: moments.limit.*`).

## 2. Point d'entrée : variante A (retenue)

**Où :** l'en-tête de chaque onglet (Carte, Listes, To-do, Envies, Demandes, Assistant), à droite du titre, dans cet ordre :

1. **Bouton « + »** (44 px, bordure crème en pointillés) : ouvre la feuille Source (§3).
2. **Avatar du/de la partenaire** (34 px visibles dans une zone tactile de 48 px), entouré d'un **halo** (composant `StoryHalo`, un trait continu, sans segments ni animation) :
   - **Nouveau** (`new`) : au moins un moment non vu, quel que soit leur nombre. Trait de 2,5 px `#D4AE5C` et une lueur douce `0 0 12px 1px rgba(212,174,92,.55)`.
   - **Vu** (`seen`) : tout a été vu. Trait gris de 2 px `#8A93A3`, sans lueur. L'avatar reste tappable pendant 24 h.
   - **Aucun** (`none`) : pas de halo. Un tap ouvre la feuille « Rien aujourd'hui » (§9a).
   - Sur fond crème (carte du Profil) : or `#A68026` avec la lueur `rgba(166,128,38,.45)`, et gris `#8A8F99`.
   - Tap : la visionneuse s'ouvre sur le **premier moment non vu**, ou sur le premier moment si tout a été vu.
3. **Ton avatar** : un tap ouvre le Profil, comme aujourd'hui. Il porte en plus :
   - le halo gris « vu » si tu as une story active ; un **appui long** (500 ms) ouvre alors **ta** story (§7b) ;
   - un arc doré de progression pendant un envoi ;
   - une pastille rouge « ! » quand un envoi a échoué.

> Arbitrage validé : `OWN_AVATAR_TAP = 'profile'`. Le tap garde l'accès au Profil (humeur, GIF, message du jour), l'appui long ouvre ta story. L'en-tête garde la même disposition.

**Profil :** pas de section « Moments du jour ». La **carte du couple** porte les deux photos côte à côte :
- photos de 58 px, séparées de 28 px, sans chevauchement, chacune avec son halo (variante crème), le prénom (« Toi », « Kim ») et un sous-texte : « nouveau » (halo `new`) ou « en ligne » (halo `seen`), rien sans story ;
- tap sur la photo de Kim → sa story (premier moment non vu), ou « Rien aujourd'hui » sans story ; tap sur ta photo → ta story, ou la feuille Source si tu n'as rien partagé. Cibles ≥ 44 px, libellé accessible sur le bouton (prénom et sous-texte restent hors du bouton) ;
- la pastille ✎ sur ta photo change ta photo de profil ;
- un bouton **« + Moment »** à droite du nom du couple ouvre la feuille Source (§3) ;
- le bouton calendrier de l'en-tête du Profil ouvre le calendrier (§8).

La **variante B** (point doré sur l'avatar seul, cartes Profil seulement) n'est **pas** implémentée.

## 3. Feuille « Source »

Bottom sheet existante avec poignée, fond assombri à 62 %.

- Titre « Partager un moment », sous-titre « Kim le verra pendant 24 h, puis il rejoint votre calendrier. »
- Ligne **« Prendre une photo »** (sous-titre « Appareil avant ou arrière ») : ouvre la caméra (§4).
  - Si la capture en direct n'est pas disponible (`navigator.mediaDevices?.getUserMedia` absent) : la ligne passe en repli **« Ouvrir l'appareil photo »**, qui déclenche `<input type="file" accept="image/*" capture="environment">` (appareil photo natif, une photo à la fois). Si ce repli ne fonctionne pas non plus, la ligne est désactivée et affiche la raison (§4b).
- Ligne **« Choisir dans la galerie »** (« Plusieurs photos possibles ») : `<input type="file" accept="image/*" multiple>`, 10 photos maximum. En cas d'excès, on garde les 10 premières et on affiche un toast.
- « Annuler » ferme la feuille. Glisser la poignée vers le bas ou toucher le fond la ferme aussi.

## 4. Caméra en direct

Plein écran, au-dessus de la barre d'onglets.

- Viseur : `getUserMedia({ video: { facingMode, width: {ideal: 1920}, height: {ideal: 1080} }, audio: false })`. Caméra arrière (`environment`) par défaut. Le dernier choix est mémorisé (localStorage `moments.facingMode`).
- En haut : **Fermer** (×), la pastille « Pour Kim · 24 h » et **Flash**. Le flash vaut **« Non » à chaque ouverture** de la caméra (le dernier choix n'est pas mémorisé) ; un tap fait Non → Oui → Auto → Non. « Non » s'affiche avec un éclair barré, libellé accessible « Flash : désactivé » (« activé », « automatique »). Le flash n'est affiché que si la piste vidéo expose `torch` dans `getCapabilities()`. Sans torche, on n'invente pas de flash. Avec la caméra avant, le flash est masqué.
- En bas : **vignette Galerie** (ajoute des photos au lot en cours), **Déclencheur** de 80 px, **Basculer** avant/arrière.
- Le déclencheur capture la frame courante dans un canvas, puis ajoute la photo au **lot**. On reste dans la caméra pour enchaîner. Retour : un léger flash blanc de 120 ms, supprimé si `prefers-reduced-motion`, et `navigator.vibrate?.(10)`.
- Dès qu'il y a 1 photo : une bande de vignettes et « N dans le lot » apparaissent, avec un bouton **Suivant** qui mène à l'aperçu.
- Fermer avec un lot non vide demande une confirmation : « Abandonner N photos ? » [Abandonner] [Continuer].
- Les pistes sont coupées (`track.stop()`) à la fermeture, au passage en arrière-plan (`visibilitychange`) et à l'ouverture de l'aperçu.

### 4b. Caméra refusée ou indisponible

Un seul écran, dont le texte d'aide dépend de la cause détectée :

| Cause | Détection | Texte d'aide |
|---|---|---|
| Permission refusée | `NotAllowedError` / `SecurityError` | `camera.denied.body` |
| Pas de caméra | `NotFoundError` / `OverconstrainedError` | `camera.none.body` |
| Caméra occupée | `NotReadableError` | `camera.busy.body` |
| API absente | pas de `mediaDevices.getUserMedia` | `camera.unsupported.body`, avec la carte iPhone si iOS **et** non installée (`!matchMedia('(display-mode: standalone)').matches && !navigator.standalone`) |

Actions : **Choisir dans la galerie** (action principale, dorée), **Réessayer** (relance `getUserMedia`, sauf si l'API est absente) et **Fermer**.

## 5. Aperçu avant publication

- Photo plein écran (`object-fit: contain` sur fond navy ; `cover` seulement si le ratio est proche de 9/19,5). Dégradés en haut et en bas.
- En haut : **Abandonner** (× ; confirmation si le lot contient plus d'une photo), compteur « 2 / 3 », **Retirer** (corbeille). Retirer enlève la photo affichée et propose un toast « Photo retirée · Annuler » pendant 4 s. Si le lot devient vide, on revient à la Source.
- Glisser à gauche ou à droite pour changer de photo. Un tap sur une vignette y mène directement.
- Champ **Légende** (facultatif, une légende par photo, une seule ligne, 80 caractères maximum, compteur « 18/80 »). Quand le clavier est ouvert, le champ remonte au-dessus et la bande de vignettes se masque.
- Bande de vignettes, avec la vignette active entourée d'or, plus une case **+** pour ajouter depuis la galerie (dans la limite de 10).
- En bas : « Pour Kim · disparaît dans 24 h » et le bouton **Partager** (« Partager » pour 1 photo, « Partager les N » au-delà ; EN : « Share » / « Share all N »). Le bouton grandit avec son libellé et n'est jamais tronqué.
- **Partager** : crée le lot, met les photos dans la file d'envoi (TECH §3), ferme le flux et revient **immédiatement** à l'écran d'origine.

## 6. Envoi

- **En cours** : un bandeau crème apparaît sous l'en-tête de l'écran courant, avec la vignette, « Envoi des moments… », « 2 sur 3 », une barre de progression et un bouton × qui annule les photos pas encore envoyées. Ton avatar affiche l'arc doré. Tout reste utilisable pendant ce temps.
- **Envoyé** : le bandeau affiche « N moments partagés avec Kim · Visibles jusqu'à demain HH:MM » avec un lien [Voir]. Il se ferme seul après 4 s, ou en le glissant vers le haut. Ton avatar prend l'anneau crème.
- **Notification pour l'autre** : **une seule** par lot, envoyée quand le lot est complet : « Grégory a partagé 3 moments ». Si l'auteur a déjà déclenché une notification dans les 30 dernières minutes, on n'en envoie pas de nouvelle. Le partenaire peut couper ces notifications dans Profil › Notifications (réglage existant, étendu).
- **Échec** (§9b).

## 7. Visionneuse

Commune à la story de l'autre et à la sienne. Elle s'ouvre en plein écran, par-dessus tout.

**Structure :** photo (`contain` sur navy), dégradé haut (190 px) et dégradé bas (300 px), barres de progression segmentées (3 px, 4 px d'écart), puis une ligne d'en-tête : avatar 34 px, prénom, heure du moment, et Fermer à droite. La légende s'affiche dans une pastille translucide au-dessus de la zone basse.

**Gestes :**
| Geste | Effet |
|---|---|
| Tap sur le tiers gauche | Moment précédent (au premier moment : il redémarre) |
| Tap ailleurs | Moment suivant (après le dernier : fermeture) |
| Appui long ≥ 250 ms | Pause tant que le doigt reste posé ; en-tête, barres et zone de réaction s'estompent |
| Glisser vers le bas > 100 px ou à grande vitesse | Fermer |
| Clavier | ← / → précédent/suivant, Espace pause, Échap fermer |

- Durée : 5 s par moment, mise en pause quand l'onglet est caché, quand un champ a le focus ou quand une feuille est ouverte.
- Ouverture : zoom depuis l'avatar (240 ms). Fermeture : glissement vers le bas. Avec `prefers-reduced-motion` : fondu de 120 ms, pas de zoom, barres pleines d'un coup.
- Le moment suivant est préchargé.
- Annonce lecteur d'écran (`aria-live="polite"`) : « Moment 2 sur 3, 14 h 32 », puis la légende.

### 7a. Story de l'autre : réagir et répondre

- Rangée de **6 emojis**, le même jeu que le message du jour (réutilise le composant). Un tap envoie la réaction tout de suite et affiche la pastille « ❤️ Réaction envoyée » pendant 1,5 s, sans mettre la story en pause. Une seule réaction par personne et par moment : un nouveau tap la remplace, un tap sur la même l'enlève.
- **Champ « Un petit mot pour Kim… »** (280 caractères au plus) : le focus met la story en pause. Le bouton à droite est un cœur (réaction ❤️) quand le champ est vide, puis devient **Envoyer** dès qu'il contient du texte. Après l'envoi : toast « Mot envoyé », le champ se vide, la lecture reprend.
- Le passage à « vu » est enregistré dès qu'un moment est affiché au moins 1 s (ou tout de suite si l'utilisateur passe au suivant volontairement).

### 7b. Sa propre story

- Pas de zone de réaction. À la place :
  - les réactions et mots reçus pour le moment affiché : « ❤️ Kim a réagi », puis les bulles des mots avec leur heure ;
  - un « vu » discret : une fois le moment vu, un œil de 14 px et le prénom seul (« Kim »), 13 px, crème à 74 %. Le lecteur d'écran lit « Vu par Kim à 14:40 ». Tant que le moment n'est pas vu, rien ne s'affiche ;
  - une **bande de vignettes** de tous ses moments actifs ; seules les vignettes vues portent une pastille œil de 16 px (pas de rond vide). Un tap mène au moment, et une case « + » en bout de bande ouvre la Source.
- **Supprimer** (corbeille dans l'en-tête) : met en pause et ouvre une feuille de confirmation. « Supprimer ce moment ? Il disparaît pour Kim et de votre calendrier. Sa réaction et son mot seront supprimés aussi. » [Supprimer] (rouge `#A83A28`, texte blanc) [Annuler]. Après suppression, on passe au moment suivant, ou on ferme s'il n'en reste aucun. Aucune notification n'est envoyée.

## 8. Archive dans le calendrier

- On réutilise la bottom sheet calendrier existante, celle des messages du jour.
- Repères par jour, cumulables :
  - **point** or foncé `#8E6A22` sous le chiffre = message du jour (existant) ;
  - **anneau fin** or foncé de 1,5 px autour du chiffre = au moins un moment ce jour-là ;
  - **disque encre** = aujourd'hui (existant).
- Une légende permanente en bas de la feuille explique ces trois repères.
- **Détail du jour** (tap sur un jour) : titre « Samedi 5 décembre », retour vers le mois, puis dans l'ordre :
  1. le message du jour (existant) ;
  2. « Moments de Kim · N » en grille de 3 colonnes (vignettes 3:4, heure en bas à gauche) ;
  3. « Tes moments · N », avec une pastille œil de 16 px sur les seuls moments vus.
- Un tap sur une vignette ouvre la visionneuse en **mode archive** : mêmes gestes, réactions et mots affichés en lecture seule, pas de saisie, pas de suppression. La suppression ne se fait que pendant les 24 h, depuis sa story.

## 9. États vides et erreurs

### 9a. Aucune story chez l'autre
Un tap sur son avatar sans anneau ouvre une petite feuille, pas un écran vide. Elle contient l'avatar, « Kim n'a encore rien partagé aujourd'hui », « Ses moments apparaîtront ici dès qu'elle en publie un. », le bouton [Lui faire signe] (même action que dans le Profil : une fois par jour, puis l'état « Signe envoyé ») et le bouton [Partager un moment].

### 9b. Échec d'envoi
- Un bandeau `role="alert"` reste affiché sous l'en-tête jusqu'à résolution : « N moments non envoyés · Connexion interrompue. Ils sont gardés sur ton téléphone. » avec [Voir] (rouvre l'aperçu du lot pour retirer une photo) et [Réessayer].
- Ton avatar porte la pastille « ! ».
- Nouvelle tentative automatique au retour du réseau (`online`) et à chaque ouverture de l'app (TECH §3).
- Fichier refusé (format illisible, trop lourd après compression) : le moment concerné est retiré du lot, avec un toast explicite. Le reste du lot part normalement.

### 9c. Hors ligne
- Visionneuse : une pastille « Hors ligne » en haut. Les moments déjà en cache s'affichent. Pour les autres, un message remplace la photo : « Ce moment n'est pas encore chargé. Il s'affichera dès que tu seras en ligne. »
- Les réactions et les mots partent en file d'attente, avec la mention « Ta réponse partira à ton retour en ligne ».
- Partager hors ligne : le lot entre dans la file d'attente et le bandeau indique « Sera envoyé à ton retour ».

## 10. Temps réel

Chez les deux personnes, le halo, les photos de la carte du couple, les marques « vu » et les réactions reçues se mettent à jour en direct (Supabase Realtime), sans recharger la page. Une story de l'autre déjà ouverte ne change pas d'ordre en cours de lecture : les nouveaux moments s'ajoutent à la fin.

## 11. Hors périmètre (v1)

Vidéo, texte ou dessin sur la photo, filtres, mentions, enregistrement d'une story de l'autre, capture d'écran détectée, choix d'une durée différente de 24 h.
