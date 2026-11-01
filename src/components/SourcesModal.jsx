import { useEffect, useRef } from 'react';
import { Close } from './Icons';

const SCALE_LABELS = { macro: 'Macro', meso: 'Méso', micro: 'Micro' };
const BODY_LABELS = { male: 'Homme', female: 'Femme' };
const SOURCE_NAMES = { 'z-anatomy': 'Z-Anatomy', 'hra-female': 'Human Reference Atlas (Visible Human Female)' };
const mo = (bytes) => `${(bytes / 1e6).toFixed(1).replace('.', ',')} Mo`;

// Écran « Sources et licences », généré depuis manifest.json.
export default function SourcesModal({ manifest, onClose }) {
  const dialogRef = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const previous = document.activeElement;
    dialogRef.current?.querySelector('button')?.focus();
    const onKey = (e) => { if (e.key === 'Escape') closeRef.current(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); previous?.focus?.(); };
  }, []);

  const assets = manifest?.assets ?? [];
  // Source principale de chaque asset, plus ses crédits secondaires (ex. muscles de Denver).
  const uses = assets.flatMap((a) => [
    { id: a.source, info: a, asset: a },
    ...(a.credits ?? []).map((c) => ({ id: c.source, info: c, asset: a })),
  ]);
  const sources = [...new Map(uses.map((u) => [u.id, { ...u.info, source: u.id }])).values()];

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={dialogRef} className="modal" role="dialog" aria-modal="true" aria-labelledby="titre-sources">
        <div className="modal__head">
          <div style={{ flex: '1 1 auto' }}>
            <h2 id="titre-sources">Sources et licences</h2>
            <p>Chaque structure affichée provient d’une source anatomique réelle, listée ici avec sa licence.</p>
          </div>
          <button type="button" className="icon-btn" style={{ background: 'var(--chip)', border: 'none' }} aria-label="Fermer" onClick={onClose}><Close /></button>
        </div>

        <div className="modal__body">
          {sources.length === 0 && <p className="detail-sub">Aucun asset chargé.</p>}
          {sources.map((src) => (
            <section key={src.source} className="source">
              <h3 className="source__name">{src.name ?? SOURCE_NAMES[src.source] ?? src.source}</h3>
              <p className="source__attr">{src.attribution}</p>
              <p className="source__meta">
                {src.author} · <a href={src.licenseUrl} target="_blank" rel="noreferrer">{src.license}</a> · <a href={src.url} target="_blank" rel="noreferrer">{src.url.replace(/^https?:\/\//, '')}</a>
              </p>
              <ul className="source__assets">
                {uses.filter((u) => u.id === src.source).map(({ asset: a }) => (
                  <li key={a.id}>
                    <span>{SCALE_LABELS[a.scale]} · {BODY_LABELS[a.body ?? 'male']} · {a.label}</span>
                    <span className="source__num">{a.structures?.length ?? 0} structures · {mo(a.lods[0].bytes)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <div className="effect"><strong>Avertissement :</strong> l’Homme est un outil pédagogique pour l’enseignement de la biologie et de la médecine. Ce n’est pas un dispositif médical ; il ne doit pas servir au diagnostic ni au traitement.</div>
        </div>

        <div className="modal__foot">
          <button type="button" className="btn btn--dark" onClick={onClose}>Fermer</button>
        </div>
      </div>
    </div>
  );
}
