// Valeurs de démonstration en attendant le moteur de simulation.
export const DEMO_CELL = {
  id: '48 213',
  type: 'Hépatocyte',
  state: 'Quiescente · stress hypoxique',
  gauges: [
    { id: 'atp', label: 'ATP', value: 38, color: '#EA7A1F' },
    { id: 'o2', label: 'O₂ local', value: 22, color: '#0E7C9B' },
    { id: 'glc', label: 'Glucose', value: 71, color: '#D9A400' },
  ],
  divisions: 12,
  hayflick: 50,
  log: [
    { t: '14:32', text: 'Passage en quiescence' },
    { t: '14:05', text: 'ATP sous le seuil d’hypoxie' },
    { t: '09:47', text: 'Mitose → cellule #48 214' },
  ],
};

export const INITIAL_EVENTS = [
  { at: 0.24, kind: 'ok', label: 'Mitose (peau)' },
  { at: 0.48, kind: 'warn', label: 'Stress oxydatif (foie)' },
];
