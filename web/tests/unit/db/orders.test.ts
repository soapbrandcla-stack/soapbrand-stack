/*
 * Pedidos del panel contra Postgres real (PGlite con las migraciones): lectura
 * por rol, estados (las mismas reglas que canMoveOrder), seguimiento, envío en
 * bloque, nota, reembolsos (idempotentes, con o sin stock), exportar y KPIs.
 */
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { canMoveOrder, ORDER_STATUSES, type OrderStatus } from '@/modules/orders/domain';
import { addStaff, as, asUser, CONTACT, createOrder, freshDb, stockOf, variantId } from './pg';

let db: PGlite;
let owner: string, shop: string, workshop: string;
beforeEach(async () => {
  db = await freshDb();
  owner = await addStaff(db, 'dueno', 'Albert');
  shop = await addStaff(db, 'tienda', 'Tienda');
  workshop = await addStaff(db, 'taller', 'Taller');
});

const one = async <T,>(user: string | null, sql: string, params: unknown[] = []) =>
  (await asUser<{ r: T }>(db, user, `select ${sql} as r`, params))[0]!.r;

const GORRO = () => variantId('gorro-espuma', 'ÚNICA');

let seq = 0;
/** Pedido pagado de verdad: checkout, sesión y confirmación del webhook. */
async function paidOrder(opts: { variant?: string; quantity?: number; contact?: object } = {}) {
  const n = ++seq;
  const o = await createOrder(db, [{ variant_id: opts.variant ?? GORRO(), quantity: opts.quantity ?? 1 }], { contact: opts.contact });
  await as(db, 'service_role', 'select public.checkout_attach_session($1::uuid, $2)', [o.order_id, `cs_${n}`]);
  await as(db, 'service_role', 'select public.checkout_confirm_paid($1, $2, $3, $4)', [`evt_${n}`, `cs_${n}`, o.total_cents, `pi_${n}`]);
  return { id: o.order_id, number: o.number, total: o.total_cents, pi: `pi_${n}` };
}

type List = { orders: { id: string; number: number; status: string; lines: unknown[] }[]; counts: Record<string, number>; kpis: Record<string, number | null> };
const list = (user: string, status: string | null = null, q: string | null = null) => one<List>(user, 'public.admin_orders($1, $2)', [status, q]);
const detail = (user: string, number: number) => one<Record<string, any>>(user, 'public.admin_order($1::bigint)', [number]); // eslint-disable-line @typescript-eslint/no-explicit-any
const setStatus = (user: string, id: string, s: string) => one(user, 'public.admin_order_set_status($1::uuid, $2)', [id, s]);
const tracking = (user: string, id: string, t: string, c: string | null = null) => one(user, 'public.admin_order_tracking($1::uuid, $2, $3)', [id, t, c]);
const record = (user: string, id: string, amount: number, refund: string) =>
  one<{ status: string; order_status: string; refunded_cents: number }>(user, 'public.admin_order_refund_record($1::uuid, $2::int, $3)', [id, amount, refund]);
const audit = async (action: string) => (await db.query<{ user_id: string | null; target: string; detail: Record<string, unknown> }>(
  'select user_id, target, detail from private.audit where action = $1 order by id', [action])).rows;

