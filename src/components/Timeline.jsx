export default function Timeline({ events, progress = 0.62 }) {
  return (
    <footer className="timeline" aria-label="Chronologie de la simulation">
      <h2 className="section-title" style={{ margin: 0 }}>Chronologie</h2>
      <div className="timeline__track">
        <div className="timeline__rail" />
        <div className="timeline__fill" style={{ width: `${progress * 100}%` }} />
        {events.map((e, i) => (
          <span key={i} className={`timeline__event timeline__event--${e.kind}`} style={{ left: `${e.at * 100}%` }} title={e.label} />
        ))}
        <span className="timeline__head" style={{ left: `${progress * 100}%` }} />
      </div>
      <div className="timeline__legend">
        {events.slice(-3).map((e, i) => (
          <span key={i}><span className="dot" style={{ background: e.kind === 'ok' ? 'var(--ok-dot)' : 'var(--warn-dot)' }} />{e.label}</span>
        ))}
      </div>
    </footer>
  );
}
