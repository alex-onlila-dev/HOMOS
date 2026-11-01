import { useEffect, useMemo, useRef, useState } from 'react';
import { PHASES, simulateCycle } from '../sim/cardio';
import { beatIndex, createBeatClock, setBeatPlaying } from '../viewer/beatClock';
import { Pause, Play } from './Icons';

// Teintes catégorielles 1 et 2 de la palette de référence (paire validée, une seule échelle en mmHg).
const SERIES = { lv: '#2a78d6', ao: '#eb6834' };
const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const fmt = (v, d = 0) => v.toLocaleString('fr-FR', { maximumFractionDigits: d, minimumFractionDigits: d });

// État de la simulation cardiaque : réglages, cycle calculé, horloge du battement.
export function useHeartSimulation(active) {
  const [heartRate, setHeartRate] = useState(72);
  const [contractility, setContractility] = useState(100);
  const [playing, setPlaying] = useState(!reducedMotion);
  const clock = useRef(createBeatClock(!reducedMotion)).current;
  const [index, setIndex] = useState(0);

  const cycle = useMemo(
    () => (active ? simulateCycle({ heartRate, contractility: contractility / 100 }) : null),
    [active, heartRate, contractility],
  );

  useEffect(() => { setBeatPlaying(clock, playing); }, [clock, playing]);

  // Curseur des courbes : ~15 images/s suffisent (la 3D lit l'horloge à chaque image).
  useEffect(() => {
    if (!cycle) return undefined;
    setIndex(beatIndex(clock, cycle));
    if (!playing) return undefined;
    const id = setInterval(() => setIndex(beatIndex(clock, cycle)), 66);
    return () => clearInterval(id);
  }, [cycle, playing, clock]);

  return {
    heartRate, setHeartRate, contractility, setContractility,
    playing, togglePlaying: () => setPlaying((p) => !p),
    cycle, clock, index,
  };
}

// Petit graphique SVG générique : axes recessifs, séries 2 px, curseur, survol.
function Chart({ title, xLabel, yLabel, series, xDomain, yDomain, cursor, hoverFormat, ariaLabel }) {
  const W = 300;
  const H = 170;
  const m = { l: 34, r: 12, t: 10, b: 30 };
  const sx = (x) => m.l + ((x - xDomain[0]) / (xDomain[1] - xDomain[0])) * (W - m.l - m.r);
  const sy = (y) => H - m.b - ((y - yDomain[0]) / (yDomain[1] - yDomain[0])) * (H - m.t - m.b);
  const [hover, setHover] = useState(null);
  const ref = useRef(null);
  const ticks = (d, n) => Array.from({ length: n + 1 }, (_, i) => d[0] + ((d[1] - d[0]) * i) / n);

  const onMove = (e) => {
    const r = ref.current.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const py = ((e.clientY - r.top) / r.height) * H;
    let best = null;
    series[0].points.forEach((p, i) => {
      const d = (sx(p[0]) - px) ** 2 + (series[0].xOnly ? 0 : (sy(p[1]) - py) ** 2);
      if (!best || d < best.d) best = { d, i };
    });
    setHover(best && { i: best.i, left: (sx(series[0].points[best.i][0]) / W) * 100 });
  };

  return (
    <figure className="chart">
      <figcaption className="chart__title">{title}</figcaption>
      {series.length > 1 && (
        <div className="chart__legend">
          {series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}
        </div>
      )}
      <div className="chart__plot">
        <svg ref={ref} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
          {ticks(yDomain, 4).map((v) => (
            <g key={`y${v}`}>
              <line x1={m.l} x2={W - m.r} y1={sy(v)} y2={sy(v)} className="chart__grid" />
              <text x={m.l - 6} y={sy(v) + 3} className="chart__tick" textAnchor="end">{fmt(v)}</text>
            </g>
          ))}
          {ticks(xDomain, 4).map((v) => (
            <text key={`x${v}`} x={sx(v)} y={H - m.b + 14} className="chart__tick" textAnchor="middle">{fmt(v, xDomain[1] < 5 ? 1 : 0)}</text>
          ))}
          <text x={W / 2} y={H - 3} className="chart__axis" textAnchor="middle">{xLabel}</text>
          <text x={10} y={H / 2} className="chart__axis" textAnchor="middle" transform={`rotate(-90 10 ${H / 2})`}>{yLabel}</text>
          {series.map((s) => (
            <polyline key={s.name} points={s.points.map((p) => `${sx(p[0])},${sy(p[1])}`).join(' ')} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" />
          ))}
          {series.map((s) => s.label && (
            <text key={`l${s.name}`} x={sx(s.label.at[0]) - 6} y={sy(s.label.at[1]) + 4} className="chart__label" textAnchor="end">{s.label.text}</text>
          ))}
          {cursor !== undefined && series.map((s) => {
            const p = s.points[cursor];
            return <circle key={`c${s.name}`} cx={sx(p[0])} cy={sy(p[1])} r="4.5" fill={s.color} stroke="#fff" strokeWidth="2" />;
          })}
          {hover && <line x1={sx(series[0].points[hover.i][0])} x2={sx(series[0].points[hover.i][0])} y1={m.t} y2={H - m.b} className="chart__crosshair" />}
        </svg>
        {hover && <div className="chart__tip" style={{ left: `${hover.left}%` }}>{hoverFormat(hover.i)}</div>}
      </div>
    </figure>
  );
}

