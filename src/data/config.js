// Manifest des assets anatomiques réels, généré par le pipeline (npm run assets:build).
export const MANIFEST_URL = '/assets/manifest.json';

// Décodeur Draco servi localement (copié par scripts/copy-draco.mjs).
export const DRACO_PATH = '/draco/';

// Niveaux de détail chargés en Macro : le premier s'affiche vite, le second le remplace.
export const MACRO_LODS = [2, 1];

export const SIM_SPEEDS = [1, 10, 100];

// Graine du moteur : même graine et mêmes injections aux mêmes instants simulés -> même résultat.
export const SIM_SEED = 1;
