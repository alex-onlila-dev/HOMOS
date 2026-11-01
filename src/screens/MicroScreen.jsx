import { useState } from 'react';

const PARTS = [
  { id: 'nucleus', label: 'Noyau & chromatine', color: '#7C6BC9' },
  { id: 'mito', label: 'Mitochondries', color: '#D2663F' },
  { id: 'er', label: 'Réticulum endoplasmique', color: '#8B7BD8' },
  { id: 'recep', label: 'Récepteurs membranaires', color: '#16A34A' },
];

const MOLECULES = [
  { label: 'O₂', bg: '#E8F4F8', fg: '#0A5F77' },
  { label: 'Glucose', bg: '#FEF6DC', fg: '#7A5A00' },
  { label: 'ATP', bg: '#ECFDF3', fg: '#166534' },
  { label: 'CO₂', bg: '#F1F3F6', fg: '#475569' },
];

const RECEPTORS = [[350, 58, 350, 42, 350, 38], [540, 108, 551, 96, 554, 93], [626, 285, 642, 285, 647, 285], [160, 118, 150, 106, 147, 103], [78, 300, 62, 302, 57, 302], [360, 502, 360, 518, 360, 523]];
const MITOS = [[190, 330, 34, 15, -20], [480, 180, 34, 15, 25], [520, 300, 30, 13, -60], [300, 430, 34, 15, 10], [420, 440, 28, 12, -15]];

const STATES = {
  1: { label: 'Active', pill: 'pill--ok' },
  2: { label: 'Quiescente · manque d’ATP', pill: 'pill--warn' },
  3: { label: 'Nécrosée', pill: 'pill--warn' },
};
const NO_HAYFLICK = 1;

