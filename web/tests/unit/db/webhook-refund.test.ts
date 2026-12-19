/*
 * Webhook de Stripe → reembolsos (sin red): eventos firmados entran por el
 * webhook y la base los apunta una sola vez, aunque el reembolso viniera del
 * panel o el evento se repita. Los pendientes quedan «en curso» y los fallidos, para revisar.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import Stripe from 'stripe';
import type { PGlite } from '@electric-sql/pglite';
import { handleEvent, RETRY_WINDOW_S, SHOP_RETRY_WINDOW_S, verifyEvent } from '@/modules/payments/webhook';
import { as, createOrder, freshDb, variantId } from './pg';

const SECRET = 'whsec_test_only'; // secreto de juguete: no es una clave real
let db: PGlite;
let order: { id: string; total: number };

beforeEach(async () => {
  db = await freshDb();
  const o = await createOrder(db, [{ variant_id: variantId('gorro-espuma', 'ÚNICA'), quantity: 1 }]);
  await as(db, 'service_role', 'select public.checkout_attach_session($1::uuid, $2)', [o.order_id, 'cs_r']);
  await as(db, 'service_role', 'select public.checkout_confirm_paid($1, $2, $3, $4)', ['evt_paid', 'cs_r', o.total_cents, 'pi_r']);
  order = { id: o.order_id, total: o.total_cents };
});

const rpc = async (fn: string, args: Record<string, unknown>) => {
  const names = Object.keys(args).map((n, i) => `${n} => $${i + 1}${n === 'p_refunds' ? '::jsonb' : ''}`);
  const values = Object.values(args).map((v) => (typeof v === 'object' ? JSON.stringify(v) : v));
  return (await as<{ r: unknown }>(db, 'service_role', `select public.${fn}(${names.join(', ')}) as r`, values))[0]!.r;
};

function signed(id: string, type: string, object: object, created = Math.floor(Date.now() / 1000)) {
  const body = JSON.stringify({ id, object: 'event', type, created, data: { object } });
  return verifyEvent(body, Stripe.webhooks.generateTestHeaderString({ payload: body, secret: SECRET }), SECRET);
}
const status = async () => (await db.query<{ status: string; refunded_cents: number }>('select status, refunded_cents from public.orders where id = $1', [order.id])).rows[0]!;
const count = async () => (await db.query('select * from public.order_refunds')).rows.length;

describe('webhook de Stripe → reembolsos', () => {
  it('refund.updated «succeeded» lo apunta; repetido o duplicado por charge.refunded, no cuenta dos veces', async () => {
    const refund = { id: 're_w1', object: 'refund', amount: order.total, status: 'succeeded', payment_intent: 'pi_r' };
    expect(await handleEvent(signed('evt_w1', 'refund.updated', refund), rpc)).toMatchObject({ handled: true, result: { status: 'refund_seen', order_status: 'refunded' } });
    expect(await handleEvent(signed('evt_w1', 'refund.updated', refund), rpc)).toMatchObject({ result: { status: 'duplicate' } });
    await handleEvent(signed('evt_w2', 'charge.refunded', { id: 'ch_1', object: 'charge', payment_intent: 'pi_r', refunds: { object: 'list', data: [refund] } }), rpc);
    expect(await count()).toBe(1);
    expect(await status()).toEqual({ status: 'refunded', refunded_cents: order.total });
  });

  it('un reembolso pendiente queda «en curso» sin tocar el pedido; un cargo sin lista no se apunta', async () => {
    const r = await handleEvent(signed('evt_p', 'refund.created', { id: 're_p', object: 'refund', amount: 100, status: 'pending', payment_intent: 'pi_r' }), rpc);
    expect(r).toMatchObject({ handled: true, result: { status: 'refund_seen', order_status: 'paid', refunds: [{ id: 're_p', result: 'pending' }] } });
    expect((await handleEvent(signed('evt_c', 'charge.refunded', { id: 'ch_2', object: 'charge', payment_intent: 'pi_r', amount_refunded: 100 }), rpc)).handled).toBe(false);
    expect(await count()).toBe(0);
    expect(await status()).toEqual({ status: 'paid', refunded_cents: 0 });
  });

  it('refund.failed: queda para revisar y el pedido sigue como estaba', async () => {
    await handleEvent(signed('evt_p2', 'refund.created', { id: 're_f', object: 'refund', amount: 100, status: 'pending', payment_intent: 'pi_r' }), rpc);
    const r = await handleEvent(signed('evt_f', 'refund.failed', { id: 're_f', object: 'refund', amount: 100, status: 'failed', payment_intent: 'pi_r' }), rpc);
    expect(r).toMatchObject({ handled: true, result: { order_status: 'paid', refunds: [{ id: 're_f', result: 'failed' }] } });
    const u = await handleEvent(signed('evt_f2', 'refund.updated', { id: 're_f', object: 'refund', amount: 100, status: 'failed', payment_intent: 'pi_r' }), rpc);
    expect(u).toMatchObject({ result: { refunds: [{ result: 'duplicate' }] } });
    expect(await count()).toBe(0);
    expect(await status()).toEqual({ status: 'paid', refunded_cents: 0 });
    const ev = (await db.query<{ kind: string }>('select kind from public.order_events where order_id = $1 order by id', [order.id])).rows.map((x) => x.kind);
    expect(ev).toEqual(['reembolso', 'revisar']);
  });

  it('un reembolso de un pago que aún no está apuntado (hay un pedido esperando el cobro) no se da por visto: Stripe lo reintentará', async () => {
    const o = await createOrder(db, [{ variant_id: variantId('gorro-espuma', 'ÚNICA'), quantity: 1 }]);
    await as(db, 'service_role', 'select public.checkout_attach_session($1::uuid, $2)', [o.order_id, 'cs_pendiente']);
    const early = { id: 're_e', object: 'refund', amount: 100, status: 'succeeded', payment_intent: 'pi_otro' };
    const r = await handleEvent(signed('evt_early', 'refund.created', early), rpc);
    expect(r).toEqual({ handled: true, retry: true, result: { status: 'unknown_payment', reason: 'pending_order' } });
    expect((await db.query(`select 1 from public.stripe_events where id = 'evt_early'`)).rows).toHaveLength(0);
    // Con un pedido de la tienda esperando el cobro, el plazo corto de los enlaces no vale: Stripe sigue reintentando, como antes.
    const now = Math.floor(Date.now() / 1000);
    expect(await handleEvent(signed('evt_early', 'refund.created', early, now - RETRY_WINDOW_S - 60), rpc))
      .toEqual({ handled: true, retry: true, result: { status: 'unknown_payment', reason: 'pending_order' } });
    // Al confirmarse el pedido, el reintento lo apunta.
    await as(db, 'service_role', 'select public.checkout_confirm_paid($1, $2, $3, $4)', ['evt_paid2', 'cs_pendiente', o.total_cents, 'pi_otro']);
    expect(await handleEvent(signed('evt_early', 'refund.created', early, now - RETRY_WINDOW_S - 60), rpc))
      .toMatchObject({ handled: true, result: { status: 'refund_seen', order_status: 'paid' } });
  });

  it('pasado el horizonte de Stripe (~3 días) con el pedido aún sin confirmar: 200 (se ignora) y dice por qué', async () => {
    const o = await createOrder(db, [{ variant_id: variantId('gorro-espuma', 'ÚNICA'), quantity: 1 }]);
    await as(db, 'service_role', 'select public.checkout_attach_session($1::uuid, $2)', [o.order_id, 'cs_pendiente']);
    const early = { id: 're_e', object: 'refund', amount: 100, status: 'succeeded', payment_intent: 'pi_otro' };
    const old = Math.floor(Date.now() / 1000) - SHOP_RETRY_WINDOW_S - 60;
    expect(await handleEvent(signed('evt_early', 'refund.created', early, old), rpc))
      .toEqual({ handled: false, ignored: true, result: { status: 'unknown_payment', reason: 'pending_order' } });
  });

  it('un reembolso de un pago que no es de la tienda ni de un custom, sin nada esperando cobro: se ignora (200), nunca en bucle', async () => {
    const r = await handleEvent(signed('evt_ajeno', 'charge.refunded', { id: 'ch_x', object: 'charge', payment_intent: 'pi_ajeno',
      refunds: { object: 'list', data: [{ id: 're_x', object: 'refund', amount: 100, status: 'succeeded' }] } }), rpc);
    expect(r).toEqual({ handled: false, ignored: true, result: { status: 'ignored' } });
  });

  it('parcial: el pedido sigue pagado y el resultado no es un estado (no dispara el correo de «pagado»)', async () => {
    const r = await handleEvent(signed('evt_part', 'refund.updated', { id: 're_part', object: 'refund', amount: 500, status: 'succeeded', payment_intent: 'pi_r' }), rpc);
    expect((r.result as { status: string }).status).toBe('refund_seen');
    expect(await status()).toEqual({ status: 'paid', refunded_cents: 500 });
  });
});
