// Horloge partagée du battement : la 3D (à chaque image) et les courbes (à leur
// propre rythme) lisent la même position dans le cycle calculé.
export function createBeatClock(playing = true) {
  return { playing, origin: performance.now(), frozen: 0 };
}

export function beatSeconds(clock) {
  return clock.playing ? (performance.now() - clock.origin) / 1000 : clock.frozen;
}

export function setBeatPlaying(clock, playing) {
  if (playing === clock.playing) return;
  if (playing) clock.origin = performance.now() - clock.frozen * 1000;
  else clock.frozen = beatSeconds(clock);
  clock.playing = playing;
}

export function beatIndex(clock, cycle) {
  const phase = (beatSeconds(clock) % cycle.period) / cycle.period;
  return Math.min(cycle.samples.length - 1, Math.floor(phase * cycle.samples.length));
}

export const beatSample = (clock, cycle) => cycle.samples[beatIndex(clock, cycle)];
