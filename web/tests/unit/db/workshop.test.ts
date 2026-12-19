/*
 * Taller contra Postgres real (PGlite con las migraciones): órdenes de trabajo
 * (tres orígenes), paso de fase (mismas reglas que canMoveWork), fichaje,
 * horas reales de las piezas de un custom y rentabilidad del CRM, materiales,
 * carga de la semana, registro, supresión de datos y permisos por rol.
 */
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { canMoveWork, materialStatus, PHASES, type Phase } from '@/modules/workshop/domain';
import { profitability, type CustomDetail } from '@/modules/crm/domain';
import { SEED } from '@/data/seed';
import { addStaff, as, asUser, createOrder, freshDb, variantId } from './pg';

let db: PGlite;
let owner: string, shop: string, workshop: string;
beforeEach(async () => {
  db = await freshDb();
  owner = await addStaff(db, 'dueno', 'Albert');
  shop = await addStaff(db, 'tienda', 'Tienda');
  workshop = await addStaff(db, 'taller', 'Marta');
});

const one = async <T,>(user: string | null, sql: string, params: unknown[] = [], aal?: string) =>
  (await asUser<{ r: T }>(db, user, `select ${sql} as r`, params, aal))[0]!.r;

type WO = { id: string; number: number; title: string; phase: Phase; due_date: string | null; planned_minutes: number; logged_minutes: number; open_timer: boolean;
  order: { number: number } | null; custom: { number: number; item_id: string | null } | null; product: { slug: string; drop_number: string | null; variant_label: string | null } | null };
const save = (user: string, id: string | null, data: object) => one<WO>(user, 'public.admin_work_order_save($1::uuid, $2::jsonb)', [id, JSON.stringify(data)]);
const move = (user: string, id: string, phase: string) => one<WO>(user, 'public.admin_work_order_move($1::uuid, $2)', [id, phase]);
const log = (user: string, id: string, action: string, minutes: number | null = null, note: string | null = null, started: string | null = null) =>
  one<{ entry_id: string; minutes: number | null }>(user, 'public.admin_time_log($1::uuid, $2, $3::int, $4, $5::timestamptz)', [id, action, minutes, note, started]);
const audit = async (action: string) => (await db.query<{ user_id: string; target: string; detail: Record<string, unknown> }>(
  'select user_id, target, detail from private.audit where action = $1 order by id', [action])).rows;

async function paidOrder(email = 'ana@example.com') {
  const o = await createOrder(db, [{ variant_id: variantId('gorro-espuma', 'ÚNICA'), quantity: 1 }], { contact: {
    email, full_name: 'Ana Pompa', phone: '600 000 000', address_line1: 'Calle del Jabón 1', postal_code: '28001', city: 'Madrid', province: 'Madrid' } });
  await db.query(`update public.orders set status = 'paid' where id = $1`, [o.order_id]);
  return o;
}

async function customWithItems(email = 'gira@ejemplo.es') {
  const id = await one<string>(shop, 'public.admin_crm_custom_create($1::jsonb)', [JSON.stringify({ email, name: 'Management', title: 'Gira · 2 piezas' })]);
  await one(shop, 'public.admin_crm_custom_save($1::uuid, $2::jsonb)', [id, JSON.stringify({
    quote_lines: [{ concept: 'Confección', cents: 100000 }],
    items: [{ name: 'Pañuelo bordado', status: 'cola', hours_planned: 4, hours_real: 0, material_cents: 2500 },
      { name: 'Camiseta estampada × 2', status: 'cola', hours_planned: 5, hours_real: 1, material_cents: 3000 }],
  })]);
  const c = await one<CustomDetail & { items: { id: string; workshop: boolean }[] }>(owner, 'public.admin_crm_custom($1::uuid)', [id]);
  return { id, items: c.items.map((i) => i.id) };
}

const product = SEED.products.find((p) => p.slug === 'gorro-espuma')!;

describe('reglas de la base = reglas del panel', () => {
  it('paso de fase: todas las combinaciones dicen lo mismo en SQL y en TS', async () => {
    const all = [...PHASES, 'otra'] as Phase[];
    for (const from of PHASES) for (const to of all) {
      const sql = (await db.query<{ e: string | null }>('select private.work_move_error($1, $2) as e', [from, to])).rows[0]!.e;
      const ts = canMoveWork(from, to);
      expect(sql, `${from} → ${to}`).toBe(ts.ok ? null : ts.error);
    }
  });

  it('estado de un material: Pedir por debajo del mínimo, igual en SQL y en TS', async () => {
    for (const [stock, min] of [[0, 0], [0, 1], [4, 10], [10, 10], [0.4, 1], [220, 100], [1, 0.99]]) {
      const sql = (await db.query<{ s: string }>('select private.material_status($1, $2) as s', [stock, min])).rows[0]!.s;
      expect(sql, `${stock}/${min}`).toBe(materialStatus({ stock: stock!, min_stock: min! }));
    }
  });
});

