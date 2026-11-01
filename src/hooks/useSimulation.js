import { useCallback, useEffect, useState } from 'react';
import { SIM_SPEEDS } from '../data/config';
import { INITIAL_EVENTS } from '../data/demo';

const START = 14 * 60 + 32; // T+ 00:14:32

export function formatElapsed(totalSeconds) {
  const s = Math.floor(totalSeconds);
  const hh = String(Math.floor(s / 3600)).padStart(2, '0');
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `T+ ${hh}:${mm}:${ss}`;
}

export function useSimulation() {
  const [playing, setPlaying] = useState(true);
  const [speedIndex, setSpeedIndex] = useState(0);
  const [elapsed, setElapsed] = useState(START);
  const [events, setEvents] = useState(INITIAL_EVENTS);

  const speed = SIM_SPEEDS[speedIndex];

  useEffect(() => {
    if (!playing) return undefined;
    const id = setInterval(() => setElapsed((e) => e + speed), 1000);
    return () => clearInterval(id);
  }, [playing, speed]);

  const togglePlay = useCallback(() => setPlaying((p) => !p), []);
  const cycleSpeed = useCallback(() => setSpeedIndex((i) => (i + 1) % SIM_SPEEDS.length), []);
  const addEvent = useCallback((event) => {
    setEvents((list) => [...list, { at: 0.62, ...event }]);
  }, []);

  return { playing, togglePlay, speed, cycleSpeed, elapsed, clock: formatElapsed(elapsed), events, addEvent };
}
