import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Bvh, ContactShadows, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { DRACO_PATH, MACRO_LODS } from '../data/config';
import { createMaterials, setSkinOpacity } from './materials';

// Organes pairs : le point cliquable se place sur une seule moitié
// (-1 = côté droit du patient, x négatif) pour ne pas tomber sur le cœur.
const ANCHOR_HALF = { lungs: -1, eye: -1, ovaries: -1, breasts: -1 };

// Remplace les matériaux glTF par les matériaux partagés du manifest (une seule fois par scène).
function prepare(scene, materials) {
  if (scene.userData.lhommeMaterials === materials) return;
  scene.traverse((obj) => {
    if (!obj.isMesh) return;
    const id = obj.userData.materialId ?? obj.material?.userData?.lhomme_material;
    obj.userData.materialId = materials.base[id] ? id : 'organ';
    obj.material = materials.base[obj.userData.materialId];
    obj.renderOrder = obj.material.userData.renderOrder;
  });
  scene.userData.lhommeMaterials = materials;
}

// Un niveau de détail d'un système (.glb Draco).
function SystemLod({ url, systemId, materials, register }) {
  const { scene } = useGLTF(url, DRACO_PATH);
  useMemo(() => prepare(scene, materials), [scene, materials]);
  useEffect(() => {
    register(systemId, scene);
    return () => register(systemId, null);
  }, [scene, systemId, register]);
  return <primitive object={scene} />;
}

// Chargement progressif : le LOD grossier s'affiche, puis le LOD fin le remplace.
function ProgressiveSystem({ asset, materials, register }) {
  let element = null;
  MACRO_LODS.forEach((level) => {
    const lod = asset.lods.find((l) => l.level === level);
    if (!lod) return;
    const node = <SystemLod key={level} url={`/${lod.path}`} systemId={asset.id} materials={materials} register={register} />;
    element = element ? <Suspense fallback={element}>{node}</Suspense> : node;
  });
  return <Suspense fallback={null}>{element}</Suspense>;
}

// Une structure est cliquable si elle est visible et pas trop transparente (la peau laisse passer le clic).
function isPickable(object) {
  if (!object.isMesh) return false;
  if (object.material.transparent && object.material.opacity < 0.6) return false;
  for (let o = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}

function computeAnchors(scenes) {
  const groups = {};
  scenes.forEach((scene) => {
    scene.updateWorldMatrix(true, true);
    scene.traverse((obj) => {
      const organ = obj.isMesh && obj.userData.organ;
      if (!organ) return;
      const box = new THREE.Box3().setFromObject(obj);
      (groups[organ] ??= { layer: obj.userData.layer, boxes: [] }).boxes.push(box);
    });
  });
  return Object.fromEntries(Object.entries(groups).map(([organ, { layer, boxes }]) => {
    const whole = boxes.reduce((acc, b) => acc.union(b), new THREE.Box3());
    const half = ANCHOR_HALF[organ];
    const midX = whole.getCenter(new THREE.Vector3()).x;
    const kept = half ? boxes.filter((b) => Math.sign(b.getCenter(new THREE.Vector3()).x - midX) === half) : boxes;
    const box = (kept.length ? kept : boxes).reduce((acc, b) => acc.union(b), new THREE.Box3());
    const c = box.getCenter(new THREE.Vector3());
    return [organ, { position: [c.x, c.y, box.max.z], layer }];
  }));
}

export default function AnatomyModel({ manifest, body, hidden, layers, skinOpacity, ecorche, selected, onSelect, onAnchors, onSelection }) {
  const materials = useMemo(() => createMaterials(manifest.materials), [manifest]);
  // Corps composite : ses assets plus ceux de son corps de base.
  const base = manifest.bodies?.[body]?.base;
  const assets = useMemo(
    () => manifest.assets.filter((a) => a.scale === 'macro' && [body, base].includes(a.body ?? 'male')),
    [manifest, body, base],
  );
  const preset = manifest.viewPresets?.ecorche;
  const [scenes, setScenes] = useState({});

  // Chargement à la demande : un système n'est téléchargé qu'une fois sa couche activée.
  const [requested, setRequested] = useState(() => new Set(Object.keys(layers).filter((k) => layers[k])));
  useEffect(() => {
    const missing = Object.keys(layers).filter((k) => layers[k] && !requested.has(k));
    if (missing.length) setRequested(new Set([...requested, ...missing]));
  }, [layers, requested]);

  const register = useCallback((id, scene) => setScenes((s) => ({ ...s, [id]: scene })), []);
  const loaded = useMemo(() => Object.values(scenes).filter(Boolean), [scenes]);

  useEffect(() => setSkinOpacity(materials, skinOpacity), [materials, skinOpacity]);

  // Vue écorché et surbrillance de la sélection (organe entier ou structure seule).
  // Les meshes sélectionnés et leur boîte englobante partent vers l'aperçu 3D et le zoom.
  useEffect(() => {
    const hide = ecorche && preset ? new RegExp(preset.hide) : null;
    const meshes = [];
    const box = new THREE.Box3();
    loaded.forEach((scene) => {
      scene.updateWorldMatrix(true, true);
      scene.traverse((obj) => {
        if (!obj.isMesh) return;
        const u = obj.userData;
        obj.visible = !(hide && hide.test(u.lhomme_id ?? '')) && !hidden?.has(u.lhomme_id);
        const isSelected = selected && (u.organ === selected || u.lhomme_id === selected);
        obj.material = (isSelected ? materials.highlight : materials.base)[u.materialId];
        if (isSelected) {
          meshes.push({ mesh: obj, material: materials.base[u.materialId] });
          box.expandByObject(obj);
        }
      });
    });
    onSelection(meshes.length ? { id: selected, meshes, box } : null);
  }, [loaded, ecorche, preset, selected, materials, onSelection, hidden]);

  useEffect(() => onAnchors(computeAnchors(loaded)), [loaded, onAnchors]);

  const pick = (e) => e.intersections.find(({ object }) => isPickable(object));
  const handleClick = (e) => {
    e.stopPropagation();
    const hit = pick(e);
    if (hit) onSelect(hit.object.userData.organ ?? hit.object.userData.lhomme_id);
  };
  const handleMove = (e) => {
    document.body.style.cursor = pick(e) ? 'pointer' : '';
  };

  return (
    <>
      <Bvh firstHitOnly>
        <group onClick={handleClick} onPointerMove={handleMove} onPointerOut={() => { document.body.style.cursor = ''; }}>
          {assets.map((asset) => (
            <group key={asset.id} visible={layers[asset.layer] !== false} scale={asset.transform.scale} position={asset.transform.position}>
              {requested.has(asset.layer) && <ProgressiveSystem asset={asset} materials={materials} register={register} />}
            </group>
          ))}
        </group>
      </Bvh>
      {/* Ombre calculée une fois par chargement (pas à chaque image : 3 000+ meshes). */}
      <ContactShadows key={`${loaded.length}-${ecorche}`} frames={1} position={[0, 0, 0]} opacity={0.3} scale={2.5} blur={2.4} far={1.5} />
    </>
  );
}
