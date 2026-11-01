// Diffusion-réaction implicite 2D (Euler implicite, système complet, sans découpage) :
//   (C' − C)/dt = D∇²C' − k·C' + g
// k (1/min) : pertes linéarisées (absorption cellulaire, échange capillaire)
// g (conc./min) : apports (sang).
// Résolu par gradient conjugué préconditionné (Jacobi), sans matrice stockée.
// Pas de découpage par directions : l'équilibre est exact quel que soit le pas
// (un découpage alterné fausse l'équilibre quand l'échange capillaire est raide).
// Bords à flux nul (Neumann) : sans k ni g, la quantité totale est conservée.

export function createDiffuser(cols, rows) {
  const N = cols * rows;
  const rhs = new Float64Array(N);
  const res = new Float64Array(N);
  const dir = new Float64Array(N);
  const prod = new Float64Array(N);
  const pre = new Float64Array(N);
  const deg = new Uint8Array(N);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      deg[y * cols + x] = (x > 0) + (x < cols - 1) + (y > 0) + (y < rows - 1);
    }
  }

  // out = A·v avec A = (1 + dt·k)·I + r·(−∇²) (voisins existants seulement).
  function apply(v, out, r, dt, loss) {
    for (let y = 0; y < rows; y++) {
      const o = y * cols;
      for (let x = 0; x < cols; x++) {
        const i = o + x;
        let lap = deg[i] * v[i];
        if (x > 0) lap -= v[i - 1];
        if (x < cols - 1) lap -= v[i + 1];
        if (y > 0) lap -= v[i - cols];
        if (y < rows - 1) lap -= v[i + cols];
        out[i] = (1 + (loss ? loss[i] * dt : 0)) * v[i] + r * lap;
      }
    }
  }

  // Un pas de `dt` minutes sur `field`, résolu en place (le champ courant sert de point de départ).
  return function diffuse(field, D, dt, h, loss = null, gain = null, tol = 1e-7, maxIter = 500) {
    const r = (D * dt) / (h * h);
    let scale = 0;
    for (let i = 0; i < N; i++) {
      rhs[i] = field[i] + (gain ? gain[i] * dt : 0);
      pre[i] = 1 / (1 + (loss ? loss[i] * dt : 0) + r * deg[i]);
      scale = Math.max(scale, Math.abs(rhs[i]));
    }
    apply(field, prod, r, dt, loss);
    let rz = 0;
    for (let i = 0; i < N; i++) {
      res[i] = rhs[i] - prod[i];
      dir[i] = res[i] * pre[i];
      rz += res[i] * dir[i];
    }
    const limit = tol * Math.max(1, scale);
    for (let it = 0; it < maxIter; it++) {
      let worst = 0;
      for (let i = 0; i < N; i++) worst = Math.max(worst, Math.abs(res[i]));
      if (worst <= limit) break;
      apply(dir, prod, r, dt, loss);
      let pAp = 0;
      for (let i = 0; i < N; i++) pAp += dir[i] * prod[i];
      const alpha = rz / pAp;
      let rzNext = 0;
      for (let i = 0; i < N; i++) {
        field[i] += alpha * dir[i];
        res[i] -= alpha * prod[i];
        rzNext += res[i] * res[i] * pre[i];
      }
      const beta = rzNext / rz;
      rz = rzNext;
      for (let i = 0; i < N; i++) dir[i] = res[i] * pre[i] + beta * dir[i];
    }
  };
}

// Absorption de Michaelis-Menten : J = Vmax · C / (Km + C).
export const michaelisMenten = (C, vmax, km) => (C > 0 ? (vmax * C) / (km + C) : 0);