describe('órdenes de trabajo', () => {
  it('desde un pedido pagado, un custom (con o sin pieza) o una reposición; título por defecto', async () => {
    const o = await paidOrder();
    const a = await save(workshop, null, { origin: 'pedido', order_id: o.order_id, quantity: 1 });
    expect(a).toMatchObject({ number: 1, phase: 'cola', order: { number: o.number }, title: expect.stringContaining('Gorro') });
    const c = await customWithItems();
    const b = await save(owner, null, { origin: 'custom', custom_id: c.id, custom_item_id: c.items[0], quantity: 1, planned_minutes: 240, due_date: '2026-12-18' });
    expect(b).toMatchObject({ title: 'Pañuelo bordado', planned_minutes: 240, due_date: '2026-12-18', custom: { item_id: c.items[0] } });
    const d = await save(owner, null, { origin: 'custom', custom_id: c.id, quantity: 1 });
    expect(d.title).toMatch(/^Custom CU-\d{3}$/);
    const v = variantId('gorro-espuma', 'ÚNICA');
    const r = await save(workshop, null, { origin: 'reposicion', product_id: product.id, variant_id: v, quantity: 6, title: 'Gorros para el drop' });
    expect(r).toMatchObject({ title: 'Gorros para el drop', product: { slug: 'gorro-espuma' } });
    expect((await audit('work_order_create')).map((x) => x.user_id)).toEqual([workshop, owner, owner, workshop]);
  });

  it('un pedido sin líneas y sin título: «Pedido #N», no un error genérico', async () => {
    const o = await paidOrder();
    await db.query('delete from public.order_lines where order_id = $1', [o.order_id]);
    expect((await save(owner, null, { origin: 'pedido', order_id: o.order_id, quantity: 1 })).title).toBe(`Pedido #${o.number}`);
  });

  it('origen que no vale: error claro', async () => {
    const o = await createOrder(db, [{ variant_id: variantId('gorro-espuma', 'ÚNICA'), quantity: 1 }]);
    await expect(save(owner, null, { origin: 'pedido', order_id: o.order_id, quantity: 1 })).rejects.toThrow(/invalid_origin/); // sin pagar
    await expect(save(owner, null, { origin: 'pedido', order_id: 'nada', quantity: 1 })).rejects.toThrow(/invalid_origin/);
    await expect(save(owner, null, { origin: 'custom', custom_id: randomUUID(), quantity: 1 })).rejects.toThrow(/invalid_origin/);
    const c = await customWithItems();
    const other = await customWithItems('otra@ejemplo.es');
    await expect(save(owner, null, { origin: 'custom', custom_id: c.id, custom_item_id: other.items[0], quantity: 1 })).rejects.toThrow(/invalid_origin/);
    await expect(save(owner, null, { origin: 'reposicion', product_id: product.id, variant_id: randomUUID(), quantity: 1 })).rejects.toThrow(/invalid_origin/);
    await expect(save(owner, null, { origin: 'otro', quantity: 1 })).rejects.toThrow(/invalid_origin/);
    await expect(save(owner, null, { origin: 'reposicion', product_id: product.id, quantity: 0 })).rejects.toThrow(/invalid_work_order/);
    await expect(save(owner, null, { origin: 'reposicion', product_id: product.id, quantity: 1, assigned_to: shop })).rejects.toThrow(/unknown_staff/);
  });

  it('editar: dice qué cambió en el historial y en el registro; una orden hecha no se toca', async () => {
    const w = await save(owner, null, { origin: 'reposicion', product_id: product.id, quantity: 1 });
    await save(workshop, w.id, { title: 'Gorros', quantity: 3, planned_minutes: 90, assigned_to: workshop, notes: 'Con hilo rojo' });
    const d = await one<{ title: string; assigned_name: string; notes: string; events: { kind: string; body: string }[] }>(workshop, 'public.admin_work_order($1::uuid)', [w.id]);
    expect(d).toMatchObject({ title: 'Gorros', assigned_name: 'Marta', notes: 'Con hilo rojo' });
    expect(d.events[0]).toMatchObject({ kind: 'edicion', body: 'Cambia: título, cantidad, horas previstas, a quién va, notas.' });
    expect((await audit('work_order_save'))[0]!.detail).toMatchObject({ quantity: { antes: 1, despues: 3 } });
    await expect(save(owner, w.id, { title: '', quantity: 1 })).rejects.toThrow(/invalid_work_order/);
    await move(owner, w.id, 'listo');
    await move(owner, w.id, 'hecho');
    await expect(save(owner, w.id, { title: 'Otra', quantity: 1 })).rejects.toThrow(/work_done/);
    await expect(save(owner, randomUUID(), { title: 'Otra', quantity: 1 })).rejects.toThrow(/unknown_work_order/);
  });

  it('paso de fase: adelante y atrás; «hecho» solo desde listo y sin fichajes abiertos; queda en el historial y el registro', async () => {
    const w = await save(owner, null, { origin: 'reposicion', product_id: product.id, quantity: 1 });
    expect((await move(workshop, w.id, 'estampado')).phase).toBe('estampado');
    expect((await move(workshop, w.id, 'corte')).phase).toBe('corte');
    await expect(move(workshop, w.id, 'hecho')).rejects.toThrow(/ready_first/);
    await expect(move(workshop, w.id, 'nada')).rejects.toThrow(/invalid_phase/);
    await move(workshop, w.id, 'listo');
    await log(workshop, w.id, 'start');
    await expect(move(workshop, w.id, 'hecho')).rejects.toThrow(/time_open_in_order/);
    await log(workshop, w.id, 'stop');
    expect((await move(workshop, w.id, 'hecho')).phase).toBe('hecho');
    await expect(move(workshop, w.id, 'listo')).rejects.toThrow(/work_done/);
    expect((await audit('work_order_move')).map((x) => x.detail)).toEqual([
      { phase: { antes: 'cola', despues: 'estampado' } }, { phase: { antes: 'estampado', despues: 'corte' } },
      { phase: { antes: 'corte', despues: 'listo' } }, { phase: { antes: 'listo', despues: 'hecho' } }]);
    const d = await one<{ events: { body: string }[] }>(owner, 'public.admin_work_order($1::uuid)', [w.id]);
    expect(d.events.map((e) => e.body)).toContain('Pasa a «Listo para enviar».');
    // Hecha, sale del tablero.
    expect((await one<{ orders: WO[] }>(owner, 'public.admin_workshop()')).orders).toEqual([]);
  });
});

