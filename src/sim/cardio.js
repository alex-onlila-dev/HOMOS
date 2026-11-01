// Modèle cardiovasculaire à constantes localisées (0D), un ventricule par circulation.
//
// Ventricule : élastance variable dans le temps (Suga & Sagawa, Circ Res 1974)
//   P_v = E(t) · (V − V0),  E(t) = (Emax − Emin) · En(t/Tmax) + Emin
//   En : élastance normalisée « double Hill » (Stergiopulos, Meister & Westerhof,
//   Am J Physiol 1996), Tmax = 0,2 + 0,15·T (T = durée d'un battement, s).
// Valves : diodes résistives. Remplissage à pression auriculaire constante.
// Aval : Windkessel à 3 éléments (Zc, R, C) (Westerhof et al., Med Biol Eng Comput 2009).
// Unités : mL, mmHg, s.
//
// Les valeurs viennent de ces références (ordre de grandeur adulte au repos) ;
// celles marquées « estimation calibrée » ont été ajustées pour retrouver les
// constantes de repos : VES ≈ 70 mL, FE ≈ 60 %, PA ≈ 120/80, PAP ≈ 25/10.

export const CARDIO = {
  heartRate: 72, // bpm
  dt: 1e-4, // s, pas d'intégration (Euler explicite, valves raides)
  beats: 12, // battements simulés avant de garder le dernier (régime établi)
  samplesPerBeat: 200,
  left: {
    emax: 3.3, // mmHg/mL, estimation calibrée (fourchette publiée ~2-4, Suga & Sagawa 1974)
    emin: 0.075, // mmHg/mL, estimation calibrée (VTD = V0 + P_remplissage / Emin ≈ 120 mL)
    v0: 15, // mL, volume à pression nulle (estimation calibrée)
    filling: 8, // mmHg, pression auriculaire gauche moyenne
    rIn: 0.005, // mmHg·s/mL, valve mitrale ouverte
    rOut: 0.003, // mmHg·s/mL, valve aortique ouverte
    zc: 0.033, // mmHg·s/mL, impédance caractéristique aortique (Stergiopulos 1996)
    r: 1.15, // mmHg·s/mL, résistance périphérique (Stergiopulos 1996 : ~1,05 ; calibrée sur PAM ≈ 93)
    c: 1.5, // mL/mmHg, compliance artérielle (Stergiopulos 1996 : ~1,5)
    vStart: 120,
    pStart: 85,
    // Volume de paroi ventriculaire gauche : ~150 mL (masse ~160 g, densité 1,05).
    wall: 150,
  },
  right: {
    emax: 0.6, // mmHg/mL, estimation calibrée (VD bien moins contractile)
    emin: 0.05,
    v0: 20,
    filling: 5, // mmHg, oreillette droite
    rIn: 0.004,
    rOut: 0.003,
    zc: 0.02,
    r: 0.16, // mmHg·s/mL, résistance pulmonaire (~1/7 de la systémique, PAP moyenne ≈ 15)
    c: 4, // mL/mmHg, compliance pulmonaire
    vStart: 120,
    pStart: 15,
    wall: 60, // mL, paroi du ventricule droit (~60 g)
  },
};

// Élastance normalisée double Hill (Stergiopulos 1996), maximum ≈ 1.
export function normalizedElastance(tn) {
  const a = (tn / 0.7) ** 1.9;
  const b = (tn / 1.17) ** 21.9;
  return 1.55 * (a / (1 + a)) * (1 / (1 + b));
}

function ventricle(p, contractility) {
  return { ...p, emax: p.emax * contractility, v: p.vStart, pa: p.pStart };
}

// Un pas d'intégration d'un ventricule et de son aval.
function stepSide(s, en, dt) {
  const e = (s.emax - s.emin) * en + s.emin;
  const pv = e * (s.v - s.v0);
  const qIn = Math.max(0, (s.filling - pv) / s.rIn);
  const qOut = Math.max(0, (pv - s.pa) / (s.rOut + s.zc));
  s.v += (qIn - qOut) * dt;
  s.pa += ((qOut - s.pa / s.r) / s.c) * dt;
  return { pv, pArt: s.pa + qOut * s.zc, qIn, qOut };
}

// Phase du cycle gauche, déduite de l'état des valves et du sens de variation de l'élastance.
export const PHASES = {
  filling: 'Remplissage (valve mitrale ouverte)',
  contraction: 'Contraction isovolumique (valves fermées)',
  ejection: 'Éjection (valve aortique ouverte)',
  relaxation: 'Relaxation isovolumique (valves fermées)',
};

function phaseOf(side, rising) {
  if (side.qOut > 0) return 'ejection';
  if (side.qIn > 0) return 'filling';
  return rising ? 'contraction' : 'relaxation';
}

// Simule jusqu'au régime établi et renvoie le dernier battement échantillonné
// et ses caractéristiques. Déterministe, sans aléa.
export function simulateCycle({ heartRate = CARDIO.heartRate, contractility = 1 } = {}) {
  const T = 60 / heartRate;
  const tmax = 0.2 + 0.15 * T;
  const { dt, beats, samplesPerBeat } = CARDIO;
  const L = ventricle(CARDIO.left, contractility);
  const R = ventricle(CARDIO.right, contractility);
  const stepsPerBeat = Math.round(T / dt);
  const every = Math.max(1, Math.floor(stepsPerBeat / samplesPerBeat));
  const samples = [];
  let ejectedL = 0;
  let ejectedR = 0;

  for (let b = 0; b < beats; b++) {
    const last = b === beats - 1;
    for (let k = 0; k < stepsPerBeat; k++) {
      const t = k * dt;
      const en = normalizedElastance(t / tmax);
      const rising = en >= normalizedElastance(Math.max(0, t - dt) / tmax);
      const l = stepSide(L, en, dt);
      const r = stepSide(R, en, dt);
      if (!last) continue;
      ejectedL += l.qOut * dt;
      ejectedR += r.qOut * dt;
      if (k % every === 0) {
        samples.push({ t, vLv: L.v, pLv: l.pv, pAo: l.pArt, vRv: R.v, pRv: r.pv, pPa: r.pArt, phase: phaseOf(l, rising) });
      }
    }
  }

  const range = (key) => samples.reduce(([lo, hi], s) => [Math.min(lo, s[key]), Math.max(hi, s[key])], [Infinity, -Infinity]);
  const [esvL, edvL] = range('vLv');
  const [esvR, edvR] = range('vRv');
  const [aoDia, aoSys] = range('pAo');
  const [paDia, paSys] = range('pPa');
  const sv = ejectedL;
  return {
    period: T,
    samples,
    metrics: {
      heartRate,
      edv: edvL,
      esv: esvL,
      strokeVolume: sv,
      ejectionFraction: sv / edvL,
      cardiacOutput: (sv * heartRate) / 1000, // L/min
      aorticSystolic: aoSys,
      aorticDiastolic: aoDia,
      meanArterial: aoDia + (aoSys - aoDia) / 3,
      pulmonarySystolic: paSys,
      pulmonaryDiastolic: paDia,
      rightStrokeVolume: ejectedR,
      rightEdv: edvR,
      rightEsv: esvR,
    },
  };
}

// Facteur d'échelle de la silhouette d'un ventricule (paroi + cavité) pour un
// volume de cavité V, rapporté à la télédiastole (le maillage anatomique est pris
// comme forme télédiastolique). Approximation : homothétie, pas une mécanique de paroi.
export function chamberScale(volume, edv, wall) {
  return Math.cbrt((wall + volume) / (wall + edv));
}
