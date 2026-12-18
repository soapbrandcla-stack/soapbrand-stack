import { describe, expect, it } from 'vitest';
import { ratioBp } from '@/lib/money';
import {
  buildFinance, CATEGORIES, deltaLabel, factsRange, financeCsv, marginSummary, MARGIN_TARGET_BP, methodRows, parsePeriod, taxEstimate,
  type FinanceFacts, type OrderFacts,
} from '@/modules/finance/domain';
import { readExpense } from '@/modules/finance/forms';
import { baseCents, customMargin, labourCents, orderMargin, paymentFeeCents } from '@/modules/finance/margin';

const COST = { materials_cents: 2100, minutes: 150, packaging_cents: 250 };
const OF = { slug: 'organic-fusion', name: 'Organic Fusion' };
const ST = { slug: 'sweet-temptation', name: 'Sweet Temptation' };

const order = (o: Partial<OrderFacts> & Pick<OrderFacts, 'number' | 'paid_on'>): OrderFacts => ({
  id: `o-${o.number}`, paid_cents: 12400, refunded_cents: 0, shipping_cents: 0, method: 'card',
  lines: [{ quantity: 1, line_cents: 12400, drop: OF, cost: COST }], ...o,
});

const FACTS: FinanceFacts = {
  rate_cents: 1200,
  orders: [
    order({ number: 1, paid_on: '2026-12-02' }),
    order({ number: 2, paid_on: '2026-12-05', method: 'paypal', paid_cents: 6500, lines: [{ quantity: 1, line_cents: 6500, drop: ST, cost: { materials_cents: 900, minutes: 60, packaging_cents: 150 } }] }),
    order({ number: 3, paid_on: '2026-12-07', method: null, paid_cents: 18900, lines: [
      { quantity: 1, line_cents: 12400, drop: OF, cost: COST }, { quantity: 1, line_cents: 6500, drop: ST, cost: null }] }),
    order({ number: 4, paid_on: '2026-12-09', method: 'link', paid_cents: 4500, refunded_cents: 4500, lines: [{ quantity: 1, line_cents: 4500, drop: ST, cost: COST }] }),
    order({ number: 5, paid_on: '2026-11-20', paid_cents: 10000, lines: [{ quantity: 1, line_cents: 10000, drop: OF, cost: COST }] }),
    order({ number: 6, paid_on: '2026-10-03', paid_cents: 5000, lines: [{ quantity: 1, line_cents: 5000, drop: OF, cost: COST }] }),
  ],
  customs: [
    { id: 'c1', number: 19, paid_on: '2026-12-10', quote_cents: 160000, material_cents: 30000, minutes: 1380 },
    { id: 'c2', number: 20, paid_on: '2026-11-02', quote_cents: 50000, material_cents: 5000, minutes: 300 },
  ],
  expenses: [
    { id: 'e1', spent_on: '2026-12-01', concept: 'Alquiler del estudio', category: 'estudio', total_cents: 24200, vat_cents: 4200, supplier: null, fixed: true },
    { id: 'e2', spent_on: '2026-12-03', concept: 'Correos diciembre', category: 'envios', total_cents: 6050, vat_cents: 1050, supplier: 'Correos', fixed: false },
    { id: 'e3', spent_on: '2026-12-04', concept: 'Algodón', category: 'materiales', total_cents: 12100, vat_cents: 2100, supplier: '[Proveedor]', fixed: false },
    { id: 'e4', spent_on: '2026-12-06', concept: 'Etiquetas impresas', category: 'otros', total_cents: 1210, vat_cents: 210, supplier: null, fixed: false },
    { id: 'e5', spent_on: '2026-10-15', concept: 'Dominio', category: 'web', total_cents: 1815, vat_cents: 315, supplier: null, fixed: false },
  ],
};

