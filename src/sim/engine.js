// Moteur de simulation multi-agents de l'Homme (patch de tissu 2D).
//
// Un site du réseau porte au plus une cellule (agent) ; deux champs continus
// (O₂, glucose) diffusent sur le même réseau. À chaque pas fixe `dt` :
//   1. taux          absorption Michaelis-Menten linéarisée, apport capillaire
//   2. diffusion     ∂C/∂t = D∇²C − ΣJ_cellules + S_capillaires (implicite, bords à flux nul)
//   3. métabolisme   flux réellement absorbés -> bilan d'ATP
//   4. phénotype     quiescence, nécrose, lyse, croissance, mitose, mutation
// Aucune issue n'est scriptée : nécrose et tumeur émergent de ces règles.
// Déterministe : une graine, un ordre de parcours fixe, un seul générateur aléatoire.

import { TISSUES, tissueParams } from './params';
import { createRng } from './rng';
import { createDiffuser } from './diffusion';

export const STATE = { EMPTY: 0, ACTIVE: 1, QUIESCENT: 2, NECROTIC: 3 };
export const MUT = { NO_HAYFLICK: 1, NO_CONTACT: 2 };
// Types de site : tissu (porte au plus une cellule), capillaire, capillaire effondré,
// air (alvéole, surface de la peau : source d'O₂ seulement), matrice minéralisée (os).
export const SITE = { TISSUE: 0, CAPILLARY: 1, COLLAPSED: 2, AIR: 3, MATRIX: 4 };
// Codes de la carte envoyée à l'interface (en plus de STATE, +4 si mutante).
export const MAP = { CAPILLARY: 250, COLLAPSED: 251, AIR: 252, MATRIX: 253, MUTANT: 4 };

const NEIGHBORS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
const NECROSIS_MILESTONES = [1, 10, 100, 1000, 10000];

// Type de chaque site selon la disposition du tissu (voir TISSUES dans params.js).
function buildLayout(tissue, rng) {
  const { cols, rows } = tissue;
  const out = new Uint8Array(cols * rows);
  const layout = tissue.layout ?? 'columns';
  for (let i = 0; i < out.length; i++) {
    const x = i % cols;
    const y = (i / cols) | 0;
    if (layout === 'columns') {
      out[i] = x % tissue.capillarySpacing === 2 && rng.next() >= tissue.capillaryGap ? SITE.CAPILLARY : SITE.TISSUE;
    } else if (layout === 'alveolar') {
      // Alvéoles en quinconce ; entre elles, les septa (capillaires et pneumocytes).
      const s = tissue.alveolusSpacing;
      const row = Math.round(y / s);
      const shift = row % 2 ? s / 2 : 0;
      const cx = Math.round((x - shift) / s) * s + shift;
      const dist = Math.hypot(x - cx, y - row * s);
      if (dist <= tissue.alveolusRadius) out[i] = SITE.AIR;
      else out[i] = rng.next() < tissue.septumCapillary ? SITE.CAPILLARY : SITE.TISSUE;
    } else if (layout === 'epidermis') {
      // Ligne 0 : air. Puis épiderme avasculaire. Puis derme papillaire avec anses capillaires.
      if (y === 0) out[i] = SITE.AIR;
      else if (y > tissue.epidermisRows && x % tissue.capillarySpacing === 1 && rng.next() >= tissue.capillaryGap) out[i] = SITE.CAPILLARY;
      else out[i] = SITE.TISSUE;
    } else if (layout === 'osteon') {
      const s = tissue.capillarySpacing;
      const half = Math.floor(s / 2);
      if (x % s === half && y % s === half) out[i] = SITE.CAPILLARY;
      else out[i] = rng.next() < tissue.cellDensity ? SITE.TISSUE : SITE.MATRIX;
    }
  }
  return out;
}

