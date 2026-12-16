/*
 * Registro de cambios (private.audit): toda escritura deja rastro, también la
 * web y los triggers, y dice qué cambió (antes/después) sin volcar texto largo.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { addStaff, as, asUser, createOrder, freshDb, variantId } from './pg';

let db: PGlite;
let owner: string, shop: string;
beforeEach(async () => {
  db = await freshDb();
  owner = await addStaff(db, 'dueno', 'Albert');
  shop = await addStaff(db, 'tienda', 'Tienda');
});

type Row = { user_id: string | null; origin: string; action: string; target: string | null; detail: Record<string, unknown> };
const audit = async (action: string) => (await db.query<Row>(`select user_id, origin, action, target, detail from private.audit where action = $1 order by id`, [action])).rows;
const one = async <T,>(user: string, sql: string, params: unknown[] = []) => (await asUser<{ r: T }>(db, user, `select ${sql} as r`, params))[0]!.r;

describe('registro de cambios', () => {
  it('la web y los triggers también dejan rastro, sin usuario', async () => {
    const id = (await as<{ r: string }>(db, 'service_role', 'select public.customs_request_submit($1::jsonb) as r', [JSON.stringify({ email: 'web@correo.es', texto: 'Un pañuelo bordado con mi nombre' })]))[0]!.r;
    expect(await audit('custom_request')).toEqual([expect.objectContaining({ user_id: null, origin: 'web', target: id })]);
    expect((await audit('customer_create'))[0]).toMatchObject({ user_id: null, origin: 'web' });

    const order = await createOrder(db, [{ variant_id: variantId('gorro-espuma', 'ÚNICA'), quantity: 1 }]);
    await db.query(`update public.orders set status = 'paid' where id = $1`, [order.order_id]);
    expect((await audit('customer_create')).map((r) => r.origin)).toEqual(['web', 'trigger']);
  });

  it('altas, cambios de rol y bajas del equipo', async () => {
    const before = (await audit('staff_insert')).length;
    const t = await addStaff(db, 'taller', 'Nuevo');
    expect((await audit('staff_insert')).length).toBe(before + 1);
    expect((await audit('staff_insert')).at(-1)).toMatchObject({ origin: 'trigger', target: t, detail: { role: { antes: null, despues: 'taller' }, active: { antes: null, despues: true } } });
    await db.query(`update public.staff set role = 'tienda' where user_id = $1`, [t]);
    await db.query(`update public.staff set active = false where user_id = $1`, [t]);
    const upd = await audit('staff_update');
    expect(upd.map((r) => r.detail)).toEqual([{ role: { antes: 'taller', despues: 'tienda' } }, { active: { antes: true, despues: false } }]);
    await db.query(`delete from public.staff where user_id = $1`, [t]);
    expect((await audit('staff_delete'))[0]).toMatchObject({ target: t, detail: { role: { antes: 'tienda', despues: null } } });
  });

  it('editar una ficha o un encargo dice qué campos cambiaron, sin volcar texto largo', async () => {
    const id = await one<string>(shop, 'public.admin_crm_customer_save(null, $1::jsonb)', [JSON.stringify({ email: 'x@correo.es', name: 'X', phone: '600' })]);
    await one(shop, 'public.admin_crm_customer_save($1::uuid, $2::jsonb)', [id, JSON.stringify({ name: 'X', phone: '611', city: '', kind: 'particular', tags: [] })]);
    const saves = await audit('customer_save');
    expect(saves.at(-1)).toMatchObject({ user_id: shop, origin: 'panel', detail: { phone: { antes: '600', despues: '611' } } });
    expect(Object.keys(saves.at(-1)!.detail)).toEqual(['phone']);

    const cid = await one<string>(shop, 'public.admin_crm_custom_create($1::jsonb)', [JSON.stringify({ customer_id: id, title: 'Encargo' })]);
    const brief = 'Un briefing muy largo '.repeat(10);
    await one(shop, 'public.admin_crm_custom_save($1::uuid, $2::jsonb)', [cid, JSON.stringify({ brief, deposit_cents: 5000, quote_lines: [{ concept: 'Todo', cents: 10000 }] })]);
    const d = (await audit('custom_save')).at(-1)!.detail;
    expect(d).toMatchObject({ brief: { cambiado: true }, deposit_cents: { antes: null, despues: 5000 }, quote_cents: { antes: null, despues: 10000 }, lineas: { antes: 0, despues: 1 } });
    expect(JSON.stringify(d)).not.toContain('briefing');
    await one(owner, 'public.admin_crm_custom_move($1::uuid, $2, $3)', [cid, 'briefing', null]);
    expect((await audit('custom_move')).at(-1)!.detail).toEqual({ stage: { antes: 'solicitud', despues: 'briefing' } });
  });
});
