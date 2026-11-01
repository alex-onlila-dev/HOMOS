import { useState } from 'react';
import { Arrow } from '../components/Icons';

const OVERLAYS = [
  { id: 'cells', label: 'Cellules (oxygénation)' },
  { id: 'capillaries', label: 'Capillaires' },
  { id: 'flow', label: 'Flux sanguin' },
  { id: 'collagen', label: 'Fibres de collagène' },
];

const CELLS = [
  ['210,110 260,95 300,130 285,180 230,185 200,150', '#F9E0A0'],
  ['300,130 350,115 395,145 380,195 320,200 285,180', '#F6C98C'],
  ['200,150 230,185 220,240 170,250 140,210 155,165', '#F9E0A0'],
  ['230,185 285,180 320,200 310,255 255,265 220,240', '#F0904A'],
  ['320,200 380,195 420,230 405,285 345,290 310,255', '#E07454'],
  ['420,230 470,215 510,250 495,305 440,315 405,285', '#B4456A'],
  ['510,250 560,240 600,275 585,330 530,335 495,305', '#8A3466'],
  ['440,315 495,305 530,335 515,390 460,395 425,360', '#6B2E66'],
  ['530,335 585,330 620,370 600,420 545,420 515,390', '#4C2A6B'],
  ['255,265 310,255 345,290 330,345 275,350 245,310', '#F0904A'],
  ['345,290 405,285 425,360 380,385 330,345', '#E07454'],
  ['170,250 220,240 245,310 210,345 160,320', '#F9E0A0'],
];

const STATS = [
  { label: 'Cellules actives' },
  { label: 'En hypoxie', warn: true },
  { label: 'Nécrosées' },
  { label: 'Mitoses / h' },
];

export default function MesoScreen({ onOpenCell, onBack }) {
  const [on, setOn] = useState({ cells: true, capillaries: true, flow: true, collagen: true });
  const toggle = (id) => setOn((s) => ({ ...s, [id]: !s[id] }));
  const vis = (id, offValue = 0) => ({ opacity: on[id] ? 1 : offValue, transition: 'opacity .25s' });

  return (
    <main className="layout">
      <aside className="panel panel--left" aria-label="Calques de données">
        <div className="group">
          <h2 className="section-title">Calques</h2>
          {OVERLAYS.map((o) => (
            <label key={o.id} className="toggle">
              <span className="toggle__label">{o.label}</span>
              <input type="checkbox" checked={on[o.id]} onChange={() => toggle(o.id)} />
            </label>
          ))}
        </div>
        <div className="group" style={{ gap: 10 }}>
          <h2 className="section-title">Oxygénation</h2>
          <div className="o2-scale" />
          <div className="o2-labels"><span>Hypoxie</span><span>Normoxie</span></div>
        </div>
        <div className="group" style={{ gap: 10 }}>
          <h2 className="section-title">Légende</h2>
          <div className="legend-row"><span style={{ width: 22, height: 6, borderRadius: 3, background: '#D9473A' }} />Capillaire sinusoïde</div>
          <div className="legend-row"><span style={{ width: 22, height: 2, background: '#A89A7C' }} />Fibre de collagène</div>
          <div className="legend-row"><span style={{ width: 12, height: 8, borderRadius: '50%', background: '#FF8A75' }} />Globule rouge</div>
        </div>
      </aside>

      <section className="stage" aria-label="Vue tissulaire">
        <svg className="tissue" viewBox="0 0 800 560" role="img" aria-label="Tissu hépatique : capillaires, fibres de collagène et cellules colorées selon leur oxygénation">
          <g style={vis('collagen')} fill="none" stroke="#A89A7C" strokeWidth="1.4" strokeOpacity="0.6">
            <path d="M0 80 C200 40 400 140 800 70" /><path d="M0 200 C150 240 450 150 800 210" /><path d="M0 330 C250 300 500 380 800 320" /><path d="M0 460 C200 500 520 420 800 480" /><path d="M120 0 C160 200 80 380 140 560" /><path d="M640 0 C600 180 700 360 660 560" />
          </g>
          <g style={vis('cells', 0.08)} stroke="#FFFFFF" strokeWidth="3" strokeLinejoin="round">
            {CELLS.map(([points, fill], i) => (
              <polygon key={i} points={points} fill={fill} onClick={i === 4 ? onOpenCell : undefined} style={i === 4 ? { cursor: 'pointer' } : undefined} />
            ))}
          </g>
          <g style={vis('capillaries')}>
            <path d="M40 300 C140 260 160 120 260 60 S470 20 560 120" fill="none" stroke="#F3C4BE" strokeWidth="22" strokeLinecap="round" />
            <path d="M40 300 C140 260 160 120 260 60 S470 20 560 120" fill="none" stroke="#D9473A" strokeWidth="12" strokeLinecap="round" />
            <path d="M90 520 C180 440 120 330 180 300" fill="none" stroke="#D9473A" strokeWidth="8" strokeLinecap="round" strokeOpacity="0.85" />
            {[[120, 250], [190, 140], [320, 48], [450, 50]].map(([cx, cy]) => <ellipse key={cx} cx={cx} cy={cy} rx="9" ry="5" fill="#FF8A75" stroke="#FFFFFF" />)}
          </g>
          <g style={vis('flow')} fill="#0F172A">
            <path d="M228 78 l12 -6 -2 12 z" /><path d="M380 34 l13 -2 -6 11 z" /><path d="M520 82 l12 6 -11 6 z" />
          </g>
          <circle cx="560" cy="380" r="60" fill="none" stroke="#EA7A1F" strokeWidth="2" strokeDasharray="6 5" />
          <rect x="370" y="234" width="60" height="60" rx="8" fill="none" stroke="#0E7C9B" strokeWidth="2.5" />
        </svg>

        <button type="button" className="stage-tag" onClick={onOpenCell} style={{ left: '58%', top: '30%', background: 'var(--ink)', color: '#fff', border: 'none', cursor: 'pointer' }}>Cellule #48 213</button>
        <span className="stage-tag" style={{ right: 24, bottom: '26%', background: 'var(--warn-soft)', color: 'var(--warn)' }}>Zone hypoxique</span>

        <div className="stage__foot">
          <span className="chip">Échelle 1 000x · diffusion + agents</span>
          <span className="scalebar"><span />50 µm</span>
        </div>
      </section>

      <aside className="panel panel--right" aria-label="Détails du tissu">
        <div>
          <h2 className="section-title">Tissu</h2>
          <h1 className="detail-title" style={{ fontSize: 28 }}>Parenchyme hépatique</h1>
          <div className="detail-sub">Hépatocytes · sinusoïdes · matrice</div>
        </div>
        <div className="tiles">
          {STATS.map((s) => (
            <div key={s.label} className={`tile${s.warn ? ' tile--warn' : ''}`}>
              <div className="tile__label">{s.label}</div>
              <div className="tile__value">—</div>
            </div>
          ))}
        </div>
        <div className="actions">
          <button type="button" className="btn btn--primary" onClick={onOpenCell}>Ouvrir la cellule <Arrow /></button>
          <button type="button" className="btn btn--secondary" onClick={onBack}>Revenir au corps entier</button>
        </div>
        <div className="footnote">Compteurs alimentés par le moteur de simulation</div>
      </aside>
    </main>
  );
}
