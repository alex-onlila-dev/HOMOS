export const PATHOLOGIES = [
  { id: 'ischemie', name: 'Ischémie', desc: 'Réduit l’apport en O₂', effect: 'baisse d’ATP, quiescence puis nécrose des cellules les plus éloignées des capillaires.' },
  { id: 'tumeur', name: 'Mutation tumorale', desc: 'Désactive la limite de Hayflick', effect: 'prolifération incontrôlée d’une lignée, apparition d’une masse tumorale.' },
  { id: 'infection', name: 'Infection bactérienne', desc: 'Introduit des pathogènes', effect: 'arrivée des macrophages par chimiotaxie et phagocytose des bactéries.' },
  { id: 'oxydatif', name: 'Stress oxydatif', desc: 'Augmente les radicaux libres', effect: 'dégradation des membranes et hausse du taux de mutations de l’ADN.' },
];

export const TARGETS = [
  { id: 'liver', label: 'Foie · lobule hépatique' },
  { id: 'heart', label: 'Cœur · myocarde' },
  { id: 'lungs', label: 'Poumon · alvéoles' },
  { id: 'skin', label: 'Peau · épiderme' },
];

export const DURATIONS = ['1 heure', '24 heures', '7 jours'];
