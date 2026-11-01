import { Logo, Pause, Play } from './Icons';

const SCALES = [
  { id: 'macro', label: 'Macro', zoom: '1x' },
  { id: 'meso', label: 'Méso', zoom: '1 000x' },
  { id: 'micro', label: 'Micro', zoom: '100 000x' },
];

const CRUMBS = {
  macro: [],
  meso: [{ id: 'macro', label: 'Corps' }, { label: 'Foie' }, { label: 'Lobule hépatique', current: true }],
  micro: [{ id: 'macro', label: 'Corps' }, { label: 'Foie' }, { id: 'meso', label: 'Lobule' }, { label: 'Hépatocyte #48 213', current: true }],
};

export default function TopBar({ scale, onScale, sim, onSources }) {
  const crumbs = CRUMBS[scale];
  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand__logo"><Logo /></span>
        l’Homme
      </div>

      <nav className="seg" aria-label="Échelle d’observation">
        {SCALES.map((s) => (
          <button key={s.id} type="button" className="seg__item" aria-current={scale === s.id ? 'page' : undefined} onClick={() => onScale(s.id)}>
            {s.label}<small>{s.zoom}</small>
          </button>
        ))}
      </nav>

      {crumbs.length > 0 && (
        <nav className="breadcrumb" aria-label="Fil d’Ariane">
          {crumbs.map((c, i) => (
            <span key={c.label}>
              {i > 0 && ' / '}
              {c.current ? <strong>{c.label}</strong> : c.id ? <button type="button" onClick={() => onScale(c.id)}>{c.label}</button> : c.label}
            </span>
          ))}
        </nav>
      )}

      <div className="spacer" />

      <button type="button" className="btn btn--ghost topbar__link" onClick={onSources}>Sources et licences</button>

      <div className="topbar__sim">
        <span className={`pill ${sim.playing ? 'pill--ok' : 'pill--idle'}`}>{sim.playing ? 'Simulation active' : 'En pause'}</span>
        <span className="clock" aria-live="off">{sim.clock}</span>
        <button type="button" className="icon-btn icon-btn--dark" aria-label={sim.playing ? 'Mettre la simulation en pause' : 'Reprendre la simulation'} onClick={sim.togglePlay}>
          {sim.playing ? <Pause /> : <Play />}
        </button>
        <button type="button" className="speed-btn" aria-label={`Vitesse ×${sim.speed}, changer`} onClick={sim.cycleSpeed}>×{sim.speed}</button>
      </div>
    </header>
  );
}
