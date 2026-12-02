# Undercover

Web app du jeu de l'imposteur, à jouer entre amis sur un seul téléphone qu'on se passe.
Tu peux choisir tes thèmes de mots (séries, jeux vidéo, animés…) et créer les tiens.

Elle fonctionne sur **iOS, Android et PC** : c'est une PWA (Progressive Web App), qu'on peut installer sur l'écran d'accueil et qui marche hors-ligne.

## Fonctionnalités

- 3 à 20 joueurs ; nombre d'undercovers et de Mr. White réglable
- 8 thèmes inclus, découpés en sous-genres (ex. Animés → Naruto, One Piece, Dragon Ball…) : on joue avec un thème entier ou seulement certains sous-genres
- Thèmes perso : création, modification, duplication d'un thème inclus ; chaque paire est rangée dans un sous-genre
- Partage d'un thème par lien (ou fichier `.json`) : celui qui ouvre le lien l'importe
- Distribution secrète des mots, ordre de parole, votes, devinette de Mr. White
- Scores cumulés ; parties et réglages sauvegardés sur l'appareil
- Évite de reproposer une paire déjà jouée
- **Mode en ligne** : chacun sur son téléphone, avec un code de salon à 4 lettres ou un lien d'invitation. Indices à l'oral ou tapés dans l'app, vote depuis chaque téléphone.

## Lancer en local

Aucune installation : ce sont des fichiers statiques.

```bash
python3 -m http.server 8000
```

Puis ouvre http://localhost:8000.

## Mettre en ligne (GitHub Pages)

1. Dans le dépôt GitHub : **Settings → Pages → Source : GitHub Actions**.
2. Fusionne sur `main` : le workflow `.github/workflows/pages.yml` publie le site.
3. Ouvre l'URL `https://<utilisateur>.github.io/<depot>/` sur ton téléphone, puis :
   - **iPhone** : Safari → Partager → « Sur l'écran d'accueil »
   - **Android** : Chrome → ⋮ → « Installer l'application »
   - **PC** : icône d'installation dans la barre d'adresse de Chrome / Edge

À chaque mise à jour, change `VERSION` dans `sw.js` pour que les appareils récupèrent la nouvelle version.

## Mode en ligne (Firebase)

Le mode en ligne utilise Firebase Realtime Database (formule gratuite Spark). La configuration est dans `online.js` (`FIREBASE_CONFIG`).

Dans la console Firebase du projet :
1. **Authentication → Méthode de connexion → Anonyme** : activée.
2. **Realtime Database → Règles** : coller le contenu de `database.rules.json` puis **Publier**.
   Ces règles empêchent un joueur de lire le mot des autres ou les rôles.

Le téléphone de l'hôte fait office d'arbitre (distribue les rôles, compte les votes) : il doit rester ouvert pendant la partie.

### Tester en local avec les émulateurs

```bash
npx firebase-tools emulators:start --project underkpuche --only auth,database
```

Puis ouvre http://localhost:8000/?emu=127.0.0.1 dans plusieurs navigateurs (ou fenêtres de navigation privée) : chaque navigateur est un joueur différent.

## Ajouter des thèmes inclus

Édite `words.js` : chaque thème a un `id`, un `name`, un `emoji` et une liste de `subgenres`, chacun avec un `name` et des `pairs` (deux mots proches).

Dans l'app, un thème perso s'écrit ainsi :

```
[Marvel]
Iron Man / Captain America
Thor / Loki

[DC]
Batman / Superman
```

## Structure

| Fichier | Rôle |
|---|---|
| `index.html` | Page unique |
| `styles.css` | Styles (mobile d'abord) |
| `app.js` | Logique du jeu et des écrans |
| `words.js` | Thèmes de mots inclus |
| `online.js` | Mode en ligne (Firebase) |
| `database.rules.json`, `firebase.json` | Règles de sécurité de la base, config des émulateurs |
| `sw.js` | Cache hors-ligne |
| `manifest.webmanifest`, `icons/` | Installation en tant qu'app |

## Autre outil : tablette de dessin

Le dossier [`tablette-dessin/`](tablette-dessin/) contient un outil séparé pour utiliser une tablette Samsung Galaxy (S Pen) comme tablette graphique pour le PC. Voir son [README](tablette-dessin/README.md).
