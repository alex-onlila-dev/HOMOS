import { ORGAN_TISSUE } from './tissues';

// Couches de la vue Macro. `id` correspond au champ `layer` des assets du manifest.
export const LAYERS = [
  { id: 'skin', label: 'Peau', color: '#C9D6DF' },
  { id: 'muscles', label: 'Muscles', color: '#B23A33' },
  { id: 'skeleton', label: 'Squelette', color: '#D8CFB8' },
  { id: 'viscera', label: 'Viscères', color: '#D88A86' },
  { id: 'vascular', label: 'Réseau vasculaire', color: '#D23A2E' },
  { id: 'nerves', label: 'Système nerveux', color: '#E8C547' },
];

export const SYSTEMS = ['Cardiovasculaire', 'Respiratoire', 'Digestif', 'Locomoteur', 'Immunitaire'];

// Organes suivis par la simulation. La position du point cliquable est calculée
// à partir des vrais meshes (champ `organ` posé par le pipeline).
// Les constantes sont des valeurs de démonstration.
export const ORGANS = {
  brain: {
    name: 'Cerveau',
    system: 'Système nerveux',
    location: 'Boîte crânienne',
    vitals: [
      { label: 'Activité', value: 'Normale' },
      { label: 'Débit sanguin', value: '750', unit: 'mL/min' },
    ],
    status: 'ok',
  },
  eye: {
    name: 'Œil',
    system: 'Organes des sens',
    location: 'Orbite',
    vitals: [
      // Valeurs de référence de l'adulte (démonstration, non simulées).
      { label: 'Pression intraoculaire', value: '15', unit: 'mmHg' },
      { label: 'Puissance optique', value: '60', unit: 'δ' },
    ],
    status: 'ok',
  },
  // Organes du corps féminin (Visible Human Female) : pas de constantes simulées.
  uterus: {
    name: 'Utérus',
    system: 'Appareil reproducteur',
    location: 'Petit bassin',
    vitals: [],
    status: 'ok',
  },
  ovaries: {
    name: 'Ovaires',
    system: 'Appareil reproducteur',
    location: 'Fosses ovariennes',
    vitals: [],
    status: 'ok',
  },
  breasts: {
    name: 'Seins',
    system: 'Glandes mammaires',
    location: 'Paroi thoracique antérieure',
    vitals: [],
    status: 'ok',
  },
  heart: {
    name: 'Cœur',
    system: 'Système cardiovasculaire',
    location: 'Médiastin',
    vitals: [
      { label: 'Fréquence', value: '72', unit: 'bpm' },
      { label: 'Débit', value: '5,0', unit: 'L/min' },
      { label: 'SpO₂', value: '98', unit: '%' },
    ],
    status: 'ok',
  },
  lungs: {
    name: 'Poumons',
    system: 'Système respiratoire',
    location: 'Cage thoracique',
    vitals: [
      { label: 'Fréquence', value: '14', unit: '/min' },
      { label: 'Volume courant', value: '500', unit: 'mL' },
    ],
    status: 'ok',
  },
  liver: {
    name: 'Foie',
    system: 'Système digestif',
    location: 'Hypocondre droit',
    vitals: [
      { label: 'Perfusion', value: 'Normale' },
      { label: 'Débit sanguin', value: '1,5', unit: 'L/min' },
    ],
    status: 'ok',
  },
  stomach: {
    name: 'Estomac',
    system: 'Système digestif',
    location: 'Épigastre',
    vitals: [{ label: 'pH', value: '2', unit: '' }],
    status: 'ok',
  },
  intestines: {
    name: 'Intestins',
    system: 'Système digestif',
    location: 'Cavité abdominale',
    vitals: [{ label: 'Motilité', value: 'Normale' }],
    status: 'ok',
  },
};

// Fiche d'un organe complétée par le moteur quand son tissu est celui qui tourne
// (`snapshot` = instantané du moteur). Sinon : valeurs de démonstration.
export function liveOrgan(id, snapshot) {
  const organ = ORGANS[id];
  if (!organ || !snapshot || ORGAN_TISSUE[id] !== snapshot.tissue?.id) return organ;
  const tissue = snapshot.stats;
  const problems = [];
  if (tissue.necrotic) problems.push(`${tissue.necrotic.toLocaleString('fr-FR')} cellules nécrosées`);
  if (tissue.hypoxic) problems.push(`${tissue.hypoxic.toLocaleString('fr-FR')} en hypoxie`);
  if (tissue.mutants) problems.push(`${tissue.mutants.toLocaleString('fr-FR')} cellules tumorales`);
  return {
    ...organ,
    simulated: true,
    vitals: [
      { label: 'pO₂ tissulaire', value: tissue.meanO2.toFixed(0), unit: 'mmHg' },
      { label: 'Cellules vivantes', value: tissue.alive.toLocaleString('fr-FR') },
      { label: 'Nécrosées', value: tissue.necrotic.toLocaleString('fr-FR') },
    ],
    status: problems.length ? 'alert' : 'ok',
    alert: problems.length ? `${snapshot.tissue.label} simulé : ${problems.join(', ')}.` : undefined,
  };
}

// Comparaison sans accents ni casse (« coeur » trouve « Cœur »).
export const fold = (s) => s.replace(/œ/gi, 'oe').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