describe('periodos: mes, trimestre y año (días de Madrid)', () => {
  it('mes: del día 1 al 1 del siguiente; el anterior y su trimestre', () => {
    const p = parsePeriod('mes', undefined, '2026-12-18');
    expect(p).toMatchObject({ kind: 'mes', from: '2026-12-01', to: '2027-01-01', label: 'Diciembre 2026', pill: 'Diciembre', inProgress: true, ref: '2026-12' });
    expect(p.prev).toEqual({ from: '2026-11-01', to: '2026-12-01', label: 'noviembre' });
    expect(p.quarter).toEqual({ from: '2026-10-01', to: '2027-01-01', label: '4.º trimestre 2026' });
    expect(p.prevRef).toBe('2026-11');
    expect(p.nextRef).toBeNull();
  });
  it('trimestre y año', () => {
    expect(parsePeriod('trimestre', '2026-08', '2026-12-18')).toMatchObject({
      from: '2026-07-01', to: '2026-10-01', label: '3.er trimestre 2026', pill: '3.er trimestre', inProgress: false,
      prev: { from: '2026-04-01', to: '2026-07-01', label: '2.º trimestre' }, prevRef: '2026-04', nextRef: '2026-10',
    });
    const y = parsePeriod('anio', '2026-12', '2026-12-18');
    expect(y).toMatchObject({ from: '2026-01-01', to: '2027-01-01', label: '2026', pill: '2026', prev: { from: '2025-01-01', to: '2026-01-01', label: '2025' } });
    // El trimestre de un año en curso es el de hoy; de un año pasado, el 4.º.
    expect(y.quarter.label).toBe('4.º trimestre 2026');
    expect(parsePeriod('anio', '2025-03', '2026-04-02').quarter).toEqual({ from: '2025-10-01', to: '2026-01-01', label: '4.º trimestre 2025' });
    expect(parsePeriod('mes', '2026-01', '2026-12-18').prev).toEqual({ from: '2025-12-01', to: '2026-01-01', label: 'diciembre' });
  });
  it('comparativa: un periodo en curso se compara con los mismos días del anterior (como las ventas del Inicio); uno cerrado, con el anterior entero', () => {
    expect(parsePeriod('mes', '2026-12', '2026-12-18').compareTo).toEqual({ from: '2026-11-01', to: '2026-11-19' });
    expect(parsePeriod('mes', '2026-12', '2026-12-05').compareTo).toEqual({ from: '2026-11-01', to: '2026-11-06' });
    // 31 de marzo: febrero entero (no hay más días).
    expect(parsePeriod('mes', '2026-03', '2026-03-31').compareTo).toEqual({ from: '2026-02-01', to: '2026-03-01' });
    expect(parsePeriod('trimestre', '2026-12', '2026-12-18').compareTo).toEqual({ from: '2026-07-01', to: '2026-09-18' });
    expect(parsePeriod('anio', '2026-12', '2026-01-01').compareTo).toEqual({ from: '2025-01-01', to: '2025-01-02' });
    expect(parsePeriod('mes', '2026-11', '2026-12-18').compareTo).toEqual({ from: '2026-10-01', to: '2026-11-01' });
  });
  it('lo que no se entiende o es futuro vuelve al mes de hoy; nada antes de 2020', () => {
    expect(parsePeriod('semana', '2027-05', '2026-12-18')).toMatchObject({ kind: 'mes', ref: '2026-12' });
    expect(parsePeriod('mes', '2026-13', '2026-12-18').ref).toBe('2026-12');
    expect(parsePeriod('mes', '1999-01', '2026-12-18').ref).toBe('2026-12');
    expect(parsePeriod('mes', '2020-01', '2026-12-18').prevRef).toBeNull();
  });
  it('lo que hay que pedir a la base: el periodo, el anterior y el trimestre de impuestos', () => {
    expect(factsRange(parsePeriod('mes', '2026-12', '2026-12-18'))).toEqual({ from: '2026-10-01', to: '2027-01-01' });
    expect(factsRange(parsePeriod('anio', '2026-12', '2026-12-18'))).toEqual({ from: '2025-01-01', to: '2027-01-01' });
  });
});

