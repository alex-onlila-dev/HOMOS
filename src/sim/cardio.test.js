import { describe, expect, it } from 'vitest';
import { chamberScale, normalizedElastance, simulateCycle } from './cardio';

describe('modèle cardiovasculaire (élastance variable + Windkessel)', () => {
  it('retrouve les constantes de repos d’un adulte', () => {
    const { metrics: m } = simulateCycle({ heartRate: 72 });
    expect(m.strokeVolume).toBeGreaterThan(60);
    expect(m.strokeVolume).toBeLessThan(85);
    expect(m.ejectionFraction).toBeGreaterThan(0.5);
    expect(m.ejectionFraction).toBeLessThan(0.7);
    expect(m.cardiacOutput).toBeGreaterThan(4);
    expect(m.cardiacOutput).toBeLessThan(6.5);
    expect(m.aorticSystolic).toBeGreaterThan(105);
    expect(m.aorticSystolic).toBeLessThan(135);
    expect(m.aorticDiastolic).toBeGreaterThan(65);
    expect(m.aorticDiastolic).toBeLessThan(90);
    expect(m.pulmonarySystolic).toBeLessThan(30);
  });

  it('les deux ventricules éjectent un volume proche', () => {
    const { metrics: m } = simulateCycle();
    expect(Math.abs(m.rightStrokeVolume - m.strokeVolume) / m.strokeVolume).toBeLessThan(0.15);
  });

  it('une contractilité plus forte augmente le VES et la fraction d’éjection', () => {
    const base = simulateCycle().metrics;
    const strong = simulateCycle({ contractility: 1.5 }).metrics;
    expect(strong.strokeVolume).toBeGreaterThan(base.strokeVolume);
    expect(strong.ejectionFraction).toBeGreaterThan(base.ejectionFraction);
  });

  it('la tachycardie raccourcit le remplissage : VTD et VES baissent, le débit monte', () => {
    const base = simulateCycle({ heartRate: 72 }).metrics;
    const fast = simulateCycle({ heartRate: 120 }).metrics;
    expect(fast.edv).toBeLessThan(base.edv);
    expect(fast.strokeVolume).toBeLessThan(base.strokeVolume);
    expect(fast.cardiacOutput).toBeGreaterThan(base.cardiacOutput);
  });

  it('parcourt les quatre phases du cycle dans l’ordre', () => {
    const { samples } = simulateCycle();
    const NEXT = { filling: 'contraction', contraction: 'ejection', ejection: 'relaxation', relaxation: 'filling' };
    const order = samples.map((s) => s.phase).filter((p, i, a) => p !== a[i - 1]);
    order.slice(1).forEach((p, i) => expect(p).toBe(NEXT[order[i]]));
    expect(new Set(order)).toEqual(new Set(Object.keys(NEXT)));
  });

  it('est déterministe', () => {
    expect(simulateCycle({ heartRate: 90 }).metrics).toEqual(simulateCycle({ heartRate: 90 }).metrics);
  });

  it('élastance normalisée et échelle des cavités', () => {
    expect(normalizedElastance(0)).toBe(0);
    const peak = Math.max(...Array.from({ length: 200 }, (_, i) => normalizedElastance(i / 100)));
    expect(peak).toBeGreaterThan(0.95);
    expect(peak).toBeLessThan(1.05);
    expect(chamberScale(120, 120, 150)).toBe(1);
    expect(chamberScale(50, 120, 150)).toBeLessThan(1);
  });
});
