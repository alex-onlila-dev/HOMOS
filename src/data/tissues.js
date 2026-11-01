import { TISSUES } from '../sim/params';

// Tissu simulé de chaque organe cliquable.
export const ORGAN_TISSUE = {
  liver: 'liver',
  heart: 'myocardium',
  brain: 'brain',
  lungs: 'lung',
  stomach: 'intestine',
  intestines: 'intestine',
};

// Tissu sous la sélection : l'organe, sinon le type de structure (matériau du pipeline).
// null si ce tissu n'est pas encore modélisé (vaisseaux, nerfs, cartilage, rein…).
export function tissueFor(selected, structure) {
  if (ORGAN_TISSUE[selected]) return ORGAN_TISSUE[selected];
  if (!structure) return null;
  if (structure.organ && ORGAN_TISSUE[structure.organ]) return ORGAN_TISSUE[structure.organ];
  if (structure.material === 'bone') return 'bone';
  if (structure.material === 'muscle') return 'muscle';
  if (structure.material === 'skin') return 'epidermis';
  return null;
}

export const tissueProfile = (id) => (id ? TISSUES[id] : null);

export const capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
