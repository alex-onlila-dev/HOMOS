// Chronologie : la fenêtre couvre au moins 1 h et s'élargit avec le temps simulé.
const DOT = { ok: 'var(--ok-dot)', warn: 'var(--warn-dot)', info: 'var(--accent)' };

const hhmm = (minutes) => {
  const m = Math.floor(minutes);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

export default function Timeline({ events, time }) {
  const span = Math.max(60, time * 1.1);
  const progress = time / span;
  return (
    <footer className="timeline" aria-label="Chronologie de la simulation">
      <h2 className="section-title" style={{ margin: 0 }}>Chronologie</h2>
      <div className="timeline__track">
        <div className="timeline__rail" />
        <div className="timeline__fill" style={{ width: `${progress * 100}%` }} />
        {events.map((e, i) => (
          <span key={i} className={`timeline__event timeline__event--${e.kind}`} style={{ left: `${(e.t / span) * 100}%` }} title={`${hhmm(e.t)} · ${e.label}`} />
        ))}
        <span className="timeline__head" style={{ left: `${progress * 100}%` }} />
      </div>
      <div className="timeline__legend" aria-live="polite">
        {events.length === 0 && <span>Aucun événement : tissu à l’équilibre</span>}
        {events.slice(-3).map((e, i) => (
          <span key={i}><span className="dot" style={{ background: DOT[e.kind] }} /><time>{hhmm(e.t)}</time> {e.label}</span>
        ))}
      </div>
    </footer>
  );
}
