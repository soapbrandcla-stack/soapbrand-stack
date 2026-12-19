import { describe, expect, it } from 'vitest';
import { ratioBp } from '@/lib/money';
import {
  allocate, baseCents, customMargin, orderMargin, DEFAULT_RATES, labourCents, margin, PAYMENT_FEE_BP, PAYMENT_FEE_FIXED_CENTS, paymentFeeCents, productionCents, VAT_BP, vatCents,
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

// ---------------------------------------------------------------------------
// Finanzas (12): margen real por pedido y por custom
// ---------------------------------------------------------------------------

describe('margen real de un pedido', () => {
  const line = (quantity: number, cost: typeof COST | null = COST) => ({ quantity, cost });

  it('base del cobrado neto − materiales − horas × tarifa − comisión (sobre lo cobrado) − packaging; envío sin dato', () => {
    // 124 € + 4,90 € de envío cobrados, una pieza.
    const m = orderMargin({ paidCents: 12890, refundedCents: 0, lines: [line(1)] }, { rateCents: 1200 });
    expect(m.revenueCents).toBe(baseCents(12890));
    expect(m.vatCents).toBe(12890 - baseCents(12890));
    expect(m.materialsCents).toBe(2100);
    expect(m.labourMinutes).toBe(150);
    expect(m.labourCents).toBe(3000);
    expect(m.feeCents).toBe(paymentFeeCents(12890));
    expect(m.packagingCents).toBe(250);
    expect(m.shippingCents).toBeNull();
    expect(m.profitCents).toBe(m.revenueCents - 2100 - 3000 - m.feeCents - 250);
    expect(m.marginBp).toBe(ratioBp(m.profitCents, m.revenueCents));
    expect(m.costKnown).toBe(true);
  });

  it('cantidades: cada unidad suma su coste; el coste real de envío resta si se conoce', () => {
    const m = orderMargin({ paidCents: 20000, refundedCents: 0, lines: [line(2), line(1, { materialsCents: 500, minutes: 30, packagingCents: 100 })] }, {}, 600);
    expect(m.materialsCents).toBe(2 * 2100 + 500);
    expect(m.labourMinutes).toBe(2 * 150 + 30);
    expect(m.labourCents).toBe(labourCents(300) + labourCents(30));
    expect(m.packagingCents).toBe(600);
    expect(m.shippingCents).toBe(600);
    expect(m.profitCents).toBe(m.revenueCents - m.materialsCents - m.labourCents - m.feeCents - m.packagingCents - 600);
  });

  it('neto de reembolsos: un reembolso parcial baja la base; la comisión de Stripe no se devuelve', () => {
    const m = orderMargin({ paidCents: 12400, refundedCents: 2400, lines: [line(1)] });
    expect(m.revenueCents).toBe(baseCents(10000));
    expect(m.feeCents).toBe(paymentFeeCents(12400));
    expect(m.materialsCents).toBe(2100);
  });

  it('reembolso total: sin ingresos ni coste de producción (la pieza vuelve), pero la comisión se pierde', () => {
    const m = orderMargin({ paidCents: 12400, refundedCents: 12400, lines: [line(1)] });
    expect(m).toMatchObject({ revenueCents: 0, materialsCents: 0, labourCents: 0, packagingCents: 0, feeCents: paymentFeeCents(12400), marginBp: null, costKnown: true });
    expect(m.profitCents).toBe(-paymentFeeCents(12400));
  });

  it('una pieza sin coste en el Market: el pedido queda «sin coste completo» y esa línea no resta', () => {
    const m = orderMargin({ paidCents: 12400, refundedCents: 0, lines: [line(1), line(1, null)] });
    expect(m.costKnown).toBe(false);
    expect(m.materialsCents).toBe(2100);
  });

  it('el envío que paga el cliente es un paso: fuera del ingreso del margen (pedido de 45 € + 4,90 € de envío)', () => {
    const m = orderMargin({ paidCents: 4990, refundedCents: 0, shippingChargedCents: 490, lines: [line(1)] }, { rateCents: 1200 });
    // Base de 45,00 € = 37,19 €; base de 49,90 € = 41,24 €; el envío sin IVA, 4,05 €.
    expect(m.revenueCents).toBe(3719);
    expect(m.shippingChargedCents).toBe(405);
    expect(m.vatCents).toBe(4990 - 4124);
    // La comisión sí va sobre todo lo cobrado (envío incluido): 74,85 → 75 + 25.
    expect(m.feeCents).toBe(100);
    expect(m.profitCents).toBe(3719 - 2100 - 3000 - 100 - 250);
    expect(m.marginBp).toBe(ratioBp(-1731, 3719));
    // Sin el envío, el mismo pedido no sale con más margen por cobrar el envío.
    const conEnvio = orderMargin({ paidCents: 4990, refundedCents: 0, lines: [line(1)] }, { rateCents: 1200 });
    expect(conEnvio.revenueCents - m.revenueCents).toBe(405);
  });

  it('envío cobrado y reembolsos: el parcial baja primero las piezas; el que pasa de las piezas toca el envío; el total deja todo a 0', () => {
    const parcial = orderMargin({ paidCents: 4990, refundedCents: 500, shippingChargedCents: 490, lines: [line(1)] });
    expect(parcial).toMatchObject({ revenueCents: 3306, shippingChargedCents: 3711 - 3306 });
    const casiTodo = orderMargin({ paidCents: 4990, refundedCents: 4600, shippingChargedCents: 490, lines: [line(1)] });
    expect(casiTodo).toMatchObject({ revenueCents: 0, shippingChargedCents: 322, marginBp: null });
    const total = orderMargin({ paidCents: 4990, refundedCents: 4990, shippingChargedCents: 490, lines: [line(1)] });
    expect(total).toMatchObject({ revenueCents: 0, shippingChargedCents: 0, vatCents: 0, materialsCents: 0, feeCents: 100 });
  });

  it('valida: céntimos enteros, reembolso ≤ cobrado', () => {
    expect(() => orderMargin({ paidCents: 1000, refundedCents: 2000, lines: [] })).toThrow(RangeError);
    expect(() => orderMargin({ paidCents: 10.5, refundedCents: 0, lines: [] })).toThrow(RangeError);
  });
});

describe('margen real de un custom', () => {
  it('base del cobrado − materiales de sus piezas − horas reales fichadas × tarifa − comisión estimada', () => {
    const m = customMargin({ quoteCents: 160000, materialsCents: 30000, minutes: 23 * 60 }, { rateCents: 1200 });
    expect(m.revenueCents).toBe(baseCents(160000));
    expect(m.labourCents).toBe(23 * 1200);
    expect(m.feeCents).toBe(paymentFeeCents(160000));
    expect(m.packagingCents).toBe(0);
    expect(m.shippingCents).toBeNull();
    expect(m.profitCents).toBe(m.revenueCents - 30000 - 23 * 1200 - m.feeCents);
    expect(m.costKnown).toBe(true);
  });
  it('sin importe: sin margen y sin comisión', () => {
    expect(customMargin({ quoteCents: 0, materialsCents: 0, minutes: 0 })).toMatchObject({ revenueCents: 0, feeCents: 0, marginBp: null });
  });
});

describe('reparto exacto (resto mayor)', () => {
  it('reparte en enteros que suman el total, en proporción', () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocate(1000, [3, 1])).toEqual([750, 250]);
  });
  it('sin pesos reparte a partes iguales; sin partes, nada', () => {
    expect(allocate(10, [0, 0])).toEqual([5, 5]);
    expect(allocate(10, [])).toEqual([]);
  });
  it('siempre suma el total', () => {
    for (const t of [0, 1, 99, 12345, 9_999_999]) for (const w of [[1], [2, 3], [7, 0, 5], [12400, 6500, 4700]]) {
      expect(allocate(t, w).reduce((a, b) => a + b, 0)).toBe(t);
    }
  });
});
