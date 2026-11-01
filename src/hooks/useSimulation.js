import { useCallback, useEffect, useRef, useState } from 'react';
import { SIM_SEED, SIM_SPEEDS } from '../data/config';

export function formatElapsed(totalSeconds) {
  const s = Math.floor(totalSeconds);
  const hh = String(Math.floor(s / 3600)).padStart(2, '0');
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `T+ ${hh}:${mm}:${ss}`;
}

// Pilote le moteur (src/sim/worker.js). L'état de la simulation vit dans le Worker ;
// l'interface ne reçoit que des instantanés.
export function useSimulation() {
  const [playing, setPlaying] = useState(true);
  const [speedIndex, setSpeedIndex] = useState(0);
  const [snapshot, setSnapshot] = useState(null);
  const [events, setEvents] = useState([]);
  // Tissu demandé : tant que le moteur ne l'a pas prêt (création + équilibre ~1 s),
  // l'interface ne montre pas l'instantané de l'ancien tissu.
  const [requested, setRequested] = useState(null);
  const worker = useRef(null);

  const speed = SIM_SPEEDS[speedIndex];

  useEffect(() => {
    const w = new Worker(new URL('../sim/worker.js', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }) => {
      if (data.type !== 'snapshot') return;
      setSnapshot(data);
      if (data.events.length) setEvents((list) => [...list, ...data.events]);
    };
    w.postMessage({ type: 'init', seed: SIM_SEED });
    worker.current = w;
    return () => {
      w.terminate();
      worker.current = null;
    };
  }, []);

  useEffect(() => { worker.current?.postMessage({ type: playing ? 'play' : 'pause' }); }, [playing]);
  useEffect(() => { worker.current?.postMessage({ type: 'speed', value: speed }); }, [speed]);

  const togglePlay = useCallback(() => setPlaying((p) => !p), []);
  const cycleSpeed = useCallback(() => setSpeedIndex((i) => (i + 1) % SIM_SPEEDS.length), []);
  const inject = useCallback((pathology, tissue) => {
    if (tissue) setRequested(tissue);
    worker.current?.postMessage({ type: 'inject', pathology, tissue });
  }, []);
  const setTissue = useCallback((id) => {
    setRequested(id);
    worker.current?.postMessage({ type: 'tissue', id });
  }, []);
  const pending = requested && snapshot?.tissue?.id !== requested ? requested : null;
  const track = useCallback((site) => worker.current?.postMessage({ type: 'track', site }), []);

  const time = snapshot?.time ?? 0; // minutes simulées
  return {
    playing,
    togglePlay,
    speed,
    cycleSpeed,
    time,
    elapsed: time * 60,
    clock: formatElapsed(time * 60),
    events,
    inject,
    setTissue,
    pending,
    track,
    snapshot,
    // Instantané du tissu demandé seulement (null pendant sa préparation).
    tissueSnapshot: pending ? null : snapshot,
  };
}