describe('fichaje', () => {
  it('empezar y terminar; un fichaje abierto por persona; a mano sin pisar el abierto; nunca en una orden hecha', async () => {
    const a = await save(owner, null, { origin: 'reposicion', product_id: product.id, quantity: 1 });
    const b = await save(owner, null, { origin: 'reposicion', product_id: product.id, quantity: 2 });
    await log(workshop, a.id, 'start');
    expect((await one<{ my_timer: { work_order_id: string } }>(workshop, 'public.admin_workshop()')).my_timer).toMatchObject({ work_order_id: a.id });
    expect((await one<{ my_timer: unknown }>(owner, 'public.admin_workshop()')).my_timer).toBeNull();
    await expect(log(workshop, b.id, 'start')).rejects.toThrow(/time_open/);
    await expect(log(workshop, b.id, 'stop')).rejects.toThrow(/no_open_time/);
    // Otra persona sí puede fichar a la vez.
    await log(owner, b.id, 'start');
    // A mano mientras tiene uno abierto que empezó antes: se solapa.
    await expect(log(workshop, b.id, 'add', 30)).rejects.toThrow(/time_overlap/);
    // A mano, de ayer: no se solapa con el abierto de hoy.
    const yesterday = new Date(Date.now() - 86_400_000).toISOString();
    await log(workshop, b.id, 'add', 45, 'Patrones', yesterday);
    const stopped = await log(workshop, a.id, 'stop', null, 'Cortado');
    expect(stopped.minutes).toBe(1);
    await expect(log(workshop, a.id, 'stop', 961)).rejects.toThrow(/no_open_time/);
    await expect(log(workshop, a.id, 'add', 961)).rejects.toThrow(/invalid_time/);
    await expect(log(workshop, a.id, 'add', 0)).rejects.toThrow(/invalid_time/);
    await expect(log(workshop, a.id, 'add', 30, null, new Date(Date.now() + 3_600_000).toISOString())).rejects.toThrow(/invalid_time/);
    await expect(log(workshop, a.id, 'pausa')).rejects.toThrow(/invalid_time/);
    const d = await one<{ logged_minutes: number; entries: { minutes: number; note: string; mine: boolean; staff_name: string }[] }>(owner, 'public.admin_work_order($1::uuid)', [b.id]);
    expect(d.entries).toEqual([expect.objectContaining({ minutes: null, mine: true, staff_name: 'Albert' }), expect.objectContaining({ minutes: 45, note: 'Patrones', mine: false, staff_name: 'Marta' })]);
    expect(d.logged_minutes).toBe(45);
    await one(owner, 'public.admin_time_log($1::uuid, $2)', [b.id, 'stop']);
    await move(owner, a.id, 'listo');
    await move(owner, a.id, 'hecho');
    await expect(log(workshop, a.id, 'start')).rejects.toThrow(/work_done/);
    await expect(log(workshop, a.id, 'add', 30)).rejects.toThrow(/work_done/);
    expect((await audit('time_add'))[0]).toMatchObject({ user_id: workshop, target: b.id, detail: { minutos: 45, nota: true } });
    expect((await audit('time_start')).length).toBe(2);
  });

  it('terminar con los minutos de verdad (si se olvidó parar); más de 16 h no; más de lo que ha pasado, tampoco', async () => {
    const a = await save(owner, null, { origin: 'reposicion', product_id: product.id, quantity: 1 });
    await log(workshop, a.id, 'start');
    await expect(log(workshop, a.id, 'stop', 961)).rejects.toThrow(/time_too_long|invalid_time/);
    // Empezado hace un momento: no se cierra con 90 min (para sumar, «a mano»).
    await expect(log(workshop, a.id, 'stop', 90)).rejects.toThrow(/time_beyond_elapsed/);
    // Empezado hace 3 h y olvidado: se cierra con los 90 de verdad.
    await db.query(`update public.work_time_entries set started_at = now() - interval '3 hours' where ended_at is null`);
    const e = await log(workshop, a.id, 'stop', 90);
    expect(e.minutes).toBe(90);
    await expect(log(workshop, a.id, 'stop', 1)).rejects.toThrow(/no_open_time/);
  });

  it('no se ficha en órdenes de un custom cobrado o perdido', async () => {
    const c = await customWithItems();
    const w = await save(owner, null, { origin: 'custom', custom_id: c.id, custom_item_id: c.items[0], quantity: 1 });
    for (const stage of ['cobrado', 'perdido']) {
      await db.query('update public.customs set stage = $2 where id = $1', [c.id, stage]);
      await expect(log(workshop, w.id, 'start'), stage).rejects.toThrow(/work_custom_closed/);
      await expect(log(workshop, w.id, 'add', 30), stage).rejects.toThrow(/work_custom_closed/);
    }
  });

  it('dos «empezar» a la vez de la misma persona: solo uno queda abierto (índice único)', async () => {
    const a = await save(owner, null, { origin: 'reposicion', product_id: product.id, quantity: 1 });
    await db.query('insert into public.work_time_entries (work_order_id, staff_id, started_at) values ($1, $2, now())', [a.id, workshop]);
    await expect(db.query('insert into public.work_time_entries (work_order_id, staff_id, started_at) values ($1, $2, now())', [a.id, workshop])).rejects.toThrow(/unique/);
  });
});

