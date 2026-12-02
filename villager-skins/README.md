# Villager Skins (mod Fabric, Minecraft 1.21 → 26.3)

Donnez à un villageois le skin de votre choix avec une simple étiquette.
Le villageois perd son modèle de villageois et prend **le modèle standard d'un joueur**
(bras larges « Steve » ou bras fins « Alex »), pour que n'importe quel skin trouvé sur Internet s'applique correctement.

## Utilisation

1. Renommez une étiquette dans une enclume, par exemple **`skin:Notch`**, puis utilisez-la sur un villageois.
2. Le villageois prend le skin, et son nom affiché devient « Notch ».

| Nom de l'étiquette | Skin utilisé | Nom affiché |
|---|---|---|
| `skin:Notch` | `notch.png` du dossier, sinon le skin du joueur Minecraft « Notch » | Notch |
| `Bob skin:Notch` | idem | Bob |
| `Bob` | `bob.png` s'il existe dans le dossier (sinon le villageois reste normal) | Bob |

Pour enlever le skin, renommez le villageois avec une autre étiquette.

### Vos propres skins

Déposez des fichiers PNG dans **`.minecraft/config/villagerskins/`** (le dossier est créé au premier lancement) :

- `pirate.png` → étiquette `skin:pirate` (ou simplement `pirate`) ;
- `alex_slim.png` → `_slim` force le modèle bras fins ; `_wide` force le modèle bras larges.
  Sans suffixe, le modèle est détecté automatiquement.

Formats acceptés : 64x64 (format actuel), 64x32 (ancien format, converti automatiquement comme le fait le jeu),
et les skins HD carrés (128x128, 256x256…).

Les fichiers ajoutés sont pris en compte en quelques secondes ; après avoir **modifié** un fichier existant, appuyez sur **F3+T**.

## Réglages

`config/villagerskins.properties` :

| Clé | Par défaut | Rôle |
|---|---|---|
| `prefix` | `skin:` | Préfixe qui désigne le skin dans le nom |
| `online_skins` | `true` | Télécharger le skin d'un joueur Minecraft quand aucun fichier ne correspond |
| `match_plain_names` | `true` | Un villageois nommé exactement comme un fichier prend ce skin sans préfixe |
| `hide_prefix_in_name` | `true` | Cacher `skin:…` dans le nom affiché |
| `wandering_traders` | `true` | Appliquer aussi les skins aux marchands ambulants |

## Multijoueur

Le mod est **uniquement côté client** : il fonctionne sur n'importe quel serveur, même vanilla, car il se sert
du nom du villageois, que le serveur envoie déjà à tous les joueurs.
Chaque joueur voit le skin s'il a le mod (et, pour un fichier local, le même fichier dans son dossier ;
les skins de joueurs Minecraft téléchargés sont vus par tous ceux qui ont le mod).
Les joueurs sans le mod voient un villageois normal nommé « skin:Notch ».

## Installation

1. Installez [Fabric Loader](https://fabricmc.net/use/) pour votre version de Minecraft.
2. Mettez **le jar qui correspond à votre version** dans `.minecraft/mods/` (Fabric API n'est pas nécessaire) :

| Jar | Versions de Minecraft |
|---|---|
| `villager-skins-1.0.0+mc1.21.1.jar` | 1.21 – 1.21.1 |
| `villager-skins-1.0.0+mc1.21.3.jar` | 1.21.2 – 1.21.3 |
| `villager-skins-1.0.0+mc1.21.4.jar` | 1.21.4 |
| `villager-skins-1.0.0+mc1.21.5.jar` | 1.21.5 |
| `villager-skins-1.0.0+mc1.21.6.jar` | 1.21.6 |
| `villager-skins-1.0.0+mc1.21.8.jar` | 1.21.7 – 1.21.8 |
| `villager-skins-1.0.0+mc1.21.10.jar` | 1.21.9 – 1.21.10 |
| `villager-skins-1.0.0+mc1.21.11.jar` | 1.21.11 |
| `villager-skins-1.0.0+mc26.1.2.jar` | 26.1 – 26.1.2 |
| `villager-skins-1.0.0+mc26.2.jar` | 26.2 |
| `villager-skins-1.0.0+mc26.3.jar` | 26.3 |

Un seul jar ne peut pas couvrir toutes ces versions : le code de rendu de Minecraft a beaucoup changé
entre 1.21 et 26.x (états de rendu en 1.21.2, file de rendu en 1.21.9, fin de l'obfuscation en 26.1).
Le code est commun ; seules quelques petites classes changent d'une version à l'autre.

## Compiler

Il faut Java 25 (Minecraft 26.x l'exige).

```bash
./gradlew build                 # toutes les versions -> build/libs/
./gradlew build -Ponly=1.21.11  # une seule version
```

Le workflow GitHub Actions `.github/workflows/villager-skins.yml` compile chaque version et publie les jars en artefacts.

## Organisation du code

```
src/common/        code partagé : lecture du nom, chargement et conversion des skins, téléchargement Mojang
src/tex_v1|v2|v3/  enregistrement de la texture (l'API change en 1.21.5 et 1.21.11)
src/render_legacy/ rendu pour 1.21 – 1.21.1
src/render_state/  rendu pour 1.21.2 et plus (« render states »)
src/base_rl|id/    ResourceLocation (jusqu'à 1.21.10) ou Identifier (1.21.11 et plus)
versions/<v>/      version de Minecraft, plage de versions acceptées et dossiers utilisés
```

Le principe : quand le jeu demande le rendu d'un villageois dont le nom désigne un skin prêt,
le mod répond avec son propre rendu, qui utilise le maillage du joueur (`ModelLayers.PLAYER` ou `PLAYER_SLIM`)
et la texture du skin. Tant que le skin charge, ou s'il est introuvable, le villageois garde son apparence normale.
