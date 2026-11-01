import { useCallback, useEffect, useState } from 'react';
import TopBar from './components/TopBar';
import Timeline from './components/Timeline';
import PathologyModal from './components/PathologyModal';
import SourcesModal from './components/SourcesModal';
import MacroScreen from './screens/MacroScreen';
import MesoScreen from './screens/MesoScreen';
import MicroScreen from './screens/MicroScreen';
import { useSimulation } from './hooks/useSimulation';
import { useManifest } from './hooks/useManifest';
import { tissueFor } from './data/tissues';

const SCALES = ['macro', 'meso', 'micro'];
const readHash = () => {
  const h = window.location.hash.replace('#', '');
  return SCALES.includes(h) ? h : 'macro';
};

export default function App() {
  const [scale, setScaleState] = useState(readHash);
  const [layers, setLayers] = useState({ skin: true, muscles: true, skeleton: true, viscera: true, vascular: true, nerves: true });
  const [skinOpacity, setSkinOpacity] = useState(0.2);
  const [ecorche, setEcorche] = useState(true);
  const [body, setBody] = useState('male');
  const [selected, setSelected] = useState('heart');
  const [pathologyOpen, setPathologyOpen] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const sim = useSimulation();
  const manifest = useManifest();

  useEffect(() => {
    const onHash = () => setScaleState(readHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const setScale = useCallback((s) => {
    window.location.hash = s;
    setScaleState(s);
  }, []);

  const toggleLayer = (id) => setLayers((l) => ({ ...l, [id]: !l[id] }));
  const closePathology = useCallback(() => setPathologyOpen(false), []);
  const closeSources = useCallback(() => setSourcesOpen(false), []);

  // Tissu sous la sélection Macro : la plongée et les pathologies gardent ce contexte.
  const diveTissue = tissueFor(selected, manifest.byBody?.[body]?.structures.get(selected));
  const activeTissue = sim.snapshot?.tissue?.id;

  const dive = () => {
    if (!diveTissue) return;
    sim.setTissue(diveTissue);
    setScale('meso');
  };

  // La pathologie est injectée dans le moteur du tissu ciblé ; l'événement vient du moteur.
  const launchPathology = ({ pathology, target, durationMin, intensity }) => {
    sim.inject({ type: pathology.id, intensity: intensity / 100, durationMin }, target.id);
    setPathologyOpen(false);
    setScale('meso');
  };

  return (
    <div className="app">
      <TopBar scale={scale} onScale={setScale} sim={sim} onSources={() => setSourcesOpen(true)} />

      {scale === 'macro' && (
        <MacroScreen
          manifest={manifest}
          body={body}
          onBody={setBody}
          layers={layers}
          onToggleLayer={toggleLayer}
          skinOpacity={skinOpacity}
          onSkinOpacity={setSkinOpacity}
          ecorche={ecorche}
          onEcorche={setEcorche}
          selected={selected}
          onSelect={setSelected}
          snapshot={sim.snapshot}
          diveTissue={diveTissue}
          onDive={dive}
          onPathology={() => setPathologyOpen(true)}
        />
      )}
      {scale === 'meso' && <MesoScreen sim={sim} onOpenCell={() => setScale('micro')} onBack={() => setScale('macro')} />}
      {scale === 'micro' && <MicroScreen sim={sim} onBack={() => setScale('meso')} onPathology={() => setPathologyOpen(true)} />}

      {scale === 'macro' && <Timeline events={sim.events} time={sim.time} />}

      {pathologyOpen && (
        <PathologyModal
          defaultTarget={scale === 'macro' ? diveTissue ?? activeTissue : activeTissue}
          onClose={closePathology}
          onLaunch={launchPathology}
        />
      )}
      {sourcesOpen && <SourcesModal manifest={manifest.manifest} onClose={closeSources} />}
    </div>
  );
}
