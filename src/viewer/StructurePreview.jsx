import { memo, useEffect, useMemo } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { CARDIO, chamberScale } from '../sim/cardio';
import { beatSample } from './beatClock';

// Cavités animées par le modèle cardiaque (identifiants du pipeline).
const CHAMBERS = { heart_left_ventricle: 'left', heart_right_ventricle: 'right' };
const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// Copie légère des meshes sélectionnés : mêmes géométries et matériaux que la vue
// principale (rien n'est retéléchargé), recentrés sur l'origine.
function buildPreview(selection) {
  const center = selection.box.getCenter(new THREE.Vector3());
  const radius = Math.max(selection.box.getSize(new THREE.Vector3()).length() / 2, 0.005);
  const shift = new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z);
  const group = new THREE.Group();
  const chambers = [];
  selection.meshes.forEach(({ mesh, material }) => {
    const copy = new THREE.Mesh(mesh.geometry, material);
    copy.matrixAutoUpdate = false;
    copy.matrix.multiplyMatrices(shift, mesh.matrixWorld);
    copy.renderOrder = mesh.renderOrder;
    group.add(copy);
    const side = CHAMBERS[mesh.userData.lhomme_id];
    if (side) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      const c = mesh.geometry.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(copy.matrix);
      chambers.push({ mesh: copy, side, base: copy.matrix.clone(), center: c });
    }
  });
  return { group, chambers, radius };
}

const scaleAbout = new THREE.Matrix4();
const toOrigin = new THREE.Matrix4();
const back = new THREE.Matrix4();

function PreviewScene({ selection, heart }) {
  const preview = useMemo(() => buildPreview(selection), [selection]);
  const { camera, controls } = useThree();

  // Cadrage : toute la sphère englobante tient dans le champ vertical, avec une marge.
  useEffect(() => {
    const distance = (preview.radius / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) * 1.15;
    camera.position.set(0, preview.radius * 0.3, distance);
    camera.near = preview.radius / 100;
    camera.far = preview.radius * 100;
    camera.updateProjectionMatrix();
    if (controls) {
      controls.target.set(0, 0, 0);
      controls.minDistance = preview.radius * 1.2;
      controls.maxDistance = preview.radius * 8;
      controls.update();
    }
  }, [preview, camera, controls]);

  // Battement : chaque ventricule suit le volume calculé par le modèle (homothétie
  // de sa silhouette autour de son centre, paroi comprise).
  useFrame(() => {
    if (!heart || !preview.chambers.length) return;
    const s = beatSample(heart.clock, heart.cycle);
    const m = heart.cycle.metrics;
    preview.chambers.forEach((ch) => {
      const left = ch.side === 'left';
      const k = chamberScale(left ? s.vLv : s.vRv, left ? m.edv : m.rightEdv, CARDIO[ch.side].wall);
      toOrigin.makeTranslation(-ch.center.x, -ch.center.y, -ch.center.z);
      back.makeTranslation(ch.center.x, ch.center.y, ch.center.z);
      scaleAbout.makeScale(k, k, k);
      ch.mesh.matrix.copy(back).multiply(scaleAbout).multiply(toOrigin).multiply(ch.base);
      ch.mesh.matrixWorldNeedsUpdate = true;
    });
  });

  return <primitive object={preview.group} />;
}

function StructurePreview({ selection, heart, label }) {
  return (
    <div className="preview" role="img" aria-label={`Aperçu 3D : ${label}. Glisse pour tourner.`}>
      <Canvas dpr={[1, 2]} camera={{ fov: 30 }} gl={{ antialias: true, toneMapping: THREE.NeutralToneMapping }}>
        <color attach="background" args={['#F7F9FB']} />
        <hemisphereLight args={['#ffffff', '#dfe6ec', 1.1]} />
        <directionalLight position={[2, 3, 4]} intensity={1.6} />
        <directionalLight position={[-3, 1, -2]} intensity={0.6} />
        <PreviewScene selection={selection} heart={heart} />
        <OrbitControls makeDefault enablePan screenSpacePanning autoRotate={!heart && !reducedMotion} autoRotateSpeed={2} />
      </Canvas>
    </div>
  );
}

export default memo(StructurePreview);
