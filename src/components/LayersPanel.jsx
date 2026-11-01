import { useMemo } from 'react';
import { LAYERS, ORGANS, SYSTEMS, fold } from '../data/anatomy';
import { Search } from './Icons';

export default function LayersPanel({ layers, onToggleLayer, skinOpacity, onSkinOpacity, ecorche, onEcorche, system, onSystem, structures, onSearchSelect }) {
  // Noms des organes (français) puis des structures réelles du manifest (nomenclature anglaise).
  const names = useMemo(() => [
    ...Object.entries(ORGANS).map(([id, o]) => ({ id, name: o.name })),
    ...[...structures.values()].map((s) => ({ id: s.id, name: s.name })),
  ], [structures]);

  const handleSearch = (e) => {
    e.preventDefault();
    const q = fold(new FormData(e.currentTarget).get('q')?.toString().trim() ?? '');
    if (!q) return;
    const hit = names.find((n) => fold(n.name).startsWith(q)) ?? names.find((n) => fold(n.name).includes(q));
    if (hit) onSearchSelect(hit.id);
  };

  return (
    <aside className="panel panel--left" aria-label="Couches et systèmes">
      <form className="search" role="search" onSubmit={handleSearch}>
        <label htmlFor="recherche" className="sr-only">Rechercher une structure</label>
        <Search />
        <input id="recherche" name="q" type="search" placeholder="Organe, muscle, os…" list="organes" autoComplete="off" />
        <datalist id="organes">
          {Object.values(ORGANS).map((o) => <option key={o.name} value={o.name} />)}
        </datalist>
      </form>

      <div className="group">
        <h2 className="section-title">Couches</h2>
        {LAYERS.map((l) => (
          <label key={l.id} className="toggle">
            <span className="toggle__swatch" style={{ background: l.color }} />
            <span className="toggle__label">{l.label}</span>
            <input type="checkbox" checked={layers[l.id]} onChange={() => onToggleLayer(l.id)} />
          </label>
        ))}
        <label className="toggle">
          <span className="toggle__swatch" style={{ border: '1.5px dashed #94A3B8' }} />
          <span className="toggle__label">Vue écorché <small className="toggle__hint">paroi du tronc ouverte</small></span>
          <input type="checkbox" checked={ecorche} onChange={() => onEcorche(!ecorche)} />
        </label>
      </div>

      <div className="group" style={{ gap: 10 }}>
        <div className="range-row">
          <label htmlFor="transp" className="section-title" style={{ margin: 0 }}>Transparence peau</label>
          <output htmlFor="transp">{Math.round((1 - skinOpacity) * 100)} %</output>
        </div>
        <input id="transp" type="range" min="0" max="100" value={Math.round((1 - skinOpacity) * 100)} onChange={(e) => onSkinOpacity(1 - Number(e.target.value) / 100)} />
      </div>

      <div className="group" style={{ gap: 2 }}>
        <h2 className="section-title">Systèmes</h2>
        {SYSTEMS.map((s) => (
          <button key={s} type="button" className="system-item" aria-pressed={system === s} onClick={() => onSystem(s)}>{s}</button>
        ))}
      </div>
    </aside>
  );
}
