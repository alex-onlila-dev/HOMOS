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

  const launchPathology = ({ pathology, target }) => {
    sim.addEvent({ kind: 'warn', label: `${pathology.name} (${target.label.split(' · ')[0].toLowerCase()})` });
    setPathologyOpen(false);
    setScale('meso');
  };

  return (
    <div className="app">
      <TopBar scale={scale} onScale={setScale} sim={sim} onSources={() => setSourcesOpen(true)} />

      {scale === 'macro' && (
        <MacroScreen
          manifest={manifest}
          layers={layers}
          onToggleLayer={toggleLayer}
          skinOpacity={skinOpacity}
          onSkinOpacity={setSkinOpacity}
          ecorche={ecorche}
          onEcorche={setEcorche}
          selected={selected}
          onSelect={setSelected}
          onDive={() => setScale('meso')}
          onPathology={() => setPathologyOpen(true)}
        />
      )}
      {scale === 'meso' && <MesoScreen onOpenCell={() => setScale('micro')} onBack={() => setScale('macro')} />}
      {scale === 'micro' && <MicroScreen onBack={() => setScale('meso')} onPathology={() => setPathologyOpen(true)} />}

      {scale === 'macro' && <Timeline events={sim.events} />}

      {pathologyOpen && <PathologyModal onClose={closePathology} onLaunch={launchPathology} />}
      {sourcesOpen && <SourcesModal manifest={manifest.manifest} onClose={closeSources} />}
    </div>
  );
}