describe('cuenta del periodo', () => {
  const p = parsePeriod('mes', '2026-12', '2026-12-18');
  const v = buildFinance(FACTS, p);
  const m1 = orderMargin({ paidCents: 12400, refundedCents: 0, lines: [{ quantity: 1, cost: { materialsCents: 2100, minutes: 150, packagingCents: 250 } }] });

  it('ingresos sin IVA: tienda (neto de reembolsos) y customs cobrados del periodo', () => {
    const shop = baseCents(12400) + baseCents(6500) + baseCents(18900) + 0;
    const row = (k: string) => v.account.find((r) => r.key === k)!;
    expect(row('shop').cents).toBe(shop);
    expect(row('customs').cents).toBe(baseCents(160000));
    expect(v.kpis.revenueCents).toBe(shop + baseCents(160000));
  });

  it('costes: materiales y horas de lo vendido, comisiones, envíos y embalaje, fijos y otros (base sin IVA)', () => {
    const row = (k: string) => v.account.find((r) => r.key === k)!.cents;
    // Materiales: pedido 1 (2100), pedido 2 (900), pedido 3 (2100 de la pieza con coste), pedido 4 reembolsado (0), custom (30000).
    expect(row('materials')).toBe(2100 + 900 + 2100 + 30000);
    expect(v.labour.minutes).toBe(150 + 60 + 150 + 1380);
    expect(row('labour')).toBe(labourCents(150) + labourCents(60) + labourCents(150) + labourCents(1380));
    expect(row('fees')).toBe(paymentFeeCents(12400) + paymentFeeCents(6500) + paymentFeeCents(18900) + paymentFeeCents(4500) + paymentFeeCents(160000));
    expect(row('shipping')).toBe(250 + 150 + 250 + (6050 - 1050));
    expect(row('fixed')).toBe(24200 - 4200);
    expect(row('other')).toBe(1210 - 210);
    const costs = ['materials', 'labour', 'fees', 'shipping', 'fixed', 'other'].reduce((a, k) => a + row(k), 0);
    expect(v.kpis.costsCents).toBe(costs);
    expect(v.kpis.profitCents).toBe(v.kpis.revenueCents - costs);
    expect(v.result).toEqual({ cents: v.kpis.profitCents, bp: ratioBp(v.kpis.profitCents, v.kpis.revenueCents) });
    expect(v.kpis.marginBp).toBe(v.result.bp);
  });

  it('las compras de material no restan (ya cuentan al vender) y quedan apuntadas aparte', () => {
    expect(v.notes.materialPurchasesCents).toBe(12100 - 2100);
    expect(v.notes.uncostedOrders).toBe(1);
    expect(v.notes.estimatedFees).toBe(true);
  });

  it('% sobre ingresos en cada fila', () => {
    for (const r of v.account) expect(r.bp).toBe(ratioBp(r.cents, v.kpis.revenueCents));
  });

  it('comparativa con el periodo anterior (ingresos): mes en curso frente a los mismos días de noviembre', () => {
    // Hasta el 18 de noviembre solo está el custom del día 2; el pedido del 20 no entra.
    const prev = baseCents(50000);
    expect(v.kpis.prevLabel).toBe('noviembre');
    expect(v.kpis.deltaBp).toBe(Math.round(((v.kpis.revenueCents - prev) * 10_000) / prev));
    // Noviembre (cerrado) frente a octubre entero.
    const nov = buildFinance(FACTS, parsePeriod('mes', '2026-11', '2026-12-18'));
    const oct = baseCents(5000);
    expect(nov.kpis.deltaBp).toBe(Math.round(((nov.kpis.revenueCents - oct) * 10_000) / oct));
  });

  it('texto de la comparativa', () => {
    expect(deltaLabel(1800, 'noviembre')).toBe('▲ 18 % frente a noviembre');
    expect(deltaLabel(-512, '3.er trimestre')).toBe('▼ 5 % frente al 3.er trimestre');
    expect(deltaLabel(20, '2025')).toBe('= igual que 2025');
    expect(deltaLabel(null, 'noviembre')).toBe('Sin ingresos en noviembre');
  });

  it('objetivo de margen: 55 %', () => {
    expect(MARGIN_TARGET_BP).toBe(5500);
  });

  it('periodo sin nada: todo a cero, sin margen y sin comparativa', () => {
    const e = buildFinance({ ...FACTS, orders: [], customs: [], expenses: [] }, p);
    expect(e.kpis).toMatchObject({ revenueCents: 0, costsCents: 0, profitCents: 0, marginBp: null, deltaBp: null });
    expect(e.hasData).toBe(false);
  });

  it('margen por colección y por canal: suman lo mismo que la tienda y los customs', () => {
    const shop = v.channels.find((c) => c.key === 'tienda')!;
    const customs = v.channels.find((c) => c.key === 'customs')!;
    expect(v.collections.map((c) => c.name)).toEqual(['Organic Fusion', 'Sweet Temptation']);
    expect(v.collections.reduce((a, c) => a + c.revenueCents, 0)).toBe(shop.revenueCents);
    expect(v.collections.reduce((a, c) => a + c.costCents, 0)).toBe(shop.costCents);
    expect(shop.revenueCents).toBe(v.account.find((r) => r.key === 'shop')!.cents - v.notes.shippingChargedCents);
    const cm = customMargin({ quoteCents: 160000, materialsCents: 30000, minutes: 1380 });
    expect(customs).toMatchObject({ revenueCents: cm.revenueCents, costCents: cm.revenueCents - cm.profitCents, profitCents: cm.profitCents, marginBp: cm.marginBp });
    // Pedido 1 entero en Organic Fusion.
    expect(v.collections[0]!.costCents).toBeGreaterThanOrEqual(m1.materialsCents + m1.labourCents + m1.packagingCents);
    for (const c of [...v.collections, ...v.channels]) {
      expect(c.profitCents).toBe(c.revenueCents - c.costCents);
      expect(c.marginBp).toBe(c.revenueCents > 0 ? ratioBp(c.profitCents, c.revenueCents) : null);
    }
  });
});

