import { describe, expect, it } from 'vitest';
import { buildSales, deltaText, type SalesDays } from '@/modules/orders/sales';
import { demoSales } from '@/modules/orders/demo';

const days = (rows: [string, number, number?, number?][], today = '2026-12-15'): SalesDays =>
  ({ today, days: rows.map(([d, shop, orders = 1, customs = 0]) => ({ d, shop_cents: shop, orders, customs_cents: customs })) });

describe('ventas del Inicio (pedidos cobrados, netos de reembolsos)', () => {
  it('hoy: importe, pedidos y ticket medio', () => {
    const s = buildSales(days([['2026-12-15', 31200, 3], ['2026-12-14', 5000, 1]]));
    expect(s.today).toEqual({ cents: 31200, orders: 3, avgCents: 10400 });
    expect(buildSales(days([])).today).toEqual({ cents: 0, orders: 0, avgCents: null });
  });
  it('mes en curso frente a los mismos días del mes anterior', () => {
    const s = buildSales(days([['2026-12-01', 10000], ['2026-12-15', 8000], ['2026-11-15', 9000], ['2026-11-16', 99999], ['2026-11-01', 6000]]));
    expect(s.month).toMatchObject({ label: 'Diciembre', cents: 18000, prevCents: 15000, prevLabel: 'noviembre', prevDays: 15, deltaBp: 2000 });
    expect(deltaText(s.month)).toBe('▲ 20 % frente al 1–15 nov');
  });
  it('el 31 se compara con el mes anterior entero si es más corto', () => {
    const s = buildSales(days([['2026-02-28', 100], ['2026-03-31', 100]], '2026-03-31'));
    expect(s.month).toMatchObject({ prevDays: 28, prevCents: 100, deltaBp: 0 });
    expect(deltaText(s.month)).toBe('= igual que el 1–28 feb');
  });
  it('sin ventas el mes anterior no hay porcentaje', () => {
    const s = buildSales(days([['2026-12-02', 100]]));
    expect(s.month.deltaBp).toBeNull();
    expect(deltaText(s.month)).toBe('Sin ventas el 1–15 nov');
  });
  it('barras de 7 días, 30 días y 12 meses (tienda + customs cobrados) con su reparto', () => {
    const s = buildSales(days([['2026-12-15', 100, 1, 50], ['2026-12-09', 7], ['2026-12-08', 1000], ['2026-01-31', 5], ['2025-12-31', 9]]));
    expect(s.ranges['7d'].bars).toHaveLength(7);
    expect(s.ranges['7d'].bars.at(-1)).toEqual({ label: '15 dic', cents: 150 });
    expect(s.ranges['7d']).toMatchObject({ total: 157, shop: 107, customs: 50, caption: 'últimos 7 días', from: 'hace 7 días' });
    expect(s.ranges['30d'].bars).toHaveLength(30);
    expect(s.ranges['30d'].total).toBe(1157);
    expect(s.ranges['12m'].bars.map((b) => b.label)).toEqual(['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']);
    expect(s.ranges['12m']).toMatchObject({ total: 1162, from: 'ene' });
  });
  it('demo: las cifras del canvas', () => {
    const s = demoSales();
    expect(s.today).toEqual({ cents: 31200, orders: 3, avgCents: 10400 });
    expect(s.month).toMatchObject({ label: 'Diciembre', cents: 487000, deltaBp: 1800 });
    expect(s.ranges['30d']).toMatchObject({ total: 487000, shop: 327000, customs: 160000 });
    expect(s.ranges['7d'].total).toBe(134000);
    expect(s.ranges['12m'].total).toBe(2587000);
    expect(s.ranges['7d'].shop).toBeNull();
  });
});
