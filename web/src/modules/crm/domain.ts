/*
 * CRM de SOAPBRXND: reglas puras (sin red ni base de datos).
 * Un cliente = un email. Las fases de los customs y sus reglas de paso son las
 * mismas que valida admin_crm_custom_move en la migración del panel.
 */
import { ratioBp } from '@/lib/money';
import { customMargin } from '@/modules/finance/margin';

// ---------------------------------------------------------------------------
// Tipos (lo que devuelven las funciones admin_crm_* de Supabase)
// ---------------------------------------------------------------------------
export type CustomerKind = 'particular' | 'artista' | 'empresa';
export type Stage = 'solicitud' | 'briefing' | 'presupuesto' | 'senal' | 'produccion' | 'entregado' | 'cobrado' | 'perdido';
export type ItemStatus = 'cola' | 'corte' | 'confeccion' | 'estampado' | 'terminada';
export type Segment = 'rep' | 'vip' | 'cus' | 'wait' | 'sleep';

export type CustomerFacts = {
  id: string; email: string; name: string; phone: string | null; city: string | null; kind: CustomerKind;
  tags: string[]; marketing_consent: boolean; consent_at: string | null; source: string | null;
  created_at: string; anonymized: boolean;
  orders_count: number; spent_cents: number; last_order_at: string | null;
  customs_count: number; customs_open: number; waitlist_count: number; last_contact_at: string;
};

export type CustomerDetail = CustomerFacts & {
  preferences: Record<string, string>;
  orders: { id: string; number: number; status: string; total_cents: number; created_at: string; lines: string }[];
  customs: { id: string; number: number; title: string; stage: Stage; quote_cents: number | null; created_at: string; updated_at: string }[];
  waitlist: { drop: string; created_at: string; consent: boolean }[];
  consents: Consent[];
  notes: { id: string; body: string; created_at: string; author: string | null }[];
};

/** Prueba de consentimiento de correos: qué, cuándo, de dónde y con qué texto. */
export type Consent = { granted: boolean; source: string; wording: string; at: string };

/** Cómo pidió el cliente retirar el consentimiento (lista cerrada, igual que en la base). */
export const CONSENT_VIA = ['correo', 'teléfono', 'en persona', 'otro'] as const;

export type CustomSummary = {
  id: string; number: number; title: string; stage: Stage; request_type: string | null;
  event_label: string | null; event_date: string | null; due_date: string | null;
  quote_cents: number | null; deposit_cents: number | null; deposit_paid_at: string | null;
  delivered_at: string | null; paid_at: string | null; lost_reason: string | null;
  confidential_until: string | null; budget_hint: string | null;
  stage_changed_at: string; created_at: string; updated_at: string;
  customer: { id: string; name: string; email: string; kind: CustomerKind; tags: string[]; anonymized?: boolean };
  items_total: number; items_done: number;
};

export type CustomItem = {
  id?: string; name: string; status: ItemStatus; hours_planned: number; hours_real: number; material_cents: number;
  /** Tiene órdenes en el Taller: su estado y sus horas reales salen de ahí (lo fichado), no del formulario. */
  workshop?: boolean;
};
/** Orden de trabajo del Taller colgada de un encargo (20261217090000_panel_taller.sql). */
export type CustomWorkOrder = { id: string; number: number; title: string; quantity: number; phase: string; item_id: string | null };
export type QuoteLine = { concept: string; cents: number };
export type CustomEvent = { kind: 'nota' | 'correo' | 'fase' | 'pago' | 'web'; body: string; created_at: string; author: string | null };

export type CustomDetail = CustomSummary & {
  brief: string; workshop_rate_cents: number;
  quote_lines: QuoteLine[]; items: CustomItem[]; events: CustomEvent[];
  /** Horas fichadas en el Taller en órdenes del encargo que no van a una pieza concreta. */
  workshop_hours_unassigned?: number;
  work_orders?: CustomWorkOrder[];
};

