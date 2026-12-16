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
const record = (user: string, id: string, amount: number, refund: string, status = 'succeeded') =>
  one<{ status: string; order_status: string; refunded_cents: number }>(user, 'public.admin_order_refund_record($1::uuid, $2::int, $3, $4)', [id, amount, refund, status]);
const hook = (evt: string, pi: string, refunds: object[]) => as<{ r: Record<string, unknown> }>(db, 'service_role',
  'select public.orders_refund_from_stripe($1, $2, $3, $4::jsonb) as r', [evt, 'refund.updated', pi, JSON.stringify(refunds)]).then((x) => x[0]!.r);
const bodies = async (number: number) => (await detail(owner, number)).events.map((e: { kind: string; body: string }) => `${e.kind}: ${e.body}`) as string[];

/** Cobrado sin stock de verdad: la reserva de A caduca, B se lleva la única pieza y luego paga A. */
async function soldOutPaid() {
  const V = GORRO();
  await db.query('update public.variants set stock = 1 where id = $1', [V]);
  const n = ++seq;
  const o = await createOrder(db, [{ variant_id: V, quantity: 1 }]);
  await as(db, 'service_role', 'select public.checkout_attach_session($1::uuid, $2)', [o.order_id, `cs_${n}`]);
  await db.query(`update public.holds set expires_at = now() - interval '1 minute' where order_id = $1`, [o.order_id]);
  await paidOrder({ contact: { ...CONTACT, email: 'otra@correo.es', full_name: 'Otra Persona' } });
  const r = await as<{ r: { status: string } }>(db, 'service_role', 'select public.checkout_confirm_paid($1, $2, $3, $4) as r', [`evt_${n}`, `cs_${n}`, o.total_cents, `pi_${n}`]);
  expect(r[0]!.r.status).toBe('needs_attention');
  expect(await stockOf(db, V)).toBe(0);
  return { id: o.order_id, number: o.number, total: o.total_cents, pi: `pi_${n}` };
}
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
    await expect(as(db, 'anon', 'select * from public.order_refund_failures')).rejects.toThrow(/permission denied/);
    await expect(as(db, 'authenticated', 'select * from public.order_refund_failures')).rejects.toThrow(/permission denied/);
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
    // Los que ya estaban enviados no cuentan.
    expect(await one(shop, 'public.admin_orders_mark_shipped($1::uuid[])', [[a.id, b.id]])).toBe(0);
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
    expect(await audit('order_refund_request')).toEqual([expect.objectContaining({ detail: { refund_requested: { antes: false, despues: true }, motivo: true } })]);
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
    const a = await soldOutPaid();
    expect((await detail(owner, a.number)).stock_taken).toBe(false);
    await record(owner, a.id, a.total, 're_na');
    expect(await stockOf(db, GORRO())).toBe(0);
    expect((await detail(owner, a.number)).events.map((e: { kind: string }) => e.kind)).toEqual(['reembolso', 'revisar']);
  });

  it('cobrado sin stock que pasa a «preparando»: el reembolso total tampoco devuelve una pieza que no descontó', async () => {
    const a = await soldOutPaid();
    await setStatus(shop, a.id, 'preparing');
    expect(await record(owner, a.id, a.total, 're_fantasma')).toMatchObject({ status: 'recorded', order_status: 'refunded' });
    expect(await stockOf(db, GORRO())).toBe(0);
    expect((await bodies(a.number)).join('\n')).not.toMatch(/Stock devuelto/);
    expect(await bodies(a.number)).toContain('revisar: Stock sin tocar: este pedido se cobró sin stock y no descontó ninguna pieza.');
  });

  it('cobrado con otro importe (sí descontó la pieza): el reembolso total la devuelve', async () => {
    const n = ++seq;
    const before = await stockOf(db, GORRO());
    const o = await createOrder(db, [{ variant_id: GORRO(), quantity: 1 }]);
    await as(db, 'service_role', 'select public.checkout_attach_session($1::uuid, $2)', [o.order_id, `cs_${n}`]);
    await as(db, 'service_role', 'select public.checkout_confirm_paid($1, $2, $3, $4)', [`evt_${n}`, `cs_${n}`, o.total_cents - 100, `pi_${n}`]);
    const d = await detail(owner, o.number);
    expect(d).toMatchObject({ status: 'needs_attention', stock_taken: true });
    await record(owner, o.order_id, o.total_cents - 100, 're_imp');
    expect(await stockOf(db, GORRO())).toBe(before);
    expect(await bodies(o.number)).toContain('reembolso: Stock devuelto: 1 ud. vuelven al Market.');
  });

  it('la pieza vuelve una sola vez: lo devuelto queda apuntado en el pedido', async () => {
    const a = await paidOrder();
    expect((await detail(owner, a.number)).stock_taken).toBe(true);
    await record(owner, a.id, a.total, 're_once');
    expect((await detail(owner, a.number)).stock_taken).toBe(false);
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
    expect((await bodies(a.number)).at(-1)).toBe('revisar: Stripe avisa de un reembolso (re_more) de 0,01 € que no cuadra con este pedido (ya reembolsado o más de lo cobrado). Revísalo en Stripe.');
    await expect(asUser(db, owner, `select public.orders_refund_from_stripe('e', 't', 'p', '[]')`)).rejects.toThrow(/permission denied/);
  });
});

