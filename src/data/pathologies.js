import { MODELED, TISSUES } from '../sim/params';

export const PATHOLOGIES = [
  { id: 'ischemie', name: 'Ischémie', desc: 'Réduit la perfusion capillaire', effect: 'baisse de l’O₂ et de l’ATP, quiescence puis nécrose des cellules les plus éloignées des capillaires encore perfusés.' },
  { id: 'tumeur', name: 'Mutation tumorale', desc: 'Lève la limite de Hayflick et l’inhibition de contact', effect: 'prolifération d’une lignée qui comprime le tissu sain, puis écrase les capillaires de la masse.' },
  { id: 'infection', name: 'Infection bactérienne', desc: 'Introduit des pathogènes', effect: 'arrivée des macrophages par chimiotaxie et phagocytose des bactéries.' },
  { id: 'oxydatif', name: 'Stress oxydatif', desc: 'Augmente les radicaux libres', effect: 'surcoût énergétique des cellules et hausse du taux de mutations à chaque division.' },
].map((p) => ({ ...p, available: MODELED[p.id] }));

// Cibles : chaque tissu modélisé par le moteur.
export const TARGETS = Object.values(TISSUES).map((t) => ({ id: t.id, label: `${t.region.charAt(0).toUpperCase()}${t.region.slice(1)} · ${t.label.toLowerCase()}` }));

export const DURATIONS = [
  { label: '1 heure', minutes: 60 },
  { label: '24 heures', minutes: 24 * 60 },
  { label: '7 jours', minutes: 7 * 24 * 60 },
];
