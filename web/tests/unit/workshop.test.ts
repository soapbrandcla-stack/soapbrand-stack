import { describe, expect, it } from 'vitest';
import {
  BOARD, canMoveWork, canWriteWorkshop, DAY_ALERT_MINUTES, daysUntil, duration, hoursText, hrs, loadBars, materialChip, materialStatus, MOVE_PHASES, nextPhase,
  orderListText, originLabel, PHASE_LABEL, PHASES, qty, urgency, URGENCY_CHIP, weekTitle, WEEK_CAPACITY_MINUTES, workCode, workshopSummary,
  type Material, type Phase, type WorkOrder,
} from '@/modules/workshop/domain';
import { readAdjust, readMaterial, readTimeLog, readWorkOrder } from '@/modules/workshop/forms';
import { demoMaterials, demoWorkOrder, demoWorkshop, DEMO_TODAY, demoSummary } from '@/modules/workshop/demo';
import { errorCode } from '@/modules/crm/errors';

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const NOW = new Date('2026-12-16T12:00:00Z'); // miércoles 16 dic, como la demo
const W = (o: Partial<WorkOrder> = {}): WorkOrder => ({
  id: 'w', number: 1, origin: 'custom', title: 'Pañuelo bordado', quantity: 1, phase: 'cola', due_date: '2026-12-18', planned_minutes: 240,
  logged_minutes: 0, assigned_to: null, assigned_name: null, order: null, custom: { id: 'cu', number: 14, item_id: null, item_name: null },
  product: null, open_timer: false, phase_changed_at: NOW.toISOString(), created_at: NOW.toISOString(), updated_at: NOW.toISOString(), ...o,
});
const UUID = '8f1d3c52-7a4b-4c1e-9d2a-1b2c3d4e5f60';
const UUID2 = '0b6e2d1a-3c4d-4e5f-8a9b-0c1d2e3f4a5b';

describe('fases de una orden de trabajo (mismas reglas que private.work_move_error)', () => {
  it('columnas del tablero en el orden del canvas', () => {
    expect(BOARD.map((c) => PHASE_LABEL[c])).toEqual(['En cola', 'Corte y patronaje', 'Confección', 'Estampado', 'Listo para enviar']);
    expect(PHASES).toEqual(['cola', 'corte', 'confeccion', 'estampado', 'listo', 'hecho']);
  });
  it('adelante y atrás libre entre cola y listo; a «hecho» solo desde listo; hecho es final', () => {
    expect(canMoveWork('cola', 'cola')).toEqual({ ok: true });
    expect(canMoveWork('cola', 'estampado')).toEqual({ ok: true });
    expect(canMoveWork('estampado', 'corte')).toEqual({ ok: true });
    expect(canMoveWork('confeccion', 'hecho')).toEqual({ ok: false, error: 'ready_first' });
    expect(canMoveWork('listo', 'hecho')).toEqual({ ok: true });
    expect(canMoveWork('hecho', 'listo')).toEqual({ ok: false, error: 'work_done' });
    expect(canMoveWork('hecho', 'hecho')).toEqual({ ok: true });
    expect(canMoveWork('cola', 'nada' as Phase)).toEqual({ ok: false, error: 'invalid_phase' });
  });
  it('siguiente paso natural', () => {
    expect(nextPhase('cola')).toBe('corte');
    expect(nextPhase('listo')).toBe('hecho');
    expect(nextPhase('hecho')).toBeNull();
    expect(MOVE_PHASES).toContain('hecho');
  });
  it('escriben dueño y taller; la tienda no (spec general: Taller = dueño y taller)', () => {
    expect(canWriteWorkshop('dueno')).toBe(true);
    expect(canWriteWorkshop('taller')).toBe(true);
    expect(canWriteWorkshop('tienda')).toBe(false);
  });
});