describe('lectura', () => {
  it('dueño, tienda y taller ven la lista; los pagos a medias, solo en «Sin pagar»', async () => {
    const a = await paidOrder();
    await createOrder(db, [{ variant_id: GORRO(), quantity: 1 }]);
    for (const u of [owner, shop, workshop]) {
      const l = await list(u);
      expect(l.orders.map((o) => o.id)).toEqual([a.id]);
      expect(l.counts).toMatchObject({ todos: 1, paid: 1, 'sin-pagar': 1, refunded: 0 });
      expect(l.kpis.live_holds).toBe(1);
    }
    expect((await list(owner, 'sin-pagar')).orders.map((o) => o.status)).toEqual(['pending']);
    expect((await list(owner, 'preparing')).orders).toEqual([]);
  });

  it('busca por nº (con o sin #), email, nombre y SKU, sin comodines', async () => {
    const a = await paidOrder();
    const b = await paidOrder({ variant: variantId('tee-pompa-repeat', 'M'), contact: { ...CONTACT, email: 'otra@correo.es', full_name: 'Otra Persona' } });
    const ids = async (q: string) => (await list(shop, null, q)).orders.map((o) => o.id).sort();
    expect(await ids(String(a.number))).toEqual([a.id]);
    expect(await ids(`#${b.number}`)).toEqual([b.id]);
    expect(await ids('OTRA@')).toEqual([b.id]);
    expect(await ids('ana pompa')).toEqual([a.id]);
    expect(await ids('sbx-teepomrep')).toEqual([b.id]);
    expect(await ids('%')).toEqual([]);
    expect((await list(shop, null, 'otra')).counts.todos).toBe(1);
  });

  it('la ficha trae piezas con su primera foto real, cliente del CRM y un historial que empieza vacío', async () => {
    const a = await paidOrder();
    const product = (await db.query<{ id: string }>(`select id from public.products where slug = 'gorro-espuma'`)).rows[0]!.id;
    await db.query(`insert into public.product_images (product_id, url, alt, position) values ($1, 'https://x.test/2.jpg', 'detrás', 2), ($1, 'https://x.test/1.jpg', 'delante', 1)`, [product]);
    const d = await detail(workshop, a.number);
    expect(d).toMatchObject({ id: a.id, status: 'paid', paid_amount_cents: a.total, stripe_payment_intent: a.pi, refunded_cents: 0, events: [], refunds: [] });
    expect(d.lines[0]).toMatchObject({ product_name: 'Gorro Espuma', quantity: 1, image_url: 'https://x.test/1.jpg', image_alt: 'delante' });
    expect(d.customer).toMatchObject({ email: 'ana@example.com', name: 'Ana Pompa', nth: 1 });
    const b = await paidOrder({ contact: { ...CONTACT, email: 'ANA@example.com' } });
    expect((await detail(owner, b.number)).customer.nth).toBe(2);
    expect(await detail(owner, 999999)).toBeNull();
  });

  it('una pieza sin fotos no trae imagen (nunca el mockup)', async () => {
    const a = await paidOrder();
    expect((await detail(owner, a.number)).lines[0].image_url).toBeNull();
  });

  it('nadie lee las tablas nuevas directamente', async () => {
    await expect(asUser(db, owner, 'select * from public.order_events')).rejects.toThrow(/permission denied/);
    await expect(as(db, 'anon', 'select * from public.order_refunds')).rejects.toThrow(/permission denied/);
  });
});

