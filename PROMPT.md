# Prompt à coller dans Claude Code

> Copie tout le dossier `docs/stories/` et le dossier `wireframes/` à la racine du repo « Nos envies », puis colle le texte ci-dessous dans Claude Code, à la racine du projet.

---

Tu vas implémenter la fonctionnalité **« Moments »** (des stories façon Snapchat, mais pour deux personnes) dans « Nos envies », notre PWA privée de couple. Stack : React + Vite, vite-plugin-pwa et Supabase (auth, Postgres, Realtime, Storage), hébergement Vercel. La couche de données bascule entre un mode local et le mode Supabase.

## Sources de vérité (à lire en entier avant d'écrire du code)

1. `docs/stories/SPEC.md` : comportement attendu, écran par écran, avec gestes et états.
2. `docs/stories/DATA.md` : schéma SQL, RLS, Storage, Realtime, notifications.
3. `docs/stories/TECH.md` : caméra web, compression, file d'envoi, visionneuse, hors-ligne, accessibilité.
4. `docs/stories/I18N.md` : tous les libellés FR/EN.
5. `docs/stories/ACCEPTANCE.md` : critères d'acceptation et plan de test.
6. `docs/stories/TASKS.md` : ordre de livraison, en petites PR.
7. `wireframes/index.html` : les 19 maquettes à ouvrir dans un navigateur. Elles fixent la mise en page, la hiérarchie et les états, pas les pixels exacts. Pour le rendu final, reprends les composants existants de l'app.

En cas de contradiction : SPEC > ACCEPTANCE > maquettes > TECH. Signale chaque contradiction que tu rencontres au lieu de trancher en silence.

## Règles de travail

- **Étape 0 obligatoire, sans écrire de code** : explore le repo et rends-moi un état des lieux de 30 lignes au maximum. Il doit couvrir : où vivent l'en-tête des onglets et l'avatar, l'écran Profil, le message du jour et ses réactions emoji, le calendrier en bottom sheet, le système i18n, le client Supabase et la bascule local/partagé, le schéma actuel (nom de la table couple, helper RLS d'appartenance), l'existant en notifications push, et les tests en place. Termine par la liste des écarts entre `DATA.md` et l'existant, puis **attends ma validation**.
- Réutilise l'existant avant d'en créer : composant de réactions du message du jour, bottom sheet, calendrier, tokens de couleur, i18n, client Supabase. Ne crée pas de seconde implémentation d'un composant qui existe déjà.
- Adapte le SQL de `DATA.md` au schéma réel (noms de tables, helper d'appartenance au couple). Ne crée pas de table `couples` si elle existe sous un autre nom.
- Une étape de `TASKS.md` = une branche `feat/moments-<étape>` = un commit propre et testé. Lance le lint, le typage s'il existe et les tests avant chaque commit. Ne pousse rien et n'ouvre aucune PR sans mon accord.
- Aucun libellé en dur : tout passe par l'i18n, en FR et en EN, avec les clés de `I18N.md`.
- Aucune nouvelle dépendance lourde. Celles autorisées sont listées dans `TECH.md` ; pour toute autre, demande-moi d'abord.
- Migrations SQL : un fichier versionné dans `supabase/migrations/` (ou l'emplacement existant), idempotent si possible. Ne l'applique jamais sur la base de production sans mon accord explicite.
- Fonctionnalités web : détecte-les à l'exécution (caméra, torche, Web Push, Vibration). Ne lis jamais le user-agent pour décider si une fonctionnalité existe, sauf pour choisir un texte d'aide.
- Accessibilité non négociable : zones tactiles ≥ 44 px, `prefers-reduced-motion` respecté, contrôles au clavier dans la visionneuse, contraste AA.
- À la fin de chaque étape, donne-moi un récapitulatif de 5 lignes maximum : ce qui marche, comment le tester sur iPhone, ce qui reste.

Commence par l'étape 0.
