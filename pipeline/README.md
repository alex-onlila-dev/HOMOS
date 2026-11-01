# Pipeline d'assets — étape 1

Transforme l'atlas **Z-Anatomy** (fichier Blender) en fichiers `.glb` prêts pour l'appli, un par système, avec trois niveaux de détail, et génère `public/assets/manifest.json`.

## Prérequis

- **Blender 4.0 ou plus récent** (testé avec 5.2.3 LTS, `brew install --cask blender`). Sinon, définis `BLENDER=/chemin/vers/blender`.
- Les modèles Z-Anatomy (licence CC BY-SA 4.0), sous l'une de ces deux formes :
  - **les FBX du dépôt GitHub** (testé) : https://github.com/LluisV/Z-Anatomy/tree/PC-Version/Resources/Models/FBX, à placer dans `pipeline/sources/z-anatomy/fbx/` (environ 230 Mo, exclus de git) ;
  - le `.blend` complet, sur le Google Drive cité dans le README de ce dépôt.
- Node 20.11 ou plus récent, Python 3 pour les tests.

## Commandes

```bash
# 1. Analyser sans exporter : systèmes, suffixes, objets non classés
npm run assets:list -- --source pipeline/sources/z-anatomy/fbx

# 2. Exporter tous les systèmes (ou --systems skeleton,viscera)
npm run assets:build -- --source pipeline/sources/z-anatomy/fbx

# 3. Vérifier licences, attributions et fichiers
npm run assets:check

# 4. Rendu de contrôle -> pipeline/build/preview.png (vue « écorché », LOD1)
npm run assets:preview
npm run assets:preview -- --preset none --lod 0

# Corps féminin (Visible Human Female : atlas HRA + muscles de l'Université de Denver)
npm run assets:list:female
npm run assets:build:female
npm run assets:preview -- --body female --out pipeline/build/preview-female.png

# Tests de la nomenclature (sans Blender)
npm run assets:test
```

Le rapport détaillé, avec les objets non classés, est écrit dans `pipeline/build/report.json`.

## Ce que fait le script

1. **Collecte.** Il garde les meshes non vides. Il ignore ceux des collections exclues (étiquettes, régions, caméras…) et les doublons exacts (même maillage, même position).
2. **Classement.** Il cherche d'abord une règle sur le nom : par exemple, le cœur va dans les viscères. Sinon, il se sert du chemin des collections, en partant de la racine.
3. **Nommage.** `Femur.l` devient `femur_L`, `Left lung` devient `lung_L`, et `Right lobe of liver` devient `liver_right_lobe` (grâce à un alias). Chaque nœud glTF porte en `extras` : `lhomme_id`, `system`, `layer`, `side`, `organ`, `fma_id`, `source_name`.
4. **Nettoyage.** Il détache les objets de leurs parents sans les déplacer, puis fusionne les sommets confondus.
5. **Matériaux PBR.** Il applique la palette de `pipeline.json` (voir plus bas).
6. **Export.** Il produit `public/assets/macro/<système>/<système>_lod{0,1,2}.glb`, compressés en Draco. Les LOD 1 et 2 sont décimés à 35 % et 10 %. Les petites pièces (moins de 300 triangles) ne sont jamais décimées.
7. **Manifest.** Pour chaque asset, il écrit le chemin, l'échelle, la source, l'auteur, la licence, l'attribution, la transformation commune et la liste des structures. Une ré-exécution remplace seulement les assets régénérés.

Le `.blend` source n'est **jamais enregistré**.

## Échelle commune

Les fichiers gardent les unités de la source. Le manifest donne une transformation unique (`transform.scale` et `transform.position`), calculée sur **tout** le corps : il mesure 1,75 m, a les pieds au sol et l'axe Y vers le haut. Tous les systèmes restent ainsi alignés, même exportés séparément.

## Rendu visé : écorché sous verre

La palette de `config/pipeline.json` vise ce look : peau très translucide et légèrement froide, muscles rouge saumon satinés, os ivoire, organes roses, artères rouges, veines bleues, nerfs jaunes.

L'export glTF transmet la couleur, la rugosité, la transmission, le vernis (clearcoat), le reflet satiné (sheen) et l'indice de réfraction. Deux réglages ne passent **pas** par glTF : la sous-surface et l'épaisseur. Ils sont recopiés dans `manifest.json → materials`, et l'appli les appliquera à l'étape 2 avec `MeshPhysicalMaterial`, un environnement HDR studio et un fond blanc.