describe('envío que paga el cliente (es un paso mientras no se guarde su coste real)', () => {
  const p = parsePeriod('mes', '2026-12', '2026-12-18');
  // Pedido de 45 € + 4,90 € de envío (península por debajo de 100 €), una pieza de Organic Fusion.
  const conEnvio: FinanceFacts = { rate_cents: 1200, customs: [], expenses: [], orders: [
    order({ number: 30, paid_on: '2026-12-03', paid_cents: 4990, shipping_cents: 490, lines: [{ quantity: 1, line_cents: 4500, drop: OF, cost: COST }] }),
  ] };
  const v = buildFinance(conEnvio, p);

  it('fuera del ingreso del pedido, de la colección, del canal y del «Margen medio» del Inicio', () => {
    // Base de 45,00 € = 37,19 €; comisión sobre 49,90 € = 1,00 €; materiales 21 €, 150 min × 12 € = 30 €, packaging 2,50 €.
    const profit = 3719 - 2100 - 3000 - 100 - 250;
    expect(v.collections).toEqual([expect.objectContaining({ key: 'organic-fusion', revenueCents: 3719, profitCents: profit, marginBp: ratioBp(profit, 3719) })]);
    expect(v.channels.find((c) => c.key === 'tienda')).toMatchObject({ revenueCents: 3719, profitCents: profit });
    expect(marginSummary(conEnvio, p)).toEqual({ marginBp: ratioBp(profit, 3719), sales: 1, uncosted: 0 });
  });

  it('la cuenta del periodo sí lo lleva en «Ventas de la tienda» (allí restan los gastos «Envíos» reales) y lo dice aparte', () => {
    expect(v.account.find((r) => r.key === 'shop')!.cents).toBe(4124);
    expect(v.notes.shippingChargedCents).toBe(405);
    expect(v.kpis.revenueCents).toBe(4124);
  });
});

describe('pedido raro (más reembolsado que cobrado)', () => {
  it('no tumba la cuenta ni el Inicio: cuenta como reembolsado entero y se avisa', () => {
    const p = parsePeriod('mes', '2026-12', '2026-12-18');
    const raro: FinanceFacts = { ...FACTS, orders: [...FACTS.orders, order({ number: 40, paid_on: '2026-12-11', paid_cents: 0, refunded_cents: 3000 }),
      order({ number: 41, paid_on: '2026-12-12', paid_cents: 2000, refunded_cents: 2500 })] };
    const v = buildFinance(raro, p);
    const base = buildFinance(FACTS, p);
    expect(v.notes.oddOrders).toBe(2);
    expect(base.notes.oddOrders).toBe(0);
    expect(v.kpis.revenueCents).toBe(base.kpis.revenueCents);
    expect(() => marginSummary(raro, p)).not.toThrow();
    expect(() => financeCsv(raro, p)).not.toThrow();
    expect(taxEstimate(raro, p).outputVatCents).toBe(taxEstimate(FACTS, p).outputVatCents);
  });
});

