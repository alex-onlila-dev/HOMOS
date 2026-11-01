import { Component, forwardRef, memo, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Html, Lightformer, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { ORGANS } from '../data/anatomy';
import AnatomyModel from './AnatomyModel';

const TARGET = new THREE.Vector3(0, 0.95, 0);
// Le point visé reste dans le volume du corps : on ne peut pas le perdre de vue en se déplaçant.
const TARGET_MIN = new THREE.Vector3(-0.6, 0, -0.4);
const TARGET_MAX = new THREE.Vector3(0.6, 1.8, 0.4);
const FOCUS_SECONDS = 0.8;
const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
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

function Hotspots({ anchors, layers, selected, onSelect, alertOrgan }) {
  return Object.entries(anchors).map(([id, anchor]) => {
    const organ = ORGANS[id];
    if (!organ || layers[anchor.layer] === false) return null;
    const isSel = id === selected;
    const alert = id === alertOrgan || organ.status === 'alert';
    const cls = `hotspot${alert ? ' hotspot--alert' : ''}${isSel ? ' hotspot--selected' : ''}`;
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

// Zoom animé sur la structure choisie : on garde l'angle de vue, on cadre sa boîte englobante.
function CameraFocus({ box, controls }) {
  const { camera } = useThree();
  const anim = useRef(null);

  useEffect(() => {
    const c = controls.current;
    if (!box || !c) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3()).length();
    const fit = size / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    const distance = THREE.MathUtils.clamp(fit * 1.3, 0.25, 4);
    const direction = camera.position.clone().sub(c.target).normalize();
    anim.current = {
      fromTarget: c.target.clone(),
      toTarget: center,
      fromPosition: camera.position.clone(),
      toPosition: center.clone().add(direction.multiplyScalar(distance)),
      t: reducedMotion ? 1 : 0,
    };
  }, [box, camera, controls]);

  useFrame((_, delta) => {
    const a = anim.current;
    const c = controls.current;
    if (!a || !c) return;
    a.t = Math.min(1, a.t + delta / FOCUS_SECONDS);
    const k = 1 - (1 - a.t) ** 3; // ease-out
    c.target.lerpVectors(a.fromTarget, a.toTarget, k);
    camera.position.lerpVectors(a.fromPosition, a.toPosition, k);
    c.update();
    if (a.t >= 1) anim.current = null;
  });
  return null;
}

// Déplacement au clavier (flèches) quand la vue 3D a le focus : le canevas devient focusable.
function KeyboardPan({ controls }) {
  const { gl } = useThree();
  useEffect(() => {
    const el = gl.domElement;
    const c = controls.current;
    if (!c) return undefined;
    el.tabIndex = 0;
    el.setAttribute('aria-label', 'Vue 3D du corps : flèches pour se déplacer, glisser pour tourner, molette pour zoomer');
    c.keyPanSpeed = 20;
    c.listenToKeyEvents(el);
    return () => c.stopListenToKeyEvents();
  }, [gl, controls]);
  return null;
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

const BodyViewer = forwardRef(function BodyViewer({ manifest, body, hidden, layers, skinOpacity, ecorche, selected, onSelect, focusKey, onSelection, autoRotate, panMode, alertOrgan }, ref) {
  const controls = useRef(null);
  const [anchors, setAnchors] = useState({});
  const [selection, setSelection] = useState(null);
  const [focusBox, setFocusBox] = useState(null);
  const handledFocus = useRef(focusKey);

  const handleSelection = useCallback((sel) => {
    setSelection(sel);
    onSelection(sel);
  }, [onSelection]);

  // Zoom seulement après une sélection demandée (clic, point, recherche), pas au chargement.
  useEffect(() => {
    if (focusKey === handledFocus.current || selection?.id !== selected) return;
    handledFocus.current = focusKey;
    setFocusBox(selection.box);
  }, [focusKey, selection, selected]);

  useImperativeHandle(ref, () => ({
    zoom(factor) {
      const c = controls.current;
      if (!c) return;
      const offset = c.object.position.clone().sub(c.target).multiplyScalar(factor);
      const len = THREE.MathUtils.clamp(offset.length(), 0.15, 6);
      c.object.position.copy(c.target).add(offset.setLength(len));
      c.update();
    },
    setView(name) {
      const c = controls.current;
      if (!c) return;
      setFocusBox(null);
      c.target.copy(TARGET);
      c.object.position.set(...VIEWS[name]);
      c.update();
    },
  }));

  return (
    <Canvas
      camera={{ position: VIEWS.front, fov: 35, near: 0.01, far: 50 }}
      dpr={[1, 2]}
      gl={{ antialias: true, toneMapping: THREE.NeutralToneMapping }}
      onPointerMissed={() => (document.body.style.cursor = '')}
    >
      <color attach="background" args={['#FFFFFF']} />
      <Studio />

      <ModelBoundary>
        <AnatomyModel
          key={body}
          manifest={manifest}
          body={body}
          hidden={hidden}
          layers={layers}
          skinOpacity={skinOpacity}
          ecorche={ecorche}
          selected={selected}
          onSelect={onSelect}
          onAnchors={setAnchors}
          onSelection={handleSelection}
        />
      </ModelBoundary>

      <Hotspots anchors={anchors} layers={layers} selected={selected} onSelect={onSelect} alertOrgan={alertOrgan} />

      <CameraFocus box={focusBox} controls={controls} />
      <OrbitControls
        ref={controls}
        target={TARGET}
        makeDefault
        enablePan
        screenSpacePanning
        zoomToCursor
        minDistance={0.15}
        maxDistance={6}
        autoRotate={autoRotate}
        autoRotateSpeed={1.2}
        // Glisser : tourner (ou déplacer en mode « main ») ; clic droit / Maj + glisser : déplacer.
        mouseButtons={{ LEFT: panMode ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }}
        onChange={() => controls.current?.target.clamp(TARGET_MIN, TARGET_MAX)}
      />
      <KeyboardPan controls={controls} />
    </Canvas>
  );
});

// Mémoïsé : l'horloge de simulation fait re-rendre l'appli chaque seconde, pas la scène 3D.
export default memo(BodyViewer);
