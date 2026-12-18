/*
 * Taller (pantalla 11): órdenes de trabajo, fichaje de horas y materiales.
 * Reglas puras (sin red ni base). Las reglas de paso de fase son las mismas
 * que private.work_move_error en 20261217090000_panel_taller.sql (un test
 * recorre todas las combinaciones), y el estado de un material, el mismo que
 * private.material_status.
 */
import { customCode, madrid } from '@/modules/crm/domain';
import type { Role } from '@/modules/panel/roles';

// ---------------------------------------------------------------------------
// Tipos (lo que devuelven las funciones admin_workshop*, admin_work_order y admin_materials)
// ---------------------------------------------------------------------------
export type Phase = 'cola' | 'corte' | 'confeccion' | 'estampado' | 'listo' | 'hecho';
export type Origin = 'pedido' | 'custom' | 'reposicion';

export type WorkOrder = {
  id: string; number: number; origin: Origin; title: string; quantity: number; phase: Phase;
  due_date: string | null; planned_minutes: number; logged_minutes: number;
  assigned_to: string | null; assigned_name: string | null;
  order: { id: string; number: number } | null;
  custom: { id: string; number: number; item_id: string | null; item_name: string | null } | null;
  product: { id: string; slug: string; name: string; drop_number: string | null; variant_label: string | null } | null;
  /** Alguien está fichando ahora en esta orden. */
  open_timer: boolean;
  phase_changed_at: string; created_at: string; updated_at: string;
};

export type WorkDay = { date: string; planned_minutes: number; logged_minutes: number };

/** Fichaje abierto de quien mira (para «Fichar horas» y la ficha). */
export type MyTimer = { entry_id: string; work_order_id: string; number: number; title: string; started_at: string };

export type Workshop = {
  today: string; week_start: string; capacity_minutes: number;
  days: WorkDay[]; orders: WorkOrder[]; materials_to_order: number; my_timer: MyTimer | null;
};

export type TimeEntry = { id: string; staff_name: string | null; started_at: string; ended_at: string | null; minutes: number | null; note: string | null; mine: boolean };
export type WorkEvent = { kind: 'alta' | 'fase' | 'edicion'; body: string; created_at: string; author: string | null };

export type WorkOrderDetail = WorkOrder & { notes: string; entries: TimeEntry[]; events: WorkEvent[]; my_timer: MyTimer | null };

export type Unit = 'm' | 'l' | 'kg' | 'g' | 'ud';
export const UNITS: readonly Unit[] = ['m', 'l', 'kg', 'g', 'ud'];
export const UNIT_LABEL: Record<Unit, string> = { m: 'metros (m)', l: 'litros (l)', kg: 'kilos (kg)', g: 'gramos (g)', ud: 'unidades' };

export type Material = { id: string; name: string; unit: Unit; stock: number; min_stock: number; supplier: string | null; active: boolean; updated_at: string };
export type MaterialMove = { id: string; delta: number; stock_after: number; reason: string; author: string | null; at: string };
export type MaterialsList = { materials: Material[]; movements: MaterialMove[] };

export type WorkshopOptions = {
  orders: { id: string; number: number; label: string }[];
  customs: { id: string; number: number; due_date: string | null; items: { id: string; name: string }[] }[];
  products: { id: string; name: string; variants: { id: string; label: string }[] }[];
  staff: { id: string; name: string }[];
};

// ---------------------------------------------------------------------------
// Fases
// ---------------------------------------------------------------------------
export const PHASES: readonly Phase[] = ['cola', 'corte', 'confeccion', 'estampado', 'listo', 'hecho'];
/** Columnas del tablero, en el orden del canvas. «Hecho» no tiene columna: sale del tablero. */
export const BOARD: readonly Phase[] = ['cola', 'corte', 'confeccion', 'estampado', 'listo'];
export const MOVE_PHASES = PHASES;

export const PHASE_LABEL: Record<Phase, string> = {
  cola: 'En cola', corte: 'Corte y patronaje', confeccion: 'Confección', estampado: 'Estampado', listo: 'Listo para enviar', hecho: 'Hecho',
};

export type WorkMoveError = 'invalid_phase' | 'work_done' | 'ready_first';

/**
 * ¿Se puede pasar de `from` a `to`? Entre «en cola» y «listo» se va adelante o
 * atrás libremente (no todas las piezas pasan por corte o estampado, y a veces
 * hay que repetir). «Hecho» solo desde «listo» y es final.
 */
export function canMoveWork(from: Phase, to: Phase): { ok: true } | { ok: false; error: WorkMoveError } {
  if (!PHASES.includes(to)) return { ok: false, error: 'invalid_phase' };
  if (from === to) return { ok: true };
  if (from === 'hecho') return { ok: false, error: 'work_done' };
  if (to === 'hecho' && from !== 'listo') return { ok: false, error: 'ready_first' };
  return { ok: true };
}

