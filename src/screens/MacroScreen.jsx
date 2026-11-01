import { useCallback, useRef, useState } from 'react';
import { useProgress } from '@react-three/drei';
import LayersPanel from '../components/LayersPanel';
import { ORGANS, liveOrgan } from '../data/anatomy';
import DetailsPanel from '../components/DetailsPanel';
import BodyViewer from '../viewer/BodyViewer';
import { Minus, Move, Plus, Reset, Rotate } from '../components/Icons';

const VIEW_LABELS = [
  { id: 'front', label: 'Face' },
  { id: 'side', label: 'Profil' },
  { id: 'back', label: 'Dos' },
];

const EMPTY = new Map();
const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function LoadingChip() {
  const { active, progress } = useProgress();
  return <span className="chip" aria-live="polite">{active ? `Chargement des modèles réels… ${Math.round(progress)} %` : 'Échelle 1x · LOD : équations globales'}</span>;
}

export default function MacroScreen({ manifest, body, onBody, layers, onToggleLayer, skinOpacity, onSkinOpacity, ecorche, onEcorche, selected, onSelect, snapshot, diveTissue, onDive, onPathology }) {
  const viewer = useRef(null);
  const bodyData = manifest.byBody?.[body];
  const [view, setView] = useState('front');
  const [autoRotate, setAutoRotate] = useState(false);
  const [panMode, setPanMode] = useState(false);
  const [system, setSystem] = useState('Cardiovasculaire');
  const [selection, setSelection] = useState(null);
  const [focusKey, setFocusKey] = useState(0);

  // Toute sélection demandée (clic 3D, point, recherche) cadre la caméra dessus.
  const select = useCallback((id) => {
    onSelect(id);
    setFocusKey((k) => k + 1);
  }, [onSelect]);

  const changeView = (id) => { setView(id); viewer.current?.setView(id); };

  return (
    <main className="layout">
      <LayersPanel
        layers={layers}
        onToggleLayer={onToggleLayer}
        skinOpacity={skinOpacity}
        onSkinOpacity={onSkinOpacity}
        ecorche={ecorche}
        onEcorche={onEcorche}
        system={system}
        onSystem={setSystem}
        structures={bodyData?.structures ?? EMPTY}
        available={bodyData?.layers ?? {}}
        body={body}
        bodySource={bodyData?.source}
        onBody={onBody}
        onSearchSelect={select}
      />

      <section className="stage" aria-label="Visionneuse 3D du corps">
        <div className="stage__tools">
          <button type="button" aria-label={autoRotate ? 'Arrêter la rotation' : 'Faire pivoter le modèle'} aria-pressed={autoRotate} disabled={reducedMotion} onClick={() => setAutoRotate((r) => !r)}><Rotate /></button>
          <button type="button" aria-label={panMode ? 'Glisser fait tourner le modèle' : 'Glisser déplace la vue'} aria-pressed={panMode} onClick={() => setPanMode((p) => !p)}><Move /></button>
          <button type="button" aria-label="Zoom avant" onClick={() => viewer.current?.zoom(0.8)}><Plus /></button>
          <button type="button" aria-label="Zoom arrière" onClick={() => viewer.current?.zoom(1.25)}><Minus /></button>
          <button type="button" aria-label="Réinitialiser la vue" onClick={() => changeView('front')}><Reset /></button>
        </div>

        <div className="stage__views">
          <div className="seg" role="group" aria-label="Angle de vue">
            {VIEW_LABELS.map((v) => (
              <button key={v.id} type="button" className="seg__item" aria-pressed={view === v.id} onClick={() => changeView(v.id)}>{v.label}</button>
            ))}
          </div>
        </div>

        <div style={{ position: 'absolute', inset: 0 }}>
          {manifest.status === 'ready' && (
            <BodyViewer
              ref={viewer}
              manifest={manifest.manifest}
              body={body}
              hidden={bodyData?.hide}
              layers={layers}
              skinOpacity={skinOpacity}
              ecorche={ecorche}
              selected={selected}
              onSelect={select}
              focusKey={focusKey}
              onSelection={setSelection}
              autoRotate={autoRotate && !reducedMotion}
              panMode={panMode}
              alertOrgan={Object.keys(ORGANS).find((id) => liveOrgan(id, snapshot)?.status === 'alert') ?? null}
            />
          )}
        </div>
        {manifest.status === 'loading' && <p className="viewer-fallback">Chargement du manifest…</p>}
        {manifest.status === 'error' && (
          <p className="viewer-fallback" role="alert">Manifest des modèles introuvable. Lance <code>npm run assets:build</code>.</p>
        )}

        <div className="stage__foot">
          <LoadingChip />
          <span className="hint">{panMode ? 'Glisser : déplacer' : 'Glisser : tourner'} · clic droit, Maj + glisser ou flèches : déplacer · molette : zoomer vers le curseur</span>
        </div>
      </section>

      <DetailsPanel organId={selected} structure={bodyData?.structures.get(selected)} selection={selection} snapshot={snapshot} diveTissue={diveTissue} onDive={onDive} onPathology={onPathology} />
    </main>
  );
}
