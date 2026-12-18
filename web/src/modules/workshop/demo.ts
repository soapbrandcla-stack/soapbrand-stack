/*
 * Taller de EJEMPLO del panel (diseño «Back-office y CRM», pantalla 11,
 * Taller.dc.html; «Taller esta semana» de Inicio.dc.html). Solo en modo demo,
 * sin Supabase: nada se guarda.
 * Tarjetas, fases, fechas, horas, carga por día y materiales salen del canvas.
 * Diferencias obligadas, apuntadas en el diseño del panel:
 *   - la semana del canvas («15–20 dic», lunes a sábado) cae en 2026 del 14 al 19;
 *   - «Chaqueta pintada a mano» es CU-016 en el canvas del Taller, pero el CRM de
 *     ejemplo la tiene como CU-019 (cu-chaqueta): se enlaza al encargo que existe;
 *   - el canvas no da fichajes, personas asignadas, notas ni proveedores: van
 *     vacíos o como «[Proveedor]», sin inventar.
 * La fecha de «hoy» va fija (como los drops de ejemplo), para que la urgencia
 * salga como en el canvas y la demo no caduque.
 */
import { demoCustom } from '@/modules/crm/demo';
import { DEMO_NOW } from '@/modules/drops/demo';
import { demoMarket } from '@/modules/market/demo';
import { demoOrders } from '@/modules/orders/demo';
import type { MaterialsList, WorkOrder, WorkOrderDetail, Workshop, WorkshopOptions, WorkshopSummary } from './domain';

export const DEMO_TODAY = DEMO_NOW;
const AT = '2026-12-14T09:00:00Z';

type Row = [title: string, qty: number, phase: WorkOrder['phase'], due: string, hours: number, origin: Pick<WorkOrder, 'origin' | 'order' | 'custom' | 'product'>];
const gira = (item: string | null) => ({ origin: 'custom' as const, order: null, product: null, custom: { id: 'cu-gira', number: 14, item_id: null, item_name: item } });
const drop02 = (name: string, slug: string) => ({ origin: 'reposicion' as const, order: null, custom: null, product: { id: `p-${slug || 'todo'}`, slug, name, drop_number: '02', variant_label: null } });
const pedido = (id: string, number: number) => ({ origin: 'pedido' as const, custom: null, product: null, order: { id, number } });

const ROWS: Row[] = [
  ['Pañuelo bordado', 1, 'cola', '2026-12-18', 4, gira('Pañuelo bordado')],
  // El Market de ejemplo no tiene esta hoodie: sin enlace.
  ['Hoodie Sweet Temptation', 6, 'cola', '2026-12-19', 12, drop02('Hoodie Sweet Temptation', '')],
  ['Bolso Sweet Temptation', 1, 'corte', '2026-12-19', 3, drop02('Bolso Sweet Temptation', 'bolso-sweet-temptation')],
  ['Chaqueta pintada a mano', 1, 'confeccion', '2027-01-08', 6, { origin: 'custom', order: null, product: null, custom: { id: 'cu-chaqueta', number: 19, item_id: null, item_name: null } }],
  ['Camiseta estampada', 2, 'estampado', '2026-12-17', 2, gira('Camiseta estampada × 2')],
  ['Hoodie Organic Fusion · M', 1, 'listo', '2026-12-16', 0, pedido('o-1045', 1045)],
  ['Camiseta Sweet Temptation · L', 1, 'listo', '2026-12-16', 0, pedido('o-1044', 1044)],
];

const ORDERS: WorkOrder[] = ROWS.map(([title, quantity, phase, due_date, hours, origin], i) => ({
  id: `ot-${i + 1}`, number: i + 1, title, quantity, phase, due_date, planned_minutes: hours * 60, logged_minutes: 0,
  assigned_to: null, assigned_name: null, open_timer: false, phase_changed_at: AT, created_at: AT, updated_at: AT, ...origin,
}));

/** Carga por día del canvas (lunes a sábado): 6, 7, 8, 5, 5 y 0 h. */
const DAYS = [6, 7, 8, 5, 5, 0].map((h, i) => ({ date: `2026-12-${String(14 + i).padStart(2, '0')}`, planned_minutes: h * 60, logged_minutes: 0 }));

export const demoWorkshop = (): Workshop => ({
  today: '2026-12-16', week_start: '2026-12-14', capacity_minutes: 40 * 60,
  days: structuredClone(DAYS), orders: structuredClone(ORDERS), materials_to_order: 2, my_timer: null,
});

export function demoWorkOrder(id: string): WorkOrderDetail | null {
  const o = ORDERS.find((x) => x.id === id);
  return o ? { ...structuredClone(o), notes: '', entries: [], events: [], my_timer: null } : null;
}

/** «Taller esta semana» de Inicio.dc.html: 6 piezas en cola, 31 h previstas y 2 materiales por pedir. */
export const demoSummary = (): WorkshopSummary => ({ queued: 6, plannedMinutes: 31 * 60, materialsToOrder: 2 });

export const demoMaterials = (): MaterialsList => ({
  materials: [
    { id: 'm-algodon', name: 'Algodón orgánico 300 g · negro', unit: 'm', stock: 4, min_stock: 10, supplier: null, active: true, updated_at: AT },
    { id: 'm-tinta', name: 'Tinta serigrafía · rojo', unit: 'l', stock: 0.4, min_stock: 1, supplier: null, active: true, updated_at: AT },
    { id: 'm-etiquetas', name: 'Etiquetas tejidas SOAPBRXND', unit: 'ud', stock: 220, min_stock: 100, supplier: null, active: true, updated_at: AT },
  ],
  movements: [],
});

/** Lo que se puede elegir al abrir una orden: pedidos por preparar, customs en marcha, piezas del Market. */
export function demoOptions(): WorkshopOptions {
  const orders = demoOrders().orders.filter((o) => ['paid', 'preparing', 'needs_attention'].includes(o.status))
    .map((o) => ({ id: o.id, number: o.number, label: o.lines.map((l) => l.product_name + (l.variant_label ? ` · ${l.variant_label}` : '')).join(', ') }));
  const customs = ['cu-gira', 'cu-chaqueta'].map((id) => demoCustom(id, new Date(DEMO_TODAY))!).map((c) => ({
    id: c.id, number: c.number, due_date: c.due_date, items: c.items.map((it, i) => ({ id: `${c.id}-pieza-${i + 1}`, name: it.name })),
  }));
  const products = demoMarket().pieces.map((p) => ({ id: p.id, name: p.name, variants: p.variants.map((v) => ({ id: v.id, label: v.label })) }));
  return { orders, customs, products, staff: [{ id: 's-albert', name: 'Albert' }] };
}