// ---------------------------------------------------------------------------
// Fases de un custom
// ---------------------------------------------------------------------------
/** Camino feliz, en orden. «perdido» queda fuera: se llega desde cualquier fase abierta. */
export const STAGES: readonly Exclude<Stage, 'perdido'>[] = ['solicitud', 'briefing', 'presupuesto', 'senal', 'produccion', 'entregado', 'cobrado'];

export const STAGE_LABEL: Record<Stage, string> = {
  solicitud: 'Solicitud', briefing: 'Briefing', presupuesto: 'Presupuesto enviado', senal: 'Aceptado · señal',
  produccion: 'En producción', entregado: 'Entregado', cobrado: 'Cobrado', perdido: 'Perdido',
};

/** Columnas del tablero (diseño 07 · Customs · embudo). */
export const BOARD: readonly { key: string; label: string; stages: Stage[] }[] = [
  { key: 'solicitud', label: 'Solicitud', stages: ['solicitud', 'briefing'] },
  { key: 'presupuesto', label: 'Presupuesto enviado', stages: ['presupuesto'] },
  { key: 'senal', label: 'Aceptado · señal', stages: ['senal'] },
  { key: 'produccion', label: 'En producción', stages: ['produccion'] },
  { key: 'entregado', label: 'Entregado', stages: ['entregado', 'cobrado'] },
];

export const ITEM_STATUS_LABEL: Record<ItemStatus, string> = {
  cola: 'En cola', corte: 'Corte y patronaje', confeccion: 'Confección', estampado: 'Estampando', terminada: 'Terminada',
};

export const KIND_LABEL: Record<CustomerKind, string> = { particular: 'Particular', artista: 'Artista', empresa: 'Empresa' };

export type MoveError = 'custom_closed' | 'reason_required' | 'reopen_to_solicitud' | 'quote_required' | 'invalid_stage';

/** ¿Se puede pasar de `from` a `to`? Mismas reglas que la base. */
export function canMove(c: { stage: Stage; quote_cents: number | null }, to: Stage, reason?: string): { ok: true } | { ok: false; error: MoveError } {
  if (to === c.stage) return { ok: true };
  if (c.stage === 'cobrado') return { ok: false, error: 'custom_closed' };
  if (to === 'perdido') return reason?.trim() ? { ok: true } : { ok: false, error: 'reason_required' };
  if (!STAGES.includes(to)) return { ok: false, error: 'invalid_stage' };
  if (c.stage === 'perdido' && to !== 'solicitud') return { ok: false, error: 'reopen_to_solicitud' };
  if (STAGES.indexOf(to) >= STAGES.indexOf('senal') && c.quote_cents == null) return { ok: false, error: 'quote_required' };
  return { ok: true };
}

export const MOVE_ERROR_TEXT: Record<MoveError | 'forbidden' | 'demo', string> = {
  custom_closed: 'Este encargo ya está cobrado. Cerrado.',
  reason_required: 'Para darlo por perdido, apunta el motivo.',
  reopen_to_solicitud: 'Un encargo perdido solo se reabre como solicitud.',
  quote_required: 'Primero el presupuesto: sin precio no hay señal.',
  invalid_stage: 'Esa fase no existe.',
  forbidden: 'Tu rol no puede hacer esto.',
  demo: 'Modo demo: no se guarda nada.',
};

/** El siguiente paso natural (botón principal del encargo). */
export function nextStage(stage: Stage): Stage | null {
  if (stage === 'perdido') return 'solicitud';
  const i = STAGES.indexOf(stage);
  return i >= 0 && i < STAGES.length - 1 ? STAGES[i + 1]! : null;
}

export const customCode = (n: number) => `CU-${String(n).padStart(3, '0')}`;

// ---------------------------------------------------------------------------
// Clientes y segmentos
// ---------------------------------------------------------------------------
export const SEGMENTS: readonly { key: Segment | 'all'; label: string }[] = [
  { key: 'all', label: 'Todos' }, { key: 'rep', label: 'Repiten' }, { key: 'vip', label: 'VIP' },
  { key: 'cus', label: 'Customs' }, { key: 'wait', label: 'Solo lista de espera' }, { key: 'sleep', label: 'Dormidos 6 m' },
];

