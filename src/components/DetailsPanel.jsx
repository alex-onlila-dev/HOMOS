import { ORGANS } from '../data/anatomy';
import { Arrow } from './Icons';

const SIDES = { L: 'Gauche', R: 'Droit' };

function Disclaimer() {
  return <div className="footnote">Valeurs simulées (démonstration) · outil pédagogique, pas un dispositif médical</div>;
}

// Structure réelle sans simulation propre (os, muscle, vaisseau…) : identité anatomique seule.
function StructureDetails({ structure }) {
  return (
    <aside className="panel panel--right" aria-label="Détails de la sélection">
      <div>
        <h2 className="section-title">Sélection</h2>
        <h1 className="detail-title" style={{ fontSize: 24 }} lang="en">{structure.name}</h1>
        <div className="detail-sub">{structure.systemLabel}{structure.side ? ` · ${SIDES[structure.side]}` : ''}</div>
      </div>
      <div className="tiles">
        <div className="tile tile--wide">
          <div className="tile__label">Identifiant</div>
          <div className="tile__value tile__value--mono">{structure.id}</div>
        </div>
        <div className="tile tile--wide">
          <div className="tile__label">FMA</div>
          <div className="tile__value tile__value--mono">{structure.fma ?? '—'}</div>
        </div>
      </div>
      <p className="detail-sub">Cette structure n’est pas encore suivie par la simulation.</p>
      <div className="footnote">Modèle : Z-Anatomy (CC BY-SA 4.0) · outil pédagogique, pas un dispositif médical</div>
    </aside>
  );
}

export default function DetailsPanel({ organId, structure, onDive, onPathology }) {
  const organ = ORGANS[organId];
  if (!organ && structure) return <StructureDetails structure={structure} />;
  if (!organ) {
    return (
      <aside className="panel panel--right" aria-label="Détails de la sélection">
        <h2 className="section-title">Sélection</h2>
        <p className="detail-sub">Clique sur un organe du modèle pour afficher son état.</p>
        <Disclaimer />
      </aside>
    );
  }
  const alerts = Object.values(ORGANS).filter((o) => o.status === 'alert' && o !== organ);

  return (
    <aside className="panel panel--right" aria-label="Détails de la sélection">
      <div>
        <h2 className="section-title">Sélection</h2>
        <h1 className="detail-title">{organ.name}</h1>
        <div className="detail-sub">{organ.system} · {organ.location}</div>
      </div>

      <div className="tiles">
        {organ.vitals.map((v) => (
          <div key={v.label} className="tile">
            <div className="tile__label">{v.label}</div>
            <div className="tile__value">{v.value}{v.unit && <small>{v.unit}</small>}</div>
          </div>
        ))}
        <div className={`tile ${organ.status === 'alert' ? 'tile--warn' : 'tile--ok'}`}>
          <div className="tile__label">État</div>
          <div className="tile__value" style={{ fontSize: 20 }}>{organ.status === 'alert' ? 'Alerte' : 'Sain'}</div>
        </div>
      </div>

      {organ.status === 'alert' && (
        <div className="alert" role="status"><span className="alert__dot" /><div><strong>Alerte · {organ.name}</strong><p>{organ.alert}</p></div></div>
      )}
      {alerts.map((o) => (
        <div key={o.name} className="alert" role="status"><span className="alert__dot" /><div><strong>Alerte · {o.name}</strong><p>{o.alert}</p></div></div>
      ))}

      <div className="actions">
        <button type="button" className="btn btn--primary" onClick={onDive}>Plonger dans le tissu <Arrow /></button>
        <button type="button" className="btn btn--secondary" onClick={onPathology}>Injecter une pathologie</button>
        <button type="button" className="btn btn--ghost">Fiche anatomique</button>
      </div>

      <Disclaimer />
    </aside>
  );
}