describe('reembolsos que Stripe aún no ha cerrado (o que llegan antes de tiempo)', () => {
  const events = async () => (await db.query<{ id: string }>('select id from public.stripe_events order by id')).rows.map((r) => r.id);

  it('un reembolso que llega antes que el pago no se da por procesado: el reintento de Stripe lo apunta', async () => {
    const n = ++seq;
    const o = await createOrder(db, [{ variant_id: GORRO(), quantity: 1 }]);
    await as(db, 'service_role', 'select public.checkout_attach_session($1::uuid, $2)', [o.order_id, `cs_${n}`]);
    expect(await hook('evt_pronto', `pi_${n}`, [{ id: 're_pronto', amount: o.total_cents }])).toEqual({ status: 'unknown_payment' });
    expect(await events()).not.toContain('evt_pronto');
    await as(db, 'service_role', 'select public.checkout_confirm_paid($1, $2, $3, $4)', [`evt_${n}`, `cs_${n}`, o.total_cents, `pi_${n}`]);
    expect(await hook('evt_pronto', `pi_${n}`, [{ id: 're_pronto', amount: o.total_cents }])).toMatchObject({ status: 'refund_seen', order_status: 'refunded' });
    expect(await events()).toContain('evt_pronto');
  });

  it('un pago que no es de ningún pedido tampoco se marca como procesado', async () => {
    expect(await hook('evt_nadie', 'pi_nadie', [{ id: 're_nadie', amount: 100 }])).toEqual({ status: 'unknown_payment' });
    expect(await events()).not.toContain('evt_nadie');
  });

  it('«en curso» desde el panel: se anota sin tocar el pedido y lo cierra el webhook cuando Stripe lo confirma', async () => {
    const a = await paidOrder();
    const stock = await stockOf(db, GORRO());
    expect(await record(owner, a.id, a.total, 're_pend', 'pending')).toMatchObject({ status: 'pending', order_status: 'paid', refunded_cents: 0 });
    expect(await record(owner, a.id, a.total, 're_pend', 'pending')).toMatchObject({ status: 'duplicate', order_status: 'paid' });
    let d = await detail(owner, a.number);
    expect(d).toMatchObject({ status: 'paid', refunded_cents: 0, refund_pending_id: 're_pend', refunds: [] });
    expect(await bodies(a.number)).toEqual([`reembolso: Reembolso en curso en Stripe (re_pend): ${(a.total / 100).toFixed(2).replace('.', ',')} €. Se apuntará cuando Stripe lo confirme.`]);
    expect(await stockOf(db, GORRO())).toBe(stock);
    expect(await hook('evt_ok', a.pi, [{ id: 're_pend', amount: a.total, status: 'succeeded' }])).toMatchObject({ order_status: 'refunded' });
    d = await detail(owner, a.number);
    expect(d).toMatchObject({ status: 'refunded', refunded_cents: a.total, refund_pending_id: null });
    expect(await stockOf(db, GORRO())).toBe(stock + 1);
  });

  it('«en curso» que acaba fallando: queda para revisar, se quita el «en curso» y el pedido sigue como estaba', async () => {
    const a = await paidOrder();
    await record(owner, a.id, a.total, 're_mal', 'requires_action');
    expect(await hook('evt_mal', a.pi, [{ id: 're_mal', amount: a.total, status: 'failed' }])).toMatchObject({ order_status: 'paid', refunds: [{ result: 'failed' }] });
    expect(await hook('evt_mal2', a.pi, [{ id: 're_mal', amount: a.total, status: 'failed' }])).toMatchObject({ refunds: [{ result: 'duplicate' }] });
    expect(await detail(owner, a.number)).toMatchObject({ status: 'paid', refunded_cents: 0, refund_pending_id: null });
    expect((await bodies(a.number)).filter((b) => b.startsWith('revisar'))).toEqual([
      `revisar: Stripe no ha hecho el reembolso (re_mal) de ${(a.total / 100).toFixed(2).replace('.', ',')} € (failed). El pedido sigue como estaba.`,
    ]);
    expect((await audit('order_refund_failed'))[0]!.detail).toMatchObject({ stripe_refund_id: 're_mal', estado: 'failed' });
  });

  it('fallido desde el panel: no se apunta nada y queda para revisar', async () => {
    const a = await paidOrder();
    expect(await record(owner, a.id, a.total, 're_no', 'canceled')).toMatchObject({ status: 'failed', order_status: 'paid', refunded_cents: 0 });
    expect((await bodies(a.number)).at(-1)).toMatch(/^revisar: Stripe no ha hecho el reembolso \(re_no\)/);
    await expect(record(owner, a.id, a.total, 're_no', 'raro')).rejects.toThrow(/invalid_refund/);
  });

  it('uno ya apuntado que Stripe da después por fallido: no se deshace, pero queda para revisar', async () => {
    const a = await paidOrder();
    await record(owner, a.id, 500, 're_luego');
    await hook('evt_luego', a.pi, [{ id: 're_luego', amount: 500, status: 'failed' }]);
    expect(await detail(owner, a.number)).toMatchObject({ status: 'paid', refunded_cents: 500 });
    expect((await bodies(a.number)).at(-1)).toBe('revisar: Stripe dice que el reembolso (re_luego) de 5,00 € ha fallado después de apuntarlo: el dinero no ha vuelto al cliente. Revísalo en Stripe; el pedido no se ha cambiado.');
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
    expect((await audit('orders_export')).map((r) => [r.user_id, r.detail.para, r.detail.pedidos, r.detail.numeros])).toEqual([[shop, 'csv', 1, [a.number]], [owner, 'etiquetas', 1, [a.number]]]);
    await expect(one(owner, 'public.admin_orders_export(null, null, null, $1)', ['otro'])).rejects.toThrow(/invalid_export/);
  });

  it('etiquetas sin selección: solo los pedidos por enviar (nada de entregados, reembolsados ni sin pagar)', async () => {
    const a = await paidOrder(), b = await paidOrder(), c = await paidOrder();
    await setStatus(shop, b.id, 'preparing');
    await setStatus(shop, c.id, 'preparing');
    await tracking(shop, c.id, 'PK1');
    await setStatus(shop, c.id, 'shipped');
    await createOrder(db, [{ variant_id: GORRO(), quantity: 1 }]);
    const nums = async (ids: string[] | null) => (await one<Array<{ number: number }>>(shop, 'public.admin_orders_export($1::uuid[], null, null, $2)', [ids, 'etiquetas']))
      .map((r) => r.number).sort();
    expect(await nums(null)).toEqual([a.number, b.number].sort());
    expect(await nums([c.id])).toEqual([c.number]);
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

  it('pasar por «preparando» y enviar no vuelve a tocar la ficha del cliente (ni rellena un teléfono borrado)', async () => {
    const a = await paidOrder();
    await db.query(`update public.customers set phone = null where email = 'ana@example.com'`);
    const touches = async () => (await audit('customer_touch')).length;
    const n = await touches();
    await setStatus(shop, a.id, 'preparing');
    await tracking(shop, a.id, 'PK1');
    await setStatus(shop, a.id, 'shipped');
    await setStatus(shop, a.id, 'delivered');
    expect(await touches()).toBe(n);
    expect((await db.query(`select phone from public.customers where email = 'ana@example.com'`)).rows[0]).toEqual({ phone: null });
  });

  it('borrar los datos del cliente se lleva el nº de seguimiento (con él se ve la entrega en la web del transportista)', async () => {
    const a = await paidOrder();
    await setStatus(shop, a.id, 'preparing');
    await tracking(shop, a.id, 'PK123ES', 'Correos');
    await setStatus(shop, a.id, 'shipped');
    const [c] = await one<Array<{ id: string }>>(owner, 'public.admin_crm_customers()');
    await one(owner, 'public.admin_crm_customer_forget($1::uuid)', [c!.id]);
    const d = await detail(owner, a.number);
    expect(d).toMatchObject({ status: 'shipped', tracking_number: null });
    expect(JSON.stringify(d.events)).not.toMatch(/PK123ES/);
    expect(JSON.stringify(await audit('order_tracking'))).not.toMatch(/PK123ES/);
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