/** Umbral VIP: 300 € gastados, o la etiqueta «VIP» puesta a mano. */
export const VIP_CENTS = 30_000;
const SIX_MONTHS_MS = 182 * 24 * 3600 * 1000;

export function segmentsOf(c: CustomerFacts, now: Date = new Date()): Segment[] {
  const s: Segment[] = [];
  if (c.orders_count >= 2) s.push('rep');
  if (c.spent_cents >= VIP_CENTS || c.tags.some((t) => t.toLowerCase() === 'vip')) s.push('vip');
  if (c.customs_count > 0) s.push('cus');
  if (c.waitlist_count > 0 && c.orders_count === 0 && c.customs_count === 0) s.push('wait');
  if (c.last_order_at && now.getTime() - new Date(c.last_order_at).getTime() > SIX_MONTHS_MS) s.push('sleep');
  return s;
}

/** Las fichas borradas (derecho de supresión) no salen en el listado ni cuentan en los segmentos. */
export function filterCustomers(list: CustomerFacts[], segment: string, query = '', now: Date = new Date()): CustomerFacts[] {
  const q = query.trim().toLowerCase();
  return list.filter((c) => !c.anonymized && (segment === 'all' || segmentsOf(c, now).includes(segment as Segment))
    && (!q || c.email.includes(q) || c.name.toLowerCase().includes(q) || c.tags.some((t) => t.toLowerCase().includes(q))));
}

export type CustomerStats = { total: number; newThisMonth: number; repeatBp: number; repeaters: number; avgSpentCents: number; consentBp: number };

export function customerStats(list: CustomerFacts[], now: Date = new Date()): CustomerStats {
  const live = list.filter((c) => !c.anonymized);
  const buyers = live.filter((c) => c.orders_count > 0 || c.spent_cents > 0);
  const repeaters = live.filter((c) => c.orders_count >= 2).length;
  const m = madrid(now);
  const spent = buyers.reduce((a, c) => a + c.spent_cents, 0);
  return {
    total: live.length,
    newThisMonth: live.filter((c) => { const x = madrid(new Date(c.created_at)); return x.year === m.year && x.month === m.month; }).length,
    repeaters,
    repeatBp: buyers.length ? ratioBp(repeaters, buyers.length) : 0,
    avgSpentCents: buyers.length ? Math.round(spent / buyers.length) : 0,
    consentBp: live.length ? ratioBp(live.filter((c) => c.marketing_consent).length, live.length) : 0,
  };
}

export function initials(name: string, email: string): string {
  const words = (name || email).replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/);
  return ((words[0]?.[0] ?? '?') + (words[1]?.[0] ?? '')).toUpperCase();
}

// ---------------------------------------------------------------------------
// Embudo de customs y rentabilidad
// ---------------------------------------------------------------------------
export type PipelineStats = { openCents: number; closeBp: number | null; avgTicketCents: number | null; leadDays: number | null; lostThisQuarter: number; topLostReason: string | null };

const OPEN_MONEY: Stage[] = ['presupuesto', 'senal', 'produccion', 'entregado'];
const WON: Stage[] = ['senal', 'produccion', 'entregado', 'cobrado'];