describe('urgencia por fecha (hora de Madrid)', () => {
  it('días hasta la fecha objetivo', () => {
    expect(daysUntil('2026-12-16', NOW)).toBe(0);
    expect(daysUntil('2026-12-18', NOW)).toBe(2);
    expect(daysUntil('2026-12-15', NOW)).toBe(-1);
    // 23:30 en Madrid del 16 sigue siendo el 16.
    expect(daysUntil('2026-12-17', new Date('2026-12-16T22:30:00Z'))).toBe(1);
  });
  it('los datos del canvas dan los chips del canvas', () => {
    expect(urgency(W({ phase: 'cola', due_date: '2026-12-18' }), NOW)).toBe('urgente'); // Pañuelo bordado
    expect(urgency(W({ phase: 'cola', due_date: '2026-12-19' }), NOW)).toBeNull(); // Hoodie × 6
    expect(urgency(W({ phase: 'corte', due_date: '2026-12-19' }), NOW)).toBeNull(); // Bolso
    expect(urgency(W({ phase: 'estampado', due_date: '2026-12-17' }), NOW)).toBe('justo'); // Camiseta × 2
    expect(urgency(W({ phase: 'listo', due_date: '2026-12-16' }), NOW)).toBe('empaquetar');
    expect(URGENCY_CHIP.urgente).toEqual({ label: 'Urgente', cls: 'is-hot' });
    expect(URGENCY_CHIP.justo).toEqual({ label: 'Va justo', cls: 'is-warn' });
  });
  it('vencida o para hoy y sin terminar: urgente; sin fecha o hecha: nada', () => {
    expect(urgency(W({ phase: 'confeccion', due_date: '2026-12-15' }), NOW)).toBe('urgente');
    expect(urgency(W({ phase: 'estampado', due_date: '2026-12-16' }), NOW)).toBe('urgente');
    expect(urgency(W({ due_date: null }), NOW)).toBeNull();
    expect(urgency(W({ phase: 'hecho', due_date: '2026-12-01' }), NOW)).toBeNull();
  });
});

describe('carga de la semana', () => {
  const days = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19']
    .map((date, i) => ({ date, planned_minutes: [6, 7, 8, 5, 5, 0][i]! * 60, logged_minutes: i === 0 ? 270 : 0 }));
  it('barras del canvas: 7 h por día laborable, 5 h el sábado (40 h), ▲ a partir de 8 h', () => {
    const b = loadBars(days, WEEK_CAPACITY_MINUTES);
    expect(WEEK_CAPACITY_MINUTES).toBe(2400);
    expect(DAY_ALERT_MINUTES).toBe(480);
    expect(b.map((x) => x.label)).toEqual(['Lun · 6 h', 'Mar · 7 h', 'Mié · 8 h ▲', 'Jue · 5 h', 'Vie · 5 h', 'Sáb · libre']);
    expect(b.map((x) => x.pct)).toEqual([86, 100, 100, 71, 71, 0]);
    expect(b.map((x) => x.over)).toEqual([false, false, true, false, false, false]);
    expect(b[0]!.capacity).toBe(420);
    expect(b[5]!.capacity).toBe(300);
    expect(b[0]!.aria).toBe('lunes 6 de 7 horas, 4,5 h fichadas');
    expect(b[5]!.aria).toBe('sábado 0 de 5 horas');
  });
  it('título y total', () => {
    expect(weekTitle('2026-12-14')).toBe('14–19 dic');
    expect(weekTitle('2026-12-28')).toBe('28 dic – 2 ene');
  });
  it('horas', () => {
    expect(hrs(360)).toBe('6 h');
    expect(hrs(90)).toBe('1,5 h');
    expect(hrs(0)).toBe('0 h');
    expect(duration(45)).toBe('45 min');
    expect(duration(90)).toBe('1 h 30 min');
    expect(duration(120)).toBe('2 h');
  });
  it('resumen para Inicio: piezas por hacer, horas de la semana y material por pedir', () => {
    const s = workshopSummary({ ...demoWorkshop(), days });
    expect(s.plannedMinutes).toBe(31 * 60);
    expect(s.queued).toBe(5);
    expect(s.materialsToOrder).toBe(2);
  });
});

describe('horas de una tarjeta', () => {
  it('previstas; con fichajes, fichadas / previstas; sin nada, una raya como el canvas', () => {
    expect(hoursText({ planned_minutes: 240, logged_minutes: 0 })).toBe('4 h');
    expect(hoursText({ planned_minutes: 240, logged_minutes: 90 })).toBe('1,5 / 4 h');
    expect(hoursText({ planned_minutes: 0, logged_minutes: 0 })).toBe('—');
    expect(hoursText({ planned_minutes: 0, logged_minutes: 30 })).toBe('0,5 / — h');
  });
});

describe('origen de una orden', () => {
  it('pedido, custom y reposición', () => {
    expect(originLabel(W({ origin: 'pedido', custom: null, order: { id: 'o', number: 1045 } }))).toBe('Pedido #1045');
    expect(originLabel(W())).toBe('Custom CU-014');
    expect(originLabel(W({ origin: 'reposicion', custom: null, product: { id: 'p', slug: 'x', name: 'Hoodie', drop_number: '02', variant_label: null } }))).toBe('Drop 02 · reposición');
    expect(originLabel(W({ origin: 'reposicion', custom: null, product: { id: 'p', slug: 'x', name: 'Hoodie', drop_number: null, variant_label: 'M' } }))).toBe('Reposición · M');
    expect(workCode(7)).toBe('OT-007');
  });
});

