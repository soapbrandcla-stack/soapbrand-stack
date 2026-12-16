import { describe, expect, it } from 'vitest';
import { tick } from '@/lib/use-now';

describe('tick (reloj de los contadores)', () => {
  it('redondea hacia abajo al paso del reloj, así dos lecturas en el mismo paso son iguales', () => {
    expect(tick(1000, 12_345)).toBe(12_000);
    expect(tick(1000, 12_999)).toBe(12_000);
    expect(tick(30_000, 61_000)).toBe(60_000);
  });
});