export default function HeartSimulation({ sim }) {
  const { cycle, index } = sim;
  if (!cycle) return null;
  const { samples, metrics: m, period } = cycle;
  const s = samples[index];
  // Bornes arrondies à un multiple de 4 graduations rondes (0, 40, 80…).
  const pMax = Math.ceil(Math.max(...samples.map((x) => x.pLv)) / 40) * 40;
  const vMax = Math.ceil((m.edv + 5) / 40) * 40;
  const iEsv = samples.reduce((b, x, i) => (x.vLv < samples[b].vLv ? i : b), 0);
  const iEdv = samples.reduce((b, x, i) => (x.vLv > samples[b].vLv ? i : b), 0);

  const tiles = [
    { label: 'Fréquence', value: fmt(m.heartRate), unit: 'bpm' },
    { label: 'Débit cardiaque', value: fmt(m.cardiacOutput, 1), unit: 'L/min' },
    { label: 'Volume d’éjection', value: fmt(m.strokeVolume), unit: 'mL' },
    { label: 'Fraction d’éjection', value: fmt(m.ejectionFraction * 100), unit: '%' },
    { label: 'Pression artérielle', value: `${fmt(m.aorticSystolic)}/${fmt(m.aorticDiastolic)}`, unit: 'mmHg' },
    { label: 'Pression pulmonaire', value: `${fmt(m.pulmonarySystolic)}/${fmt(m.pulmonaryDiastolic)}`, unit: 'mmHg' },
  ];

  return (
    <section className="heart-sim" aria-label="Simulation cardiaque">
      <div className="heart-sim__bar">
        <button type="button" className="icon-btn" aria-label={sim.playing ? 'Mettre le battement en pause' : 'Lancer le battement'} onClick={sim.togglePlaying}>
          {sim.playing ? <Pause /> : <Play />}
        </button>
        <p className="heart-sim__phase" aria-live="off"><strong>Phase :</strong> {PHASES[s.phase]}</p>
      </div>

      <div className="tiles">
        {tiles.map((t) => (
          <div key={t.label} className="tile">
            <div className="tile__label">{t.label}</div>
            <div className="tile__value" style={{ fontSize: 19 }}>{t.value}<small>{t.unit}</small></div>
          </div>
        ))}
      </div>

      <div className="field">
        <div className="range-row">
          <label htmlFor="fc" className="section-title" style={{ margin: 0 }}>Fréquence cardiaque</label>
          <output htmlFor="fc">{sim.heartRate} bpm</output>
        </div>
        <input id="fc" type="range" min="40" max="180" step="2" value={sim.heartRate} onChange={(e) => sim.setHeartRate(Number(e.target.value))} />
      </div>
      <div className="field">
        <div className="range-row">
          <label htmlFor="contr" className="section-title" style={{ margin: 0 }}>Contractilité</label>
          <output htmlFor="contr">{sim.contractility} %</output>
        </div>
        <input id="contr" type="range" min="30" max="200" step="5" value={sim.contractility} onChange={(e) => sim.setContractility(Number(e.target.value))} />
      </div>

      <Chart
        title="Boucle pression-volume du ventricule gauche"
        xLabel="Volume (mL)"
        yLabel="Pression (mmHg)"
        xDomain={[0, vMax]}
        yDomain={[0, pMax]}
        series={[{
          name: 'Ventricule gauche',
          color: SERIES.lv,
          points: samples.map((x) => [x.vLv, x.pLv]),
          label: { at: [samples[iEsv].vLv, samples[iEsv].pLv], text: `VTS ${fmt(m.esv)}` },
        }]}
        cursor={index}
        ariaLabel={`Boucle pression-volume : volume télédiastolique ${fmt(m.edv)} mL, télésystolique ${fmt(m.esv)} mL, pression maximale ${fmt(Math.max(...samples.map((x) => x.pLv)))} mmHg.`}
        hoverFormat={(i) => `${fmt(samples[i].vLv)} mL · ${fmt(samples[i].pLv)} mmHg`}
      />
      <p className="chart__note">VTD {fmt(samples[iEdv].vLv)} mL → VTS {fmt(m.esv)} mL : l’aire de la boucle est le travail du ventricule.</p>

      <Chart
        title="Pressions au cours d’un battement"
        xLabel="Temps (s)"
        yLabel="Pression (mmHg)"
        xDomain={[0, period]}
        yDomain={[0, pMax]}
        series={[
          { name: 'Ventricule gauche', color: SERIES.lv, xOnly: true, points: samples.map((x) => [x.t, x.pLv]) },
          { name: 'Aorte', color: SERIES.ao, points: samples.map((x) => [x.t, x.pAo]) },
        ]}
        cursor={index}
        ariaLabel={`Pressions : ventricule gauche jusqu’à ${fmt(Math.max(...samples.map((x) => x.pLv)))} mmHg, aorte ${fmt(m.aorticSystolic)}/${fmt(m.aorticDiastolic)} mmHg.`}
        hoverFormat={(i) => `${fmt(samples[i].t, 2)} s · VG ${fmt(samples[i].pLv)} · Ao ${fmt(samples[i].pAo)} mmHg`}
      />

      <p className="footnote">Modèle à élastance variable (Suga & Sagawa) + Windkessel à 3 éléments (Stergiopulos, Westerhof). Les ventricules 3D suivent les volumes calculés ; les oreillettes ne sont pas modélisées.</p>
    </section>
  );
}