describe('horas reales de los customs', () => {
  it('lo fichado en las órdenes de una pieza son sus horas reales; el estado sigue a la fase; el CRM no lo pisa', async () => {
    const c = await customWithItems();
    const w = await save(workshop, null, { origin: 'custom', custom_id: c.id, custom_item_id: c.items[1], quantity: 2, planned_minutes: 300 });
    await log(workshop, w.id, 'add', 90);
    await log(owner, w.id, 'add', 60, null, new Date(Date.now() - 86_400_000).toISOString());
    await move(workshop, w.id, 'estampado');
    // Una orden del encargo sin pieza también cuenta.
    const loose = await save(owner, null, { origin: 'custom', custom_id: c.id, quantity: 1 });
    await log(owner, loose.id, 'add', 30);
    const crm = async () => one<CustomDetail & { items: { id: string; name: string; status: string; hours_real: number; workshop: boolean }[];
      workshop_hours_unassigned: number; work_orders: { id: string; phase: string; item_id: string | null }[] }>(shop, 'public.admin_crm_custom($1::uuid)', [c.id]);
    let d = await crm();
    expect(d.items.map((i) => [i.name, i.status, Number(i.hours_real), i.workshop])).toEqual([
      ['Pañuelo bordado', 'cola', 0, false], ['Camiseta estampada × 2', 'estampado', 3.5, true]]);
    expect(Number(d.workshop_hours_unassigned)).toBe(0.5);
    expect(d.work_orders.map((x) => [x.phase, x.item_id])).toEqual([['estampado', c.items[1]], ['cola', null]]);
    // La hora que ya tenía apuntada el CRM se conserva: 1 h + 1,5 h + 1 h fichadas.
    expect((await audit('time_add'))[1]!.detail).toMatchObject({ horas_pieza: { antes: 2.5, despues: 3.5 } });
    // Rentabilidad real: 3,5 h de la pieza (1 del CRM + 2,5 fichadas) + 0,5 h sin pieza, a 12 €/h, más 55 € de material.
    const p = profitability({ ...d, items: d.items.map((i) => ({ ...i, hours_real: Number(i.hours_real) })), workshop_hours_unassigned: Number(d.workshop_hours_unassigned) });
    expect(p.hoursReal).toBe(4);
    expect(p.costCents).toBe(5500 + 4 * 1200);
    // Guardar las piezas desde el CRM no pisa estado ni horas reales de lo que lleva el taller.
    await one(shop, 'public.admin_crm_custom_save($1::uuid, $2::jsonb)', [c.id, JSON.stringify({ items: d.items.map((i) => ({ ...i, status: 'terminada', hours_real: 99 })) })]);
    d = await crm();
    expect(d.items.map((i) => [i.status, Number(i.hours_real)])).toEqual([['terminada', 99], ['estampado', 3.5]]);
    await move(workshop, w.id, 'listo');
    expect((await crm()).items[1]!.status).toBe('terminada');
  });
});

