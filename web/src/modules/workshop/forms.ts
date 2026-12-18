/* Formularios del Taller → datos para las funciones admin_work_order_save, admin_time_log y admin_material_*. Puro y probado. */
import { madridLocalToIso } from '@/modules/drops/domain';
import { madridToday, UNITS, type Origin, type Unit } from './domain';

const line = (f: FormData, k: string, max: number) => String(f.get(k) ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const block = (f: FormData, k: string, max: number) => String(f.get(k) ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export type FormResult<T> = { ok: true; data: T } | { ok: false; error: string };

/** «2», «2,5» o «2.5» (como mucho 2 decimales). null si no se entiende. */
export function decimal(raw: string): number | null {
  const v = raw.replace(/\s/g, '').replace(',', '.');
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(v)) return null;
  return Number(v);
}

type Common = { title: string; quantity: number; due_date: string | null; planned_minutes: number; assigned_to: string | null; notes: string };
export type WorkOrderData = Common & (
  | { origin: Extract<Origin, 'pedido'>; order_id: string }
  | { origin: Extract<Origin, 'custom'>; custom_id: string; custom_item_id: string | null }
  | { origin: Extract<Origin, 'reposicion'>; product_id: string; variant_id: string | null }
);

/**
 * Orden de trabajo. Al crearla, el origen llega en un solo campo («pedido:<id>»,
 * «custom:<id>[:<pieza>]», «reposicion:<pieza>[:<talla>]»): un desplegable sin JS.
 * Al editar, el origen no cambia (no se lee) y el título es obligatorio; al
 * crear, vacío = el de la pieza o el pedido (lo pone la base).
 */
export function readWorkOrder(f: FormData, creating: true): FormResult<WorkOrderData>;
export function readWorkOrder(f: FormData, creating: false): FormResult<Common>;
export function readWorkOrder(f: FormData, creating: boolean): FormResult<WorkOrderData | Common> {
  let origin: Record<string, unknown> = {};
  if (creating) {
    const [kind, a = '', b = ''] = line(f, 'origen', 120).split(':');
    if (!UUID.test(a) || (b && !UUID.test(b))) return { ok: false, error: 'invalid_origin' };
    if (kind === 'pedido' && !b) origin = { origin: 'pedido', order_id: a };
    else if (kind === 'custom') origin = { origin: 'custom', custom_id: a, custom_item_id: b || null };
    else if (kind === 'reposicion') origin = { origin: 'reposicion', product_id: a, variant_id: b || null };
    else return { ok: false, error: 'invalid_origin' };
  }
  const title = line(f, 'titulo', 160);
  if (!creating && !title) return { ok: false, error: 'invalid_work_order' };
  const quantity = Number(line(f, 'cantidad', 4));
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) return { ok: false, error: 'invalid_work_order' };
  const fecha = line(f, 'fecha', 10);
  if (fecha && !DATE.test(fecha)) return { ok: false, error: 'invalid_date' };
  const h = line(f, 'horas', 10);
  const hours = h ? decimal(h) : 0;
  if (hours == null || hours > 999) return { ok: false, error: 'invalid_work_order' };
  const who = line(f, 'asignada', 36);
  if (who && !UUID.test(who)) return { ok: false, error: 'unknown_staff' };
  return { ok: true, data: { ...origin, title, quantity, due_date: fecha || null, planned_minutes: Math.round(hours * 60), assigned_to: who || null, notes: block(f, 'notas', 4000) } as WorkOrderData | Common };
}

export type TimeLogData = { action: 'start' | 'stop' | 'add'; minutes: number | null; note: string | null; started_at: string | null };
const ACTIONS: Record<string, TimeLogData['action']> = { empezar: 'start', terminar: 'stop', apuntar: 'add' };
/** Un fichaje a mano no pasa de 16 h (lo mismo que la base). */
export const MAX_ENTRY_MINUTES = 960;

/**
 * Fichar: empezar, terminar (con nota y, si se olvidó parar, los minutos de
 * verdad) o apuntar minutos a mano. A mano, otro día = a las 9:00 de Madrid de ese día.
 */
export function readTimeLog(f: FormData, now: Date = new Date()): FormResult<TimeLogData> {
  const action = ACTIONS[line(f, 'accion', 20)];
  if (!action) return { ok: false, error: 'invalid_time' };
  const raw = line(f, 'minutos', 5);
  const minutes = raw ? Number(raw) : null;
  if (minutes != null && (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_ENTRY_MINUTES)) return { ok: false, error: 'invalid_time' };
  if (action === 'add' && minutes == null) return { ok: false, error: 'invalid_time' };
  const note = block(f, 'nota', 500) || null;
  let started_at: string | null = null;
  const dia = line(f, 'dia', 10);
  if (action === 'add' && dia) {
    const today = madridToday(now);
    if (!DATE.test(dia) || dia > today) return { ok: false, error: 'invalid_time' };
    if (dia < today) {
      const iso = madridLocalToIso(`${dia}T09:00`);
      if (!iso || iso === 'invalid') return { ok: false, error: 'invalid_time' };
      started_at = iso;
    }
  }
  return { ok: true, data: { action, minutes: action === 'start' ? null : minutes, note: action === 'start' ? null : note, started_at } };
}

export type MaterialData = { name: string; unit: Unit; min_stock: number; supplier: string | null } & ({ stock: number } | { active: boolean });

/** Alta (con el stock de partida) o edición (con «sigue en la lista»). */
export function readMaterial(f: FormData, creating: boolean): FormResult<MaterialData> {
  const name = line(f, 'nombre', 121);
  const unit = line(f, 'unidad', 4) as Unit;
  const min = line(f, 'minimo', 12);
  const min_stock = min ? decimal(min) : 0;
  if (!name || name.length > 120 || !UNITS.includes(unit) || min_stock == null) return { ok: false, error: 'invalid_material' };
  const supplier = line(f, 'proveedor', 120) || null;
  if (creating) {
    const s = line(f, 'stock', 12);
    const stock = s ? decimal(s) : 0;
    if (stock == null) return { ok: false, error: 'invalid_material' };
    return { ok: true, data: { name, unit, min_stock, supplier, stock } };
  }
  return { ok: true, data: { name, unit, min_stock, supplier, active: line(f, 'activo', 1) !== '0' } };
}

export type AdjustData = { mode: 'add' | 'remove' | 'set'; value: number; reason: string };
const MODES: Record<string, AdjustData['mode']> = { sumar: 'add', restar: 'remove', fijar: 'set' };

/** Ajuste de material: suma, resta o deja en un valor, con motivo (3–200). */
export function readAdjust(f: FormData): FormResult<AdjustData> {
  const mode = MODES[line(f, 'modo', 10)];
  const value = decimal(line(f, 'cantidad', 12));
  if (!mode || value == null || (mode !== 'set' && value <= 0)) return { ok: false, error: 'invalid_adjust' };
  const reason = line(f, 'motivo', 201);
  if (reason.length < 3 || reason.length > 200) return { ok: false, error: 'adjust_reason' };
  return { ok: true, data: { mode, value, reason } };
}
