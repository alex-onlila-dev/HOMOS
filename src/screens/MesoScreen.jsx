import { useEffect, useRef, useState } from 'react';
import { Arrow } from '../components/Icons';
import { MAP, STATE } from '../sim/engine';
import { TISSUES } from '../sim/params';

// Carte de DONNÉES du moteur (graphique, pas une image anatomique) : un pixel par site.
// La vue tissulaire 3D réelle remplacera cette carte à l'étape 4.
const LAYERS = [
  { id: 'o2', label: 'Oxygène (pO₂)' },
  { id: 'cells', label: 'États cellulaires' },
  { id: 'capillaries', label: 'Capillaires' },
];

const PX = 4; // pixels par site sur le canevas
// Échelle O₂ reprise du dégradé .o2-scale (hypoxie -> normoxie), 0 à 60 mmHg.
const O2_STOPS = [[0x4c, 0x2a, 0x6b], [0xb4, 0x45, 0x6a], [0xf0, 0x90, 0x4a], [0xf9, 0xe0, 0xa0]];
const O2_MAX = 60;
const COLORS = {
  capillary: [0xd9, 0x47, 0x3a],
  collapsed: [0x7f, 0x1d, 0x1d],
  empty: [0xff, 0xff, 0xff],
  necrotic: [0x1f, 0x29, 0x37],
  quiescent: [0x94, 0xa3, 0xb8],
  mutant: [0xdb, 0x27, 0x77],
  neutral: [0xf1, 0xf3, 0xf6],
  air: [0xdc, 0xef, 0xf7],
  matrix: [0xe9, 0xe1, 0xcc],
};

function o2Color(v) {
  const t = Math.min(1, Math.max(0, v / O2_MAX)) * (O2_STOPS.length - 1);
  const k = Math.min(O2_STOPS.length - 2, Math.floor(t));
  const f = t - k;
  return O2_STOPS[k].map((c, j) => Math.round(c + (O2_STOPS[k + 1][j] - c) * f));
}

function siteColor(code, o2, on) {
  if (code === MAP.AIR) return COLORS.air;
  if (code === MAP.MATRIX) return COLORS.matrix;
  if (code === MAP.CAPILLARY || code === MAP.COLLAPSED) {
    if (on.capillaries) return code === MAP.COLLAPSED ? COLORS.collapsed : COLORS.capillary;
    return on.o2 ? o2Color(o2) : COLORS.neutral;
  }
  const state = code & 3;
  if (on.cells) {
    if (state === STATE.EMPTY) return COLORS.empty;
    if (state === STATE.NECROTIC) return COLORS.necrotic;
    if (code & MAP.MUTANT) return COLORS.mutant;
    if (state === STATE.QUIESCENT) return COLORS.quiescent;
  }
  return on.o2 ? o2Color(o2) : COLORS.neutral;
}

function TissueMap({ snapshot, on, onPick }) {
  const canvas = useRef(null);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !snapshot) return;
    const { cols, rows, map, o2, tracked } = snapshot;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(cols * PX, rows * PX);
    const W = cols * PX;
    for (let i = 0; i < cols * rows; i++) {
      const [r, g, b] = siteColor(map[i], o2[i], on);
      const x0 = (i % cols) * PX;
      const y0 = Math.floor(i / cols) * PX;
      for (let dy = 0; dy < PX; dy++) {
        let p = ((y0 + dy) * W + x0) * 4;
        for (let dx = 0; dx < PX; dx++, p += 4) {
          img.data[p] = r;
          img.data[p + 1] = g;
          img.data[p + 2] = b;
          img.data[p + 3] = 255;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    if (tracked && !tracked.gone) {
      ctx.strokeStyle = '#0E7C9B';
      ctx.lineWidth = 2;
      ctx.strokeRect((tracked.site % cols) * PX - 3, Math.floor(tracked.site / cols) * PX - 3, PX + 6, PX + 6);
    }
  }, [snapshot, on]);

  if (!snapshot) return <p className="viewer-fallback" role="status">Préparation du tissu…</p>;
  const { cols, rows, voxelUm, stats } = snapshot;
  const widthUm = cols * voxelUm;

  const pick = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * cols);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * rows);
    onPick(y * cols + x);
  };

  return (
    <figure className="tissue-map">
      <canvas
        ref={canvas}
        width={cols * PX}
        height={rows * PX}
        style={{ aspectRatio: `${cols} / ${rows}` }}
        onClick={pick}
        role="img"
        aria-label={`Carte du moteur : ${stats.alive} cellules vivantes, ${stats.hypoxic} en hypoxie, ${stats.necrotic} nécrosées. Clique sur une cellule pour l’ouvrir.`}
      />
      <figcaption className="tissue-map__scale">
        <span style={{ width: `${(500 / widthUm) * 100}%` }} />500 µm
      </figcaption>
    </figure>
  );
}

