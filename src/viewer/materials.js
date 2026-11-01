import * as THREE from 'three';

export const ACCENT = new THREE.Color('#0E7C9B');

// Ordre de rendu des matériaux transparents : milieux de l'œil et membranes, puis peau par-dessus.
const RENDER_ORDER = { eyeClear: 4, membrane: 5, skin: 10 };

// Construit un matériau partagé par identifiant (bone, muscle, skin…) à partir de
// manifest.materials, plus sa variante en surbrillance pour la sélection.
// Un seul matériau par tissu limite les changements d'état GPU (3 000+ meshes).
export function createMaterials(specs) {
  const base = {};
  const highlight = {};
  Object.entries(specs).forEach(([id, s]) => {
    const transparent = (s.alpha ?? 1) < 1;
    const color = new THREE.Color(s.color);
    const m = new THREE.MeshPhysicalMaterial({
      name: `lhomme_${id}`,
      color,
      roughness: s.roughness ?? 0.5,
      metalness: 0,
      ior: s.ior ?? 1.45,
      clearcoat: s.coat ?? 0,
      clearcoatRoughness: 0.3,
      // Sous-surface non gérée par three : approchée par un reflet satiné éclairci.
      sheen: Math.max(s.sheen ?? 0, (s.subsurface ?? 0) * 0.6),
      sheenColor: color.clone().offsetHSL(0, -0.1, 0.2),
      sheenRoughness: 0.6,
      transparent,
      opacity: s.alpha ?? 1,
      depthWrite: !transparent,
      side: transparent ? THREE.FrontSide : THREE.DoubleSide,
    });
    m.userData.renderOrder = RENDER_ORDER[id] ?? 0;
    base[id] = m;

    const h = m.clone();
    h.emissive = ACCENT.clone();
    h.emissiveIntensity = 0.45;
    h.userData.renderOrder = m.userData.renderOrder;
    highlight[id] = h;
  });
  return { base, highlight };
}

export function setSkinOpacity(materials, opacity) {
  [materials.base.skin, materials.highlight.skin].forEach((m) => {
    if (m) m.opacity = opacity;
  });
}