describe('cobros por método (con IVA)', () => {
  const p = parsePeriod('mes', '2026-12', '2026-12-18');
  it('tarjeta, PayPal y Link; lo que no guarda método (y los customs) va a «Sin dato». Sin Bizum', () => {
    const rows = methodRows(FACTS, p);
    expect(rows.map((r) => r.key)).toEqual(['card', 'paypal', 'link', 'unknown']);
    expect(rows.map((r) => r.label)).toEqual(['Tarjeta', 'PayPal', 'Link', 'Sin dato']);
    expect(rows.find((r) => r.key === 'card')!.cents).toBe(12400);
    expect(rows.find((r) => r.key === 'paypal')!.cents).toBe(6500);
    expect(rows.find((r) => r.key === 'link')!.cents).toBe(0);
    expect(rows.find((r) => r.key === 'unknown')!.cents).toBe(18900 + 160000);
    const total = 12400 + 6500 + 18900 + 160000;
    for (const r of rows) expect(r.bp).toBe(ratioBp(r.cents, total));
    expect(JSON.stringify(rows)).not.toMatch(/bizum/i);
  });
  it('sin «Sin dato» cuando todo tiene método', () => {
    const rows = methodRows({ ...FACTS, customs: [], orders: [order({ number: 9, paid_on: '2026-12-02' })] }, p);
    expect(rows.map((r) => r.key)).toEqual(['card', 'paypal', 'link']);
  });
});

describe('aparta para impuestos (IVA del trimestre)', () => {
  it('repercutido (ventas netas y customs) − soportado (gastos)', () => {
    const t = taxEstimate(FACTS, parsePeriod('mes', '2026-12', '2026-12-18'));
    const out = [12400, 6500, 18900, 0, 10000, 5000].reduce((a, c) => a + (c - baseCents(c)), 0) + (160000 - baseCents(160000)) + (50000 - baseCents(50000));
    const inp = 4200 + 1050 + 2100 + 210 + 315;
    expect(t).toEqual({ label: '4.º trimestre 2026', outputVatCents: out, inputVatCents: inp, cents: out - inp });
  });
});

describe('margen medio (Inicio)', () => {
  it('beneficio entre ingresos de lo vendido con coste completo del mes (sin fijos ni envíos)', () => {
    const s = marginSummary(FACTS, { from: '2026-12-01', to: '2027-01-01' })!;
    const ms = [
      orderMargin({ paidCents: 12400, refundedCents: 0, lines: [{ quantity: 1, cost: { materialsCents: 2100, minutes: 150, packagingCents: 250 } }] }),
      orderMargin({ paidCents: 6500, refundedCents: 0, lines: [{ quantity: 1, cost: { materialsCents: 900, minutes: 60, packagingCents: 150 } }] }),
      customMargin({ quoteCents: 160000, materialsCents: 30000, minutes: 1380 }),
    ];
    const profit = ms.reduce((a, m) => a + m.profitCents, 0), revenue = ms.reduce((a, m) => a + m.revenueCents, 0);
    expect(s).toEqual({ marginBp: ratioBp(profit, revenue), sales: 3, uncosted: 1 });
  });
  it('sin ventas: null', () => {
    expect(marginSummary(FACTS, { from: '2026-01-01', to: '2026-02-01' })).toBeNull();
  });
});

describe('exportar para la gestoría (CSV)', () => {
  const p = parsePeriod('mes', '2026-12', '2026-12-18');
  const csv = financeCsv(FACTS, p);
  const lines = csv.slice(1).trim().split('\r\n');

  it('UTF-8 con BOM, punto y coma, cabecera con base, IVA y total', () => {
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(lines[0]).toBe('Tipo;Fecha;Referencia;Concepto;Categoría;Proveedor;Fijo mensual;Base (€);IVA (€);Total (€);Reembolsado (€)');
  });
  it('ingresos y gastos del periodo, por fecha, con base + IVA = total; sin datos personales', () => {
    expect(lines).toContain(`Ingreso;02/12/2026;Pedido #1;Venta de la tienda;Tienda;;;${(baseCents(12400) / 100).toFixed(2).replace('.', ',')};${((12400 - baseCents(12400)) / 100).toFixed(2).replace('.', ',')};124,00;0,00`);
    expect(lines).toContain('Ingreso;09/12/2026;Pedido #4;Venta de la tienda (reembolsada);Tienda;;;0,00;0,00;0,00;45,00');
    expect(lines).toContain('Gasto;01/12/2026;;Alquiler del estudio;Estudio;;Sí;200,00;42,00;242,00;');
    expect(lines.some((l) => l.startsWith('Ingreso;10/12/2026;Custom CU-019;Custom cobrado;Customs'))).toBe(true);
    expect(lines.some((l) => l.includes('20/11/2026'))).toBe(false);
    const dates = lines.slice(1, -2).map((l) => l.split(';')[1]!.split('/').reverse().join(''));
    expect([...dates].sort()).toEqual(dates);
  });
  it('totales al final', () => {
    expect(lines.at(-2)).toMatch(/^Total ingresos;;;;;;;/);
    expect(lines.at(-1)).toBe('Total gastos;;;;;;;360,00;75,60;435,60;');
  });
  it('a prueba de fórmulas', () => {
    const evil = financeCsv({ ...FACTS, expenses: [{ ...FACTS.expenses[0]!, concept: '=HYPERLINK("x")', supplier: '+34 600' }] }, p);
    expect(evil).toContain(`;"'=HYPERLINK(""x"")";`);
    expect(evil).toContain(";'+34 600;");
  });
});

