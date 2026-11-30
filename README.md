# Undercover

Web app du jeu de l'imposteur, à jouer entre amis sur un seul téléphone qu'on se passe.
Tu peux choisir tes thèmes de mots (séries, jeux vidéo, animés…) et créer les tiens.

Elle fonctionne sur **iOS, Android et PC** : c'est une PWA (Progressive Web App), qu'on peut installer sur l'écran d'accueil et qui marche hors-ligne.

## Fonctionnalités

- 3 à 20 joueurs ; nombre d'undercovers et de Mr. White réglable
- 8 thèmes inclus : Séries, Jeux vidéo, Animés, Films, Nourriture, Animaux, Sport, Quotidien
- Thèmes perso : création, modification, duplication d'un thème inclus
- Partage d'un thème par lien (ou fichier `.json`) : celui qui ouvre le lien l'importe
- Distribution secrète des mots, ordre de parole, votes, devinette de Mr. White
- Scores cumulés ; parties et réglages sauvegardés sur l'appareil
- Évite de reproposer une paire déjà jouée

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

## Ajouter des thèmes inclus

Édite `words.js` : chaque thème a un `id`, un `name`, un `emoji` et une liste de `pairs` (deux mots proches).

## Structure

| Fichier | Rôle |
|---|---|
| `index.html` | Page unique |
| `styles.css` | Styles (mobile d'abord) |
| `app.js` | Logique du jeu et des écrans |
| `words.js` | Thèmes de mots inclus |
| `sw.js` | Cache hors-ligne |
| `manifest.webmanifest`, `icons/` | Installation en tant qu'app |