describe('primera orden de una pieza con horas y estado del CRM', () => {
  it('no pierde las horas reales que ya tenía; el estado pasa a seguir al Taller y todo queda en el registro con su antes y su después', async () => {
    const c = await customWithItems();
    const crmItems = async () => (await one<{ items: { id: string; status: string; hours_real: number }[] }>(owner, 'public.admin_crm_custom($1::uuid)', [c.id])).items;
    // El CRM ya tenía la pieza en confección con 1 h real.
    await one(shop, 'public.admin_crm_custom_save($1::uuid, $2::jsonb)', [c.id, JSON.stringify({ items: (await crmItems()).map((i, n) => ({
      ...i, name: n ? 'Camiseta estampada × 2' : 'Pañuelo bordado', hours_planned: 1, material_cents: 0, status: n ? 'confeccion' : 'cola' })) })]);
    const w = await save(workshop, null, { origin: 'custom', custom_id: c.id, custom_item_id: c.items[1], quantity: 2, title: 'Camisetas' });
    let item = (await crmItems())[1]!;
    expect(Number(item.hours_real)).toBe(1);
    expect(item.status).toBe('cola');
    const created = (await audit('work_order_create'))[0]!.detail;
    expect(created).toMatchObject({ pieza: c.items[1], horas_pieza: { antes: 1, despues: 1 }, estado_pieza: { antes: 'confeccion', despues: 'cola' },
      title: { antes: null, despues: 'Camisetas' }, quantity: { antes: null, despues: 2 } });
    await log(workshop, w.id, 'add', 90);
    expect(Number((await crmItems())[1]!.hours_real)).toBe(2.5);
    // Una segunda orden de la misma pieza no vuelve a sumar la base.
    const w2 = await save(owner, null, { origin: 'custom', custom_id: c.id, custom_item_id: c.items[1], quantity: 1 });
    await log(owner, w2.id, 'add', 30);
    expect(Number((await crmItems())[1]!.hours_real)).toBe(3);
    expect((await audit('work_order_create'))[1]!.detail).toMatchObject({ horas_pieza: { antes: 2.5, despues: 2.5 }, estado_pieza: { antes: 'cola', despues: 'cola' } });
    await move(workshop, w.id, 'listo');
    await move(workshop, w2.id, 'estampado');
    item = (await crmItems())[1]!;
    expect(item.status).toBe('estampado');
    expect((await audit('work_order_move')).map((x) => x.detail)).toEqual([
      { phase: { antes: 'cola', despues: 'listo' }, pieza: c.items[1], horas_pieza: { antes: 3, despues: 3 }, estado_pieza: { antes: 'cola', despues: 'cola' } },
      { phase: { antes: 'cola', despues: 'estampado' }, pieza: c.items[1], horas_pieza: { antes: 3, despues: 3 }, estado_pieza: { antes: 'cola', despues: 'estampado' } }]);
  });
});

