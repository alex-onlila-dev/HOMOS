import { describe, expect, it } from 'vitest';
import { createEngine, MUT, STATE } from './engine';
import { TISSUES } from './params';

// Patch réduit pour des tests rapides.
const SMALL = { ...TISSUES.liver, cols: 50, rows: 50, targetRadius: 12 };
// Patch assez grand pour une zone ischémique de 500 µm de rayon : en dessous,
// l'O₂ venu de la périphérie suffit à éviter la nécrose (comportement attendu).
const MEDIUM = { ...TISSUES.liver, cols: 70, rows: 70, targetRadius: 25 };
const make = (seed = 1, tissue = SMALL) => createEngine({ seed, tissue });

function necroticSites(e) {
  const out = [];
  e._state.state.forEach((s, i) => { if (s === STATE.NECROTIC) out.push(i); });
  return out;
}

describe('tissu sain', () => {
  it('reste oxygéné et vivant pendant 6 h sans pathologie', () => {
    const e = make();
    e.advanceTo(360);
    const s = e.stats();
    expect(s.necrotic).toBe(0);
    expect(s.hypoxic).toBe(0);
    expect(s.quiescent).toBe(0);
    expect(s.meanO2).toBeGreaterThan(20);
  });
});

describe('déterminisme', () => {
  it('même graine et mêmes injections : même état', () => {
    const run = (seed) => {
      const e = make(seed);
      e.advanceTo(10);
      e.inject({ type: 'ischemie', intensity: 0.95, durationMin: 600 });
      e.advanceTo(180);
      return e.digest();
    };
    expect(run(5)).toBe(run(5));
    expect(run(5)).not.toBe(run(6));
  });

  it('rejoue une session à partir de son journal d’injections', () => {
    const a = make(9);
    a.advanceTo(30);
    a.inject({ type: 'tumeur' });
    a.advanceTo(60);
    a.inject({ type: 'oxydatif', intensity: 0.8, durationMin: 120 });
    a.advanceTo(2000);

    const b = make(9);
    a.injections.forEach(({ step, ...p }) => {
      b.advanceTo(step * b.params.dt);
      b.inject(p);
    });
    b.advanceTo(2000);
    expect(b.digest()).toBe(a.digest());
  });
});

describe('ischémie', () => {
  it('compensée à 60 % : aucune nécrose', () => {
    const e = make();
    e.inject({ type: 'ischemie', intensity: 0.6, durationMin: 600 });
    e.advanceTo(240);
    expect(e.stats().necrotic).toBe(0);
  });

  it('une petite zone (250 µm) est proportionnellement moins touchée : la périphérie l’oxygène', () => {
    const fraction = (tissue) => {
      const e = make(1, tissue);
      e.inject({ type: 'ischemie', intensity: 0.95, durationMin: 600 });
      e.advanceTo(240);
      return e.stats().necrotic / (Math.PI * tissue.targetRadius ** 2);
    };
    expect(fraction(SMALL)).toBeLessThan(fraction(MEDIUM) * 0.7);
  });

  it('à 95 % sur 500 µm : un cœur nécrotique émerge au centre de la zone', () => {
    const e = make(1, MEDIUM);
    e.inject({ type: 'ischemie', intensity: 0.95, durationMin: 600 });
    e.advanceTo(240);
    const nec = necroticSites(e);
    expect(nec.length).toBeGreaterThan(20);

    const c = Math.floor(MEDIUM.cols / 2);
    const dist = (i) => Math.hypot((i % MEDIUM.cols) - c, Math.floor(i / MEDIUM.cols) - c);
    const mean = nec.reduce((a, i) => a + dist(i), 0) / nec.length;
    expect(mean).toBeLessThan(MEDIUM.targetRadius * 0.7);
    // Hors de la zone ischémique, aucune cellule ne meurt.
    expect(nec.every((i) => dist(i) <= MEDIUM.targetRadius + 1)).toBe(true);
    expect(e.drainEvents().some((ev) => ev.label.startsWith('Première nécrose'))).toBe(true);
  });

  it('la nécrose n’arrive pas avant τ = 90 min sous le seuil de mort', () => {
    const e = make(1, MEDIUM);
    e.inject({ type: 'ischemie', intensity: 1, durationMin: 600 });
    e.advanceTo(85);
    expect(e.stats().necrotic).toBe(0);
    e.advanceTo(140);
    expect(e.stats().necrotic).toBeGreaterThan(0);
  });
});