## Ajuster les règles

Tout se règle dans `config/pipeline.json`, sans toucher au script :

| Clé | Rôle |
|---|---|
| `systems` | Expressions régulières de collection (`collections`) et de nom (`names`), couche de l'appli, matériau par défaut |
| `exclude` | Collections et noms à ignorer |
| `materialRules` | Matériau par motif d'identifiant (veines, artères, tendons…) |
| `organs` | Lien vers les organes cliquables de l'appli (`src/data/anatomy.js`) |
| `aliases` | Nom source vers identifiant imposé |

Identifiants FMA : `config/fma.csv` ne contient qu'une amorce de 13 structures. Pour le compléter, utilise la table des parties de BodyParts3D, qui associe chaque identifiant FMA à un nom anglais.

## Conventions Z-Anatomy observées dans les FBX

| Suffixe ou nom | Signification | Traitement |
|---|---|---|
| `.l` / `.r` | côté gauche / droit | `_L` / `_R` |
| `.g` | groupe (objet vide) | sert au classement et à l'organe |
| `.t`, `.s`, `.j`, `.i` | étiquettes et traits d'étiquettes | exclu |
| `.ol`, `.er`, `.o1r`… | zones d'origine et d'insertion musculaires peintes sur les os | exclu |
| `Cross Section …` | plans de coupe | exclu |
| `Hairs …` | cheveux et poils | exclu |

Chaque FBX devient une collection (« SkeletalSystem100.fbx » donne « SkeletalSystem »). Le système vient de cette collection, sauf pour les groupes cités dans `groups`. L'organe cliquable vient du nom ou du groupe parent : toutes les pièces de `Brain.g` sont rattachées à `brain`.

## Limites connues

- **Peau.** Elle provient de « Regions of human body » : la surface est découpée en 252 régions (cuisse, avant-bras…). Ce n'est pas une enveloppe d'un seul tenant, mais ces régions se raccordent.
- **Corps masculin seulement.** BodyParts3D, et donc Z-Anatomy, provient d'un donneur masculin. Le corps féminin vient d'autres sources (voir « Corps féminin »).
- **Systèmes vasculaire et lymphatique.** Ils sont regroupés dans le même fichier (`vascular`) ; les ganglions ont leur propre couleur.

## Corps féminin

C'est le corps réel d'**une seule donneuse**, la Visible Human Female de la National Library of Medicine. Config : `config/vh-female.json`, qui hérite de `hra-female.json`, elle-même héritant de `pipeline.json`.

Il combine deux sources :
- **Human Reference Atlas** (HuBMAP, CC BY 4.0) : peau, seins, utérus, ovaires et trompes, organes, yeux, cerveau, moelle épinière, vaisseaux, colonne, bassin et os des jambes.
- **Université de Denver** (Andreassen et al., *Scientific Data* 2023, CC BY 4.0) : 76 muscles du bassin et des membres inférieurs, segmentés sur les coupes de la même femme. Leur archive « Final 3D STL Models » se décompresse dans `sources/du-vh-female/`.

Le recalage des muscles de Denver sur l'atlas se fait en deux temps :
1. **Similitude globale** sur le bassin et le sacrum (environ 2 mm d'écart). Elle comprend une symétrie, parce que le repère des coupes de Denver est « gaucher ».
2. **Recalage os par os par ICP** (fémurs, tibias et fibulas, rotules), car les jambes n'ont pas la même posture dans les deux jeux. Écart de 3 à 5,5 mm par os. L'échelle de chaque os vient du rapport de ses longueurs mesurées. Chaque sommet de muscle suit ses os les plus proches, avec un mélange progressif aux articulations.

L'export échoue si un os dépasse 6 mm d'écart. Les os, cartilages et ligaments de Denver ne servent que de repères : ceux de l'atlas sont conservés.

**Absents de toute source libre** : muscles du tronc et des membres supérieurs, squelette du thorax et des bras, vagin et vulve, nerfs périphériques.

```bash
npm run assets:build:female
npm run assets:preview -- --body female --preset none --out pipeline/build/preview-female.png
```

## Licences

Les fichiers dérivés de Z-Anatomy restent sous **CC BY-SA 4.0** (partage dans les mêmes conditions). L'attribution complète est dans `config/sources.json`. `npm run assets:check` refuse tout asset dont la licence n'est pas dans `allowedLicenses`.
