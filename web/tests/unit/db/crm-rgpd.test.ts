/*
 * Datos personales en el CRM (RGPD): la supresión llega a los customs y a su
 * conversación, una ficha borrada no se vuelve a rellenar y los emails se
 * comparan siempre en minúsculas.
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

const one = async <T,>(user: string | null, sql: string, params: unknown[] = []) =>
  (await asUser<{ r: T }>(db, user, `select ${sql} as r`, params))[0]!.r;
const submit = (data: object) =>
  as<{ r: string }>(db, 'service_role', 'select public.customs_request_submit($1::jsonb) as r', [JSON.stringify(data)]).then((x) => x[0]!.r);
const customerOf = async (email: string) =>
  (await db.query<{ id: string }>('select id from public.customers where email = $1', [email])).rows[0]!.id;

const PII = ['Ana García', 'ana.garcia@example.com', '612345678', '12345678Z', 'Calle Mayor', 'Pedro Ruiz', 'Talla 38'];
const TEXTO = 'Soy Ana García López, DNI 12345678Z, tlf 612345678, boda en Calle Mayor 3 Sevilla';

/** Todo el texto de las tablas de customs y del registro de cambios, en una cadena. */
async function customText(): Promise<string> {
  const q = async (sql: string) => JSON.stringify((await db.query(sql)).rows);
  return [
    await q('select * from public.customs'), await q('select * from public.custom_events'),
    await q('select * from public.custom_quote_lines'), await q('select * from public.custom_items'),
    await q('select * from public.customer_notes'), await q('select detail from private.audit'),
  ].join('\n');
}

