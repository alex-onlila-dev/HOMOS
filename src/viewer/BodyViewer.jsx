import { Component, forwardRef, memo, useImperativeHandle, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { Environment, Html, Lightformer, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { ORGANS } from '../data/anatomy';
import AnatomyModel from './AnatomyModel';

const TARGET = new THREE.Vector3(0, 0.95, 0);
const VIEWS = {
  front: [0, 1.0, 3.1],
  side: [3.1, 1.0, 0],
  back: [0, 1.0, -3.1],
};

// Aucune forme de remplacement : si un modèle manque, on le dit.
class ModelBoundary extends Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(err) { console.error('Modèle anatomique introuvable ou invalide.', err); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <Html center>
        <p className="viewer-fallback" role="alert">Modèles anatomiques introuvables. Lance <code>npm run assets:build</code>.</p>
      </Html>
    );
  }
}

function Hotspots({ anchors, layers, selected, onSelect }) {
  return Object.entries(anchors).map(([id, anchor]) => {
    const organ = ORGANS[id];
    if (!organ || layers[anchor.layer] === false) return null;
    const isSel = id === selected;
    const cls = `hotspot${organ.status === 'alert' ? ' hotspot--alert' : ''}${isSel ? ' hotspot--selected' : ''}`;
    return (
      <Html key={id} position={anchor.position} zIndexRange={[20, 0]}>
        <div className="hotspot-wrap">
          <button type="button" className={cls} aria-label={`${organ.name}${isSel ? ', sélectionné' : ''}`} aria-pressed={isSel} onClick={() => onSelect(id)} />
          {isSel && <span className="hotspot-label">{organ.name}</span>}
        </div>
      </Html>
    );
  });
}

// Éclairage studio médical : environnement neutre fait de panneaux lumineux (aucun téléchargement).
function Studio() {
  return (
    <>
      <hemisphereLight args={['#ffffff', '#dfe6ec', 0.6]} />
      <directionalLight position={[2, 4, 3]} intensity={1.4} />
      <directionalLight position={[-3, 2, -2]} intensity={0.5} />
      <Environment resolution={256} frames={1}>
        <Lightformer form="rect" intensity={2.2} position={[0, 4, 3]} scale={[6, 3, 1]} />
        <Lightformer form="rect" intensity={1.2} position={[-4, 1.5, 2]} rotation-y={Math.PI / 3} scale={[3, 4, 1]} />
        <Lightformer form="rect" intensity={1.2} position={[4, 1.5, 2]} rotation-y={-Math.PI / 3} scale={[3, 4, 1]} />
        <Lightformer form="rect" intensity={0.8} position={[0, 1, -4]} scale={[6, 4, 1]} />
      </Environment>
    </>
  );
}

const BodyViewer = forwardRef(function BodyViewer({ manifest, layers, skinOpacity, ecorche, selected, onSelect, autoRotate }, ref) {
  const controls = useRef(null);
  const [anchors, setAnchors] = useState({});

  useImperativeHandle(ref, () => ({
    zoom(factor) {
      const c = controls.current;
      if (!c) return;
      const offset = c.object.position.clone().sub(c.target).multiplyScalar(factor);
      const len = THREE.MathUtils.clamp(offset.length(), 0.6, 6);
      c.object.position.copy(c.target).add(offset.setLength(len));
      c.update();
    },
    setView(name) {
      const c = controls.current;
      if (!c) return;
      c.target.copy(TARGET);
      c.object.position.set(...VIEWS[name]);
      c.update();
    },
  }));

  return (
    <Canvas
      camera={{ position: VIEWS.front, fov: 35, near: 0.05, far: 50 }}
      dpr={[1, 2]}
      gl={{ antialias: true, toneMapping: THREE.NeutralToneMapping }}
      onPointerMissed={() => (document.body.style.cursor = '')}
    >
      <color attach="background" args={['#FFFFFF']} />
      <Studio />

      <ModelBoundary>
        <AnatomyModel
          manifest={manifest}
          layers={layers}
          skinOpacity={skinOpacity}
          ecorche={ecorche}
          selected={selected}
          onSelect={onSelect}
          onAnchors={setAnchors}
        />
      </ModelBoundary>

      <Hotspots anchors={anchors} layers={layers} selected={selected} onSelect={onSelect} />

      <OrbitControls ref={controls} target={TARGET} enablePan={false} minDistance={0.6} maxDistance={6} autoRotate={autoRotate} autoRotateSpeed={1.2} makeDefault />
    </Canvas>
  );
});

// Mémoïsé : l'horloge de simulation fait re-rendre l'appli chaque seconde, pas la scène 3D.
export default memo(BodyViewer);
