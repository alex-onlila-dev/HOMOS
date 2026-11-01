import { useMemo } from 'react';
import * as THREE from 'three';
import { ORGANS, liveOrgan } from '../data/anatomy';
import { tissueProfile } from '../data/tissues';
import StructurePreview from '../viewer/StructurePreview';
import HeartSimulation, { useHeartSimulation } from './HeartSimulation';
import { Arrow } from './Icons';

const SIDES = { L: 'Gauche', R: 'Droit' };
const cm = (m) => (m * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 });

// Plonger dans le tissu de la sélection, ou dire qu'il n'est pas encore modélisé.
function DiveButton({ diveTissue, onDive }) {
  const profile = tissueProfile(diveTissue);
  if (!profile) {
    return <button type="button" className="btn btn--primary" disabled>Tissu pas encore modélisé</button>;
  }
  return <button type="button" className="btn btn--primary" onClick={onDive}>Plonger : {profile.label.toLowerCase()} <Arrow /></button>;
}

function Disclaimer({ live }) {
  const source = live ? 'Valeurs du moteur de simulation' : 'Valeurs de démonstration';
  return <div className="footnote">{source} · outil pédagogique, pas un dispositif médical</div>;
}

// Dimensions de la structure mesurées sur le modèle 3D (boîte englobante, corps de 1,75 m).
// Organe pair (yeux…) : on mesure un seul côté, sinon la boîte engloberait les deux.
function Dimensions({ selection }) {
  const { size, oneSide } = useMemo(() => {
    const sides = new Set(selection.meshes.map(({ mesh }) => mesh.userData.side).filter(Boolean));
    if (sides.size < 2) return { size: selection.box.getSize(new THREE.Vector3()), oneSide: false };
    const box = new THREE.Box3();
    selection.meshes.forEach(({ mesh }) => { if (mesh.userData.side === 'R') box.expandByObject(mesh); });
    return { size: box.getSize(new THREE.Vector3()), oneSide: true };
  }, [selection]);
  return (
    <div className="tile tile--wide">
      <div className="tile__label">Dimensions sur le modèle (L × H × P){oneSide ? ' · un côté' : ''}</div>
      <div className="tile__value" style={{ fontSize: 17 }}>{cm(size.x)} × {cm(size.y)} × {cm(size.z)}<small>cm</small></div>
    </div>
  );
}

// Structure réelle sans simulation propre (os, muscle, vaisseau…) : identité anatomique et mesures.
function StructureDetails({ structure, selection, diveTissue, onDive, onPathology }) {
  return (
    <aside className="panel panel--right" aria-label="Détails de la sélection">
      <div>
        <h2 className="section-title">Sélection</h2>
        <h1 className="detail-title" style={{ fontSize: 24 }} lang="en">{structure.name}</h1>
        <div className="detail-sub">{structure.systemLabel}{structure.side ? ` · ${SIDES[structure.side]}` : ''}</div>
      </div>
      {selection && <StructurePreview selection={selection} label={structure.name} />}
      <div className="tiles">
        {selection && <Dimensions selection={selection} />}
        <div className="tile tile--wide">
          <div className="tile__label">Identifiant</div>
          <div className="tile__value tile__value--mono">{structure.id}</div>
        </div>
        <div className="tile tile--wide">
          <div className="tile__label">FMA</div>
          <div className="tile__value tile__value--mono">{structure.fma ?? '—'}</div>
        </div>
      </div>
      <div className="actions">
        <DiveButton diveTissue={diveTissue} onDive={onDive} />
        {diveTissue && <button type="button" className="btn btn--secondary" onClick={onPathology}>Injecter une pathologie</button>}
      </div>
      <div className="footnote">Modèle : Z-Anatomy (CC BY-SA 4.0) · outil pédagogique, pas un dispositif médical</div>
    </aside>
  );
}

export default function DetailsPanel({ organId, structure, selection, snapshot, diveTissue, onDive, onPathology }) {
  const organ = liveOrgan(organId, snapshot);
  const heart = useHeartSimulation(organId === 'heart');
  const shown = selection?.id === organId ? selection : null;

  if (!organ && structure) {
    return <StructureDetails structure={structure} selection={shown} diveTissue={diveTissue} onDive={onDive} onPathology={onPathology} />;
  }
  if (!organ) {
    return (
      <aside className="panel panel--right" aria-label="Détails de la sélection">
        <h2 className="section-title">Sélection</h2>
        <p className="detail-sub">Clique sur un organe, un os ou un muscle du modèle pour afficher son aperçu.</p>
        <Disclaimer />
      </aside>
    );
  }
  const isHeart = organId === 'heart';
  const alerts = Object.keys(ORGANS).map((id) => liveOrgan(id, snapshot)).filter((o) => o.status === 'alert' && o.name !== organ.name);

  return (
    <aside className="panel panel--right" aria-label="Détails de la sélection">
      <div>
        <h2 className="section-title">Sélection</h2>
        <h1 className="detail-title">{organ.name}</h1>
        <div className="detail-sub">{organ.system} · {organ.location}</div>
      </div>

      {shown && <StructurePreview selection={shown} label={organ.name} heart={isHeart && heart.cycle ? heart : null} />}

      {isHeart ? (
        <HeartSimulation sim={heart} />
      ) : (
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
          {shown && <Dimensions selection={shown} />}
        </div>
      )}

      {organ.status === 'alert' && (
        <div className="alert" role="status"><span className="alert__dot" /><div><strong>Alerte · {organ.name}</strong><p>{organ.alert}</p></div></div>
      )}
      {alerts.map((o) => (
        <div key={o.name} className="alert" role="status"><span className="alert__dot" /><div><strong>Alerte · {o.name}</strong><p>{o.alert}</p></div></div>
      ))}

      <div className="actions">
        <DiveButton diveTissue={diveTissue} onDive={onDive} />
        {diveTissue && <button type="button" className="btn btn--secondary" onClick={onPathology}>Injecter une pathologie</button>}
      </div>

      {!isHeart && <Disclaimer live={organ.simulated} />}
    </aside>
  );
}
