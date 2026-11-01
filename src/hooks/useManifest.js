import { useEffect, useMemo, useState } from 'react';
import { MANIFEST_URL } from '../data/config';

// Charge public/assets/manifest.json et indexe les structures par identifiant.
export function useManifest() {
  const [state, setState] = useState({ status: 'loading', manifest: null, error: null });

  useEffect(() => {
    let alive = true;
    fetch(MANIFEST_URL)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((manifest) => alive && setState({ status: 'ready', manifest, error: null }))
      .catch((error) => alive && setState({ status: 'error', manifest: null, error }));
    return () => { alive = false; };
  }, []);

  // Un index par corps (homme, femme) : les identifiants peuvent se répéter d'un corps à l'autre.
  // `layers` : couches fournies par la source de chaque corps, avec leur libellé.
  // Corps composite (manifest.bodies) : structures de son corps de base, moins celles
  // qu'il masque, plus ses propres assets.
  const byBody = useMemo(() => {
    const out = {};
    const add = (target, asset, hidden) => {
      target.layers[asset.layer] ??= asset.label; // le corps de base est ajouté en premier : son libellé l'emporte
      asset.structures?.forEach((s) => {
        if (!hidden.has(s.id)) target.structures.set(s.id, { ...s, systemLabel: asset.label, layer: asset.layer });
      });
    };
    const macro = state.manifest?.assets.filter((a) => a.scale === 'macro') ?? [];
    const ids = new Set(macro.map((a) => a.body ?? 'male'));
    ids.forEach((id) => {
      const spec = state.manifest.bodies?.[id] ?? {};
      const hidden = new Set(spec.hide ?? []);
      const target = { id, base: spec.base ?? null, hide: hidden, label: spec.label, source: spec.source, structures: new Map(), layers: {} };
      macro.filter((a) => (a.body ?? 'male') === spec.base).forEach((a) => add(target, a, hidden));
      macro.filter((a) => (a.body ?? 'male') === id).forEach((a) => add(target, a, hidden));
      out[id] = target;
    });
    return out;
  }, [state.manifest]);

  return { ...state, byBody };
}