// `startTime` (minutes) : instant global où ce tissu commence à être simulé.
export function createEngine({ seed = 1, tissue = TISSUES.liver, params = null, warmup = 60, startTime = 0 } = {}) {
  const { cols, rows, voxelUm: h } = tissue;
  const REGION = tissue.region ?? 'tissu';
  const N = cols * rows;
  const P = params ?? tissueParams(tissue);
  const rng = createRng(seed);
  const diffuse = createDiffuser(cols, rows);

  // Champs et vascularisation
  const o2 = new Float64Array(N);
  const glc = new Float64Array(N);
  const cap = buildLayout(tissue, rng); // type de site (SITE)
  const bloodO2 = new Float64Array(N);
  const perfusion = new Float64Array(N).fill(1); // facteur des pathologies
  const stress = new Float64Array(N); // stress oxydatif local
  // Termes de réaction du pas courant : pertes linéaires (1/min) et apports (conc./min).
  const lossO2 = new Float64Array(N);
  const gainO2 = new Float64Array(N);
  const lossGlc = new Float64Array(N);
  const gainGlc = new Float64Array(N);

  // Agents (structure de tableaux, indexée par site)
  const state = new Uint8Array(N);
  const mut = new Uint8Array(N);
  const divs = new Uint16Array(N);
  const growing = new Uint8Array(N);
  const atp = new Float64Array(N);
  const vol = new Float64Array(N);
  const lowTime = new Float64Array(N);
  const necTime = new Float64Array(N);
  const id = new Int32Array(N).fill(-1);

  // Tampons de la recherche de place (poussée tumorale)
  const prev = new Int32Array(N);
  const seen = new Uint32Array(N);
  const queue = new Int32Array(N);
  let stamp = 0;

  let nextId = 1;
  let time = 0;
  let steps = 0;
  let necroticCount = 0;
  let compressed = 0;
  let milestone = 0;
  let hypoxiaAnnounced = false;
  let collapseAnnounced = false;
  let mute = false;
  let tracked = -1;
  const effects = [];
  const events = [];
  const injections = [];
  const divisionTimes = [];
  const trackedLog = [];

  const xOf = (i) => i % cols;
  const yOf = (i) => (i / cols) | 0;
  const living = (i) => state[i] === STATE.ACTIVE || state[i] === STATE.QUIESCENT;
  const center = () => ((rows / 2) | 0) * cols + ((cols / 2) | 0);

  function emit(kind, label) {
    if (!mute) events.push({ t: time, kind, label });
  }

  function logCell(i, text) {
    if (!mute && id[i] === tracked) {
      trackedLog.unshift({ t: time, text });
      trackedLog.length = Math.min(trackedLog.length, 12);
    }
  }

  // --- Construction du tissu -------------------------------------------------

  for (let i = 0; i < N; i++) {
    const x = xOf(i);
    // Sang artériel partout ; sauf zonation (foie) ou sans extraction imposée (poumon) :
    // gradient de pO₂ le long de x (entrée -> sortie du lit capillaire).
    const gradient = tissue.zonation || !tissue.extraction;
    bloodO2[i] = gradient ? P.o2.bloodPortal + ((P.o2.bloodCentral - P.o2.bloodPortal) * x) / (cols - 1) : P.o2.bloodPortal;
    o2[i] = cap[i] === SITE.AIR ? P.air.o2 : bloodO2[i];
    glc[i] = P.glucose.blood;
    if (cap[i] === SITE.TISSUE) {
      state[i] = STATE.ACTIVE;
      atp[i] = P.atp.initial;
      vol[i] = 1;
      divs[i] = rng.int(20); // divisions déjà effectuées au cours de la vie de l'organe
      id[i] = nextId++;
    }
  }

  // Conductance capillaire tirée de la fraction d'extraction d'O₂ au repos :
  // p · extraction · pO₂_sang = consommation des cellules qu'un capillaire nourrit.
  if (tissue.extraction) {
    let capillaries = 0;
    let cells = 0;
    for (let i = 0; i < N; i++) {
      if (cap[i] === SITE.CAPILLARY) capillaries += 1;
      else if (state[i] === STATE.ACTIVE) cells += 1;
    }
    const g = P.glucose.blood;
    const perCell = (P.atp.o2PerGlucose * P.glucose.vmax * g) / ((P.glucose.km + g) * P.o2.solubility); // mmHg/min
    const meanBlood = tissue.zonation ? (P.o2.bloodPortal + P.o2.bloodCentral) / 2 : P.o2.bloodPortal;
    if (capillaries) P.o2.exchange = (perCell * cells) / (capillaries * tissue.extraction * meanBlood);
  }

  // --- Cellules ----------------------------------------------------------------

  function clear(i) {
    state[i] = STATE.EMPTY;
    id[i] = -1;
    mut[i] = 0;
    divs[i] = 0;
    growing[i] = 0;
    atp[i] = 0;
    vol[i] = 0;
    lowTime[i] = 0;
    necTime[i] = 0;
  }

  function move(from, to) {
    state[to] = state[from];
    id[to] = id[from];
    mut[to] = mut[from];
    divs[to] = divs[from];
    growing[to] = growing[from];
    atp[to] = atp[from];
    vol[to] = vol[from];
    lowTime[to] = lowTime[from];
    necTime[to] = necTime[from];
    clear(from);
  }

  function isFree(j) {
    return cap[j] === SITE.TISSUE && state[j] === STATE.EMPTY;
  }

  function hasFreeNeighbor(i) {
    const x = xOf(i);
    const y = yOf(i);
    for (let k = 0; k < 8; k++) {
      const nx = x + NEIGHBORS[k][0];
      const ny = y + NEIGHBORS[k][1];
      if (nx >= 0 && ny >= 0 && nx < cols && ny < rows && isFree(ny * cols + nx)) return true;
    }
    return false;
  }

  function randomFreeNeighbor(i) {
    const x = xOf(i);
    const y = yOf(i);
    const start = rng.int(8);
    for (let k = 0; k < 8; k++) {
      const [dx, dy] = NEIGHBORS[(start + k) % 8];
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < cols && ny < rows && isFree(ny * cols + nx)) return ny * cols + nx;
    }
    return -1;
  }

  // Sans inhibition de contact, la cellule pousse ses voisines vers le site libre
  // le plus proche (recherche en largeur bornée) et la fille prend la place libérée.
  function shove(i) {
    stamp += 1;
    const x0 = xOf(i);
    const y0 = yOf(i);
    const R = P.tumor.shoveRadius;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    seen[i] = stamp;
    prev[i] = -1;
    while (head < tail) {
      const s = queue[head++];
      const sx = xOf(s);
      const sy = yOf(s);
      for (let k = 0; k < 8; k++) {
        const nx = sx + NEIGHBORS[k][0];
        const ny = sy + NEIGHBORS[k][1];
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        if (Math.max(Math.abs(nx - x0), Math.abs(ny - y0)) > R) continue;
        const j = ny * cols + nx;
        if (seen[j] === stamp || cap[j] !== SITE.TISSUE) continue;
        seen[j] = stamp;
        prev[j] = s;
        if (state[j] === STATE.EMPTY) {
          // Décale la chaîne de cellules du site libre vers la cellule mère.
          let to = j;
          let from = prev[to];
          while (from !== i) {
            move(from, to);
            to = from;
            from = prev[to];
          }
          return to;
        }
        queue[tail++] = j;
      }
    }
    return -1;
  }

  // Sans place libre à portée, une cellule tumorale comprime une voisine saine,
  // qui meurt (apoptose par compression) et lui laisse son site.
  function compressNeighbor(i) {
    const x = xOf(i);
    const y = yOf(i);
    const start = rng.int(8);
    for (let k = 0; k < 8; k++) {
      const [dx, dy] = NEIGHBORS[(start + k) % 8];
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const j = ny * cols + nx;
      if (living(j) && !mut[j]) {
        logCell(j, 'Mort par compression tumorale');
        compressed += 1;
        clear(j);
        return j;
      }
    }
    return -1;
  }

  function divide(i) {
    const noContact = mut[i] & MUT.NO_CONTACT;
    let t = randomFreeNeighbor(i);
    if (t < 0 && noContact) t = shove(i);
    if (t < 0 && noContact) t = compressNeighbor(i);
    if (t < 0) return; // inhibition de contact (ou cœur tumoral sans issue) : la cellule attend
    divs[i] += 1;
    vol[i] = 1;
    state[t] = STATE.ACTIVE;
    id[t] = nextId++;
    mut[t] = mut[i];
    divs[t] = divs[i];
    atp[t] = atp[i];
    vol[t] = 1;
    lowTime[t] = 0;
    necTime[t] = 0;
    divisionTimes.push(time);
    logCell(i, `Mitose → cellule #${id[t]}`);

    // Mutation de la fille, plus probable sous stress oxydatif.
    const mu = P.cycle.mutationRate * (1 + stress[i] * P.oxidative.mutationFactor);
    const draw = rng.next();
    const which = rng.next() < 0.5 ? MUT.NO_HAYFLICK : MUT.NO_CONTACT;
    if (draw < mu && !(mut[t] & which)) {
      mut[t] |= which;
      emit('warn', which === MUT.NO_HAYFLICK
        ? `Mutation : limite de Hayflick désactivée (#${id[t]})`
        : `Mutation : inhibition de contact perdue (#${id[t]})`);
    }
  }

  function necrose(i) {
    state[i] = STATE.NECROTIC;
    necTime[i] = 0;
    growing[i] = 0;
    necroticCount += 1;
    logCell(i, 'Nécrose (ATP sous le seuil de mort)');
    while (milestone < NECROSIS_MILESTONES.length && necroticCount >= NECROSIS_MILESTONES[milestone]) {
      const n = NECROSIS_MILESTONES[milestone];
      emit('warn', n === 1 ? `Première nécrose (${REGION})` : `${n} cellules nécrosées (${REGION})`);
      milestone += 1;
    }
  }

  // --- Pathologies -------------------------------------------------------------

  function recomputeModifiers() {
    perfusion.fill(1);
    stress.fill(0);
    const R = tissue.targetRadius;
    effects.forEach((e) => {
      const cx = xOf(e.site);
      const cy = yOf(e.site);
      for (let i = 0; i < N; i++) {
        const dx = xOf(i) - cx;
        const dy = yOf(i) - cy;
        if (dx * dx + dy * dy > R * R) continue;
        if (e.type === 'ischemie') perfusion[i] *= 1 - e.intensity;
        if (e.type === 'oxydatif') stress[i] += e.intensity;
      }
    });
  }

  function nearestLiving(site) {
    const cx = xOf(site);
    const cy = yOf(site);
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < N; i++) {
      if (!living(i)) continue;
      const d = (xOf(i) - cx) ** 2 + (yOf(i) - cy) ** 2;
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  const LABELS = { ischemie: 'Ischémie', tumeur: 'Mutation tumorale', oxydatif: 'Stress oxydatif', infection: 'Infection bactérienne' };

  // Une pathologie s'applique au pas suivant ; le journal `injections` permet de rejouer.
  function inject({ type, intensity = 0.6, durationMin = 60, site = center() }) {
    injections.push({ step: steps, type, intensity, durationMin, site });
    if (type === 'tumeur') {
      const i = nearestLiving(site);
      if (i >= 0) {
        mut[i] |= MUT.NO_HAYFLICK | MUT.NO_CONTACT;
        emit('warn', `Mutation tumorale : cellule #${id[i]} (${REGION})`);
        logCell(i, 'Mutation tumorale induite');
        if (!P.divides) emit('info', `${tissue.cell ?? 'Cellule'} post-mitotique : la mutation ne relance pas la division`);
      }
      return;
    }
    if (type === 'infection') {
      emit('info', 'Infection : pathogènes et immunité pas encore modélisés (étape 6)');
      return;
    }
    effects.push({ type, intensity, site, end: time + durationMin });
    recomputeModifiers();
    emit('warn', `${LABELS[type]} ${Math.round(intensity * 100)} % (${REGION})`);
  }

  // --- Pas de simulation -------------------------------------------------------

  // Taux du pas : apport capillaire S = p·perfusion·(C_sang − C) et absorption
  // cellulaire J = Vmax·C/(Km + C), écrite J = k(C)·C pour la résolution implicite.
  // L'O₂ consommé est couplé au glucose oxydé : 6 O₂ par glucose.
  function rates() {
    const { solubility } = P.o2;
    const ratio = P.atp.o2PerGlucose;
    lossO2.fill(0);
    gainO2.fill(0);
    lossGlc.fill(0);
    gainGlc.fill(0);
    for (let i = 0; i < N; i++) {
      if (cap[i] === SITE.AIR) {
        // Air : apport d'O₂ seulement (alvéole, surface cutanée), non touché par l'ischémie.
        lossO2[i] = P.air.exchange;
        gainO2[i] = P.air.exchange * P.air.o2;
        continue;
      }
      if (cap[i] === SITE.CAPILLARY || cap[i] === SITE.COLLAPSED) {
        const f = perfusion[i] * (cap[i] === SITE.COLLAPSED ? P.tumor.collapsedPerfusion : 1);
        lossO2[i] = P.o2.exchange * f;
        gainO2[i] = P.o2.exchange * f * bloodO2[i];
        lossGlc[i] = P.glucose.exchange * f;
        gainGlc[i] = P.glucose.exchange * f * P.glucose.blood;
        continue;
      }
      if (!living(i)) continue;
      const warburg = mut[i] ? P.tumor.warburg : 1;
      // Glucose : k = Vmax / (Km + G).
      const kGlc = (P.glucose.vmax * warburg) / (P.glucose.km + glc[i]);
      lossGlc[i] = kGlc;
      // O₂ (mmHg/min) : min(limité par l'O₂, limité par le glucose disponible).
      const kByO2 = P.o2.vmax / ((P.o2.km + o2[i]) * solubility);
      const kByGlc = o2[i] > 1e-9 ? (ratio * kGlc * glc[i]) / (solubility * o2[i]) : kByO2;
      lossO2[i] = Math.min(kByO2, kByGlc);
    }
  }

  function metabolism() {
    const dt = P.dt;
    const { solubility } = P.o2;
    const A = P.atp;
    for (let i = 0; i < N; i++) {
      if (!living(i)) continue;
      // Flux réellement absorbés pendant le pas (Euler implicite : J = k·C').
      const jGlc = lossGlc[i] * glc[i];
      const ox = Math.min(jGlc, (lossO2[i] * o2[i] * solubility) / A.o2PerGlucose);

      // dATP/dt = 2·J_glc + 28·min(J_glc, J_O₂/6) − k_entretien − k_division
      const production = A.glycolysisYield * jGlc + A.oxphosYield * ox;
      const upkeep = A.maintenance * (state[i] === STATE.QUIESCENT ? A.quiescentFactor : 1)
        * (1 + stress[i] * P.oxidative.maintenanceIncrease);
      const cost = upkeep + (growing[i] ? A.growth : 0);
      atp[i] = Math.min(A.max, Math.max(0, atp[i] + (production - cost) * dt));
    }
  }

  function phenotype() {
    const dt = P.dt;
    const A = P.atp;
    const firstNew = nextId;
    for (let i = 0; i < N; i++) {
      const s = state[i];
      if (s === STATE.EMPTY || id[i] >= firstNew) continue;
      if (s === STATE.NECROTIC) {
        necTime[i] += dt;
        if (necTime[i] >= P.death.lysis) {
          logCell(i, 'Lyse');
          necroticCount -= 1;
          clear(i);
        }
        continue;
      }

      if (atp[i] < A.death) {
        lowTime[i] += dt;
        if (lowTime[i] >= P.death.tau) { necrose(i); continue; }
      } else {
        lowTime[i] = Math.max(0, lowTime[i] - dt);
      }

      if (s === STATE.ACTIVE && atp[i] < A.hypoxic) {
        state[i] = STATE.QUIESCENT;
        growing[i] = 0;
        logCell(i, 'Passage en quiescence');
        continue;
      }
      if (s === STATE.QUIESCENT) {
        if (atp[i] > A.hypoxic + 0.5) {
          state[i] = STATE.ACTIVE;
          logCell(i, 'Sortie de quiescence');
        }
        continue;
      }

      // Croissance : assez d'ATP, sous la limite de Hayflick, et de la place
      // (sauf perte de l'inhibition de contact).
      const underLimit = (mut[i] & MUT.NO_HAYFLICK) || divs[i] < P.cycle.hayflick;
      const room = (mut[i] & MUT.NO_CONTACT) || hasFreeNeighbor(i);
      growing[i] = P.divides && atp[i] > A.mitosis && underLimit && room ? 1 : 0;
      if (growing[i]) {
        vol[i] += dt / (mut[i] ? P.cycle.tumorMinutes : P.cycle.normalMinutes);
        if (vol[i] >= 2) divide(i);
      }
    }
  }

  // Compression : un capillaire entouré de cellules tumorales s'effondre.
  function compressCapillaries() {
    for (let i = 0; i < N; i++) {
      if (cap[i] !== SITE.CAPILLARY) continue;
      const x = xOf(i);
      const y = yOf(i);
      let tumor = 0;
      for (let k = 0; k < 8; k++) {
        const nx = x + NEIGHBORS[k][0];
        const ny = y + NEIGHBORS[k][1];
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const j = ny * cols + nx;
        if (mut[j] && state[j] !== STATE.EMPTY) tumor += 1;
      }
      if (tumor >= P.tumor.collapseNeighbors) {
        cap[i] = SITE.COLLAPSED;
        if (!collapseAnnounced) {
          emit('warn', `Capillaire comprimé par la masse tumorale (${REGION})`);
          collapseAnnounced = true;
        }
      }
    }
  }

  function checkHypoxia() {
    let n = 0;
    for (let i = 0; i < N; i++) if (living(i) && o2[i] < P.o2.hypoxia) n += 1;
    if (n > 0 && !hypoxiaAnnounced) {
      emit('warn', `Zone hypoxique : ${n} cellules sous ${P.o2.hypoxia} mmHg (${REGION})`);
      hypoxiaAnnounced = true;
    } else if (n === 0) {
      hypoxiaAnnounced = false;
    }
  }

  function expireEffects() {
    const before = effects.length;
    for (let k = effects.length - 1; k >= 0; k--) {
      if (effects[k].end <= time) {
        emit('ok', `Fin : ${LABELS[effects[k].type].toLowerCase()} (${REGION})`);
        effects.splice(k, 1);
      }
    }
    if (effects.length !== before) recomputeModifiers();
  }

  function step() {
    rates();
    diffuse(o2, P.o2.D, P.dt, h, lossO2, gainO2);
    diffuse(glc, P.glucose.D, P.dt, h, lossGlc, gainGlc);
    metabolism();
    phenotype();
    steps += 1;
    time = startTime + steps * P.dt;
    if (steps % 10 === 0) {
      compressCapillaries();
      checkHypoxia();
    }
    expireEffects();
  }

  // Avance jusqu'au temps simulé `t` (minutes), par pas fixes.
  function advanceTo(t) {
    while (time + P.dt <= t + 1e-9) step();
  }

  // --- Lecture de l'état ---------------------------------------------------------

  function stats() {
    let active = 0;
    let quiescent = 0;
    let necrotic = 0;
    let mutants = 0;
    let hypoxic = 0;
    let o2Sum = 0;
    for (let i = 0; i < N; i++) {
      const s = state[i];
      if (s === STATE.ACTIVE) active += 1;
      else if (s === STATE.QUIESCENT) quiescent += 1;
      else if (s === STATE.NECROTIC) necrotic += 1;
      if (s === STATE.ACTIVE || s === STATE.QUIESCENT) {
        o2Sum += o2[i];
        if (o2[i] < P.o2.hypoxia) hypoxic += 1;
        if (mut[i]) mutants += 1;
      }
    }
    while (divisionTimes.length && divisionTimes[0] < time - 60) divisionTimes.shift();
    const alive = active + quiescent;
    return { active, quiescent, necrotic, mutants, hypoxic, alive, compressed, mitosesPerHour: divisionTimes.length, meanO2: alive ? o2Sum / alive : 0 };
  }

  function map() {
    const out = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      if (cap[i] === SITE.CAPILLARY) out[i] = MAP.CAPILLARY;
      else if (cap[i] === SITE.COLLAPSED) out[i] = MAP.COLLAPSED;
      else if (cap[i] === SITE.AIR) out[i] = MAP.AIR;
      else if (cap[i] === SITE.MATRIX) out[i] = MAP.MATRIX;
      else out[i] = state[i] + (mut[i] && state[i] ? MAP.MUTANT : 0);
    }
    return out;
  }

  function track(site) {
    if (site >= 0 && site < N && id[site] > 0) {
      tracked = id[site];
      trackedLog.length = 0;
    }
    return tracked;
  }

  function trackedCell() {
    if (tracked < 0) return null;
    let i = -1;
    for (let k = 0; k < N; k++) if (id[k] === tracked) { i = k; break; }
    if (i < 0) return { id: tracked, gone: true, log: trackedLog.slice() };
    return {
      id: tracked,
      site: i,
      state: state[i],
      atp: atp[i],
      o2: o2[i],
      glucose: glc[i],
      volume: vol[i],
      divisions: divs[i],
      mutations: mut[i],
      log: trackedLog.slice(),
    };
  }

  // Empreinte de l'état complet (tests de déterminisme).
  function digest() {
    let hash = 0x811c9dc5;
    const mix = (v) => { hash = Math.imul(hash ^ v, 0x01000193) >>> 0; };
    for (let i = 0; i < N; i++) {
      mix(state[i]);
      mix(mut[i]);
      mix(divs[i]);
      mix(id[i]);
      mix(Math.round(atp[i] * 1e6));
      mix(Math.round(o2[i] * 1e6));
      mix(cap[i]);
    }
    mix(rng.state());
    return hash.toString(16).padStart(8, '0');
  }

  function drainEvents() {
    return events.splice(0, events.length);
  }

  // Mise à l'équilibre des champs avant t = 0 (sans événements).
  mute = true;
  for (let k = 0; k < Math.round(warmup / P.dt); k++) step();
  mute = false;
  steps = 0;
  time = startTime;
  divisionTimes.length = 0;
  track(nearestLiving(center()));

  return {
    cols,
    rows,
    voxelUm: h,
    params: P,
    tissue: { id: tissue.id ?? 'liver', label: tissue.label, region: REGION, cell: tissue.cell ?? 'Cellule', divides: P.divides },
    step,
    advanceTo,
    inject,
    track,
    trackedCell,
    stats,
    map,
    digest,
    drainEvents,
    get time() { return time; },
    get injections() { return injections.slice(); },
    fields: { o2, glc },
    // Accès direct aux tableaux, pour les tests.
    _state: { state, mut, divs, atp, vol, cap, id },
  };
}
