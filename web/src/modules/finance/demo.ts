/*
 * Finanzas de EJEMPLO del panel (diseño «Back-office y CRM», pantalla 12,
 * Finanzas.dc.html). Solo en modo demo, sin Supabase: nada se guarda.
 *   - Cuenta del mes, KPIs, cobros y margen por colección: las cifras del canvas
 *     (diciembre). El diseño solo trae diciembre, así que el 4.º trimestre y 2026
 *     enseñan lo mismo (octubre y noviembre sin datos) y otros meses salen vacíos.
 *   - Cobros por método: SIN la fila de Bizum (1.510 €, 31 %): no se ofrece. Su
 *     importe no se reparte entre los demás, así que la suma no llega al 100 %.
 *     El canvas dice «Link y transferencia 390 €»; aquí sale como «Link 390 €»
 *     (no hay fila de transferencia: los customs por transferencia van a «Sin dato»).
 *     Los 390 € son del diseño, no de Link solo.
 *   - «Aparta para impuestos»: el canvas deja «[IMPORTE] €»; no se inventa.
 *   - Gastos: el canvas no trae ninguno (solo el total de gastos fijos, 280 €).
 *   - El CSV de la gestoría en demo sale de los pedidos de ejemplo (Pedidos.dc.html).
 */
import { ratioBp } from '@/lib/money';
import { DEMO_NOW } from '@/modules/drops/demo';
import { demoOrders } from '@/modules/orders/demo';
import { madridToday } from '@/modules/workshop/domain';
import type { AccountKey, FinanceFacts, FinanceView, Period, SourceRow } from './domain';

/** «Hoy» de la demo: fijo (como el resto del panel de ejemplo), en diciembre de 2026. */
export const DEMO_TODAY = madridToday(new Date(DEMO_NOW));

const E = (euros: number) => euros * 100;
const src = (key: string, name: string, collection: boolean, revenue: number, cost: number): SourceRow =>
  ({ key, name, collection, revenueCents: E(revenue), costCents: E(cost), profitCents: E(revenue - cost), marginBp: revenue > 0 ? ratioBp(E(revenue - cost), E(revenue)) : null });

// Del canvas: [concepto, importe en €, % ingresos].
const ACCOUNT: [AccountKey, number, number][] = [
  ['shop', 3270, 67], ['customs', 1600, 33], ['materials', 742, 15], ['labour', 768, 16], ['fees', 86, 2], ['shipping', 170, 3], ['fixed', 280, 6], ['other', 0, 0],
];

function empty(p: Period): FinanceView {
  return {
    kpis: { revenueCents: 0, costsCents: 0, profitCents: 0, marginBp: null, deltaBp: null, prevLabel: p.prev.label },
    account: ACCOUNT.map(([key]) => ({ key, cents: 0, bp: null, cost: key !== 'shop' && key !== 'customs' })),
    result: { cents: 0, bp: null }, labour: { minutes: 0, rateCents: 1200 }, methods: [], tax: null,
    collections: [], channels: [src('tienda', 'Tienda', false, 0, 0), src('customs', 'Customs', false, 0, 0)],
    notes: { uncostedOrders: 0, materialPurchasesCents: 0, shippingChargedCents: 0, oddOrders: 0, estimatedFees: true }, hasData: false,
  };
}

export function demoFinance(p: Period): FinanceView {
  const hasDecember = p.from <= '2026-12-01' && p.to > '2026-12-01' && p.from >= '2026-01-01';
  if (!hasDecember) return empty(p);
  const collections = [src('organic-fusion', 'Organic Fusion', true, 1980, 760), src('sweet-temptation', 'Sweet Temptation', true, 1290, 560)];
  return {
    kpis: { revenueCents: E(4870), costsCents: E(2046), profitCents: E(2824), marginBp: 5800, deltaBp: p.kind === 'mes' ? 1800 : null, prevLabel: p.prev.label },
    account: ACCOUNT.map(([key, euros, pct]) => ({ key, cents: E(euros), bp: pct * 100, cost: key !== 'shop' && key !== 'customs' })),
    result: { cents: E(2824), bp: 5800 },
    labour: { minutes: 64 * 60, rateCents: 1200 },
    methods: [
      { key: 'card', label: 'Tarjeta', cents: E(2240), bp: 4600 },
      { key: 'paypal', label: 'PayPal', cents: E(730), bp: 1500 },
      { key: 'link', label: 'Link', cents: E(390), bp: 800 },
    ],
    tax: null,
    collections,
    channels: [src('tienda', 'Tienda', false, 1980 + 1290, 760 + 560), src('customs', 'Customs', false, 1600, 726)],
    notes: { uncostedOrders: 0, materialPurchasesCents: 0, shippingChargedCents: 0, oddOrders: 0, estimatedFees: true },
    hasData: true,
  };
}

/** Hechos para el CSV de la demo: los pedidos de ejemplo (sin costes ni colección: el diseño no los da). */
export function demoFacts(): FinanceFacts {
  return {
    rate_cents: 1200, customs: [], expenses: [],
    orders: demoOrders('todos').orders.filter((o) => o.paid_at).map((o) => ({
      id: o.id, number: o.number, paid_on: madridToday(new Date(o.paid_at!)), paid_cents: o.total_cents, refunded_cents: o.refunded_cents,
      shipping_cents: 0, method: o.payment_method ?? null, lines: o.lines.map((l) => ({ quantity: l.quantity, line_cents: 0, drop: null, cost: null })),
    })),
  };
}
