// Web Worker du moteur : pas de temps fixe, découplé de l'affichage.
//
// Une horloge globale (minutes simulées) avance avec le temps réel × vitesse.
// Un moteur par tissu (foie, myocarde, cortex…) est créé à la première visite,
// au temps global courant. Seul le tissu observé tourne en agents discrets (LOD) ;
// les autres restent en attente et rattrapent l'horloge par tranches quand on y revient.
// L'interface reçoit un instantané du tissu observé ~5 fois/s.
import { createEngine } from './engine';
import { TISSUES } from './params';

const TICK_MS = 50;
const SNAPSHOT_MS = 200;
// Retard maximal ajouté d'un coup à l'horloge (minutes) : l'interface reste réactive
// si la machine est trop lente pour la vitesse demandée.
const MAX_CATCH_UP = 30;
// Rattrapage d'un tissu en attente, par tic (minutes simulées).
const CATCH_UP_CHUNK = 120;

let seed = 1;
let playing = true;
let speed = 1;
let now = 0; // horloge globale
let lastTick = 0;
let lastSnapshot = 0;
let timer = null;
const engines = new Map();
let active = 'liver';

function engineFor(id) {
  if (!TISSUES[id]) throw new Error(`Tissu inconnu : ${id}`);
  if (!engines.has(id)) engines.set(id, createEngine({ seed, tissue: TISSUES[id], startTime: now }));
  return engines.get(id);
}

function snapshot() {
  const engine = engineFor(active);
  const o2 = Float32Array.from(engine.fields.o2);
  const map = engine.map();
  const P = engine.params;
  const events = [];
  engines.forEach((e) => events.push(...e.drainEvents()));
  events.sort((a, b) => a.t - b.t);
  self.postMessage({
    type: 'snapshot',
    time: now,
    tissueTime: engine.time,
    catchingUp: engine.time < now - P.dt,
    tissue: engine.tissue,
    cols: engine.cols,
    rows: engine.rows,
    voxelUm: engine.voxelUm,
    stats: engine.stats(),
    tracked: engine.trackedCell(),
    events,
    limits: {
      atpMax: P.atp.max,
      o2Blood: P.o2.bloodPortal,
      glucoseBlood: P.glucose.blood,
      hayflick: P.cycle.hayflick,
      hypoxia: P.o2.hypoxia,
    },
    o2,
    map,
  }, [o2.buffer, map.buffer]);
  lastSnapshot = performance.now();
}

function tick() {
  const t = performance.now();
  const realSeconds = (t - lastTick) / 1000;
  lastTick = t;
  if (playing) now = Math.min(now + (realSeconds * speed) / 60, engineFor(active).time + MAX_CATCH_UP);
  const engine = engineFor(active);
  engine.advanceTo(Math.min(now, engine.time + CATCH_UP_CHUNK));
  if (t - lastSnapshot >= SNAPSHOT_MS) snapshot();
}

self.onmessage = ({ data }) => {
  switch (data.type) {
    case 'init':
      seed = data.seed;
      active = data.tissue ?? 'liver';
      engineFor(active);
      lastTick = performance.now();
      clearInterval(timer);
      timer = setInterval(tick, TICK_MS);
      snapshot();
      break;
    case 'play':
      playing = true;
      lastTick = performance.now();
      break;
    case 'pause':
      playing = false;
      break;
    case 'speed':
      speed = data.value;
      break;
    case 'tissue':
      active = data.id;
      snapshot();
      break;
    case 'inject':
      active = data.tissue ?? active;
      engineFor(active).inject(data.pathology);
      snapshot();
      break;
    case 'track':
      engineFor(active).track(data.site);
      snapshot();
      break;
    default:
      break;
  }
};