describe('cycle cellulaire', () => {
  // Libère un site et renvoie son indice.
  function freeSite(e) {
    const { state, id, cap } = e._state;
    const i = 25 * SMALL.cols + 23;
    expect(cap[i]).toBe(0);
    state[i] = STATE.EMPTY;
    id[i] = -1;
    return i;
  }

  it('limite de Hayflick : une cellule à 50 divisions ne comble plus la place libre', () => {
    const e = make();
    e._state.divs.fill(50);
    const site = freeSite(e);
    e.advanceTo(48 * 60);
    expect(e._state.state[site]).toBe(STATE.EMPTY);
  });

  it('sous la limite, les voisines régénèrent le tissu (mitose)', () => {
    const e = make();
    const site = freeSite(e);
    e.advanceTo(30 * 60);
    expect(e._state.state[site]).toBe(STATE.ACTIVE);
  });

  it('une mutation qui lève la limite de Hayflick permet à nouveau la division', () => {
    const e = make();
    e._state.divs.fill(50);
    const site = freeSite(e);
    expect(e._state.cap[site + 1]).toBe(0);
    e._state.mut[site + 1] = MUT.NO_HAYFLICK;
    e.advanceTo(30 * 60);
    expect(e._state.state[site]).toBe(STATE.ACTIVE);
    expect(e._state.mut[site]).toBe(MUT.NO_HAYFLICK); // la fille hérite de la mutation
  });
});

describe('tumeur', () => {
  it('une lignée sans inhibition de contact prolifère et comprime le tissu sain', () => {
    const e = make(3);
    e.inject({ type: 'tumeur' });
    e.advanceTo(4 * 24 * 60);
    const s = e.stats();
    expect(s.mutants).toBeGreaterThanOrEqual(8);
    expect(s.compressed).toBeGreaterThan(0);
  });
});

describe('pathologies non modélisées', () => {
  it('l’infection est signalée comme non modélisée, sans effet', () => {
    const e = make();
    const before = e.digest();
    e.inject({ type: 'infection' });
    expect(e.digest()).toBe(before);
    expect(e.drainEvents()[0].label).toMatch(/pas encore modélisés/);
  });
});

describe('tissus de chaque organe', () => {
  // Patchs réduits ; la zone ischémique garde son rayon réel (500 µm).
  const patch = (id) => ({ ...TISSUES[id], cols: Math.min(TISSUES[id].cols, 70), rows: Math.min(TISSUES[id].rows, 70) });
  const firstNecrosis = (id, until) => {
    const e = createEngine({ seed: 1, tissue: patch(id) });
    e.inject({ type: 'ischemie', intensity: 0.95, durationMin: 24 * 60 });
    for (let t = 5; t <= until; t += 5) {
      e.advanceTo(t);
      if (e.stats().necrotic > 0) return t;
    }
    return Infinity;
  };

  it.each(Object.keys(TISSUES))('%s : le tissu sain reste vivant et oxygéné 3 h', (id) => {
    const e = createEngine({ seed: 1, tissue: patch(id) });
    e.advanceTo(180);
    const s = e.stats();
    expect(s.alive).toBeGreaterThan(0);
    expect(s.necrotic).toBe(0);
    expect(s.hypoxic).toBe(0);
  });

  it('vulnérabilité à l’ischémie : cerveau, puis myocarde, puis foie', () => {
    const brain = firstNecrosis('brain', 120);
    const heart = firstNecrosis('myocardium', 120);
    const liver = firstNecrosis('liver', 180);
    expect(brain).toBeLessThan(heart);
    expect(heart).toBeLessThan(liver);
    expect(liver).toBeLessThan(Infinity);
  });

  it('le poumon résiste : l’air alvéolaire apporte l’O₂ malgré l’ischémie', () => {
    expect(firstNecrosis('lung', 240)).toBe(Infinity);
  });

  it('tissu post-mitotique : une mutation tumorale ne relance pas la division', () => {
    const e = createEngine({ seed: 1, tissue: patch('myocardium') });
    e.inject({ type: 'tumeur' });
    e.advanceTo(24 * 60); // plus qu'un cycle tumoral (18 h)
    expect(e.stats().mutants).toBe(1);
    expect(e.drainEvents().some((ev) => ev.label.includes('post-mitotique'))).toBe(true);
  });

  it('chaque tissu nomme sa région et son type de cellule', () => {
    const e = createEngine({ seed: 1, tissue: patch('brain') });
    expect(e.tissue).toMatchObject({ id: 'brain', region: 'cerveau', cell: 'Neurone', divides: false });
  });
});