describe('derecho de supresión', () => {
  async function fullCustomer() {
    const cid = await submit({ email: 'ana.garcia@example.com', nombre: 'Ana García', tipo: 'Pieza para un evento', texto: TEXTO, presupuesto: '1500 €, Ana García' });
    const customer = await customerOf('ana.garcia@example.com');
    await one(shop, 'public.admin_crm_customer_save($1::uuid, $2::jsonb)', [customer, JSON.stringify({ name: 'Ana García', phone: '612345678', city: 'Sevilla', kind: 'particular', tags: ['Boda'] })]);
    await one(shop, 'public.admin_crm_custom_save($1::uuid, $2::jsonb)', [cid, JSON.stringify({
      event_label: 'Boda de Ana García y Pedro Ruiz', brief: TEXTO,
      quote_lines: [{ concept: 'Vestido de Ana García', cents: 90000 }, { concept: 'Bordado', cents: 30000 }],
      items: [{ name: 'Vestido Ana García · Talla 38', status: 'cola', hours_planned: 10, hours_real: 2, material_cents: 15000 }],
    })]);
    await one(shop, 'public.admin_crm_custom_note($1::uuid, $2, $3)', [cid, 'Ana (ana.garcia@example.com, 612345678) confirma Talla 38', 'correo']);
    await one(shop, 'public.admin_crm_custom_note($1::uuid, $2, $3)', [cid, 'Pago de Ana García por Bizum', 'pago']);
    await one(shop, 'public.admin_crm_customer_note($1::uuid, $2)', [customer, 'Ana García prefiere el teléfono 612345678']);
    // Un segundo encargo, perdido con un motivo que dice demasiado.
    const lost = await one<string>(shop, 'public.admin_crm_custom_create($1::jsonb)', [JSON.stringify({ customer_id: customer, title: 'Chaqueta para Pedro Ruiz' })]);
    await one(shop, 'public.admin_crm_custom_move($1::uuid, $2, $3)', [lost, 'perdido', 'Pedro Ruiz dice que es caro']);
    return { customer, cid, lost };
  }

  it('anonimiza también los customs, su conversación, el presupuesto y las piezas; conserva importes', async () => {
    const { customer, cid, lost } = await fullCustomer();
    expect(await customText()).toContain('Ana García');

    await one(owner, 'public.admin_crm_customer_forget($1::uuid)', [customer]);

    const text = await customText();
    for (const p of PII) expect(text, p).not.toContain(p);
    const c = await one<Record<string, unknown>>(owner, 'public.admin_crm_custom($1::uuid)', [cid]);
    expect(c.title).toMatch(/^Custom CU-\d{3}$/);
    expect(c).toMatchObject({ brief: '', event_label: null, budget_hint: null, quote_cents: 120000 });
    expect((c.quote_lines as { cents: number }[]).map((l) => l.cents)).toEqual([90000, 30000]);
    expect((c.items as { material_cents: number }[])[0]!.material_cents).toBe(15000);
    expect((c.customer as { name: string }).name).toBe('Cliente borrado');
    const l = await one<Record<string, unknown>>(owner, 'public.admin_crm_custom($1::uuid)', [lost]);
    expect(l).toMatchObject({ stage: 'perdido' });
    expect(String(l.lost_reason)).not.toContain('Pedro');
  });

  it('una ficha borrada no admite más escrituras', async () => {
    const { customer, cid } = await fullCustomer();
    await one(owner, 'public.admin_crm_customer_forget($1::uuid)', [customer]);
    const ghost = (await db.query<{ email: string }>('select email from public.customers where id = $1', [customer])).rows[0]!.email;

    await expect(one(shop, 'public.admin_crm_customer_note($1::uuid, $2)', [customer, 'Bea Pérez, nuevo tlf 699111222'])).rejects.toThrow(/unknown_customer/);
    await expect(one(shop, 'public.admin_crm_customer_save($1::uuid, $2::jsonb)', [customer, JSON.stringify({ name: 'Bea' })])).rejects.toThrow(/unknown_customer/);
    await expect(one(shop, 'public.admin_crm_custom_note($1::uuid, $2, $3)', [cid, 'Bea Pérez', 'nota'])).rejects.toThrow(/unknown_customer/);
    await expect(one(shop, 'public.admin_crm_custom_save($1::uuid, $2::jsonb)', [cid, JSON.stringify({ brief: 'Bea Pérez vive en C/ Sol 1' })])).rejects.toThrow(/unknown_customer/);
    await expect(one(shop, 'public.admin_crm_custom_create($1::jsonb)', [JSON.stringify({ customer_id: customer, title: 'Otro' })])).rejects.toThrow(/unknown_customer/);
    await expect(one(shop, 'public.admin_crm_custom_move($1::uuid, $2, $3)', [cid, 'briefing', null])).rejects.toThrow(/unknown_customer/);
    await expect(submit({ email: ghost, texto: 'Quiero otra cosa, gracias' })).rejects.toThrow(/invalid_email/);
    await expect(one(shop, 'public.admin_crm_customer_save(null, $1::jsonb)', [JSON.stringify({ email: ghost, name: 'Bea' })])).rejects.toThrow(/invalid_email/);
    // Cerrar la cuenta sí se puede: darlo por perdido no guarda el motivo escrito.
    const moved = await one<{ stage: string; lost_reason: string }>(shop, 'public.admin_crm_custom_move($1::uuid, $2, $3)', [cid, 'perdido', 'Bea Pérez no contesta']);
    expect(moved.stage).toBe('perdido');
    expect(await customText()).not.toContain('Bea');
  });

  it('el email se compara en minúsculas: borra también filas con mayúsculas en pedidos y lista de espera', async () => {
    const order = await createOrder(db, [{ variant_id: variantId('gorro-espuma', 'ÚNICA'), quantity: 1 }], { contact: {
      email: 'carla@example.com', full_name: 'Carla V.', phone: '600 000 000',
      address_line1: 'Calle 1', postal_code: '46001', city: 'Valencia', province: 'Valencia',
    } });
    // Un pedido que no pasó por checkout_create (importado, a mano…) con el email tal cual.
    await db.query(`update public.orders set email = ' Carla@Example.com', status = 'paid' where id = $1`, [order.order_id]);
    const drop = (await db.query<{ id: string }>(`select id from public.drops limit 1`)).rows[0]!.id;
    await db.query(`insert into public.waitlist (email, drop_id, consent) values ('Carla@Example.com', $1, true)`, [drop]);

    const id = await customerOf('carla@example.com');
    const facts = await one<{ orders_count: number; waitlist_count: number; orders: unknown[]; waitlist: unknown[] }>(shop, 'public.admin_crm_customer($1::uuid)', [id]);
    expect(facts).toMatchObject({ orders_count: 1, waitlist_count: 1 });
    expect(facts.orders).toHaveLength(1);
    expect(facts.waitlist).toHaveLength(1);

    await one(owner, 'public.admin_crm_customer_forget($1::uuid)', [id]);
    expect((await db.query(`select email from public.waitlist`)).rows).toEqual([]);
    const o = (await db.query<{ email: string; full_name: string }>('select email, full_name from public.orders')).rows[0]!;
    expect(o.email).toMatch(/@anonimo\.invalid$/);
    expect(o.full_name).toBe('Cliente borrado');
  });

  it('notas sobre fichas o encargos que no existen: error claro, no de clave foránea', async () => {
    const nobody = '00000000-0000-4000-8000-000000000000';
    await expect(one(shop, 'public.admin_crm_customer_note($1::uuid, $2)', [nobody, 'hola'])).rejects.toThrow(/unknown_customer/);
    await expect(one(shop, 'public.admin_crm_custom_note($1::uuid, $2, $3)', [nobody, 'hola', 'nota'])).rejects.toThrow(/unknown_custom/);
  });
});

