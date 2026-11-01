# l’Homme — atlas 3D & simulation du corps humain

Atlas 3D du corps humain construit sur des données anatomiques réelles (Z-Anatomy, CC BY-SA 4.0), avec des écrans Macro, Méso et Micro et une fenêtre « Injecter une pathologie ». L'interface utilise React, Three.js et React Three Fiber.

Outil pédagogique : ce n’est pas un dispositif médical.

## Lancer

```bash
npm install          # copie aussi le décodeur Draco dans public/draco/
npm run dev          # http://localhost:5173
npm run build        # version de production dans dist/
```

Navigation par ancre : `#macro`, `#meso`, `#micro`.

## Modèles anatomiques

Les modèles sont produits par le pipeline décrit dans [pipeline/README.md](pipeline/README.md) :

```bash
npm run assets:build -- --source pipeline/sources/z-anatomy/fbx   # Blender -> public/assets/
npm run assets:check                                              # licences et fichiers
npm run assets:preview                                            # rendu de contrôle
```

En vue Macro, l’appli lit `public/assets/manifest.json` et charge un `.glb` par système : peau, muscles, squelette, viscères, vaisseaux, nerfs.

- **Chargement.** Le LOD2 s’affiche d’abord, puis le LOD1 le remplace. Un système n’est téléchargé qu’une fois sa couche activée.
- **Données des meshes.** Chaque mesh porte `lhomme_id`, `system`, `layer`, `organ` et `fma_id` (extras glTF).
- **Interaction.** La sélection, la surbrillance et les points cliquables se calculent sur ces vrais meshes.
- **Vue « Écorché ».** Elle applique le préréglage `viewPresets.ecorche` du manifest.
- **Sources.** L’écran « Sources et licences » est généré depuis le manifest.

Si les modèles sont absents, aucune forme de remplacement n’est dessinée : l’appli affiche un message.

## Moteur de simulation

`src/sim/` contient un moteur multi-agents déterministe (graine), exécuté dans un Web Worker avec un pas fixe de 0,1 min, découplé de l'affichage. Vitesses : ×1, ×10, ×100.

- **Diffusion-réaction** de l'O₂ et du glucose : ∂C/∂t = D∇²C − ΣJ + S_capillaires, résolue en implicite par gradient conjugué.
- **Absorption** de Michaelis-Menten et bilan d'ATP : 2·J_glc + 28·min(J_glc, J_O₂/6) − entretien − croissance.
- **Machine à états** : active, quiescente, nécrose après τ, lyse, mitose, limite de Hayflick, mutations.
- **Pathologies** : ischémie, mutation tumorale, stress oxydatif. L'infection arrive à l'étape 6.
- **Paramètres sourcés** dans `src/sim/params.js` (PhysiCell et littérature, ou « estimation calibrée »).

```bash
npm test             # tests Vitest du moteur (~40 s)
```

## Structure

```
pipeline/             Blender -> .glb + manifest.json (config, tests, rendu de contrôle)
scripts/              lancement du pipeline, vérification du manifest, copie Draco
src/
  App.jsx             état global (échelle, couches, sélection, simulation, manifest)
  sim/                moteur : paramètres, diffusion, agents, Worker, tests
  hooks/              useSimulation (Worker du moteur), useManifest (assets réels)
  data/               organes, pathologies, valeurs de démo, config
  viewer/             scène 3D : AnatomyModel (systèmes réels), BodyViewer, matériaux
  components/         barre du haut, panneaux, chronologie, fenêtres modales
  screens/            Macro, Méso, Micro
  styles/app.css      jetons de design + composants
```

## À brancher ensuite

- Méso réel (étape 4) : tissu hépatique 3D instancié, piloté par le moteur (remplace la carte de données 2D).
- Micro réel (étape 5) : cellule Allen et molécules PDB (remplace l’illustration SVG).