describe('materiales (mismas reglas que private.material_status)', () => {
  const M = (o: Partial<Material>): Material => ({ id: 'm', name: 'Tinta', unit: 'l', stock: 1, min_stock: 1, supplier: null, active: true, updated_at: '', ...o });
  it('Pedir por debajo del mínimo; en neón si no queda nada', () => {
    expect(materialStatus({ stock: 4, min_stock: 10 })).toBe('pedir');
    expect(materialStatus({ stock: 10, min_stock: 10 })).toBe('bien');
    expect(materialStatus({ stock: 220, min_stock: 100 })).toBe('bien');
    expect(materialStatus({ stock: 0, min_stock: 0 })).toBe('bien');
    expect(materialChip(M({ stock: 0.4 }))).toEqual({ label: 'Pedir', cls: 'is-warn' });
    expect(materialChip(M({ stock: 0 }))).toEqual({ label: 'Pedir', cls: 'is-hot' });
    expect(materialChip(M({ stock: 3 }))).toEqual({ label: 'Bien', cls: 'is-ok' });
  });
  it('cantidades con su unidad (las unidades sueltas, sin sufijo)', () => {
    expect(qty(4, 'm')).toBe('4 m');
    expect(qty(0.4, 'l')).toBe('0,4 l');
    expect(qty(220, 'ud')).toBe('220');
    expect(qty(1.25, 'kg')).toBe('1,25 kg');
  });
  it('«Pedir lo marcado» no envía nada: arma una lista por proveedor para copiar o imprimir', () => {
    const t = orderListText(demoMaterials().materials, '16 dic');
    expect(t).toContain('Material por pedir · SOAPBRXND · 16 dic');
    expect(t).toContain('[Proveedor]');
    expect(t).toContain('- Algodón orgánico 300 g · negro: al menos 6 m (quedan 4 m; mínimo 10 m)');
    expect(t).toContain('- Tinta serigrafía · rojo: al menos 0,6 l (quedan 0,4 l; mínimo 1 l)');
    expect(t).not.toContain('Etiquetas');
    expect(orderListText([], '16 dic')).toContain('Nada por pedir');
  });
});

