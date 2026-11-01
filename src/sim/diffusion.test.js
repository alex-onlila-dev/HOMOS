import { describe, expect, it } from 'vitest';
import { createDiffuser, michaelisMenten } from './diffusion';
import { createRng } from './rng';

describe('diffusion implicite', () => {
  it('conserve la quantité totale sans source ni puits (bords à flux nul)', () => {
    const d = createDiffuser(9, 7);
    const f = new Float64Array(63);
    f[31] = 100;
    for (let k = 0; k < 20; k++) d(f, 1e5, 0.1, 20);
    const total = f.reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(100, 4); // solveur itératif : tolérance relative ~1e-7 par pas
    expect(Math.min(...f)).toBeGreaterThan(0);
  });

  it('atteint le même équilibre quel que soit le pas de temps', () => {
    const run = (dt) => {
      const d = createDiffuser(5, 3);
      const f = new Float64Array(15).fill(20);
      const loss = new Float64Array(15).fill(5);
      const gain = new Float64Array(15);
      for (let y = 0; y < 3; y++) { loss[y * 5] = 100; gain[y * 5] = 6000; }
      for (let k = 0; k < Math.round(20 / dt); k++) d(f, 1e5, dt, 20, loss, gain);
      return [...f.slice(0, 5)];
    };
    const coarse = run(0.1);
    const fine = run(0.005);
    coarse.forEach((v, i) => expect(v).toBeCloseTo(fine[i], 3));
    // Le site capillaire reste proche du sang, ses voisins juste en dessous.
    expect(coarse[0]).toBeGreaterThan(coarse[1]);
    expect(coarse[0] - coarse[1]).toBeLessThan(5);
  });
});

describe('Michaelis-Menten', () => {
  it('vaut Vmax/2 à C = Km et tend vers Vmax', () => {
    expect(michaelisMenten(2, 0.5, 2)).toBeCloseTo(0.25, 12);
    expect(michaelisMenten(1e6, 0.5, 2)).toBeCloseTo(0.5, 5);
    expect(michaelisMenten(0, 0.5, 2)).toBe(0);
  });
});

describe('générateur à graine', () => {
  it('rejoue la même suite pour la même graine', () => {
    const a = createRng(42);
    const b = createRng(42);
    const c = createRng(43);
    const sa = Array.from({ length: 5 }, a.next);
    expect(Array.from({ length: 5 }, b.next)).toEqual(sa);
    expect(Array.from({ length: 5 }, c.next)).not.toEqual(sa);
  });
});
