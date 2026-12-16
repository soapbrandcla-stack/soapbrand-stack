import { describe, expect, it } from 'vitest';
import {
  baseCents, DEFAULT_RATES, labourCents, margin, PAYMENT_FEE_BP, PAYMENT_FEE_FIXED_CENTS, paymentFeeCents, productionCents, VAT_BP, vatCents,
} from '@/modules/finance/margin';

const COST = { materialsCents: 2100, minutes: 150, packagingCents: 250 };

describe('IVA incluido en el precio', () => {
  it('21 %: la base es el precio entre 1,21 redondeado', () => {
    expect(VAT_BP).toBe(2100);
    expect(baseCents(12100)).toBe(10000);
    expect(baseCents(12400)).toBe(10248); // 102,479… → 102,48
    expect(baseCents(100)).toBe(83); // 0,826… → 0,83
    expect(baseCents(1)).toBe(1); // 0,826 → 1
    expect(baseCents(0)).toBe(0);
    expect(vatCents(12400)).toBe(12400 - 10248);
  });

  it('nunca da .5 exacto con céntimos enteros (redondeo estable)', () => {
    for (let p = 1; p <= 50_000; p++) expect(Math.abs(p * 10_000 / 12_100 - baseCents(p))).toBeLessThan(0.5);
  });

  it('rechaza importes que no son céntimos enteros', () => {
    expect(() => baseCents(10.5)).toThrow(RangeError);
    expect(() => baseCents(-1)).toThrow(RangeError);
  });
});

describe('comisión de pago', () => {
  it('≈ 1,5 % del precio con IVA + 25 c, con constantes con nombre', () => {
    expect(PAYMENT_FEE_BP).toBe(150);
    expect(PAYMENT_FEE_FIXED_CENTS).toBe(25);
    expect(paymentFeeCents(12400)).toBe(186 + 25);
    expect(paymentFeeCents(4500)).toBe(68 + 25); // 67,5 → 68 (half-even al par: 68)
    expect(paymentFeeCents(100)).toBe(2 + 25);
  });
  it('configurable', () => {
    expect(paymentFeeCents(10000, { feeBp: 290, feeFixedCents: 30 })).toBe(320);
  });
});

describe('horas de taller', () => {
  it('minutos × tarifa / 60, redondeado', () => {
    expect(labourCents(150, 1200)).toBe(3000);
    expect(labourCents(1, 1200)).toBe(20);
    expect(labourCents(7, 1000)).toBe(117); // 116,67
    expect(labourCents(0, 1200)).toBe(0);
    expect(productionCents(COST, 1200)).toBe(2100 + 3000);
  });
});

describe('beneficio y margen por unidad', () => {
  it('el ejemplo del diseño: 124 €, 21 € de materiales, 2,5 h y 2,50 € de packaging', () => {
    const m = margin(12400, COST, { rateCents: 1200 });
    expect(m).toEqual({
      priceCents: 12400, baseCents: 10248, vatCents: 2152, materialsCents: 2100, labourCents: 3000, feeCents: 211, packagingCents: 250,
      profitCents: 10248 - 2100 - 3000 - 211 - 250, marginBp: 4574,
    });
  });

  it('usa la tarifa de taller por defecto (12 €/h) y la comisión por defecto', () => {
    expect(DEFAULT_RATES).toEqual({ rateCents: 1200, feeBp: 150, feeFixedCents: 25, vatBp: 2100 });
    expect(margin(12400, COST)).toEqual(margin(12400, COST, DEFAULT_RATES));
  });

  it('margen negativo si cuesta más de lo que entra', () => {
    const m = margin(1000, { materialsCents: 2000, minutes: 60, packagingCents: 0 });
    expect(m.profitCents).toBeLessThan(0);
    expect(m.marginBp).toBeLessThan(0);
  });

  it('sin precio no hay margen (null), sin dividir por cero', () => {
    expect(margin(0, COST).marginBp).toBeNull();
  });

  it('valida el coste: céntimos y minutos enteros y no negativos', () => {
    expect(() => margin(1000, { ...COST, materialsCents: -1 })).toThrow(RangeError);
    expect(() => margin(1000, { ...COST, minutes: 1.5 })).toThrow(RangeError);
    expect(() => margin(1000, COST, { rateCents: -5 })).toThrow(RangeError);
  });

  it('todo en céntimos enteros, también con importes grandes', () => {
    for (const price of [1, 99, 4500, 12400, 99_999, 9_999_999]) {
      const m = margin(price, COST);
      for (const v of [m.baseCents, m.vatCents, m.feeCents, m.labourCents, m.profitCents]) expect(Number.isSafeInteger(v)).toBe(true);
      expect(m.baseCents + m.vatCents).toBe(price);
    }
  });
});