describe('estados y envío', () => {
  it('pagado → preparando → (seguimiento) → enviado → entregado, con historial y registro', async () => {
    const a = await paidOrder();
    await expect(setStatus(workshop, a.id, 'preparing')).rejects.toThrow(/forbidden/);
    await setStatus(shop, a.id, 'preparing');
    await expect(setStatus(shop, a.id, 'shipped')).rejects.toThrow(/tracking_required/);
    await expect(tracking(shop, a.id, '=cmd|x')).rejects.toThrow(/invalid_tracking/);
    await tracking(shop, a.id, 'PK123ES', 'Correos');
    await setStatus(shop, a.id, 'shipped');
    await setStatus(owner, a.id, 'delivered');
    const d = await detail(owner, a.number);
    expect(d).toMatchObject({ status: 'delivered', tracking_number: 'PK123ES', carrier: 'Correos' });
    expect(d.shipped_at && d.delivered_at).toBeTruthy();
    expect(d.events.map((e: { body: string }) => e.body)).toEqual([
      'Pasa a «preparando».', 'Nº de seguimiento: PK123ES (Correos).', 'Enviado con Correos. Seguimiento: PK123ES.', 'Entregado.',
    ]);
    expect(d.events[0].actor).toBe('Tienda');
    expect((await audit('order_status')).map((r) => r.detail.status)).toEqual([
      { antes: 'paid', despues: 'preparing' }, { antes: 'preparing', despues: 'shipped' }, { antes: 'shipped', despues: 'delivered' },
    ]);
    await expect(setStatus(owner, a.id, 'refunded')).rejects.toThrow(/refund_only/);
    await expect(setStatus(owner, randomUUID(), 'preparing')).rejects.toThrow(/unknown_order/);
  });

  it('«Marcar como enviados»: todos con seguimiento o no se mueve ninguno', async () => {
    const a = await paidOrder(), b = await paidOrder();
    for (const x of [a, b]) await setStatus(shop, x.id, 'preparing');
    await tracking(shop, a.id, 'PK1');
    await expect(one(shop, 'public.admin_orders_mark_shipped($1::uuid[])', [[a.id, b.id]])).rejects.toThrow(/tracking_required/);
    expect((await detail(owner, a.number)).status).toBe('preparing');
    await tracking(shop, b.id, 'PK2');
    await expect(one(workshop, 'public.admin_orders_mark_shipped($1::uuid[])', [[a.id, b.id]])).rejects.toThrow(/forbidden/);
    expect(await one(shop, 'public.admin_orders_mark_shipped($1::uuid[])', [[a.id, b.id, a.id]])).toBe(2);
    expect((await list(owner, 'shipped')).orders).toHaveLength(2);
    await expect(one(shop, 'public.admin_orders_mark_shipped($1::uuid[])', [[]])).rejects.toThrow(/invalid_selection/);
  });

  it('nota interna: guarda, deja evento y registro sin volcar texto largo', async () => {
    const a = await paidOrder();
    await one(shop, 'public.admin_order_note($1::uuid, $2)', [a.id, 'Envolver para regalo. '.repeat(6)]);
    await one(shop, 'public.admin_order_note($1::uuid, $2)', [a.id, 'Envolver para regalo. '.repeat(6)]);
    const d = await detail(owner, a.number);
    expect(d.internal_note).toMatch(/^Envolver/);
    expect(d.events.map((e: { body: string }) => e.body)).toEqual(['Nota interna actualizada.']);
    expect((await audit('order_note'))[0]!.detail).toEqual({ internal_note: { cambiado: true } });
    await expect(one(workshop, 'public.admin_order_note($1::uuid, $2)', [a.id, 'x'])).rejects.toThrow(/forbidden/);
    await expect(one(shop, 'public.admin_order_note($1::uuid, $2)', [a.id, 'x'.repeat(2001)])).rejects.toThrow(/invalid_note/);
  });

  it('la regla de la base y la del panel dicen lo mismo', async () => {
    const a = await paidOrder();
    const targets: string[] = [...ORDER_STATUSES, 'otro'];
    for (const from of ORDER_STATUSES) {
      for (const track of [null, 'PK1']) {
        for (const to of targets) {
          await db.query('update public.orders set status = $2, tracking_number = $3 where id = $1', [a.id, from, track]);
          const ts = canMoveOrder({ status: from, tracking_number: track }, to as OrderStatus);
          const sql = await setStatus(shop, a.id, to).then(() => 'ok', (e: Error) => e.message);
          expect(`${from}→${to} (${track ?? 'sin'}): ${sql}`).toBe(`${from}→${to} (${track ?? 'sin'}): ${ts.ok ? 'ok' : ts.error}`);
        }
      }
    }
  }, 120_000);
});

