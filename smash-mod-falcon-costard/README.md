# Mod SSBU : « Falcon Costard »

Captain Falcon avec une tête réaliste (photo de référence) et un costume trois pièces.
Slot remplacé : **c00** (le costume par défaut). Format : **ARCropolis** (Switch moddée ou émulateur).

## Contenu de ce dossier

```
references/                 9 vues de la tête (face, profils, plongée, contre-plongée), agrandies x4
mod/Falcon Costard/         dossier du mod à copier tel quel sur la SD
  info.toml                 infos affichées dans le gestionnaire de mods
  fighter/captain/model/body/c00/   ← le modèle 3D et les textures exportés depuis Blender iront ici
  ui/replace/chara/chara_X/         ← les portraits (CSS, versus, résultats…) iront ici
```

Les fichiers du modèle (`model.numdlb`, `.numshb`, `.numatb`, `.nusktb`, `.nutexb`) viennent de **ton propre dump du jeu** :
ils sont protégés par le copyright de Nintendo, donc ils ne sont pas fournis ici. Il faut les extraire puis les modifier.

## Outils à installer (PC)

| Outil | Rôle |
|---|---|
| [ArcExplorer](https://github.com/ScanMountGoat/ArcExplorer) | extraire `fighter/captain/model/body/c00` depuis `data.arc` |
| [Blender 4.x](https://www.blender.org) + [Smash Ultimate Blender](https://github.com/ssbucarlos/smash-ultimate-blender) | importer / exporter les modèles Smash |
| [Switch Toolbox](https://github.com/KillzXGaming/Switch-Toolbox) ou [ultimate_tex](https://github.com/ScanMountGoat/ultimate_tex) | convertir les textures `.nutexb` ↔ `.png` |
| [ssbh_editor](https://github.com/ScanMountGoat/ssbh_editor) | prévisualiser le modèle final et corriger les matériaux |
| [FaceBuilder](https://keentools.io/products/facebuilder-for-blender) (optionnel, version d'essai) | générer la tête 3D à partir des photos de `references/` |

## Étapes

### 1. Extraire Captain Falcon
1. Dans ArcExplorer, ouvre `data.arc` (dumpé depuis ta console).
2. Exporte `fighter/captain/model/body/c00/` en entier.

### 2. Importer dans Blender
1. Plugin Smash Ultimate Blender → *Import* → choisis le dossier `c00`.
2. Tu obtiens l'armature (`model.nusktb`) et les meshes : casque, visage, corps, gants, bottes, etc.

### 3. La tête
1. **Cacher le casque** : supprime les meshes du casque (`Helmet…`) ; garde ceux du visage pour récupérer leurs poids.
2. **Créer la tête** :
   - *Rapide* : FaceBuilder → charge `references/face.png`, `profil_gauche.png`, `profil_droit.png`, place les points, génère le mesh + la texture.
   - *Manuel* : mets `face.png` et `profil_droit.png` en *Reference Images* (vues de face / de côté) et sculpte une tête basse poly (~3 000 triangles) ; projette la texture depuis `face.png`.
3. Cheveux courts et barbe : un mesh simple suffit, la photo en texture fait le reste.
4. Ajuste l'échelle pour qu'elle colle au cou de Falcon (sa tête est assez petite).
5. **Rigging** : parente la tête à l'armature, puis *Data Transfer* (poids de vertex) depuis l'ancien mesh du visage → la tête suit le bone `Head`.
   Supprime ensuite l'ancien visage.
6. Expressions : Falcon change de visage pendant les coups (meshes `…Face_…` / `Eye…`). Le plus simple est que la nouvelle tête garde une expression neutre et de supprimer les meshes d'expression, ou de les cacher dans le `model.numdlb`.

### 4. Le costard
1. Sélectionne le mesh du corps, garde les UV et les poids.
2. Remodèle légèrement : col de chemise, revers de veste, cravate (petit mesh parenté au bone `Bust`/`Neck`).
3. Repeins la texture du corps (exporte la `.nutexb` en `.png`) :
   - veste + pantalon : gris anthracite ou bleu marine, rayures fines facultatives ;
   - chemise blanche, cravate rouge (clin d'œil à l'écharpe de Falcon) ;
   - gants → peau ou gants en cuir noir ; bottes → chaussures de ville noires vernies.
4. Garde l'écharpe ou retire-la, au choix.

### 5. Exporter
1. Plugin → *Export* vers `mod/Falcon Costard/fighter/captain/model/body/c00/`.
2. Reconvertis tes textures `.png` en `.nutexb` avec **le même nom** que les originales (ex. `def_captain_001_col.nutexb`).
3. Ouvre le dossier dans ssbh_editor pour vérifier : pas de mesh manquant, matériaux valides.

### 6. Portraits (optionnel mais conseillé)
Fais un rendu Blender de la pose « victoire » et remplace les fichiers `chara_X_captain_00.bntx` dans les dossiers `ui/replace/chara/chara_X/`
(le 0 = icône de stock, 1 = sélection, 2 = petit portrait, 3 = combat, 4 = résultats, 6 = victoire). Conversion `.png` → `.bntx` : Switch Toolbox.

### 7. Installer
1. Switch avec Atmosphère + **ARCropolis** (ou émulateur avec ARCropolis).
2. Copie `mod/Falcon Costard/` dans `sd:/ultimate/mods/`.
3. Lance le jeu → Captain Falcon, 1ʳᵉ couleur.

## Astuces
- Pour mettre le mod sur un autre slot (ex. c03), renomme `c00` en `c03` et les fichiers `_00.bntx` en `_03.bntx`.
- Si le jeu plante au chargement : c'est presque toujours un nom de texture ou de mesh qui ne correspond pas à l'original. Vérifie dans ssbh_editor.
- Garde le nombre de bones identique : n'ajoute pas de bones à l'armature.
- Si tu publies le mod sur GameBanana, mieux vaut que la personne sur la photo soit d'accord, ou alors utilise ta propre tête.