describe('formularios del taller', () => {
  it('orden nueva: origen codificado, cantidad, fecha, horas y notas', () => {
    const r = readWorkOrder(form({ origen: `custom:${UUID}:${UUID2}`, titulo: ' Pañuelo  bordado ', cantidad: '2', fecha: '2026-12-18', horas: '4,5', asignada: '', notas: 'Hilo rojo' }), true);
    expect(r).toEqual({ ok: true, data: { origin: 'custom', custom_id: UUID, custom_item_id: UUID2, title: 'Pañuelo bordado', quantity: 2, due_date: '2026-12-18', planned_minutes: 270, assigned_to: null, notes: 'Hilo rojo' } });
    const p = readWorkOrder(form({ origen: `pedido:${UUID}`, cantidad: '1', horas: '' }), true);
    expect(p.ok && p.data).toMatchObject({ origin: 'pedido', order_id: UUID, title: '', planned_minutes: 0, due_date: null });
    const v = readWorkOrder(form({ origen: `reposicion:${UUID}:${UUID2}`, cantidad: '6', horas: '12' }), true);
    expect(v.ok && v.data).toMatchObject({ origin: 'reposicion', product_id: UUID, variant_id: UUID2, quantity: 6, planned_minutes: 720 });
  });
  it('orden: errores claros', () => {
    expect(readWorkOrder(form({ origen: 'pedido:nope', cantidad: '1' }), true)).toEqual({ ok: false, error: 'invalid_origin' });
    expect(readWorkOrder(form({ origen: `pedido:${UUID}`, cantidad: '0' }), true)).toEqual({ ok: false, error: 'invalid_work_order' });
    expect(readWorkOrder(form({ origen: `pedido:${UUID}`, cantidad: '1', horas: 'mucho' }), true)).toEqual({ ok: false, error: 'invalid_work_order' });
    expect(readWorkOrder(form({ origen: `pedido:${UUID}`, cantidad: '1', fecha: '18/12' }), true)).toEqual({ ok: false, error: 'invalid_date' });
    expect(readWorkOrder(form({ origen: `pedido:${UUID}`, cantidad: '1', asignada: 'yo' }), true)).toEqual({ ok: false, error: 'unknown_staff' });
    // Editar no cambia el origen: no se lee.
    const e = readWorkOrder(form({ titulo: 'Otra', cantidad: '3' }), false);
    expect(e.ok && e.data).toEqual({ title: 'Otra', quantity: 3, due_date: null, planned_minutes: 0, assigned_to: null, notes: '' });
    expect(readWorkOrder(form({ titulo: '', cantidad: '3' }), false)).toEqual({ ok: false, error: 'invalid_work_order' });
  });
  it('fichar: empezar, terminar o apuntar minutos', () => {
    expect(readTimeLog(form({ accion: 'empezar' }), NOW)).toEqual({ ok: true, data: { action: 'start', minutes: null, note: null, started_at: null } });
    expect(readTimeLog(form({ accion: 'terminar', nota: ' bordado ' }), NOW)).toEqual({ ok: true, data: { action: 'stop', minutes: null, note: 'bordado', started_at: null } });
    expect(readTimeLog(form({ accion: 'apuntar', minutos: '90' }), NOW)).toEqual({ ok: true, data: { action: 'add', minutes: 90, note: null, started_at: null } });
    // Otro día: a las 9:00 de Madrid de ese día.
    expect(readTimeLog(form({ accion: 'apuntar', minutos: '30', dia: '2026-12-15' }), NOW)).toEqual({ ok: true, data: { action: 'add', minutes: 30, note: null, started_at: '2026-12-15T08:00:00.000Z' } });
    expect(readTimeLog(form({ accion: 'apuntar', minutos: '0' }), NOW)).toEqual({ ok: false, error: 'invalid_time' });
    expect(readTimeLog(form({ accion: 'apuntar', minutos: '961' }), NOW)).toEqual({ ok: false, error: 'invalid_time' });
    expect(readTimeLog(form({ accion: 'apuntar', minutos: '30', dia: '2026-12-17' }), NOW)).toEqual({ ok: false, error: 'invalid_time' });
    expect(readTimeLog(form({ accion: 'bailar' }), NOW)).toEqual({ ok: false, error: 'invalid_time' });
  });
  it('material y ajuste', () => {
    expect(readMaterial(form({ nombre: 'Tinta serigrafía · rojo', unidad: 'l', minimo: '1', proveedor: '', stock: '0,4' }), true))
      .toEqual({ ok: true, data: { name: 'Tinta serigrafía · rojo', unit: 'l', min_stock: 1, supplier: null, stock: 0.4 } });
    expect(readMaterial(form({ nombre: 'X', unidad: 'l', minimo: '1', activo: '0' }), false))
      .toEqual({ ok: true, data: { name: 'X', unit: 'l', min_stock: 1, supplier: null, active: false } });
    expect(readMaterial(form({ nombre: '', unidad: 'l', minimo: '1' }), true)).toEqual({ ok: false, error: 'invalid_material' });
    expect(readMaterial(form({ nombre: 'X', unidad: 'barril', minimo: '1' }), true)).toEqual({ ok: false, error: 'invalid_material' });
    expect(readAdjust(form({ modo: 'sumar', cantidad: '2,5', motivo: 'Llega el pedido' }))).toEqual({ ok: true, data: { mode: 'add', value: 2.5, reason: 'Llega el pedido' } });
    expect(readAdjust(form({ modo: 'fijar', cantidad: '0', motivo: 'Recuento' }))).toEqual({ ok: true, data: { mode: 'set', value: 0, reason: 'Recuento' } });
    expect(readAdjust(form({ modo: 'restar', cantidad: '0', motivo: 'Uso' }))).toEqual({ ok: false, error: 'invalid_adjust' });
    expect(readAdjust(form({ modo: 'sumar', cantidad: '1', motivo: 'no' }))).toEqual({ ok: false, error: 'adjust_reason' });
  });
  it('los errores de la base llegan con su código', () => {
    for (const c of ['unknown_work_order', 'invalid_work_order', 'invalid_origin', 'invalid_phase', 'work_done', 'ready_first', 'time_open', 'no_open_time',
      'time_overlap', 'invalid_time', 'time_too_long', 'time_open_in_order', 'unknown_material', 'invalid_material', 'unknown_staff',
      'time_beyond_elapsed', 'work_custom_closed', 'unknown_customer']) expect(errorCode(c)).toBe(c);
  });
});

describe('demo del taller (datos del canvas)', () => {
  it('siete tarjetas en cinco columnas, con los chips del canvas', () => {
    const d = demoWorkshop();
    expect(d.orders).toHaveLength(7);
    expect(BOARD.map((p) => d.orders.filter((o) => o.phase === p).length)).toEqual([2, 1, 1, 1, 2]);
    const now = new Date(DEMO_TODAY);
    expect(d.orders.map((o) => urgency(o, now))).toEqual(['urgente', null, null, null, 'justo', 'empaquetar', 'empaquetar']);
    expect(d.days.reduce((a, x) => a + x.planned_minutes, 0)).toBe(31 * 60);
    expect(demoWorkOrder(d.orders[0]!.id)?.title).toBe('Pañuelo bordado');
    expect(demoWorkOrder('nada')).toBeNull();
  });
  it('Inicio en demo: las cifras del canvas', () => {
    expect(demoSummary()).toEqual({ queued: 6, plannedMinutes: 31 * 60, materialsToOrder: 2 });
  });
});
