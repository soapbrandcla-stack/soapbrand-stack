/*
 * Pedidos de la tienda en el panel: reglas puras (sin red ni base de datos).
 * Las transiciones de estado son las mismas que valida admin_order_set_status
 * en la migración 20261216120000_panel_pedidos.sql (un test lo comprueba).
 */
import type { Role } from '@/modules/panel/roles';
import { euros, madrid } from '@/modules/crm/domain';

// ---------------------------------------------------------------------------
// Tipos (lo que devuelven las funciones admin_order* de Supabase)
// ---------------------------------------------------------------------------
export const ORDER_STATUSES = ['pending', 'paid', 'preparing', 'needs_attention', 'expired', 'cancelled', 'shipped', 'delivered', 'refunded'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Estados que no son pedidos de verdad (nadie ha pagado): fuera de la lista por defecto. */
export const UNPAID: readonly OrderStatus[] = ['pending', 'expired', 'cancelled'];

export type Address = { line1?: string | null; line2?: string | null; postal_code?: string | null; city?: string | null; province?: string | null; country?: string | null };
export type LineBrief = { product_name: string; variant_label: string; quantity: number };

export type OrderRow = {
  id: string; number: number; created_at: string; paid_at: string | null; status: OrderStatus;
  full_name: string; email: string; zone: 'peninsula' | 'baleares'; total_cents: number; refunded_cents: number;
  tracking_number: string | null; refund_requested_at: string | null; lines: LineBrief[];
  /** Método de pago (card, link o paypal), si consta: lo apunta el webhook de Stripe (charge.succeeded) desde Finanzas. */
  payment_method?: string | null;
};

export type OrdersKpis = { live_holds: number; ship_avg_days: number | null; refunds_month_count: number; refunds_month_cents: number };
export type OrdersList = { orders: OrderRow[]; counts: Record<string, number>; kpis: OrdersKpis };

export type OrderLine = LineBrief & { sku: string; unit_cents: number; line_cents: number; image_url: string | null; image_alt: string | null };
export type OrderEvent = { at: string; kind: string; body: string; actor: string | null };
export type OrderRefund = { id: string; stripe_refund_id: string; amount_cents: number; origin: 'panel' | 'stripe'; created_at: string };

export type OrderDetail = Omit<OrderRow, 'lines'> & {
  phone: string | null; address: Address; items_cents: number; shipping_cents: number;
  paid_amount_cents: number | null; stripe_payment_intent: string | null;
  carrier: string | null; shipped_at: string | null; delivered_at: string | null;
  refund_requested_by: string | null; internal_note: string | null;
  /** ¿Descontó este pedido su pieza del stock? false: cobrado sin stock (o ya devuelta); null: no consta. */
  stock_taken: boolean | null;
  /** Reembolso pedido a Stripe que aún no ha terminado (lo cierra el webhook). */
  refund_pending_id: string | null;
  /** Reembolsos que Stripe ha dado por fallidos o cancelados: el siguiente intento usa otra clave de idempotencia. */
  refund_failures: number;
  lines: OrderLine[];
  customer: { id: string; name: string; email: string; nth: number; waitlist_count: number; anonymized: boolean } | null;
  refunds: OrderRefund[]; events: OrderEvent[];
  /** Comisión de la pasarela, si se conoce (la real aún no se guarda; hoy solo en los datos de ejemplo). */
  fee_cents?: number | null;
  /** Aviso del caso concreto (solo datos de ejemplo del diseño). */
  attention_text?: string | null;
  /** Últimas cifras de la tarjeta, si se conocen (hoy solo en los datos de ejemplo). */
  card_last4?: string | null;
};

export type ExportRow = {
  number: number; created_at: string; status: OrderStatus; full_name: string; email: string; phone: string | null;
  address: Address; zone: string; lines: LineBrief[]; total_cents: number; refunded_cents: number;
  tracking_number: string | null; carrier: string | null;
};

// ---------------------------------------------------------------------------
// Estados
// ---------------------------------------------------------------------------
export const STATUS_LABEL: Record<OrderStatus, string> = {
  paid: 'Pagado', preparing: 'Preparando', shipped: 'Enviado', delivered: 'Entregado', needs_attention: 'A revisar', refunded: 'Reembolsado',
  pending: 'Pago a medias', expired: 'Caducado', cancelled: 'Cancelado',
};

/** Color del estado (clases de panel.css): ámbar por hacer, neón urgente, verde terminado. */
export const STATUS_CHIP: Record<OrderStatus, string> = {
  paid: 'is-warn', preparing: 'is-warn', needs_attention: 'is-hot', shipped: '', delivered: 'is-ok', refunded: '',
  pending: '', expired: '', cancelled: '',
};

export const TABS: readonly { key: string; label: string }[] = [
  { key: 'todos', label: 'Todos' }, { key: 'paid', label: 'Pagados' }, { key: 'preparing', label: 'Preparando' },
  { key: 'needs_attention', label: 'A revisar' }, { key: 'shipped', label: 'Enviados' }, { key: 'delivered', label: 'Entregados' },
  { key: 'refunded', label: 'Reembolsados' }, { key: 'sin-pagar', label: 'Sin pagar' },
];

const NEXT: Partial<Record<OrderStatus, OrderStatus[]>> = {
  paid: ['preparing'], preparing: ['shipped'], shipped: ['delivered'], needs_attention: ['preparing'],
};

export type OrderMoveError = 'invalid_status' | 'refund_only' | 'invalid_transition' | 'tracking_required';

/** ¿Se puede pasar el pedido a `to`? Mismas reglas que admin_order_set_status. «Reembolsado» solo llega por un reembolso. */
export function canMoveOrder(o: { status: OrderStatus; tracking_number: string | null }, to: OrderStatus): { ok: true } | { ok: false; error: OrderMoveError } {
  if (!(ORDER_STATUSES as readonly string[]).includes(to)) return { ok: false, error: 'invalid_status' };
  if (to === o.status) return { ok: true };
  if (to === 'refunded') return { ok: false, error: 'refund_only' };
  if (!NEXT[o.status]?.includes(to)) return { ok: false, error: 'invalid_transition' };
  if (to === 'shipped' && !o.tracking_number?.trim()) return { ok: false, error: 'tracking_required' };
  return { ok: true };
}

/** El siguiente paso del pedido (botón principal de la ficha). */
export const nextStatus = (s: OrderStatus): OrderStatus | null => NEXT[s]?.[0] ?? null;

export const NEXT_LABEL: Partial<Record<OrderStatus, string>> = {
  preparing: 'Pasar a «Preparando»', shipped: 'Marcar como enviado', delivered: 'Marcar como entregado',
};

/** Escriben dueño y tienda; el taller solo mira. Ejecutar un reembolso es solo del dueño. */
export const canWriteOrders = (r: Role) => r === 'dueno' || r === 'tienda';
export const canRefund = (r: Role) => r === 'dueno';

// ---------------------------------------------------------------------------
// Formato
// ---------------------------------------------------------------------------
/** «1042», «#1042» o «%231042» → 1042. */
export function parseOrderNumber(raw: string): number | null {
  let s: string;
  try {
    s = decodeURIComponent(raw).trim().replace(/^#/, '');
  } catch {
    return null; // «%» suelto u otra secuencia rota: no es un número de pedido
  }
  if (!/^\d{1,12}$/.test(s)) return null;
  const n = Number(s);
  return n > 0 ? n : null;
}

const ORDER_ID = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|o-\d+)$/;

/** Pedidos marcados: ?ids=a&ids=b (formulario) o ?ids=a,b (enlace). Solo ids con forma de serlo, como mucho 300. */
export function parseOrderIds(raw: string | string[] | null | undefined): string[] {
  return [raw ?? []].flat().flatMap((x) => x.split(',')).map((x) => x.trim()).filter((x) => ORDER_ID.test(x)).slice(0, 300);
}

export function itemsSummary(lines: LineBrief[]): string {
  const n = lines.reduce((a, l) => a + l.quantity, 0);
  if (!n) return '—';
  if (n === 1) { const l = lines[0]!; return l.variant_label ? `${l.product_name} · ${l.variant_label}` : l.product_name; }
  return `${n} piezas`;
}

export function shipDays(days: number | null): string {
  if (days == null) return '—';
  const r = Math.round(days * 10) / 10;
  return `${String(r).replace('.', ',')} ${r === 1 ? 'día' : 'días'}`;
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const two = (n: number) => String(n).padStart(2, '0');

/** «15 dic · 18:02» (hora de Madrid). */
export function dayTime(iso: string): string {
  const m = madrid(new Date(iso));
  return `${m.day} ${MONTHS[m.month - 1]} · ${two(m.hour)}:${two(m.minute)}`;
}
/** «14/12 23:51» (historial). */
export function shortStamp(iso: string): string {
  const m = madrid(new Date(iso));
  return `${two(m.day)}/${two(m.month)} ${two(m.hour)}:${two(m.minute)}`;
}
/** «14 dic 2026 · 23:51». */
export function longStamp(iso: string): string {
  const m = madrid(new Date(iso));
  return `${m.day} ${MONTHS[m.month - 1]} ${m.year} · ${two(m.hour)}:${two(m.minute)}`;
}

/** Siempre con céntimos: «78,00 €» (dinero que se devuelve o se cobra). */
export function eurosExact(cents: number): string {
  const abs = Math.abs(Math.round(cents));
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${cents < 0 ? '−' : ''}${whole},${two(abs % 100)} €`;
}

export const ZONE_LABEL:Record<string, string> = { peninsula: 'Península', baleares: 'Baleares' };
export const PAYMENT_LABEL: Record<string, string> = { card: 'Tarjeta', link: 'Link', paypal: 'PayPal' };

/** Dirección en líneas (para la ficha y las etiquetas). */
export function addressLines(a: Address, zone?: string): string[] {
  return [
    [a.line1, a.line2].filter(Boolean).join(', '),
    [[a.postal_code, a.city].filter(Boolean).join(' '), a.province && a.province !== a.city ? a.province : null, zone ? ZONE_LABEL[zone] ?? zone : null].filter(Boolean).join(' · '),
  ].filter(Boolean);
}

export const isEmail = (s: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);

/** «Escribir al cliente»: el email lo escribió el cliente, así que va codificado (sin CC ni campos colados). */
export const mailtoCustomer = (email: string, number: number) =>
  `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(`Tu pedido #${number} en SOAPBRXND`)}`;

// ---------------------------------------------------------------------------
// Ficha: aviso de «a revisar» y acción principal
// ---------------------------------------------------------------------------
type AlertInput = Pick<OrderDetail, 'status' | 'paid_amount_cents' | 'total_cents' | 'stock_taken'> & { attention_text?: string | null };

const NO_STOCK_HINT = 'Pásalo a «Preparando» solo si tienes otra pieza: el stock del Market no cambia.';

/** Por qué está «a revisar»: cobrado sin stock (no descontó pieza) o cobrado con otro importe. */
export function orderAlert(o: AlertInput): { title: string; text: string } | null {
  if (o.status !== 'needs_attention') return null;
  if (o.attention_text) return { title: 'Cobrado sin stock.', text: `${o.attention_text} ${NO_STOCK_HINT}` };
  if (o.stock_taken !== false && o.paid_amount_cents != null && o.paid_amount_cents !== o.total_cents) {
    return { title: 'Cobrado con otro importe.', text: `Stripe cobró ${eurosExact(o.paid_amount_cents)} y el pedido era de ${eurosExact(o.total_cents)}. Revisa el pago antes de prepararlo, o reembólsalo.` };
  }
  return { title: 'Cobrado sin stock.', text: `El pago llegó cuando la pieza ya no estaba libre (la reserva había caducado). Reembolsa el importe completo u ofrece otra pieza antes de 48 h. ${NO_STOCK_HINT}` };
}

/**
 * ¿El siguiente paso es el botón principal? En «a revisar» no, si no consta
 * que el pedido descontara su pieza (cobrado sin stock) o si el dueño puede
 * reembolsarlo (entonces lo principal es «Reembolsar»).
 */
export function moveIsMain(o: Pick<OrderDetail, 'status' | 'stock_taken'>, ownerCanRefund: boolean): boolean {
  if (o.status !== 'needs_attention') return true;
  return o.stock_taken === true && !ownerCanRefund;
}

// ---------------------------------------------------------------------------
// Historial
// ---------------------------------------------------------------------------
/** Lo guardado en order_events más lo que se deduce de las fechas que ya había (creado, pagado). */
export function orderHistory(o: Pick<OrderDetail, 'created_at' | 'paid_at' | 'paid_amount_cents' | 'status' | 'events'>): OrderEvent[] {
  const derived: OrderEvent[] = [{ at: o.created_at, kind: 'creado', body: 'Pedido creado y piezas reservadas.', actor: null }];
  if (o.paid_at) {
    const review = o.status === 'needs_attention' ? ' Estado: a revisar.' : '';
    derived.push({ at: o.paid_at, kind: 'pagado', body: `Stripe confirma el pago de ${euros(o.paid_amount_cents)}.${review}`, actor: null });
  }
  return [...derived, ...o.events.map((e) => ({ ...e, body: e.actor ? `${e.body} — ${e.actor}` : e.body }))]
    .sort((a, b) => a.at.localeCompare(b.at));
}

// ---------------------------------------------------------------------------
// Reembolsos (Stripe, solo modo prueba)
// ---------------------------------------------------------------------------
export const REFUNDABLE: readonly OrderStatus[] = ['paid', 'preparing', 'needs_attention', 'shipped', 'delivered'];

/** El panel solo habla con Stripe en modo prueba. */
export const isStripeTestKey = (key: string | undefined | null): boolean => typeof key === 'string' && key.startsWith('sk_test_');

export function refundableCents(o: { status: string; paid_amount_cents: number | null; refunded_cents: number }): number {
  if (!(REFUNDABLE as readonly string[]).includes(o.status) || o.paid_amount_cents == null) return 0;
  return Math.max(0, o.paid_amount_cents - o.refunded_cents);
}

/** Clave de idempotencia: un reintento del mismo reembolso no devuelve dos veces. */
export const refundKey = (orderId: string, amountCents: number, n: number) => `refund-${orderId}-${amountCents}-${n}`;

/** Panel de Stripe en modo prueba, solo con un payment_intent con forma de serlo. */
export function stripeTestUrl(pi: string | null | undefined): string | null {
  return pi && /^pi_[A-Za-z0-9]+$/.test(pi) ? `https://dashboard.stripe.com/test/payments/${pi}` : null;
}

// ---------------------------------------------------------------------------
// Exportar CSV (para Excel en español: punto y coma, UTF-8 con BOM)
// ---------------------------------------------------------------------------
/** Celda segura: lo que empieza por = + - @ (o tabulador/retorno), aun tras espacios, se prefija con «'» para que no sea una fórmula. */
export function csvCell(v: unknown): string {
  let s = v == null ? '' : String(v);
  // También con espacios delante (« =1+1»): algunas hojas de cálculo los recortan.
  if (/^[=+\-@\t\r]/.test(s.trimStart()) || /^[\t\r]/.test(s)) s = `'${s}`;
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const plainEuros = (cents: number) => `${Math.floor(cents / 100)},${two(cents % 100)}`;
function csvDate(iso: string): string {
  const m = madrid(new Date(iso));
  return `${two(m.day)}/${two(m.month)}/${m.year} ${two(m.hour)}:${two(m.minute)}`;
}

const CSV_HEAD = ['Nº', 'Fecha', 'Estado', 'Nombre', 'Email', 'Teléfono', 'Dirección', 'CP', 'Ciudad', 'Provincia', 'Zona',
  'Piezas', 'Total (€)', 'Reembolsado (€)', 'Seguimiento', 'Transportista'];

export function ordersCsv(rows: ExportRow[]): string {
  const lines = rows.map((r) => [
    r.number, csvDate(r.created_at), STATUS_LABEL[r.status] ?? r.status, r.full_name, r.email, r.phone,
    [r.address.line1, r.address.line2].filter(Boolean).join(', '), r.address.postal_code, r.address.city, r.address.province,
    ZONE_LABEL[r.zone] ?? r.zone,
    r.lines.map((l) => `${l.quantity} × ${l.product_name}${l.variant_label ? ` · ${l.variant_label}` : ''}`).join(' | '),
    plainEuros(r.total_cents), plainEuros(r.refunded_cents), r.tracking_number, r.carrier,
  ].map(csvCell).join(';'));
  return '﻿' + [CSV_HEAD.map(csvCell).join(';'), ...lines].join('\r\n') + '\r\n';
}
