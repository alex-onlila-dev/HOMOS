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
      { label: 'Perfusion', value: 'Réduite' },
      { label: 'Lobules en alerte', value: '1' },
    ],
    status: 'alert',
    alert: 'Stress oxydatif détecté dans un lobule.',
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

// Comparaison sans accents ni casse (« coeur » trouve « Cœur »).
export const fold = (s) => s.replace(/œ/gi, 'oe').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