describe('formulario de gasto', () => {
  const form = (o: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries({ fecha: '2026-12-03', concepto: 'Correos', categoria: 'envios', importe: '60,50', iva: '10,50', proveedor: 'Correos', ...o })) f.set(k, v);
    return f;
  };
  it('categorías cerradas', () => {
    expect(CATEGORIES.map((c) => c.key)).toEqual(['estudio', 'web', 'software', 'materiales', 'envios', 'otros']);
  });
  it('lee fecha, concepto, categoría, importe con IVA, IVA soportado, proveedor y fijo mensual', () => {
    expect(readExpense(form({ fijo: 'on' }))).toEqual({ ok: true, data: {
      spent_on: '2026-12-03', concept: 'Correos', category: 'envios', total_cents: 6050, vat_cents: 1050, supplier: 'Correos', fixed: true } });
  });
  it('IVA vacío = 21 % incluido; proveedor vacío = sin proveedor', () => {
    expect(readExpense(form({ iva: '', proveedor: ' ' }))).toMatchObject({ ok: true, data: { vat_cents: 6050 - baseCents(6050), supplier: null, fixed: false } });
    expect(readExpense(form({ iva: '0' }))).toMatchObject({ ok: true, data: { vat_cents: 0 } });
  });
  it('errores claros', () => {
    expect(readExpense(form({ fecha: '3/12/2026' }))).toEqual({ ok: false, error: 'expense_date' });
    expect(readExpense(form({ fecha: '2026-02-31' }))).toEqual({ ok: false, error: 'expense_date' });
    expect(readExpense(form({ concepto: '' }))).toEqual({ ok: false, error: 'invalid_expense' });
    expect(readExpense(form({ categoria: 'bizum' }))).toEqual({ ok: false, error: 'invalid_expense' });
    expect(readExpense(form({ importe: '0' }))).toEqual({ ok: false, error: 'expense_amount' });
    expect(readExpense(form({ importe: 'mucho' }))).toEqual({ ok: false, error: 'expense_amount' });
    expect(readExpense(form({ iva: '70' }))).toEqual({ ok: false, error: 'expense_vat' });
  });
});

describe('errores de la base de Finanzas → código corto para la URL', () => {
  it('los tres que lanza la migración', async () => {
    const { errorCode } = await import('@/modules/crm/errors');
    for (const c of ['invalid_expense', 'unknown_expense', 'invalid_period']) expect(errorCode(c)).toBe(c);
  });
});

describe('demo de Finanzas (canvas)', () => {
  it('diciembre con las cifras del diseño y sin Bizum; un mes sin datos, vacío sin romperse', async () => {
    const { demoFinance } = await import('@/modules/finance/demo');
    const d = demoFinance(parsePeriod('mes', '2026-12', '2026-12-16'));
    expect(d.kpis).toMatchObject({ revenueCents: 487000, costsCents: 204600, profitCents: 282400, marginBp: 5800, deltaBp: 1800 });
    expect(d.account.filter((r) => r.cost).reduce((a, r) => a + r.cents, 0)).toBe(204600);
    expect(d.methods.map((m) => m.label)).toEqual(['Tarjeta', 'PayPal', 'Link']);
    for (const p of [parsePeriod('mes', '2026-11', '2026-12-16'), parsePeriod('anio', '2025-05', '2026-12-16')]) {
      expect(demoFinance(p)).toMatchObject({ hasData: false, kpis: { revenueCents: 0, marginBp: null } });
    }
    expect(demoFinance(parsePeriod('trimestre', '2026-12', '2026-12-16')).kpis.deltaBp).toBeNull();
  });
});
