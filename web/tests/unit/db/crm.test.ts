/*
 * CRM contra Postgres real (PGlite con las migraciones): roles y segundo factor,
 * un cliente por email, el formulario de la web entra al tablero, y las reglas
 * de fase de los customs (las mismas que canMove() en domain.ts).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { canMove, type Stage } from '@/modules/crm/domain';
import { addStaff, as, asUser, createOrder, freshDb, variantId } from './pg';

let db: PGlite;
let owner: string, shop: string, workshop: string;
beforeEach(async () => {
  db = await freshDb();
  owner = await addStaff(db, 'dueno', 'Albert');
  shop = await addStaff(db, 'tienda', 'Tienda');
  workshop = await addStaff(db, 'taller', 'Taller');
});

const one = async <T,>(user: string | null, sql: string, params: unknown[] = [], aal?: string) =>
  (await asUser<{ r: T }>(db, user, `select ${sql} as r`, params, aal))[0]!.r;

const submit = (data: object) =>
  as<{ r: string }>(db, 'service_role', 'select public.customs_request_submit($1::jsonb) as r', [JSON.stringify(data)]).then((x) => x[0]!.r);

describe('acceso al CRM', () => {
  it('tienda y dueño leen; taller, anónimos y sesiones sin segundo factor no', async () => {
    await expect(one(owner, 'public.admin_crm_customers()')).resolves.toEqual([]);
    await expect(one(shop, 'public.admin_crm_customs()')).resolves.toEqual([]);
    await expect(one(workshop, 'public.admin_crm_customers()')).rejects.toThrow(/forbidden/);
    await expect(one(owner, 'public.admin_crm_customers()', [], 'aal1')).rejects.toThrow(/forbidden/);
    await expect(one(null, 'public.admin_crm_customers()')).rejects.toThrow(/forbidden/);
    await expect(as(db, 'anon', 'select public.admin_crm_customers()')).rejects.toThrow(/permission denied/);
  });

  it('nadie lee las tablas del CRM directamente', async () => {
    await expect(asUser(db, owner, 'select * from public.customers')).rejects.toThrow(/permission denied/);
    await expect(as(db, 'anon', 'select * from public.customs')).rejects.toThrow(/permission denied/);
  });

  it('whoami dice el rol y el nivel de la sesión, aunque falte el segundo factor', async () => {
    expect(await one(shop, 'public.admin_whoami()', [], 'aal1')).toEqual({ name: 'Tienda', role: 'tienda', aal: 'aal1' });
    expect(await one(null, 'public.admin_whoami()')).toBeNull();
  });

  it('el formulario público solo lo usa el servidor', async () => {
    await expect(asUser(db, owner, `select public.customs_request_submit('{}'::jsonb)`)).rejects.toThrow(/permission denied/);
  });
});

describe('un email, una ficha', () => {
  it('un pedido pagado crea la ficha; la lista de espera y un custom se suman a la misma', async () => {
    const order = await createOrder(db, [{ variant_id: variantId('gorro-espuma', 'ÚNICA'), quantity: 1 }], { contact: {
      email: 'Lucia.M@Correo.es', full_name: 'Lucía M.', phone: '600 000 000',
      address_line1: 'Calle 1', postal_code: '46001', city: 'Valencia', province: 'Valencia',
    } });
    await db.query(`update public.orders set status = 'paid' where id = $1`, [order.order_id]);
    const drop = (await db.query<{ id: string }>(`select id from public.drops limit 1`)).rows[0]!.id;
    await db.query(`insert into public.waitlist (email, drop_id, consent, marketing_consent) values ('lucia.m@correo.es', $1, true, true)`, [drop]);
    await submit({ email: 'LUCIA.M@correo.es', nombre: 'Otro nombre', tipo: 'Prenda a medida', texto: 'Una chaqueta pintada a mano, por favor' });

    const list = await one<Array<Record<string, unknown>>>(shop, 'public.admin_crm_customers()');
    expect(list).toHaveLength(1);
    const c = list[0]!;
    expect(c).toMatchObject({ email: 'lucia.m@correo.es', name: 'Lucía M.', city: 'Valencia', marketing_consent: true, waitlist_count: 1, customs_count: 1 });
    expect(c.orders_count).toBe(1);

    const detail = await one<Record<string, unknown>>(shop, 'public.admin_crm_customer($1::uuid)', [c.id]);
    expect((detail.orders as unknown[]).length).toBe(1);
    expect((detail.customs as unknown[]).length).toBe(1);
    expect((detail.waitlist as unknown[]).length).toBe(1);
  });

  it('el consentimiento solo se activa, nunca se quita por la puerta de atrás', async () => {
    const drop = (await db.query<{ id: string }>(`select id from public.drops limit 1`)).rows[0]!.id;
    await db.query(`insert into public.waitlist (email, drop_id, consent, marketing_consent) values ('pau@correo.es', $1, true, true)`, [drop]);
    await submit({ email: 'pau@correo.es', texto: 'Un pañuelo bordado con mi nombre' });
    const [c] = await one<Array<{ marketing_consent: boolean }>>(owner, 'public.admin_crm_customers()');
    expect(c!.marketing_consent).toBe(true);
  });

  it('las etiquetas se guardan sin repetir (la búsqueda vive en filterCustomers)', async () => {
    const id = await one<string>(shop, `public.admin_crm_customer_save(null, $1::jsonb)`, [JSON.stringify({ email: 'marta@correo.es', name: 'Marta R.', tags: ['Boda', ' Nuevo ', 'Nuevo'] })]);
    const detail = await one<{ tags: string[] }>(shop, 'public.admin_crm_customer($1::uuid)', [id]);
    expect([...detail.tags].sort()).toEqual(['Boda', 'Nuevo']);
    await expect(one(shop, `public.admin_crm_customers('bod')`)).rejects.toThrow(/function .* does not exist/);
  });

  it('«Añadir cliente» con un email que ya existe completa la ficha, nunca la pisa', async () => {
    const full = { email: 'marta@correo.es', name: 'Marta R.', phone: '600111222', city: 'Valencia', kind: 'artista', tags: ['VIP', 'Boda'] };
    const id = await one<string>(shop, `public.admin_crm_customer_save(null, $1::jsonb)`, [JSON.stringify(full)]);
    // Lo que manda el formulario «Nuevo cliente» con solo el email.
    const again = await one<string>(shop, `public.admin_crm_customer_save(null, $1::jsonb)`, [JSON.stringify({ email: 'Marta@Correo.es ', name: '', phone: '', city: '', kind: 'particular', tags: [] })]);
    expect(again).toBe(id);
    const after = await one<Record<string, unknown>>(shop, 'public.admin_crm_customer($1::uuid)', [id]);
    expect(after).toMatchObject({ name: 'Marta R.', phone: '600111222', city: 'Valencia', kind: 'artista' });
    expect([...(after.tags as string[])].sort()).toEqual(['Boda', 'VIP']);
    // Y con datos distintos: solo suma etiquetas nuevas, no cambia lo puesto.
    await one(shop, `public.admin_crm_customer_save(null, $1::jsonb)`, [JSON.stringify({ email: 'marta@correo.es', name: 'Otra', phone: '699', city: 'Cádiz', kind: 'empresa', tags: ['vip', 'Nuevo'] })]);
    const third = await one<Record<string, unknown>>(shop, 'public.admin_crm_customer($1::uuid)', [id]);
    expect(third).toMatchObject({ name: 'Marta R.', phone: '600111222', city: 'Valencia', kind: 'artista' });
    expect([...(third.tags as string[])].sort()).toEqual(['Boda', 'Nuevo', 'VIP']);
    // Una ficha vacía sí se completa.
    const bare = await one<string>(shop, `public.admin_crm_customer_save(null, $1::jsonb)`, [JSON.stringify({ email: 'pau@correo.es' })]);
    await one(shop, `public.admin_crm_customer_save(null, $1::jsonb)`, [JSON.stringify({ email: 'pau@correo.es', name: 'Pau', phone: '611', city: 'Reus', kind: 'empresa', tags: [] })]);
    expect(await one(shop, 'public.admin_crm_customer($1::uuid)', [bare])).toMatchObject({ name: 'Pau', phone: '611', city: 'Reus', kind: 'empresa' });
  });

  it('preferencias: objeto plano de textos cortos, como mucho 20', async () => {
    const id = await one<string>(shop, `public.admin_crm_customer_save(null, $1::jsonb)`, [JSON.stringify({ email: 'p@correo.es' })]);
    const save = (preferences: unknown) => one(shop, 'public.admin_crm_customer_save($1::uuid, $2::jsonb)', [id, JSON.stringify({ name: 'P', preferences })]);
    await save({ Talla: 'M', 'Pago habitual': 'Bizum' });
    expect((await one<{ preferences: object }>(shop, 'public.admin_crm_customer($1::uuid)', [id])).preferences).toEqual({ Talla: 'M', 'Pago habitual': 'Bizum' });
    const many = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`k${i}`, 'v']));
    await expect(save(many)).rejects.toThrow(/invalid_preferences/);
    await expect(save({ ['k'.repeat(41)]: 'v' })).rejects.toThrow(/invalid_preferences/);
    await expect(save({ k: 'v'.repeat(201) })).rejects.toThrow(/invalid_preferences/);
    await expect(save({ k: { anidado: 'no' } })).rejects.toThrow(/invalid_preferences/);
    await expect(save(['no'])).rejects.toThrow(/invalid_preferences/);
    await save({});
    expect((await one<{ preferences: object }>(shop, 'public.admin_crm_customer($1::uuid)', [id])).preferences).toEqual({});
  });

  it('borrar datos: solo el dueño; se van los datos personales y se quedan los importes', async () => {
    const created = await createOrder(db, [{ variant_id: variantId('gorro-espuma', 'ÚNICA'), quantity: 1 }]);
    await db.query(`update public.orders set status = 'paid' where id = $1`, [created.order_id]);
    const [c] = await one<Array<{ id: string }>>(owner, 'public.admin_crm_customers()');
    await one(owner, 'public.admin_crm_customer_note($1::uuid, $2)', [c!.id, 'Le gusta el rojo']);
    await expect(one(shop, 'public.admin_crm_customer_forget($1::uuid)', [c!.id])).rejects.toThrow(/forbidden/);
    await one(owner, 'public.admin_crm_customer_forget($1::uuid)', [c!.id]);
    const order = (await db.query<{ email: string; full_name: string; phone: string | null; total_cents: number }>('select * from public.orders')).rows[0]!;
    expect(order.email).toMatch(/@anonimo\.invalid$/);
    expect(order.full_name).toBe('Cliente borrado');
    expect(order.phone).toBeNull();
    expect(order.total_cents).toBeGreaterThan(0);
    expect((await db.query('select * from public.customer_notes')).rows).toHaveLength(0);
    expect((await db.query(`select * from public.customers where email = 'ana@example.com'`)).rows).toHaveLength(0);
  });
});

describe('customs: del formulario al cobro', () => {
  it('la web deja una solicitud en el tablero con su briefing', async () => {
    const id = await submit({ email: 'boda@correo.es', nombre: 'Marta', tipo: 'Pieza para un evento', texto: 'Vestido de boda con la espalda bordada', presupuesto: '1500' });
    const c = await one<Record<string, unknown>>(shop, 'public.admin_crm_custom($1::uuid)', [id]);
    expect(c).toMatchObject({ stage: 'solicitud', budget_hint: '1500', brief: 'Vestido de boda con la espalda bordada', request_type: 'Pieza para un evento' });
    expect((c.title as string).startsWith('Pieza para un evento · Vestido')).toBe(true);
    expect((c.events as Array<{ kind: string }>)[0]!.kind).toBe('web');
    await expect(submit({ email: 'no-es-email', texto: 'Algo suficientemente largo' })).rejects.toThrow(/invalid_email/);
    await expect(submit({ email: 'a@b.es', texto: 'corto' })).rejects.toThrow(/invalid_request/);
  });

  it('presupuesto por líneas, señal, producción, entrega y cobro; luego queda cerrado', async () => {
    const id = await one<string>(shop, 'public.admin_crm_custom_create($1::jsonb)', [JSON.stringify({ email: 'gira@ejemplo.es', name: 'Management', title: 'Gira · 4 piezas' })]);
    const move = (stage: Stage, reason?: string) => one<{ stage: string }>(shop, 'public.admin_crm_custom_move($1::uuid, $2, $3)', [id, stage, reason ?? null]);

    await expect(move('senal')).rejects.toThrow(/quote_required/);
    await move('presupuesto');
    const saved = await one<{ quote_cents: number }>(shop, 'public.admin_crm_custom_save($1::uuid, $2::jsonb)', [id, JSON.stringify({
      quote_lines: [{ concept: 'Diseño y patronaje', cents: 40000 }, { concept: 'Confección 27 h', cents: 65000 }, { concept: '', cents: 1 }, { concept: 'Materiales', cents: 25000 }, { concept: 'Urgencia', cents: 15000 }],
      items: [{ name: 'Chaqueta de escenario', status: 'terminada', hours_planned: 12, hours_real: 14, material_cents: 12000 }],
    })]);
    expect(saved.quote_cents).toBe(145000);
    for (const s of ['senal', 'produccion', 'entregado'] as Stage[]) expect((await move(s)).stage).toBe(s);
    await expect(one(shop, 'public.admin_crm_custom_save($1::uuid, $2::jsonb)', [id, JSON.stringify({ quote_lines: [] })])).rejects.toThrow(/quote_locked/);
    await move('cobrado');
    await expect(move('produccion')).rejects.toThrow(/custom_closed/);

    const c = await one<{ deposit_paid_at: string; delivered_at: string; paid_at: string; items: unknown[]; quote_lines: unknown[]; events: unknown[] }>(owner, 'public.admin_crm_custom($1::uuid)', [id]);
    expect(c.deposit_paid_at && c.delivered_at && c.paid_at).toBeTruthy();
    expect(c.quote_lines).toHaveLength(4);
    expect(c.items).toHaveLength(1);
    // Cobrado: cuenta como gasto del cliente.
    const [cust] = await one<Array<{ spent_cents: number }>>(owner, 'public.admin_crm_customers()');
    expect(cust!.spent_cents).toBe(145000);
    // Y queda registro de quién hizo qué.
    expect((await db.query(`select * from private.audit where action = 'custom_move'`)).rows.length).toBe(5);
  });

  it('con señal no se vacía el presupuesto; un total negativo no vale; cobrado ya no se edita', async () => {
    const id = await one<string>(shop, 'public.admin_crm_custom_create($1::jsonb)', [JSON.stringify({ email: 'q@ejemplo.es', title: 'Uniformes' })]);
    const save = (data: object) => one<{ quote_cents: number | null }>(shop, 'public.admin_crm_custom_save($1::uuid, $2::jsonb)', [id, JSON.stringify(data)]);
    const move = (stage: Stage) => one(shop, 'public.admin_crm_custom_move($1::uuid, $2, $3)', [id, stage, null]);
    await expect(save({ quote_lines: [{ concept: 'Todo', cents: 1000 }, { concept: 'Descuento', cents: -2000 }] })).rejects.toThrow(/invalid_quote/);
    await save({ quote_lines: [{ concept: 'Todo', cents: 1000 }] });
    await move('presupuesto');
    await move('senal');
    await expect(save({ quote_lines: [] })).rejects.toThrow(/quote_required/);
    await expect(save({ quote_lines: [{ concept: 'Gratis', cents: 0 }] })).rejects.toThrow(/quote_required/);
    expect((await save({ quote_lines: [{ concept: 'Todo', cents: 1200 }] })).quote_cents).toBe(1200);
    for (const s of ['produccion', 'entregado', 'cobrado'] as Stage[]) await move(s);
    await expect(save({ deposit_cents: 999999 })).rejects.toThrow(/custom_closed/);
    await expect(save({ items: [{ name: 'Material de oro', material_cents: 5000000 }] })).rejects.toThrow(/custom_closed/);
  });

  it('las piezas conservan su id al guardar; las que faltan se borran', async () => {
    const id = await one<string>(shop, 'public.admin_crm_custom_create($1::jsonb)', [JSON.stringify({ email: 'p@ejemplo.es', title: 'Piezas' })]);
    const items = async () => (await one<{ items: { id: string; name: string; hours_real: number }[] }>(shop, 'public.admin_crm_custom($1::uuid)', [id])).items;
    const save = (list: object[]) => one(shop, 'public.admin_crm_custom_save($1::uuid, $2::jsonb)', [id, JSON.stringify({ items: list })]);
    await save([{ name: 'Chaqueta' }, { name: 'Pantalón' }]);
    const [a, b] = await items();
    await save([{ id: a!.id, name: 'Chaqueta', hours_real: 3 }, { name: 'Gorra' }]);
    const after = await items();
    expect(after.map((i) => i.name)).toEqual(['Chaqueta', 'Gorra']);
    expect(after[0]!.id).toBe(a!.id);
    expect(Number(after[0]!.hours_real)).toBe(3);
    expect(after.map((i) => i.id)).not.toContain(b!.id);
    // Un id de otro encargo no se toca: se crea una pieza nueva.
    const other = await one<string>(shop, 'public.admin_crm_custom_create($1::jsonb)', [JSON.stringify({ email: 'p@ejemplo.es', title: 'Otro' })]);
    await one(shop, 'public.admin_crm_custom_save($1::uuid, $2::jsonb)', [other, JSON.stringify({ items: [{ id: a!.id, name: 'Robada' }] })]);
    expect((await items())[0]!.name).toBe('Chaqueta');
  });

  it('perderlo pide motivo; reabrir solo como solicitud', async () => {
    const id = await one<string>(shop, 'public.admin_crm_custom_create($1::jsonb)', [JSON.stringify({ email: 'x@ejemplo.es', title: 'Uniformes de sala' })]);
    await expect(one(shop, 'public.admin_crm_custom_move($1::uuid, $2, $3)', [id, 'perdido', '  '])).rejects.toThrow(/reason_required/);
    await one(shop, 'public.admin_crm_custom_move($1::uuid, $2, $3)', [id, 'perdido', 'Presupuesto alto']);
    await expect(one(shop, 'public.admin_crm_custom_move($1::uuid, $2, $3)', [id, 'briefing', null])).rejects.toThrow(/reopen_to_solicitud/);
    expect((await one<{ stage: string; lost_reason: null }>(shop, 'public.admin_crm_custom_move($1::uuid, $2, $3)', [id, 'solicitud', null]))).toMatchObject({ stage: 'solicitud', lost_reason: null });
  });

  it('la regla de la base y la del panel dicen lo mismo', async () => {
    const all: Stage[] = ['solicitud', 'briefing', 'presupuesto', 'senal', 'produccion', 'entregado', 'cobrado', 'perdido'];
    for (const from of all) {
      for (const quote of [null, 50000]) {
        for (const to of all) {
          const id = await one<string>(owner, 'public.admin_crm_custom_create($1::jsonb)', [JSON.stringify({ email: 'r@ejemplo.es', title: 'Regla' })]);
          await db.query('update public.customs set stage = $2, quote_cents = $3 where id = $1', [id, from, quote]);
          const reason = to === 'perdido' ? 'motivo' : null;
          const ts = canMove({ stage: from, quote_cents: quote }, to, reason ?? undefined).ok;
          const sql = await one(owner, 'public.admin_crm_custom_move($1::uuid, $2, $3)', [id, to, reason]).then(() => true, () => false);
          expect(`${from}→${to} (${quote ?? 'sin'}): ${sql}`).toBe(`${from}→${to} (${quote ?? 'sin'}): ${ts}`);
        }
      }
    }
  }, 120_000);
});
