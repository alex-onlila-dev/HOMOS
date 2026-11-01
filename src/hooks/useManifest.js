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

  const structures = useMemo(() => {
    const index = new Map();
    state.manifest?.assets.forEach((asset) => {
      asset.structures?.forEach((s) => index.set(s.id, { ...s, systemLabel: asset.label, layer: asset.layer }));
    });
    return index;
  }, [state.manifest]);

  return { ...state, structures };
}
