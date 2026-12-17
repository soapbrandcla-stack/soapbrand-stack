/*
 * Pedidos de EJEMPLO del panel (los del diseño «Back-office y CRM», pantallas
 * 02 y 03). Solo en modo demo, sin Supabase: nadie real, nada se guarda.
 * Lo que el diseño no da (SKU, direcciones, emails) va como TODO-MATERIAL; no
 * se inventa. Donde el diseño ponía Bizum, el método queda sin dato: no hay Bizum.
 */
import type { ExportRow, OrderDetail, OrderRow, OrdersList, OrderStatus } from './domain';
import { UNPAID } from './domain';
import { MONTH_SHORT, type HomeSales } from './sales';

const TODO = 'TODO-MATERIAL';
/** Hora de Madrid en diciembre (UTC+1) → ISO. */
const madridIso = (day: number, hm: string) => new Date(`2026-12-${String(day).padStart(2, '0')}T${hm}:00+01:00`).toISOString();

type Demo = {
  id: string; number: number; at: string; name: string; email: string; customer: string | null; zone: 'peninsula' | 'baleares';
  lines: { name: string; label: string; qty: number; sku: string; cents: number }[];
  method: string | null; total: number; status: OrderStatus; tracking?: string;
};

// Del canvas Pedidos.dc.html (renderVals). «Por preparar» se reparte entre pagado y preparando para enseñar los dos estados.
const DEMO: Demo[] = [
  { id: 'o-1045', number: 1045, at: madridIso(15, '18:02'), name: 'Lucía M.', email: 'lucia.m@correo.es', customer: 'c-lucia', zone: 'peninsula',
    lines: [{ name: 'Hoodie Organic Fusion', label: 'M', qty: 1, sku: TODO, cents: 12400 }], method: null, total: 12400, status: 'paid' },
  { id: 'o-1044', number: 1044, at: madridIso(15, '12:40'), name: 'Jordi P.', email: TODO, customer: null, zone: 'peninsula',
    lines: [{ name: 'Camiseta Sweet Temptation', label: 'L', qty: 1, sku: TODO, cents: 6500 }], method: 'card', total: 6500, status: 'paid' },
  { id: 'o-1043', number: 1043, at: madridIso(15, '09:15'), name: 'Noa F.', email: 'noa.f@correo.es', customer: 'c-noa', zone: 'baleares',
    lines: [{ name: TODO, label: '', qty: 1, sku: TODO, cents: 6150 }, { name: TODO, label: '', qty: 1, sku: TODO, cents: 6150 }], method: 'paypal', total: 12300, status: 'preparing' },
  { id: 'o-1042', number: 1042, at: madridIso(14, '23:51'), name: 'Iker S.', email: 'iker.s@correo.es', customer: 'c-iker', zone: 'peninsula',
    lines: [{ name: 'Pañuelo Organic Fusion', label: 'Pieza única · seda 90 × 90', qty: 1, sku: 'OF-PAN-001', cents: 7800 }], method: 'card', total: 7800, status: 'needs_attention' },
  { id: 'o-1041', number: 1041, at: madridIso(14, '20:30'), name: 'Carla V.', email: TODO, customer: null, zone: 'peninsula',
    lines: [{ name: 'Lámina A3', label: 'edición 7/20', qty: 1, sku: TODO, cents: 4500 }], method: 'link', total: 4500, status: 'preparing' },
  { id: 'o-1040', number: 1040, at: madridIso(13, '17:12'), name: 'Marc T.', email: TODO, customer: null, zone: 'peninsula',
    lines: [{ name: 'Hoodie Sweet Temptation', label: 'S', qty: 1, sku: TODO, cents: 11500 }], method: null, total: 11500, status: 'shipped', tracking: TODO },
  { id: 'o-1039', number: 1039, at: madridIso(12, '11:05'), name: 'Sara G.', email: TODO, customer: null, zone: 'baleares',
    lines: [{ name: 'Gorro Organic Fusion', label: '', qty: 1, sku: TODO, cents: 4700 }], method: 'card', total: 4700, status: 'delivered', tracking: TODO },
  { id: 'o-1038', number: 1038, at: madridIso(10, '19:44'), name: 'Pol R.', email: TODO, customer: null, zone: 'peninsula',
    lines: [{ name: 'Camiseta Organic Fusion', label: 'M', qty: 1, sku: TODO, cents: 6500 }], method: 'paypal', total: 6500, status: 'refunded' },
];