export function pipelineStats(list: CustomSummary[], now: Date = new Date()): PipelineStats {
  const openCents = list.filter((c) => OPEN_MONEY.includes(c.stage)).reduce((a, c) => a + (c.quote_cents ?? 0), 0);
  const halfYear = now.getTime() - SIX_MONTHS_MS;
  // Cierre (6 meses): ganados = llegaron a señal o más; decididos = ganados + perdidos que tenían presupuesto.
  // Un presupuesto guardado en solicitud o briefing, o en un perdido reabierto, no es ni ganado ni perdido.
  const recent = list.filter((c) => new Date(c.created_at).getTime() >= halfYear);
  const won = recent.filter((c) => WON.includes(c.stage));
  const quoted = [...won, ...recent.filter((c) => c.stage === 'perdido' && c.quote_cents != null)];
  const paid = list.filter((c) => c.stage === 'cobrado' && c.quote_cents != null);
  const delivered = list.filter((c) => c.delivered_at);
  const q0 = new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1).getTime();
  const lost = list.filter((c) => c.stage === 'perdido' && new Date(c.stage_changed_at).getTime() >= q0);
  const reasons = new Map<string, number>();
  for (const c of lost) if (c.lost_reason) reasons.set(c.lost_reason, (reasons.get(c.lost_reason) ?? 0) + 1);
  const top = [...reasons.entries()].sort((a, b) => b[1] - a[1])[0];
  return {
    openCents,
    closeBp: quoted.length ? ratioBp(won.length, quoted.length) : null,
    avgTicketCents: paid.length ? Math.round(paid.reduce((a, c) => a + c.quote_cents!, 0) / paid.length) : null,
    leadDays: delivered.length
      ? Math.round(delivered.reduce((a, c) => a + (new Date(c.delivered_at!).getTime() - new Date(c.created_at).getTime()), 0) / delivered.length / 86_400_000)
      : null,
    lostThisQuarter: lost.length,
    topLostReason: top?.[0] ?? null,
  };
}

export type Profitability = {
  hoursPlanned: number; hoursReal: number;
  /** Lo gastado hasta hoy: materiales + horas reales × tarifa (sin IVA). */
  costCents: number;
  /** Lo mismo con las horas previstas (o las reales si ya se pasaron). */
  plannedCostCents: number;
  /** Margen previsto (horas previstas, o las reales si ya se pasaron), con la regla de Finanzas. */
  marginBp: number | null;
  /** Margen real hasta hoy (horas reales), con la regla de Finanzas: el mismo que sale en Finanzas al cobrarlo. */
  realMarginBp: number | null;
  overrun: string[];
};

/**
 * Rentabilidad de un custom con la MISMA regla que Finanzas (customMargin de finance/margin.ts): precio sin IVA
 * − materiales − horas × tarifa − comisión de pago estimada (envío: sin dato, no resta).
 * Horas reales = las de cada pieza (fichadas en el Taller si la pieza tiene órdenes) + las fichadas
 * en órdenes del encargo sin pieza.
 */
export function profitability(c: Pick<CustomDetail, 'items' | 'quote_cents' | 'workshop_rate_cents' | 'workshop_hours_unassigned'>): Profitability {
  const hoursPlanned = c.items.reduce((a, i) => a + Number(i.hours_planned), 0);
  const hoursReal = c.items.reduce((a, i) => a + Number(i.hours_real), 0) + Number(c.workshop_hours_unassigned ?? 0);
  const material = c.items.reduce((a, i) => a + i.material_cents, 0);
  const minutesReal = Math.round(hoursReal * 60);
  const minutesPlanned = Math.round(Math.max(hoursPlanned, hoursReal) * 60);
  const rates = { rateCents: c.workshop_rate_cents };
  const quote = c.quote_cents != null && c.quote_cents > 0 ? c.quote_cents : 0;
  const real = customMargin({ quoteCents: quote, materialsCents: material, minutes: minutesReal }, rates);
  const planned = customMargin({ quoteCents: quote, materialsCents: material, minutes: minutesPlanned }, rates);
  return {
    hoursPlanned, hoursReal,
    costCents: material + real.labourCents,
    plannedCostCents: material + planned.labourCents,
    marginBp: planned.marginBp,
    realMarginBp: real.marginBp,
    overrun: c.items.filter((i) => Number(i.hours_real) > Number(i.hours_planned)).map((i) => `${i.name} (+${fmtHours(Number(i.hours_real) - Number(i.hours_planned))})`),
  };
}

