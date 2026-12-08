# Éditeur de feu de pharmacie 16×16

Dessine des animations pour une enseigne LED Pharmacie du Pipo (matrice 16×16, 4 blocs 8×8)
et génère les 4 images binaires à charger dans les EPROM 27C64.

---

## Structure du projet

```
appli/
├── editeur_feu_pharmacie.html   ← Interface (ouvrir dans le navigateur)
├── src/
│   └── eprom.js                 ← Logique métier pure (zéro dépendance)
├── tests/
│   └── eprom.test.js            ← Suite de tests Vitest
├── backend/
│   └── clau image.py            ← Référence Python (générateur original)
├── package.json
└── README.md
```

---

## Lancer l'éditeur

Aucun serveur requis. Ouvrez simplement :

```
editeur_feu_pharmacie.html
```

dans votre navigateur (double-clic ou `Fichier > Ouvrir`).

> **Remarque :** Les téléchargements `.bin` fonctionnent directement depuis
> le système de fichiers local grâce aux API `Blob` + lien `<a download>`.

---

## Lancer les tests

Pré-requis : [Node.js ≥ 18](https://nodejs.org/) et npm.

```bash
# Dans le dossier appli/
npm install      # installe Vitest (dev-dependency)
npm test         # vitest --run  → rapport dans le terminal
```

Tous les tests sont dans `tests/eprom.test.js` et couvrent :

| Sujet | Ce qui est vérifié |
|---|---|
| Test golden | Trame croix HG → `[0xC0×6, 0xFF×2]` |
| Taille | Chaque image = 8192 octets exactement |
| Périodicité | `buf[a] === buf[a + 8×per]` |
| Polarité | `act=false` → complément bit à bit |
| Miroir | `mir=true` → bit-reverse octet par octet |
| Séquence 2 trames | Slots corrects, `perfectLoop = true` si `per%T=0` |
| Validation | `T > per` → erreur ; `per%T ≠ 0` → warning |
| `fitLastFrame` | `T` devient `per` sans muter l'original |
| Sérialisation | Aller-retour JSON identique ; rejets stricts |
| ZIP | Signature PK, CRC-32 cohérent, taille correcte |

---

## Utiliser l'éditeur

1. **Dessiner** — clic gauche allume, clic droit éteint.
   Boutons : Tout effacer / Tout allumer / Inverser / décalages / miroirs.
2. **Trames** — `+ Trame vide`, `Dupliquer`, `Supprimer`, réordonnez avec `◀ ▶`.
   Choisissez un modèle dans la liste déroulante.
3. **Durée** — Saisissez le nombre de balayages (1–128) pour la trame sélectionnée.
4. **Paramètres** — Choisissez 512 ou 1024 balayages de boucle,
   cochez « LEDs actives à l'état haut » et « Inverser l'ordre des colonnes » selon votre câblage.
5. **Ajuster** — Si la durée totale T ne divise pas `per` exactement, le bouton
   « Ajuster la dernière trame » allonge la dernière trame pour que `T = per`.
6. **Télécharger** — `⬇ Télécharger les 4 .bin` génère et télécharge
   `memoire_HG.bin`, `memoire_HD.bin`, `memoire_BG.bin`, `memoire_BD.bin`.
7. **Projet** — « Enregistrer le projet » sauvegarde un fichier `.json` ;
   « Ouvrir un projet » le recharge.

---

## Comparer avec le générateur Python de référence

Pour vérifier que les fichiers produits sont identiques au script Python :

```bash
# Générer les .bin Python (depuis backend/)
cd backend
python "clau image.py"

# Comparer avec les .bin produits par l'éditeur
# (après téléchargement dans le même dossier)
python - <<'EOF'
import sys, pathlib

for q in ('HG', 'HD', 'BG', 'BD'):
    ref = pathlib.Path(f'memoire_{q}.bin').read_bytes()
    gen = pathlib.Path(f'../memoire_{q}.bin').read_bytes()
    if ref == gen:
        print(f'memoire_{q}.bin : IDENTIQUE ✓')
    else:
        diffs = sum(a!=b for a,b in zip(ref,gen))
        print(f'memoire_{q}.bin : {diffs} octets différents ✗')
EOF
```

> Le script Python de référence utilise NB_TRAMES=256, MAINTIEN=2, soit T=256 et per=512.
> Pour reproduire exactement ce comportement dans l'éditeur, créez 256 trames de durée 2.

---

## Architecture — séparation logique / interface

| Couche | Fichier | Dépendance DOM |
|---|---|---|
| Logique métier | `src/eprom.js` | **aucune** |
| Interface | `editeur_feu_pharmacie.html` | oui — appelle `Eprom.*` |

`eprom.js` s'exporte comme `window.Eprom` dans le navigateur et comme `module.exports`
en Node/CommonJS, sans aucun import ni bundler requis.

---

## Format du projet JSON (rétro-compatible)

```json
{
  "v": 1,
  "per": 512,
  "act": true,
  "mir": false,
  "frames": [
    { "h": 2, "g": "0000...0000" }
  ]
}
```

- `per` : 512 ou 1024 (taille de boucle en balayages)
- `act` : true = LEDs actives à l'état haut
- `mir` : true = colonnes dans l'ordre inverse
- `frames[i].g` : chaîne de 256 caractères `'0'`/`'1'` (index = y×16 + x)
- `frames[i].h` : durée entière 1–128 balayages