const row = (d: Demo): OrderRow => ({
  id: d.id, number: d.number, created_at: d.at, paid_at: d.at, status: d.status, full_name: d.name, email: d.email, zone: d.zone,
  total_cents: d.total, refunded_cents: d.status === 'refunded' ? d.total : 0, tracking_number: d.tracking ?? null, refund_requested_at: null,
  lines: d.lines.map((l) => ({ product_name: l.name, variant_label: l.label, quantity: l.qty })), payment_method: d.method,
});

function matches(d: Demo, q: string): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  return String(d.number) === s.replace(/^#/, '') || d.email.toLowerCase().includes(s) || d.name.toLowerCase().includes(s)
    || d.lines.some((l) => l.sku.toLowerCase().includes(s) || l.name.toLowerCase().includes(s));
}

function inTab(status: OrderStatus, tab: string): boolean {
  if (!tab || tab === 'todos') return !UNPAID.includes(status);
  if (tab === 'sin-pagar') return UNPAID.includes(status);
  return status === tab;
}

export function demoOrders(tab = 'todos', q = ''): OrdersList {
  const found = DEMO.filter((d) => matches(d, q));
  const counts: Record<string, number> = { todos: 0, 'sin-pagar': 0 };
  for (const d of found) {
    counts[d.status] = (counts[d.status] ?? 0) + 1;
    counts[UNPAID.includes(d.status) ? 'sin-pagar' : 'todos']! += 1;
  }
  return {
    orders: found.filter((d) => inTab(d.status, tab)).map(row),
    counts,
    // Del canvas: «2 pagos a medias», «1,8 días», «1 · 65 €».
    kpis: { live_holds: 2, ship_avg_days: 1.8, refunds_month_count: 1, refunds_month_cents: 6500 },
  };
}

export function demoOrder(number: number): OrderDetail | null {
  const d = DEMO.find((x) => x.number === number);
  if (!d) return null;
  const iker = d.number === 1042;
  const base = row(d);
  return {
    ...base,
    created_at: iker ? madridIso(14, '23:15') : d.at,
    phone: iker ? '600 000 000' : null,
    address: iker ? { line1: 'C/ Ejemplo 12, 3.º 2.ª', postal_code: '08001', city: 'Barcelona', country: 'ES' } : { line1: TODO },
    items_cents: d.total, shipping_cents: 0,
    paid_amount_cents: d.total, stripe_payment_intent: null,
    carrier: null, shipped_at: null, delivered_at: null, refund_requested_by: null, internal_note: null,
    // #1042 se cobró sin stock: no descontó ninguna pieza.
    stock_taken: iker ? false : ['paid', 'preparing', 'shipped', 'delivered'].includes(d.status) ? true : null,
    refund_pending_id: null,
    refund_failures: 0,
    lines: d.lines.map((l) => ({ product_name: l.name, variant_label: l.label, quantity: l.qty, sku: l.sku, unit_cents: l.cents, line_cents: l.cents * l.qty, image_url: null, image_alt: null })),
    customer: d.customer ? { id: d.customer, name: d.name, email: d.email, nth: iker ? 2 : 1, waitlist_count: iker ? 1 : 0, anonymized: false } : null,
    refunds: d.status === 'refunded' ? [{ id: 'r-1038', stripe_refund_id: TODO, amount_cents: d.total, origin: 'panel', created_at: madridIso(11, '10:00') }] : [],
    events: iker
      ? [
          { at: madridIso(14, '23:45'), kind: 'revisar', body: 'Reserva caducada. La pieza vuelve al Market.', actor: null },
          { at: madridIso(14, '23:49'), kind: 'revisar', body: 'El pedido #1041 compra la última unidad.', actor: null },
          { at: madridIso(15, '09:02'), kind: 'nota', body: 'Correo «estamos revisando tu pedido» enviado.', actor: null },
        ]
      : [],
    fee_cents: iker ? 142 : null,
    card_last4: iker ? '4417' : null,
    attention_text: iker
      ? 'El pago llegó 6 minutos después de caducar la reserva y la última unidad ya la había comprado el pedido #1041. Reembolsa el importe completo u ofrece otra pieza antes de 48 h.'
      : null,
  };
}