export function nextPhase(p: Phase): Phase | null {
  const i = PHASES.indexOf(p);
  return i >= 0 && i < PHASES.length - 1 ? PHASES[i + 1]! : null;
}

/** Spec general («Roles»): el Taller es del dueño y del taller. La tienda no lo ve. */
export const canWriteWorkshop = (r: Role) => r === 'dueno' || r === 'taller';

export const workCode = (n: number) => `OT-${String(n).padStart(3, '0')}`;

// ---------------------------------------------------------------------------
// Urgencia (por fecha, en días de Madrid)
// ---------------------------------------------------------------------------
/** Con 2 días o menos: urgente si ni ha empezado, «va justo» si ya está en marcha. */
export const URGENT_DAYS = 2;

export type Urgency = 'urgente' | 'justo' | 'empaquetar';
export const URGENCY_CHIP: Record<Urgency, { label: string; cls: string }> = {
  urgente: { label: 'Urgente', cls: 'is-hot' }, justo: { label: 'Va justo', cls: 'is-warn' }, empaquetar: { label: 'Empaquetar', cls: 'is-ok' },
};

const dayNumber = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return Date.UTC(y!, m! - 1, d!) / 86_400_000; };
export const madridToday = (now: Date) => { const t = madrid(now); return `${t.year}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}`; };
export const daysUntil = (date: string, now: Date) => dayNumber(date) - dayNumber(madridToday(now));

export function urgency(o: Pick<WorkOrder, 'phase' | 'due_date'>, now: Date): Urgency | null {
  if (o.phase === 'hecho') return null;
  if (o.phase === 'listo') return 'empaquetar';
  if (!o.due_date) return null;
  const d = daysUntil(o.due_date, now);
  if (d <= 0) return 'urgente';
  if (d <= URGENT_DAYS) return o.phase === 'cola' ? 'urgente' : 'justo';
  return null;
}

// ---------------------------------------------------------------------------
// Carga de la semana
// ---------------------------------------------------------------------------
/** Capacidad semanal por defecto (40 h) si Ajustes no la da (settings.workshop_week_minutes). */
export const WEEK_CAPACITY_MINUTES = 40 * 60;
/** Reparto del canvas: 7 h de lunes a viernes y 5 h el sábado (suma 40). */
export const DAY_SHARE = [7, 7, 7, 7, 7, 5] as const;
/** Un día con 8 h o más lleva ▲ (canvas: «Mié · 8 h ▲»). */
export const DAY_ALERT_MINUTES = 8 * 60;