const hhmm = (minutes) => {
  const m = Math.floor(minutes);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
const pct = (v, max) => Math.max(0, Math.min(100, (v / max) * 100));
const num = (v, d = 1) => v.toLocaleString('fr-FR', { maximumFractionDigits: d });

// Jauges de l'agent suivi dans le moteur (src/sim/engine.js).
function cellGauges(cell, limits, divides) {
  const hayflickOff = cell.mutations & NO_HAYFLICK;
  const division = divides
    ? {
      id: 'div',
      label: 'Divisions · limite de Hayflick',
      value: hayflickOff ? 100 : pct(cell.divisions, limits.hayflick),
      text: hayflickOff ? `${cell.divisions} · limite levée` : `${cell.divisions} / ${limits.hayflick}`,
      color: hayflickOff ? '#DB2777' : '#7C6BC9',
    }
    : { id: 'div', label: 'Division', value: 0, text: 'post-mitotique', color: '#7C6BC9' };
  return [
    { id: 'atp', label: 'ATP', value: pct(cell.atp, limits.atpMax), text: `${num(cell.atp, 2)} mM`, color: '#EA7A1F' },
    { id: 'o2', label: 'O₂ local', value: pct(cell.o2, limits.o2Blood), text: `${num(cell.o2)} mmHg`, color: '#0E7C9B' },
    { id: 'glc', label: 'Glucose', value: pct(cell.glucose, limits.glucoseBlood), text: `${num(cell.glucose, 2)} mM`, color: '#D9A400' },
    division,
  ];
}

export default function MicroScreen({ sim, onBack, onPathology }) {
  const [on, setOn] = useState({ nucleus: true, mito: true, er: true, recep: true });
  const toggle = (id) => setOn((s) => ({ ...s, [id]: !s[id] }));
  const vis = (id) => ({ opacity: on[id] ? 1 : 0, transition: 'opacity .25s' });
  const cell = sim.tissueSnapshot?.tracked;
  const limits = sim.tissueSnapshot?.limits;
  const status = cell?.gone ? { label: 'Lysée', pill: 'pill--idle' } : STATES[cell?.state] ?? { label: '—', pill: 'pill--idle' };
  const tissue = sim.tissueSnapshot?.tissue;
  const gauges = cell && !cell.gone ? cellGauges(cell, limits, tissue?.divides) : [];

  return (
    <main className="layout">
      <aside className="panel panel--left" aria-label="Organites">
        <div className="group">
          <h2 className="section-title">Organites</h2>
          {PARTS.map((p) => (
            <label key={p.id} className="toggle">
              <span className="toggle__swatch" style={{ background: p.color, borderRadius: '50%' }} />
              <span className="toggle__label">{p.label}</span>
              <input type="checkbox" checked={on[p.id]} onChange={() => toggle(p.id)} />
            </label>
          ))}
        </div>
        <div className="group" style={{ gap: 10 }}>
          <h2 className="section-title">Molécules suivies</h2>
          <div className="chips">
            {MOLECULES.map((m) => <span key={m.label} className="mol" style={{ background: m.bg, color: m.fg }}>{m.label}</span>)}
          </div>
        </div>
      </aside>

      <section className="stage" aria-label="Vue cellulaire">
        <svg viewBox="0 0 700 560" style={{ width: '100%', maxWidth: 860, height: 'auto' }} role="img" aria-label={`Illustration générique d’une cellule en coupe (${tissue?.cell ?? 'cellule'}) : membrane, récepteurs, noyau, mitochondries et réticulum`}>
          <path d="M350 60 C500 50 630 150 625 285 C620 420 510 505 355 500 C200 495 80 410 78 280 C76 150 200 70 350 60 Z" fill="#EEF8FB" stroke="#0E7C9B" strokeWidth="4" />
          <path d="M350 76 C490 68 608 160 604 285 C600 405 500 484 355 480 C210 476 100 400 98 280 C96 160 210 84 350 76 Z" fill="none" stroke="#9ED3E3" strokeWidth="1.5" strokeDasharray="4 6" />
          <g style={vis('recep')} stroke="#16A34A" strokeWidth="2.5" fill="#16A34A" strokeLinecap="round">
            {RECEPTORS.map(([x1, y1, x2, y2, cx, cy]) => (<g key={`${x1}${y1}`}><path d={`M${x1} ${y1} L${x2} ${y2}`} fill="none" /><circle cx={cx} cy={cy} r="5" /></g>))}
          </g>
          <g style={vis('er')} fill="none" stroke="#8B7BD8" strokeWidth="3" strokeLinecap="round" strokeOpacity="0.8">
            <path d="M230 200 C260 170 300 175 300 200 C300 225 260 230 250 250 C240 270 280 285 300 280" />
            <path d="M440 330 C470 310 500 320 495 345 C490 370 455 365 450 390" />
          </g>
          <g style={vis('nucleus')}>
            <ellipse cx="350" cy="275" rx="95" ry="80" fill="#EEEAFD" stroke="#7C6BC9" strokeWidth="3" />
            <path d="M300 250 C330 230 350 280 380 255 S410 300 390 310 M310 300 C330 285 345 315 365 300" fill="none" stroke="#9C8BE0" strokeWidth="2.5" strokeLinecap="round" />
            <circle cx="372" cy="262" r="16" fill="#C7BCF4" />
          </g>
          <g style={vis('mito')} fill="#F8C2AA" stroke="#D2663F" strokeWidth="2.5">
            {MITOS.map(([cx, cy, rx, ry, rot]) => <ellipse key={`${cx}${cy}`} cx={cx} cy={cy} rx={rx} ry={ry} transform={`rotate(${rot} ${cx} ${cy})`} />)}
          </g>
          <g fill="#16A34A">{[[225, 360], [233, 350], [510, 205], [335, 445]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="3.5" />)}</g>
          <g fill="#0E7C9B">{[[30, 200], [60, 150], [670, 380], [120, 250]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="4" />)}</g>
        </svg>

        <span className="stage-tag" style={{ right: 24, top: 72, background: 'var(--ink)', color: '#fff' }}>
          Mitochondries · {!cell || cell.gone || cell.state === 3 ? 'production arrêtée' : `ATP ${num(cell.atp, 1)} mM`}
        </span>
        <span className="stage-tag" style={{ left: 24, top: 72, background: '#EEEAFD', color: '#4B3A9C' }}>
          Noyau · {cell?.mutations ? 'ADN muté' : 'ADN intact'}
        </span>

        <div className="stage__foot">
          <span className="chip">Échelle 100 000x · agent cellulaire</span>
          <span className="scalebar"><span />5 µm</span>
        </div>
      </section>

      <aside className="panel panel--right" aria-label="État de la cellule">
        <div>
          <h2 className="section-title">Cellule</h2>
          <h1 className="detail-title" style={{ fontSize: 28 }}>{tissue?.cell ?? 'Cellule'} #{cell?.id ?? '—'}</h1>
          <div className="detail-sub">{tissue?.label}</div>
          <span className={`pill ${status.pill}`}>{status.label}{cell?.mutations ? ' · lignée mutante' : ''}</span>
        </div>

        <div className="group" style={{ gap: 14 }}>
          {gauges.map((g) => (
            <div key={g.id}>
              <div className="gauge__head"><span>{g.label}</span><span>{g.text}</span></div>
              <div className="gauge__bar" role="meter" aria-label={g.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(g.value)}>
                <div style={{ width: `${g.value}%`, background: g.color }} />
              </div>
            </div>
          ))}
        </div>

        <div>
          <h2 className="section-title" style={{ marginBottom: 10 }}>Journal</h2>
          <ul className="log">
            {(cell?.log ?? []).length === 0 && <li><span>Aucun événement depuis le début du suivi.</span></li>}
            {(cell?.log ?? []).map((l, i) => <li key={i}><time>{hhmm(l.t)}</time><span>{l.text}</span></li>)}
          </ul>
        </div>

        <div className="actions">
          <button type="button" className="btn btn--primary">Suivre la lignée cellulaire</button>
          <button type="button" className="btn btn--warn" onClick={onPathology}>Induire une mutation ADN</button>
          <button type="button" className="btn btn--ghost" onClick={onBack}>Remonter au tissu</button>
        </div>
        <div className="footnote">Jauges en direct de l’agent suivi · l’illustration de la cellule est générique : la vue 3D réelle de chaque type cellulaire arrive à l’étape 5</div>
      </aside>
    </main>
  );
}