/** Para exportar y etiquetas en demo (lectura, no se apunta nada). */
export function demoExport(ids: string[] | null, tab = 'todos', q = ''): ExportRow[] {
  const picked = ids ? DEMO.filter((d) => ids.includes(d.id)) : DEMO.filter((d) => matches(d, q) && inTab(d.status, tab));
  return picked.map((d) => {
    const full = demoOrder(d.number)!;
    return {
      number: d.number, created_at: d.at, status: d.status, full_name: d.name, email: d.email, phone: full.phone,
      address: full.address, zone: d.zone, lines: full.lines, total_cents: d.total, refunded_cents: full.refunded_cents,
      tracking_number: full.tracking_number, carrier: null,
    };
  });
}

export const DEMO_IDS = DEMO.map((d) => d.id);

// ---------------------------------------------------------------------------
// «Ventas» del Inicio de ejemplo (Inicio.dc.html, renderVals): hoy, diciembre
// frente a noviembre y las barras de 7 días, 30 días y 12 meses, con el 15 dic
// del canvas como «hoy». El reparto tienda / customs solo lo da para 30 días.
// ---------------------------------------------------------------------------
const CANVAS_SALES: Record<'7d' | '30d' | '12m', number[]> = {
  '7d': [120, 0, 245, 65, 188, 410, 312],
  '30d': [65, 0, 130, 65, 245, 0, 188, 120, 65, 310, 0, 65, 130, 0, 245, 188, 65, 0, 120, 65, 380, 130, 65, 0, 245, 120, 188, 65, 410, 312],
  '12m': [1200, 980, 1500, 1100, 1900, 2400, 1700, 900, 2100, 3100, 4120, 4870],
};
const CANVAS_TOTAL = { '7d': 134_000, '30d': 487_000, '12m': 2_587_000 } as const;

export function demoSales(): HomeSales {
  const end = Date.UTC(2026, 11, 15);
  const daily = (k: '7d' | '30d') => CANVAS_SALES[k].map((e, i, all) => {
    const d = new Date(end - (all.length - 1 - i) * 86_400_000);
    return { label: `${d.getUTCDate()} ${MONTH_SHORT[d.getUTCMonth()]}`, cents: e * 100 };
  });
  return {
    today: { cents: 31_200, orders: 3, avgCents: 10_400 },
    month: { label: 'Diciembre', cents: 487_000, prevLabel: 'noviembre', prevShort: 'nov', prevCents: null, prevDays: null, deltaBp: 1800 },
    ranges: {
      '7d': { bars: daily('7d'), total: CANVAS_TOTAL['7d'], shop: null, customs: null, caption: 'últimos 7 días', from: 'hace 7 días' },
      '30d': { bars: daily('30d'), total: CANVAS_TOTAL['30d'], shop: 327_000, customs: 160_000, caption: 'últimos 30 días', from: 'hace 30 días' },
      '12m': { bars: CANVAS_SALES['12m'].map((e, i) => ({ label: MONTH_SHORT[i]!, cents: e * 100 })), total: CANVAS_TOTAL['12m'], shop: null, customs: null, caption: 'últimos 12 meses', from: 'ene' },
    },
  };
}