export default function MesoScreen({ sim, onOpenCell, onBack }) {
  const [on, setOn] = useState({ o2: true, cells: true, capillaries: true });
  const toggle = (id) => setOn((s) => ({ ...s, [id]: !s[id] }));
  const snapshot = sim.tissueSnapshot;
  const stats = snapshot?.stats;
  const tissue = snapshot?.tissue;
  const hasAir = snapshot?.map.includes(MAP.AIR);
  const hasMatrix = snapshot?.map.includes(MAP.MATRIX);

  const pick = (site) => {
    const code = snapshot?.map[site];
    if (code === undefined || code >= MAP.CAPILLARY || (code & 3) === STATE.EMPTY) return;
    sim.track(site);
    onOpenCell();
  };

  const tiles = [
    { label: 'Cellules actives', value: stats?.active },
    { label: 'En hypoxie', value: stats?.hypoxic, warn: stats?.hypoxic > 0 },
    { label: 'Nécrosées', value: stats?.necrotic, warn: stats?.necrotic > 0 },
    tissue && !tissue.divides
      ? { label: 'Division', value: 'Aucune' }
      : { label: 'Mitoses / h', value: stats?.mitosesPerHour },
  ];
  if (stats?.mutants) tiles.push({ label: 'Cellules tumorales', value: stats.mutants, warn: true });

  return (
    <main className="layout">
      <aside className="panel panel--left" aria-label="Calques de données">
        <div className="group">
          <h2 className="section-title">Calques</h2>
          {LAYERS.map((o) => (
            <label key={o.id} className="toggle">
              <span className="toggle__label">{o.label}</span>
              <input type="checkbox" checked={on[o.id]} onChange={() => toggle(o.id)} />
            </label>
          ))}
        </div>
        <div className="group" style={{ gap: 10 }}>
          <h2 className="section-title">Oxygénation</h2>
          <div className="o2-scale" />
          <div className="o2-labels"><span>0 mmHg</span><span>{O2_MAX} mmHg</span></div>
        </div>
        <div className="group" style={{ gap: 10 }}>
          <h2 className="section-title">Légende</h2>
          <div className="legend-row"><span className="legend-swatch" style={{ background: '#D9473A' }} />Capillaire</div>
          <div className="legend-row"><span className="legend-swatch" style={{ background: '#7F1D1D' }} />Capillaire comprimé</div>
          <div className="legend-row"><span className="legend-swatch" style={{ background: '#94A3B8' }} />Cellule quiescente</div>
          <div className="legend-row"><span className="legend-swatch" style={{ background: '#1F2937' }} />Cellule nécrosée</div>
          <div className="legend-row"><span className="legend-swatch" style={{ background: '#DB2777' }} />Cellule tumorale</div>
          <div className="legend-row"><span className="legend-swatch" style={{ background: '#FFFFFF', border: '1px solid var(--border)' }} />Site libre (lyse)</div>
          {hasAir && <div className="legend-row"><span className="legend-swatch" style={{ background: '#DCEFF7' }} />Air (alvéole ou surface)</div>}
          {hasMatrix && <div className="legend-row"><span className="legend-swatch" style={{ background: '#E9E1CC' }} />Matrice osseuse minéralisée</div>}
        </div>
      </aside>

      <section className="stage" aria-label="Vue tissulaire">
        <TissueMap snapshot={snapshot} on={on} onPick={pick} />
        <div className="stage__foot">
          <span className="chip">Échelle 1 000x · diffusion + agents</span>
          <span className="hint">{snapshot?.catchingUp ? 'Rattrapage du temps simulé…' : 'Carte de données du moteur (2D)'}</span>
        </div>
      </section>

      <aside className="panel panel--right" aria-label="Détails du tissu">
        <div>
          <h2 className="section-title">Tissu</h2>
          <h1 className="detail-title" style={{ fontSize: 28 }}>{tissue?.label ?? TISSUES[sim.pending]?.label ?? 'Tissu'}</h1>
          <div className="detail-sub">
            {snapshot ? `Cellules : ${tissue.cell.toLowerCase()} · ${snapshot.cols} × ${snapshot.rows} sites de ${snapshot.voxelUm} µm · pO₂ moyenne ${stats.meanO2.toFixed(0)} mmHg` : 'Préparation du tissu…'}
          </div>
        </div>
        <div className="tiles">
          {tiles.map((s) => (
            <div key={s.label} className={`tile${s.warn ? ' tile--warn' : ''}`}>
              <div className="tile__label">{s.label}</div>
              <div className="tile__value">{s.value === undefined ? '—' : s.value.toLocaleString('fr-FR')}</div>
            </div>
          ))}
        </div>
        <div className="actions">
          <button type="button" className="btn btn--primary" onClick={onOpenCell}>Ouvrir la cellule suivie <Arrow /></button>
          <button type="button" className="btn btn--secondary" onClick={onBack}>Revenir au corps entier</button>
        </div>
        <div className="footnote">Compteurs en direct du moteur · la vue tissulaire 3D réelle arrive à l’étape 4</div>
      </aside>
    </main>
  );
}