describe('reembolsos', () => {
  it('la tienda lo pide; el taller no; registrarlo es solo del dueño', async () => {
    const a = await paidOrder();
    await expect(one(workshop, 'public.admin_order_refund_request($1::uuid, $2)', [a.id, null])).rejects.toThrow(/forbidden/);
    await one(shop, 'public.admin_order_refund_request($1::uuid, $2)', [a.id, 'Talla equivocada']);
    await one(shop, 'public.admin_order_refund_request($1::uuid, $2)', [a.id, 'Otra vez']);
    const d = await detail(owner, a.number);
    expect(d.refund_requested_by).toBe('Tienda');
    expect(d.events.map((e: { body: string }) => e.body)).toEqual(['Reembolso pedido: Talla equivocada']);
    await expect(record(shop, a.id, a.total, 're_1')).rejects.toThrow(/forbidden/);
    await expect(record(workshop, a.id, a.total, 're_1')).rejects.toThrow(/forbidden/);
  });

  it('total de un pedido sin enviar: reembolsado, stock de vuelta y registrado una sola vez', async () => {
    const before = await stockOf(db, GORRO());
    const a = await paidOrder();
    expect(await stockOf(db, GORRO())).toBe(before - 1);
    expect(await record(owner, a.id, a.total, 're_full1')).toMatchObject({ status: 'recorded', order_status: 'refunded', refunded_cents: a.total });
    expect(await record(owner, a.id, a.total, 're_full1')).toMatchObject({ status: 'duplicate', order_status: 'refunded' });
    expect(await stockOf(db, GORRO())).toBe(before);
    expect((await db.query('select * from public.order_refunds')).rows).toHaveLength(1);
    const d = await detail(owner, a.number);
    expect(d.events.map((e: { body: string }) => e.body)).toEqual([
      `Reembolso de ${(a.total / 100).toFixed(2).replace('.', ',')} € registrado (re_full1). Estado: reembolsado.`,
      'Stock devuelto: 1 ud. vuelven al Market.',
    ]);
    expect((await audit('order_refund'))[0]!.detail).toMatchObject({ status: { antes: 'paid', despues: 'refunded' }, importe_cents: a.total });
    await expect(record(owner, a.id, 1, 're_more')).rejects.toThrow(/not_refundable/);
  });

  it('parcial y luego el resto; nunca más de lo cobrado; enviado no devuelve stock', async () => {
    const a = await paidOrder();
    await setStatus(shop, a.id, 'preparing');
    await tracking(shop, a.id, 'PK1');
    await setStatus(shop, a.id, 'shipped');
    const stock = await stockOf(db, GORRO());
    await expect(record(owner, a.id, a.total + 1, 're_x')).rejects.toThrow(/invalid_refund/);
    await expect(record(owner, a.id, 0, 're_x')).rejects.toThrow(/invalid_refund/);
    await expect(record(owner, a.id, 100, 'no válido')).rejects.toThrow(/invalid_refund/);
    expect(await record(owner, a.id, 1000, 're_p1')).toMatchObject({ order_status: 'shipped', refunded_cents: 1000 });
    expect(await record(owner, a.id, a.total - 1000, 're_p2')).toMatchObject({ order_status: 'refunded', refunded_cents: a.total });
    expect(await stockOf(db, GORRO())).toBe(stock);
    const bodies = (await detail(owner, a.number)).events.map((e: { body: string }) => e.body);
    expect(bodies).toContain('Reembolso parcial: el stock no cambia.');
    expect(bodies).toContain('La pieza ya salió: el stock no cambia hasta que vuelva.');
  });

  it('cobrado sin stock (a revisar): se reembolsa sin tocar el stock y queda para revisar', async () => {
    const a = await paidOrder();
    await db.query(`update public.orders set status = 'needs_attention' where id = $1`, [a.id]);
    const stock = await stockOf(db, GORRO());
    await record(owner, a.id, a.total, 're_na');
    expect(await stockOf(db, GORRO())).toBe(stock);
    expect((await detail(owner, a.number)).events.map((e: { kind: string }) => e.kind)).toEqual(['reembolso', 'revisar']);
  });

  it('el webhook de Stripe apunta reembolsos sin contar dos veces los del panel', async () => {
    const a = await paidOrder();
    const hook = (evt: string, refunds: object[]) => as<{ r: Record<string, unknown> }>(db, 'service_role',
      'select public.orders_refund_from_stripe($1, $2, $3, $4::jsonb) as r', [evt, 'refund.created', a.pi, JSON.stringify(refunds)]).then((x) => x[0]!.r);
    await record(owner, a.id, 500, 're_panel');
    expect(await hook('evt_r1', [{ id: 're_panel', amount: 500 }])).toMatchObject({ status: 'refund_seen', order_status: 'paid', refunds: [{ result: 'duplicate' }] });
    expect(await hook('evt_r1', [{ id: 're_panel', amount: 500 }])).toEqual({ status: 'duplicate' });
    expect(await hook('evt_r2', [{ id: 're_dash', amount: a.total - 500 }])).toMatchObject({ status: 'refund_seen', order_status: 'refunded' });
    expect((await detail(owner, a.number)).refunds.map((r: { origin: string }) => r.origin)).toEqual(['panel', 'stripe']);
    expect(await hook('evt_r3', [{ id: 're_more', amount: 1 }])).toMatchObject({ refunds: [{ id: 're_more', result: 'not_refundable' }] });
    expect((await as<{ r: { status: string } }>(db, 'service_role', `select public.orders_refund_from_stripe('evt_r4', 'refund.created', 'pi_nadie', '[]') as r`))[0]!.r)
      .toEqual({ status: 'unknown_payment' });
    await expect(asUser(db, owner, `select public.orders_refund_from_stripe('e', 't', 'p', '[]')`)).rejects.toThrow(/permission denied/);
  });
});

