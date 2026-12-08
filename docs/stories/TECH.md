# Moments : notes techniques

## 0. Dépendances autorisées

- `idb-keyval` (ou l'équivalent déjà présent) : file d'envoi et cache local.
- `exifr` (version allégée, parse partiel) : lire `DateTimeOriginal` et l'orientation. Facultatif : sans lui, `taken_at` vaut `file.lastModified`.
- Rien d'autre sans accord : pas de lib de gestes, pas de lib de carrousel, pas de lib de caméra. La compression se fait au canvas.

## 1. Caméra web

```ts
const supported = !!navigator.mediaDevices?.getUserMedia;
const stream = await navigator.mediaDevices.getUserMedia({
  video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 } },
  audio: false,
});
// <video autoplay playsinline muted> obligatoire sur iOS
```
- **Bascule avant/arrière** : stopper toutes les pistes, puis rappeler `getUserMedia` avec l'autre `facingMode`. Afficher le viseur de la caméra avant en miroir (`scaleX(-1)`), et enregistrer la photo capturée en miroir elle aussi, telle que vue dans le viseur (changé le 2026-12-07 à la demande de Grégory ; à l'origine, la photo n'était pas inversée).
- **Capture** : `canvas.drawImage(video, …)` à la résolution réelle de la piste (`videoWidth`/`videoHeight`), puis `canvas.toBlob('image/jpeg', 0.85)`. `ImageCapture.takePhoto()` n'existe pas dans Safari : ne pas l'utiliser.
- **Torche** : `track.getCapabilities?.().torch`, puis `track.applyConstraints({ advanced: [{ torch: true }] })`. « Auto » = torche allumée au moment de la capture seulement, sur l'arrière. Si `torch` est absent, le bouton est masqué.
- **Erreurs** : se baser sur `err.name` (tableau de SPEC §4b).
- **iPhone, installée sur l'écran d'accueil** : la permission caméra peut être redemandée à chaque session. C'est normal, on ne le contourne pas.
- **Repli natif** : `<input type="file" accept="image/*" capture="environment">`. Il ouvre l'appareil photo du système sans permission web. L'attribut `capture` est incompatible avec `multiple` : une photo par ouverture.
- **À vérifier sur appareil réel** : la contrainte du cahier des charges dit que la caméra web ne marche que dans l'app installée sur iPhone. Teste aussi dans Safari non installé et note le résultat dans le récap. L'interface s'appuie de toute façon sur la détection, jamais sur cette hypothèse.

## 2. Préparation des images (côté client, avant envoi)

1. Décoder avec `createImageBitmap(file, { imageOrientation: 'from-image' })`. Si ça échoue (HEIC non décodable, fichier corrompu), retirer le fichier du lot et afficher le toast `moments.error.unreadable`. iOS convertit en général le HEIC en JPEG dans le sélecteur de fichiers.
2. Redimensionner : 1600 px maximum sur le grand côté.
3. Encoder en JPEG qualité 0.82 (WebP si `canvas.toBlob(…,'image/webp')` renvoie bien du WebP, mais le JPEG reste le choix par défaut pour Safari). Viser < 600 Ko. Au-delà de 2 Mo après compression, refaire une passe à 0.7.
4. Générer une **miniature** de 240 px en mémoire (object URL) pour l'aperçu et les bandes de vignettes. Elle n'est pas envoyée.
5. `taken_at` : EXIF `DateTimeOriginal` si présent, sinon `file.lastModified`, sinon `now`. Pour une capture caméra : `now`.
6. Supprimer les métadonnées EXIF (notamment le GPS) : le ré-encodage canvas s'en charge.

## 3. File d'envoi (fiable, reprise après fermeture)

- Persister dans IndexedDB : `{ batchId, momentId, blob, caption, takenAt, localDay, position, attempts, state }`.
- Le lot est créé (`story_batches`, `status uploading`) **avant** le premier upload.
- Un seul worker de file à la fois (verrou en mémoire, plus `navigator.locks` si disponible), 2 uploads en parallèle au maximum.
- Retentatives : backoff exponentiel 2 s → 4 s → 8 s → 16 s, puis passage en `failed`, avec le bandeau d'échec. Relance automatique sur `online`, `visibilitychange → visible` et au démarrage de l'app.
- Annulation (× du bandeau) : vider les éléments `pending` du lot, puis passer le lot à `cancelled` s'il n'a aucun moment envoyé. Sinon, ajuster `expected_count` et le passer à `complete`.
- Background Sync n'existe pas sur iOS : ne pas compter dessus. On peut l'utiliser en bonus si `SyncManager` existe.
- Progression du bandeau : (moments envoyés + fraction du moment en cours) / total. Si l'upload ne donne pas de progression fine, avancer moment par moment.

## 4. Visionneuse

- Un seul composant `<StoryViewer mode="partner|own|archive" />`, monté dans un portail plein écran, avec `role="dialog"` et `aria-modal="true"`. Le focus est piégé dedans, puis rendu à l'avatar d'origine à la fermeture.
- Gestes avec **Pointer Events** natifs :
  - `pointerdown` démarre un timer de 250 ms ; à expiration, c'est une pause.
  - `pointerup` avant 250 ms et un déplacement < 10 px : c'est un tap (tiers gauche : précédent, sinon suivant).
  - Un déplacement vertical > 100 px (ou une vitesse > 0,5 px/ms) vers le bas ferme la visionneuse ; la vue suit le doigt pendant le geste.
  - `touch-action: none` sur la zone photo uniquement, pas sur le champ de réponse.
- Minuterie via `requestAnimationFrame`, avec la progression lue depuis le temps écoulé, pour éviter la dérive d'un `setInterval`. Pause sur `visibilitychange`, focus d'un champ ou feuille ouverte.
- Préchargement : `new Image().src = signedUrl` du moment suivant. Les URL signées sont mises en cache en mémoire jusqu'à expiration moins 5 min.
- `prefers-reduced-motion: reduce` : pas de zoom d'ouverture, fondu de 120 ms, barre du moment courant affichée pleine sans animation (la minuterie tourne quand même).
- Lisibilité sur photo : les dégradés haut et bas sont **toujours** présents. Le texte reste crème `#F4EFE6`, avec une légère ombre `0 1px 2px rgba(0,0,0,.4)` pour l'en-tête.

## 5. Halo (composant `StoryHalo`)

- Remplace l'ancien anneau segmenté `StoryRing` (supprimé). Un `<span>` en bordure arrondie, posé en absolu sur le cadre de l'avatar, sans animation.
- État calculé par `etatHalo(anneau, { proprietaire })` (`storiesLogic.js`) : `none` sans moment actif ; `new` dès qu'**un** moment est non vu ; sinon `seen`. Ta propre story est toujours `seen`.
- Styles (`HALOS` dans `StoryHalo.jsx`) :
  - navy : `new` = `2.5px solid #D4AE5C` + `box-shadow: 0 0 12px 1px rgba(212,174,92,.55)` ; `seen` = `2px solid #8A93A3`, sans ombre ;
  - crème : `new` = `#A68026` + lueur `rgba(166,128,38,.45)` ; `seen` = `#8A8F99`.
- Pendant un envoi, le halo cède la place à l'arc SVG de progression (inchangé) ; la pastille « ! » d'échec est inchangée.
- Le composant est purement visuel (`aria-hidden`, `data-halo` pour les tests). Le libellé accessible est porté par le bouton parent : « Voir les moments de Kim, 2 non vus ».
- Caméra : `flash` démarre à `'off'` à chaque montage de `CameraMoments` (aucune persistance) ; cycle `['off', 'on', 'auto']`.

## 6. Hors ligne et cache

- Workbox (via vite-plugin-pwa) : runtime cache `CacheFirst` pour les images du bucket `stories`, avec 80 entrées maximum, une expiration à 48 h et un plugin `cacheKeyWillBeUsed` qui **retire le paramètre `token`** de l'URL signée. Sans ce plugin, chaque nouvelle URL signée invaliderait le cache.
- Les données du fil sont gardées en IndexedDB (dernière réponse) pour un affichage instantané au démarrage, puis rafraîchies.
- Les réactions et mots faits hors ligne passent dans une file IndexedDB, rejouée au retour du réseau.

## 7. Accessibilité (récap)

- Zones tactiles ≥ 44 px partout, y compris les emojis (48 px) et les vignettes.
- Visionneuse pilotable au clavier (← → Espace Échap). Les boutons qui n'ont qu'une icône portent un `aria-label`.
- Contraste : texte crème sur navy ou sur dégradé ≥ 4.5:1 ; or `#D4AE5C` jamais utilisé pour du texte sur crème (passer à `#8E6A22`).
- Bandeaux : `role="status"` (envoi et succès) et `role="alert"` (échec).
- Aucune information portée par la seule couleur : vu/pas vu = icône œil ou rond vide ; échec = « ! » plus texte.

## 8. Design tokens à réutiliser

| Rôle | Valeur |
|---|---|
| Fond navy | `#0B1628`, surfaces `#16233A`, `#1A2740` |
| Cartes crème | `#F4EFE6`, carte claire `#FFFDF9` |
| Accent or | `#D4AE5C` (sur navy) · or foncé `#8E6A22` (sur crème) |
| Encre | `#0E1A2E` · texte secondaire `#5C6270` |
| Destructif | `#A83A28` |
| Titres | Cormorant Garamond 600 · Texte : Jost 400/500/600 |
| Rayons | cartes 16–20 px, feuilles 24 px en haut, pilules 999 px |
| Durées | feuille 280 ms, zoom visionneuse 240 ms, fondu réduit 120 ms, toast 4 s |

Si l'app a déjà ses propres tokens (CSS variables, thème), utilise-les et n'ajoute que ce qui manque.