const DAY_SHORT = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const DAY_LONG = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const dec = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',');
/** Horas con un decimal como mucho: «6 h», «1,5 h». */
export const hrs = (minutes: number) => `${dec(minutes / 60)} h`;
/** Duración de un fichaje: «45 min», «1 h 30 min», «2 h». */
export function duration(minutes: number): string {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Horas de una tarjeta: «4 h» previstas; con fichajes, «1,5 / 4 h»; sin nada, «—» (como el canvas). */
export function hoursText(o: Pick<WorkOrder, 'planned_minutes' | 'logged_minutes'>): string {
  if (!o.logged_minutes) return o.planned_minutes ? hrs(o.planned_minutes) : '—';
  return `${dec(o.logged_minutes / 60)} / ${o.planned_minutes ? hrs(o.planned_minutes) : '— h'}`;
}

export type Bar = { date: string; label: string; aria: string; pct: number; over: boolean; capacity: number; planned: number; logged: number };

export function loadBars(days: WorkDay[], capacity: number): Bar[] {
  const total = DAY_SHARE.reduce((a, b) => a + b, 0);
  return days.slice(0, 6).map((d, i) => {
    const cap = Math.round((capacity * DAY_SHARE[i]!) / total);
    const over = d.planned_minutes >= DAY_ALERT_MINUTES;
    const label = `${DAY_SHORT[i]} · ${d.planned_minutes ? hrs(d.planned_minutes) : 'libre'}${over ? ' ▲' : ''}`;
    const aria = `${DAY_LONG[i]} ${dec(d.planned_minutes / 60)} de ${dec(cap / 60)} horas${d.logged_minutes ? `, ${hrs(d.logged_minutes)} fichadas` : ''}`;
    return { date: d.date, label, aria, pct: cap ? Math.min(100, Math.round((d.planned_minutes / cap) * 100)) : 0, over, capacity: cap, planned: d.planned_minutes, logged: d.logged_minutes };
  });
}

/** «14–19 dic» (lunes a sábado); si cambia de mes, «28 dic – 2 ene». */
export function weekTitle(monday: string): string {
  const [y, m, d] = monday.split('-').map(Number);
  const sat = new Date(Date.UTC(y!, m! - 1, d! + 5));
  const m2 = sat.getUTCMonth() + 1;
  return m2 === m ? `${d}–${sat.getUTCDate()} ${MONTHS[m! - 1]}` : `${d} ${MONTHS[m! - 1]} – ${sat.getUTCDate()} ${MONTHS[m2 - 1]}`;
}

export type WorkshopSummary = { queued: number; plannedMinutes: number; materialsToOrder: number };

/** «Taller esta semana» en Inicio: órdenes por hacer (sin llegar a «listo»), horas previstas de la semana y material por pedir. */
export function workshopSummary(w: Pick<Workshop, 'orders' | 'days' | 'materials_to_order'>): WorkshopSummary {
  return {
    queued: w.orders.filter((o) => o.phase !== 'listo' && o.phase !== 'hecho').length,
    plannedMinutes: w.days.reduce((a, d) => a + d.planned_minutes, 0),
    materialsToOrder: w.materials_to_order,
  };
}

// ---------------------------------------------------------------------------
// Origen
// ---------------------------------------------------------------------------
export function originLabel(o: Pick<WorkOrder, 'origin' | 'order' | 'custom' | 'product'>): string {
  if (o.origin === 'pedido') return o.order ? `Pedido #${o.order.number}` : 'Pedido';
  if (o.origin === 'custom') return o.custom ? `Custom ${customCode(o.custom.number)}` : 'Custom';
  const p = o.product;
  if (p?.drop_number) return `Drop ${p.drop_number} · reposición`;
  return p?.variant_label ? `Reposición · ${p.variant_label}` : 'Reposición';
}

/** A dónde lleva el origen, si quien mira puede ver esa sección. */
export function originHref(o: Pick<WorkOrder, 'origin' | 'order' | 'custom' | 'product'>, can: { pedidos: boolean; customs: boolean; market: boolean }): string | null {
  if (o.origin === 'pedido' && o.order && can.pedidos) return `/panel/pedidos/${o.order.number}`;
  if (o.origin === 'custom' && o.custom && can.customs) return `/panel/customs/${o.custom.id}`;
  if (o.origin === 'reposicion' && o.product?.slug && can.market) return `/panel/market/${o.product.slug}`;
  return null;
}

export const titleWithQty = (o: Pick<WorkOrder, 'title' | 'quantity'>) => (o.quantity > 1 ? `${o.title} × ${o.quantity}` : o.title);

// ---------------------------------------------------------------------------
// Materiales
// ---------------------------------------------------------------------------
/** Pedir cuando queda menos del mínimo. */
export const materialStatus = (m: Pick<Material, 'stock' | 'min_stock'>): 'pedir' | 'bien' => (Number(m.stock) < Number(m.min_stock) ? 'pedir' : 'bien');

export function materialChip(m: Pick<Material, 'stock' | 'min_stock'>): { label: string; cls: string } {
  if (materialStatus(m) === 'bien') return { label: 'Bien', cls: 'is-ok' };
  return { label: 'Pedir', cls: Number(m.stock) <= 0 ? 'is-hot' : 'is-warn' };
}

const num = (n: number) => String(Math.round(Number(n) * 100) / 100).replace('.', ',');
/** «4 m», «0,4 l»; las unidades sueltas, sin sufijo («220»). */
export const qty = (n: number, unit: Unit) => (unit === 'ud' ? num(n) : `${num(n)} ${unit}`);

export const SUPPLIER_TODO = '[Proveedor]';

/** «Pedir lo marcado»: lista de lo que está en «Pedir», por proveedor, para copiar o imprimir. No se envía nada. */
export function orderListText(materials: Material[], dayLabel: string): string {
  const due = materials.filter((m) => m.active && materialStatus(m) === 'pedir');
  const head = `Material por pedir · SOAPBRXND · ${dayLabel}`;
  if (!due.length) return `${head}\n\nNada por pedir: todo está por encima del mínimo.`;
  const bySupplier = new Map<string, Material[]>();
  for (const m of due) {
    const k = m.supplier?.trim() || SUPPLIER_TODO;
    bySupplier.set(k, [...(bySupplier.get(k) ?? []), m]);
  }
  const blocks = [...bySupplier.entries()].map(([s, list]) => [s, ...list.map((m) =>
    `- ${m.name}: al menos ${qty(Math.round((Number(m.min_stock) - Number(m.stock)) * 100) / 100, m.unit)} (quedan ${qty(m.stock, m.unit)}; mínimo ${qty(m.min_stock, m.unit)})`)].join('\n'));
  return [head, ...blocks].join('\n\n');
}

export const shortDay = (iso: string) => { const [, m, d] = iso.slice(0, 10).split('-').map(Number); return `${d} ${MONTHS[m! - 1]}`; };