/** Señal (la pactada o, si no hay, la mitad) y lo que queda por cobrar. */
export function depositPlan(c: Pick<CustomSummary, 'quote_cents' | 'deposit_cents' | 'deposit_paid_at' | 'paid_at'>): { depositCents: number | null; pendingCents: number | null } {
  if (c.quote_cents == null) return { depositCents: c.deposit_cents, pendingCents: null };
  const depositCents = c.deposit_cents ?? Math.round(c.quote_cents / 2);
  const pendingCents = c.paid_at ? 0 : Math.max(0, c.quote_cents - (c.deposit_paid_at ? depositCents : 0));
  return { depositCents, pendingCents };
}

/** Ticket medio de la tienda: solo pedidos cobrados (pagados, preparando, enviados o entregados). */
export function avgOrderCents(orders: { status: string; total_cents: number }[]): number | null {
  const paid = orders.filter((o) => ['paid', 'preparing', 'shipped', 'delivered'].includes(o.status));
  return paid.length ? Math.round(paid.reduce((a, o) => a + o.total_cents, 0) / paid.length) : null;
}

/** ¿Hay que avisar? Entrega en ≤ 3 días o presupuesto sin respuesta en > 7. */
export function attention(c: CustomSummary, now: Date = new Date()): string | null {
  if (c.stage === 'cobrado' || c.stage === 'perdido') return null;
  const due = c.due_date ?? c.event_date;
  if (due && c.stage !== 'entregado') {
    const t = madrid(now);
    const today = Date.UTC(t.year, t.month - 1, t.day);
    const [y, m, d] = due.slice(0, 10).split('-').map(Number);
    const days = Math.round((Date.UTC(y!, m! - 1, d!) - today) / 86_400_000);
    if (days < 0) return 'Entrega pasada';
    if (days <= 3) return days === 0 ? 'Entrega hoy' : `Entrega en ${days} día${days === 1 ? '' : 's'}`;
  }
  if (c.stage === 'presupuesto' && now.getTime() - new Date(c.stage_changed_at).getTime() > 7 * 86_400_000) return 'Recordar presupuesto';
  return null;
}

// ---------------------------------------------------------------------------
// Formato
// ---------------------------------------------------------------------------
/** Como formatEuros, pero con punto de miles también en 4 cifras («6.400 €», como el diseño del panel). */
export function euros(cents: number | null | undefined): string {
  if (cents == null) return '—';
  const abs = Math.abs(Math.round(cents));
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const dec = abs % 100 ? ',' + String(abs % 100).padStart(2, '0') : '';
  return `${cents < 0 ? '−' : ''}${whole}${dec} €`;
}
export const pct = (bp: number | null) => (bp == null ? '—' : `${Math.round(bp / 100)} %`);
export const fmtHours = (h: number) => `${Number.isInteger(h) ? h : h.toFixed(1).replace('.', ',')} h`;

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export type MadridParts = { year: number; month: number; day: number; hour: number; minute: number; weekday: number };
const MADRID = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Madrid', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'short', hourCycle: 'h23',
});
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Fecha y hora en Madrid (el servidor va en UTC). weekday: 0 = domingo. */
export function madrid(d: Date): MadridParts {
  const p = Object.fromEntries(MADRID.formatToParts(d).map((x) => [x.type, x.value]));
  return { year: Number(p.year), month: Number(p.month), day: Number(p.day), hour: Number(p.hour), minute: Number(p.minute), weekday: WEEKDAYS.indexOf(p.weekday!) };
}

/** «16 dic». Una fecha sola (AAAA-MM-DD) se enseña tal cual; un instante, en el día de Madrid. */
export function shortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [, m, d] = iso.split('-').map(Number);
    return `${d} ${MONTHS[m! - 1]}`;
  }
  const m = madrid(new Date(iso));
  return `${m.day} ${MONTHS[m.month - 1]}`;
}

export function ago(iso: string, now: Date = new Date()): string {
  const days = Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return 'hoy';
  if (days === 1) return 'ayer';
  if (days < 30) return `hace ${days} días`;
  const months = Math.floor(days / 30);
  return months === 1 ? 'hace 1 mes' : `hace ${months} meses`;
}