describe('consentimiento de correos', () => {
  const dropId = async () => (await db.query<{ id: string }>(`select id from public.drops limit 1`)).rows[0]!.id;
  type Detail = { marketing_consent: boolean; consent_at: string | null; consents: { granted: boolean; source: string; wording: string; at: string }[] };

  it('apuntarse a un drop no es aceptar correos; solo una casilla explícita, y queda la prueba', async () => {
    const drop = await dropId();
    await db.query(`insert into public.waitlist (email, drop_id, consent) values ('pau@correo.es', $1, true)`, [drop]);
    const pau = await one<Detail>(shop, 'public.admin_crm_customer($1::uuid)', [await customerOf('pau@correo.es')]);
    expect(pau.marketing_consent).toBe(false);
    expect(pau.consents).toEqual([]);

    await db.query(`insert into public.waitlist (email, drop_id, consent, marketing_consent) values ('Bea@Correo.es', $1, true, true)`, [drop]);
    const bea = await one<Detail>(shop, 'public.admin_crm_customer($1::uuid)', [await customerOf('bea@correo.es')]);
    expect(bea.marketing_consent).toBe(true);
    expect(bea.consent_at).toBeTruthy();
    expect(bea.consents).toHaveLength(1);
    expect(bea.consents[0]).toMatchObject({ granted: true, source: 'lista de espera' });
    expect(bea.consents[0]!.wording.length).toBeGreaterThan(10);
  });

  it('el panel lo retira a petición del cliente, con registro; nunca lo da', async () => {
    const drop = await dropId();
    await db.query(`insert into public.waitlist (email, drop_id, consent, marketing_consent) values ('bea@correo.es', $1, true, true)`, [drop]);
    const id = await customerOf('bea@correo.es');
    await expect(one(shop, 'public.admin_crm_customer_consent_withdraw($1::uuid, $2)', [id, 'paloma mensajera'])).rejects.toThrow(/invalid_consent/);
    await one(shop, 'public.admin_crm_customer_consent_withdraw($1::uuid, $2)', [id, 'correo']);
    const bea = await one<Detail>(shop, 'public.admin_crm_customer($1::uuid)', [id]);
    expect(bea.marketing_consent).toBe(false);
    expect(bea.consents.map((c) => c.granted)).toEqual([false, true]);
    expect(bea.consents[0]!.source).toContain('correo');
    const audit = (await db.query<{ user_id: string; origin: string }>(`select user_id, origin from private.audit where action = 'consent_withdraw'`)).rows;
    expect(audit).toEqual([{ user_id: shop, origin: 'panel' }]);
    // Ni el formulario de customs ni una edición lo vuelven a activar.
    await submit({ email: 'bea@correo.es', texto: 'Un pañuelo bordado con mi nombre' });
    await one(shop, 'public.admin_crm_customer_save($1::uuid, $2::jsonb)', [id, JSON.stringify({ name: 'Bea', marketing_consent: true })]);
    expect((await one<Detail>(shop, 'public.admin_crm_customer($1::uuid)', [id])).marketing_consent).toBe(false);
  });
});

describe('qué entra en el CRM', () => {
  it('un pedido sin pagar no crea ficha; al pagarse, sí', async () => {
    const order = await createOrder(db, [{ variant_id: variantId('gorro-espuma', 'ÚNICA'), quantity: 1 }]);
    expect((await db.query('select * from public.customers')).rows).toHaveLength(0);
    await db.query(`update public.orders set status = 'paid' where id = $1`, [order.order_id]);
    const rows = (await db.query<{ email: string; name: string }>('select email, name from public.customers')).rows;
    expect(rows).toEqual([{ email: 'ana@example.com', name: 'Ana Pompa' }]);
  });
});