describe('exportar, KPIs y CRM', () => {
  it('exportar es de dueño y tienda y queda en el registro', async () => {
    const a = await paidOrder();
    await expect(one(workshop, 'public.admin_orders_export(null, null, null, $1)', ['csv'])).rejects.toThrow(/forbidden/);
    const rows = await one<Array<{ number: number; phone: string; address: { city: string } }>>(shop, 'public.admin_orders_export(null, null, null, $1)', ['csv']);
    expect(rows).toEqual([expect.objectContaining({ number: a.number, phone: '600 000 000', address: expect.objectContaining({ city: 'Madrid' }) })]);
    const labels = await one<unknown[]>(owner, 'public.admin_orders_export($1::uuid[], null, null, $2)', [[a.id], 'etiquetas']);
    expect(labels).toHaveLength(1);
    expect((await audit('orders_export')).map((r) => [r.user_id, r.detail.para, r.detail.pedidos])).toEqual([[shop, 'csv', 1], [owner, 'etiquetas', 1]]);
    await expect(one(owner, 'public.admin_orders_export(null, null, null, $1)', ['otro'])).rejects.toThrow(/invalid_export/);
  });

  it('KPIs: envío medio del pago al envío y devoluciones del mes', async () => {
    const a = await paidOrder();
    await setStatus(shop, a.id, 'preparing');
    await tracking(shop, a.id, 'PK1');
    await setStatus(shop, a.id, 'shipped');
    await db.query(`update public.orders set paid_at = shipped_at - interval '36 hours' where id = $1`, [a.id]);
    await record(owner, a.id, 1000, 're_k1');
    const k = (await list(owner)).kpis;
    expect(Number(k.ship_avg_days)).toBe(1.5);
    expect(k).toMatchObject({ refunds_month_count: 1, refunds_month_cents: 1000, live_holds: 0 });
  });

  it('en el CRM, «preparando» cuenta como compra y lo reembolsado no cuenta como gastado', async () => {
    const a = await paidOrder();
    await setStatus(shop, a.id, 'preparing');
    await record(owner, a.id, 1000, 're_c1');
    const [c] = await one<Array<{ orders_count: number; spent_cents: number }>>(owner, 'public.admin_crm_customers()');
    expect(c).toMatchObject({ orders_count: 1, spent_cents: a.total - 1000 });
  });

  it('borrar los datos del cliente se lleva la nota interna y el texto libre del pedido', async () => {
    const a = await paidOrder();
    await one(shop, 'public.admin_order_note($1::uuid, $2)', [a.id, 'Vive en el 3.º, llamar antes']);
    await one(shop, 'public.admin_order_refund_request($1::uuid, $2)', [a.id, 'Dice Ana que no le vale']);
    const [c] = await one<Array<{ id: string }>>(owner, 'public.admin_crm_customers()');
    await one(owner, 'public.admin_crm_customer_forget($1::uuid)', [c!.id]);
    const d = await detail(owner, a.number);
    expect(d.internal_note).toBeNull();
    expect(JSON.stringify(d.events)).not.toMatch(/Ana|3\.º/);
    expect(JSON.stringify(await audit('order_note'))).not.toMatch(/3\.º/);
  });
});
