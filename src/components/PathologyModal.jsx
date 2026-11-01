import { useEffect, useRef, useState } from 'react';
import { DURATIONS, PATHOLOGIES, TARGETS } from '../data/pathologies';
import { Close } from './Icons';

export default function PathologyModal({ defaultTarget, onClose, onLaunch }) {
  const [picked, setPicked] = useState('ischemie');
  const [target, setTarget] = useState(defaultTarget ?? 'liver');
  const [duration, setDuration] = useState(DURATIONS[1].minutes);
  const [intensity, setIntensity] = useState(95);
  const dialogRef = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const current = PATHOLOGIES.find((p) => p.id === picked);

  // Effet monté une seule fois : sinon chaque tic d'horloge redonnait le focus au premier bouton.
  useEffect(() => {
    const previous = document.activeElement;
    dialogRef.current?.querySelector('button')?.focus();
    const onKey = (e) => { if (e.key === 'Escape') closeRef.current(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); previous?.focus?.(); };
  }, []);

  const launch = () => {
    const t = TARGETS.find((x) => x.id === target);
    onLaunch({ pathology: current, target: t, durationMin: duration, intensity });
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={dialogRef} className="modal" role="dialog" aria-modal="true" aria-labelledby="titre-patho">
        <div className="modal__head">
          <div style={{ flex: '1 1 auto' }}>
            <h2 id="titre-patho">Injecter une pathologie</h2>
            <p>Choisis un phénomène et une cible. La simulation fera évoluer les cellules à partir de là.</p>
          </div>
          <button type="button" className="icon-btn" style={{ background: 'var(--chip)', border: 'none' }} aria-label="Fermer" onClick={onClose}><Close /></button>
        </div>

        <div className="modal__body">
          <fieldset style={{ border: 'none', margin: 0, padding: 0 }}>
            <legend className="section-title" style={{ marginBottom: 10, padding: 0 }}>Type</legend>
            <div className="choice-grid">
              {PATHOLOGIES.map((p) => (
                <button key={p.id} type="button" className="choice" aria-pressed={picked === p.id} disabled={!p.available} onClick={() => setPicked(p.id)}>
                  <strong>{p.name}{!p.available && <span className="badge" style={{ marginLeft: 8 }}>Bientôt</span>}</strong><span>{p.desc}</span>
                </button>
              ))}
            </div>
          </fieldset>

          <div className="fields-2">
            <div className="field">
              <label htmlFor="cible" className="section-title" style={{ margin: 0 }}>Cible</label>
              <select id="cible" value={target} onChange={(e) => setTarget(e.target.value)}>
                {TARGETS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="duree" className="section-title" style={{ margin: 0 }}>Durée simulée</label>
              <select id="duree" value={duration} disabled={picked === 'tumeur'} onChange={(e) => setDuration(Number(e.target.value))}>
                {DURATIONS.map((d) => <option key={d.minutes} value={d.minutes}>{d.label}</option>)}
              </select>
            </div>
          </div>

          <div className="field">
            <div className="range-row">
              <label htmlFor="intensite" className="section-title" style={{ margin: 0 }}>Intensité</label>
              <output htmlFor="intensite" style={{ color: 'var(--ink)' }}>{intensity} %</output>
            </div>
            <input id="intensite" type="range" min="0" max="100" value={intensity} onChange={(e) => setIntensity(Number(e.target.value))} style={{ accentColor: 'var(--warn-dot)' }} />
          </div>

          <div className="effect"><strong>Effet attendu :</strong> {current.effect} L’issue n’est pas scriptée : elle émerge des règles cellulaires (une ischémie faible peut être compensée).</div>
        </div>

        <div className="modal__foot">
          <button type="button" className="btn btn--ghost" onClick={onClose}>Annuler</button>
          <button type="button" className="btn btn--dark" onClick={launch}>Lancer et observer</button>
        </div>
      </div>
    </div>
  );
}