describe('carga de la semana', () => {
  it('lunes a sábado: horas previstas de lo que vence cada día y lo fichado; capacidad de Ajustes o 40 h', async () => {
    const week = await one<{ week_start: string; capacity_minutes: number; days: { date: string; planned_minutes: number; logged_minutes: number }[] }>(owner, 'public.admin_workshop($1::date)', ['2026-12-16']);
    expect(week.week_start).toBe('2026-12-14');
    expect(week.capacity_minutes).toBe(2400);
    expect(week.days.map((d) => d.date)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19']);
    const a = await save(owner, null, { origin: 'reposicion', product_id: product.id, quantity: 1, due_date: '2026-12-16', planned_minutes: 480 });
    await save(owner, null, { origin: 'reposicion', product_id: product.id, quantity: 1, due_date: '2026-12-16', planned_minutes: 30 });
    await save(owner, null, { origin: 'reposicion', product_id: product.id, quantity: 1, due_date: '2026-12-21', planned_minutes: 60 });
    await log(owner, a.id, 'add', 45, null, '2026-12-15T10:00:00Z');
    await db.query(`update public.work_time_entries set started_at = '2026-12-15T10:00:00Z', ended_at = '2026-12-15T10:45:00Z'`);
    await db.query(`insert into public.settings (key, value) values ('workshop_week_minutes', '1800'::jsonb)`);
    const w = await one<{ capacity_minutes: number; days: { planned_minutes: number; logged_minutes: number }[] }>(workshop, 'public.admin_workshop($1::date)', ['2026-12-19']);
    expect(w.capacity_minutes).toBe(1800);
    expect(w.days.map((d) => d.planned_minutes)).toEqual([0, 0, 510, 0, 0, 0]);
    expect(w.days.map((d) => d.logged_minutes)).toEqual([0, 45, 0, 0, 0, 0]);
    // Lo ya hecho no es carga del día.
    await move(owner, a.id, 'listo');
    await move(owner, a.id, 'hecho');
    expect((await one<{ days: { planned_minutes: number }[] }>(owner, 'public.admin_workshop($1::date)', ['2026-12-16'])).days.map((d) => d.planned_minutes)).toEqual([0, 0, 30, 0, 0, 0]);
    // Un valor que no es un número entero de minutos en Ajustes no tumba el Taller: vuelve a 40 h.
    for (const bad of ['"40h"', '2400.5', '"abc"', 'null']) {
      await db.query(`update public.settings set value = $1::jsonb where key = 'workshop_week_minutes'`, [bad]);
      expect((await one<{ capacity_minutes: number }>(owner, 'public.admin_workshop()')).capacity_minutes, bad).toBe(2400);
    }
  });
});

describe('materiales', () => {
  it('alta con stock de partida, ajustes con motivo (nunca por debajo de 0), «Pedir» por debajo del mínimo; todo en el registro', async () => {
    const id = await one<string>(workshop, 'public.admin_material_save($1::uuid, $2::jsonb)', [null, JSON.stringify({ name: 'Tinta serigrafía · rojo', unit: 'l', stock: 0.4, min_stock: 1 })]);
    const list = async (sel: string | null = null) => one<{ materials: { id: string; status: string; stock: number; supplier: string | null }[]; movements: { delta: number; reason: string; author: string }[] }>(owner, 'public.admin_materials($1::uuid)', [sel]);
    expect((await list()).materials[0]).toMatchObject({ id, status: 'pedir', supplier: null });
    expect((await one<{ materials_to_order: number }>(owner, 'public.admin_workshop()')).materials_to_order).toBe(1);
    const adj = (mode: string, v: number, reason = 'Llegó el pedido') => one<{ stock: number; status: string }>(workshop, 'public.admin_material_adjust($1::uuid, $2, $3::numeric, $4)', [id, mode, v, reason]);
    expect(await adj('add', 2)).toMatchObject({ stock: 2.4, status: 'bien' });
    await expect(adj('remove', 3)).rejects.toThrow(/invalid_adjust/);
    await expect(adj('add', 0)).rejects.toThrow(/invalid_adjust/);
    await expect(adj('add', 1, 'no')).rejects.toThrow(/adjust_reason/);
    expect(await adj('set', 0.5, 'Recuento')).toMatchObject({ stock: 0.5, status: 'pedir' });
    expect((await list(id)).movements.map((m) => [Number(m.delta), m.reason, m.author])).toEqual([[-1.9, 'Recuento', 'Marta'], [2, 'Llegó el pedido', 'Marta'], [0.4, 'Alta con stock de partida', 'Marta']]);
    await one(owner, 'public.admin_material_save($1::uuid, $2::jsonb)', [id, JSON.stringify({ name: 'Tinta serigrafía · rojo', unit: 'l', min_stock: 2, supplier: 'Serigrafía Sur', active: false })]);
    expect((await list()).materials).toEqual([]);
    expect((await list(id)).materials[0]).toMatchObject({ supplier: 'Serigrafía Sur' });
    expect((await audit('material_save'))[0]!.detail).toMatchObject({ min_stock: { antes: 1, despues: 2 }, active: { antes: true, despues: false } });
    expect((await audit('material_adjust')).length).toBe(2);
    expect(await audit('material_create')).toEqual([expect.objectContaining({ user_id: workshop, target: id })]);
    await expect(one(owner, 'public.admin_material_save($1::uuid, $2::jsonb)', [null, JSON.stringify({ name: '', unit: 'l' })])).rejects.toThrow(/invalid_material/);
    await expect(one(owner, 'public.admin_material_save($1::uuid, $2::jsonb)', [null, JSON.stringify({ name: 'X', unit: 'docena' })])).rejects.toThrow(/invalid_material/);
    await expect(one(owner, 'public.admin_material_save($1::uuid, $2::jsonb)', [randomUUID(), JSON.stringify({ name: 'X', unit: 'm' })])).rejects.toThrow(/unknown_material/);
  });
});

describe('derecho de supresión', () => {
  it('al borrar a un cliente, sus órdenes pierden notas, títulos copiados y notas de fichajes; el registro, los valores', async () => {
    const c = await customWithItems('borrar@ejemplo.es');
    const o = await paidOrder('borrar@ejemplo.es');
    const w = await save(owner, null, { origin: 'custom', custom_id: c.id, custom_item_id: c.items[0], quantity: 1, notes: 'Bordar «Lola»' });
    const p = await save(owner, null, { origin: 'pedido', order_id: o.order_id, quantity: 1, notes: 'Llamar a Ana' });
    await save(owner, w.id, { title: 'Pañuelo de Lola', quantity: 1, notes: 'Bordar «Lola» en rojo' });
    const defaultTitle = p.title;
    expect(defaultTitle).toContain('Gorro');
    await save(owner, p.id, { title: 'Gorro para Ana Pompa', quantity: 1, notes: 'Llamar a Ana' });
    await log(owner, w.id, 'add', 30, 'Lola lo quiere en rojo');
    const other = await save(owner, null, { origin: 'reposicion', product_id: product.id, quantity: 1, title: 'Gorros de Ana para el drop' });
    const customer = (await db.query<{ id: string }>(`select id from public.customers where email = 'borrar@ejemplo.es'`)).rows[0]!.id;
    await one(owner, 'public.admin_crm_customer_forget($1::uuid)', [customer]);
    const rows = (await db.query<{ id: string; title: string; notes: string }>('select id, title, notes from public.work_orders order by number')).rows;
    // Todas las órdenes que salen de sus customs o de sus pedidos pierden el título libre (la del pedido vuelve a los nombres
    // de producto); las que no son suyas no se tocan.
    expect(rows).toEqual([{ id: w.id, title: 'OT-001', notes: '' }, { id: p.id, title: defaultTitle, notes: '' },
      { id: other.id, title: 'Gorros de Ana para el drop', notes: '' }]);
    expect((await db.query('select note from public.work_time_entries where note is not null')).rows).toEqual([]);
    for (const a of [...await audit('work_order_save'), ...await audit('work_order_create')].filter((x) => x.target !== other.id)) {
      expect(JSON.stringify(a.detail)).not.toMatch(/Lola|Ana/);
    }
  });

  it('después de borrar, ni se editan sus órdenes ni se ficha con nota en ellas; sin nota, sí; ni se abren órdenes de sus pedidos', async () => {
    const c = await customWithItems('borrar@ejemplo.es');
    const o = await paidOrder('borrar@ejemplo.es');
    const w = await save(owner, null, { origin: 'custom', custom_id: c.id, custom_item_id: c.items[0], quantity: 1 });
    const p = await save(owner, null, { origin: 'pedido', order_id: o.order_id, quantity: 1 });
    await log(workshop, p.id, 'start');
    const customer = (await db.query<{ id: string }>(`select id from public.customers where email = 'borrar@ejemplo.es'`)).rows[0]!.id;
    await one(owner, 'public.admin_crm_customer_forget($1::uuid)', [customer]);
    for (const id of [w.id, p.id]) {
      await expect(save(owner, id, { title: 'Para Lola', quantity: 1 })).rejects.toThrow(/unknown_customer/);
      await expect(save(workshop, id, { title: 'OT', quantity: 2, notes: 'Lola' })).rejects.toThrow(/unknown_customer/);
      await expect(log(owner, id, 'add', 30, 'Lola lo quiere en rojo')).rejects.toThrow(/unknown_customer/);
      expect((await log(owner, id, 'add', 30)).minutes).toBe(30);
    }
    await expect(log(workshop, p.id, 'stop', null, 'Hablado con Ana')).rejects.toThrow(/unknown_customer/);
    expect((await log(workshop, p.id, 'stop')).minutes).toBe(1);
    // El trabajo sigue: pasar de fase no lleva texto.
    expect((await move(owner, p.id, 'corte')).phase).toBe('corte');
    await expect(save(owner, null, { origin: 'pedido', order_id: o.order_id, quantity: 1 })).rejects.toThrow(/unknown_customer/);
    const opts = await one<{ orders: { id: string }[] }>(owner, 'public.admin_workshop_options()');
    expect(opts.orders.map((x) => x.id)).not.toContain(o.order_id);
    expect((await db.query('select count(*)::int as n from public.work_time_entries where note is not null')).rows[0]).toEqual({ n: 0 });
  });
});

describe('permisos del taller', () => {
  const READS = ['public.admin_workshop()', 'public.admin_workshop_options()', 'public.admin_materials()', `public.admin_work_order('${randomUUID()}'::uuid)`];

  it('dueño y taller leen; tienda, sin segundo factor, inactivos y anónimos no', async () => {
    const inactive = await addStaff(db, 'taller', 'Antiguo');
    await db.query('update public.staff set active = false where user_id = $1', [inactive]);
    for (const q of READS) {
      await expect(one(owner, q), q).resolves.not.toBeUndefined();
      await expect(one(workshop, q), q).resolves.not.toBeUndefined();
      await expect(one(shop, q), q).rejects.toThrow(/forbidden/);
      await expect(one(workshop, q, [], 'aal1'), q).rejects.toThrow(/forbidden/);
      await expect(one(inactive, q), q).rejects.toThrow(/forbidden/);
      await expect(one(null, q), q).rejects.toThrow(/forbidden/);
      await expect(as(db, 'anon', `select ${q}`), q).rejects.toThrow(/permission denied/);
    }
  });

  it('cada escritura nueva falla para la tienda (y sin segundo factor), antes de mirar nada', async () => {
    const w = await save(owner, null, { origin: 'reposicion', product_id: product.id, quantity: 1 });
    const m = await one<string>(owner, 'public.admin_material_save($1::uuid, $2::jsonb)', [null, JSON.stringify({ name: 'Hilo', unit: 'ud' })]);
    const writes: [string, unknown[]][] = [
      ['public.admin_work_order_save(null::uuid, $1::jsonb)', [JSON.stringify({ origin: 'reposicion', product_id: product.id, quantity: 1 })]],
      ['public.admin_work_order_save($1::uuid, $2::jsonb)', [w.id, JSON.stringify({ title: 'X', quantity: 1 })]],
      ['public.admin_work_order_move($1::uuid, $2)', [w.id, 'corte']],
      ['public.admin_time_log($1::uuid, $2)', [w.id, 'start']],
      ['public.admin_time_log($1::uuid, $2, $3::int)', [w.id, 'add', 30]],
      ['public.admin_material_save(null::uuid, $1::jsonb)', [JSON.stringify({ name: 'Otro', unit: 'm' })]],
      ['public.admin_material_adjust($1::uuid, $2, $3::numeric, $4)', [m, 'add', 1, 'Llegó']],
    ];
    for (const [q, args] of writes) {
      await expect(one(shop, q, args), q).rejects.toThrow(/forbidden/);
      await expect(one(owner, q, args, 'aal1'), q).rejects.toThrow(/forbidden/);
    }
    expect((await db.query('select count(*)::int as n from public.work_time_entries')).rows[0]).toEqual({ n: 0 });
  });

  it('nadie lee ni escribe las tablas del taller directamente', async () => {
    for (const t of ['work_orders', 'work_time_entries', 'work_order_events', 'materials', 'material_movements']) {
      await expect(asUser(db, owner, `select * from public.${t}`), t).rejects.toThrow(/permission denied/);
      await expect(asUser(db, workshop, `delete from public.${t}`), t).rejects.toThrow(/permission denied/);
      await expect(as(db, 'anon', `select * from public.${t}`), t).rejects.toThrow(/permission denied/);
    }
    const rls = (await db.query<{ n: number }>(`select count(*)::int as n from pg_class where relname in ('work_orders', 'work_time_entries', 'work_order_events', 'materials', 'material_movements') and relrowsecurity`)).rows[0]!.n;
    expect(rls).toBe(5);
  });
});
