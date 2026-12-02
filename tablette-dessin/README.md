# Tablette de dessin

Transforme ta **tablette Samsung Galaxy (avec S Pen)** en **tablette graphique pour ton PC**, par le Wi‑Fi.
Tu dessines sur la tablette, le trait apparaît dans ton logiciel de dessin sur le PC (Krita, Photoshop, Clip Studio Paint, GIMP, MediBang…), **avec la pression du stylet**.

```
 Tablette (Chrome)  ──Wi‑Fi──►  serveur.py (PC)  ──►  stylet virtuel Windows  ──►  Krita / Photoshop…
```

Une page web seule ne peut pas piloter le PC : un petit serveur Python tourne sur le PC, la tablette lui envoie les mouvements du stylet, et il les injecte comme un **vrai stylet** (pression, inclinaison, survol).

## Ce qu'il te faut

- Un PC **Windows 10 (version 1809 ou plus récente) ou Windows 11** – Linux marche aussi, macOS en mode souris.
- **Python 3.8+** sur le PC ([python.org](https://www.python.org/downloads/), coche « Add python.exe to PATH »). Rien d'autre à installer.
- La tablette et le PC sur **le même réseau Wi‑Fi**.

## Utilisation (Windows)

1. Copie le dossier `tablette-dessin` sur ton PC.
2. Double‑clique sur **`lancer-windows.bat`**.
   La première fois, Windows demande d'autoriser Python dans le pare‑feu : coche **Réseaux privés** et accepte.
3. La fenêtre affiche une adresse du type :
   ```
   http://192.168.1.20:8765/?code=482913
   ```
4. Sur la tablette, ouvre cette adresse dans **Chrome** (ou Samsung Internet).
   Le code est mémorisé : la prochaine fois, `http://192.168.1.20:8765` suffit.
   Astuce : menu ⋮ → **Ajouter à l'écran d'accueil** pour l'ouvrir en plein écran comme une appli.
5. Ouvre ton logiciel de dessin sur le PC et dessine sur la tablette.

## Sur la tablette

- La zone quadrillée correspond à l'écran du PC (mêmes proportions). Survoler avec le S Pen déplace le curseur sans dessiner.
- **Barre de raccourcis** : annuler, rétablir, pinceau, gomme, zoom, taille de brosse…
  Les boutons à bord pointillé (Déplacer, Pipette…) restent appuyés **tant que ton doigt est dessus** : garde le doigt sur « Déplacer » et bouge le stylet pour faire glisser la toile.
- **Réglages** (⚙) :
  - écran du PC à utiliser (si tu en as plusieurs) et zone couverte (écran entier, centre, moitié…) ;
  - courbe de pression (plus douce / plus ferme) ;
  - doigts ignorés (anti‑paume, par défaut) ou utilisés comme souris ;
  - bouton du S Pen : clic droit, gomme, ou rien ;
  - raccourcis prêts pour **Krita, Photoshop, Clip Studio Paint**, ou personnalisés :
    ```
    ↶ Annuler = ctrl+z
    ✋ Main = space (maintenir)
    Calque = ctrl+shift+n
    ```
    Touches spéciales : `space tab enter esc delete backspace plus minus left right up down home end pageup pagedown f1…f12`. Modificateurs : `ctrl shift alt win`.

## Options du serveur

```bash
python serveur.py --help
```

| Option | Effet |
|---|---|
| `--port 8766` | change le port (défaut 8765) |
| `--nouveau-code` | génère un nouveau code d'appairage |
| `--code 123456` | impose un code |
| `--mode souris` | (Windows) simple souris, sans pression – si le stylet virtuel pose problème |
| `--mode test` | n'injecte rien, affiche les événements (pour essayer l'interface) |
| `--clavier azerty` | (Linux) disposition du clavier pour les raccourcis, détectée sinon |
| `-v` | affiche plus de détails |

Le code et l'écran choisi sont mémorisés dans `config.json`.

## Dépannage

- **La tablette n'arrive pas à se connecter** : vérifie le même Wi‑Fi (pas un réseau « invité »), que le réseau Windows est en « Privé », et que Python est autorisé dans le pare‑feu (Paramètres → Pare‑feu → Autoriser une application → Python, case « Privé »).
- **Pas de pression dans le logiciel** :
  - Krita : Paramètres → Configurer Krita → Paramètres de la tablette → **Windows Ink**.
  - Photoshop : Windows Ink est utilisé par défaut ; sinon active‑le dans les préférences.
  - Clip Studio : Fichier → Préférences → Tablette → **TabletPC (Windows Ink)**.
  - La pastille en bas de la tablette indique « pression ✓ » quand le stylet virtuel est actif.
- **Le trait est décalé** : avec plusieurs écrans, choisis le bon dans les Réglages.
- **Un raccourci ne fait rien** : chaque logiciel a ses propres touches ; adapte la liste dans les Réglages (ex. Krita : zoom = `ctrl+plus` ou `=` selon la version).

## Linux

Le serveur crée une tablette graphique virtuelle (`/dev/uinput`) reconnue par X11 et Wayland, avec pression et inclinaison :

```bash
sudo modprobe uinput
sudo python3 serveur.py
```

Pour éviter `sudo` : `sudo usermod -aG input $USER`, puis une règle udev `KERNEL=="uinput", GROUP="input", MODE="0660"` dans `/etc/udev/rules.d/99-uinput.rules`, et redémarre.

## macOS

Fonctionne en mode souris (Quartz) : autorise le Terminal dans Réglages Système → Confidentialité → **Accessibilité**. `ctrl` dans les raccourcis devient `cmd`. Non testé sur Mac réel.

## Sécurité

Le serveur n'écoute que sur ton réseau local et exige le code d'appairage : quelqu'un qui ne le connaît pas ne peut pas piloter ton PC. N'expose pas ce port sur Internet. Ferme la fenêtre du serveur quand tu ne dessines pas.
